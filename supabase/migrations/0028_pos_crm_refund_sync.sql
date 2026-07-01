begin;

create or replace function public.pos_order_net_total(
  p_tenant_id uuid,
  p_outlet_id uuid,
  p_order_id uuid,
  p_total bigint
) returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    coalesce(p_total, 0) - coalesce((
      select sum(r.amount)
      from public.refunds r
      where r.tenant_id = p_tenant_id
        and r.outlet_id = p_outlet_id
        and r.order_id = p_order_id
    ), 0),
    0
  )::bigint;
$$;

revoke all on function public.pos_order_net_total(uuid,uuid,uuid,bigint)
  from public, anon, authenticated;
grant execute on function public.pos_order_net_total(uuid,uuid,uuid,bigint)
  to service_role;

create or replace function public.sync_crm_customer_on_pos_refund()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_customer_id uuid;
  v_original_points bigint := 0;
  v_reversed_points bigint := 0;
  v_total_refunded bigint := 0;
  v_target_reversed_points bigint := 0;
  v_points_delta bigint := 0;
begin
  select o.tenant_id, o.outlet_id, o.id, o.order_number, o.total, o.customer_phone
  into v_order
  from public.orders o
  where o.tenant_id = new.tenant_id
    and o.outlet_id = new.outlet_id
    and o.id = new.order_id;

  if not found or nullif(v_order.customer_phone, '') is null or v_order.total <= 0 then
    return new;
  end if;

  select c.id
  into v_customer_id
  from public.crm_customers c
  where c.tenant_id = new.tenant_id
    and c.phone = v_order.customer_phone
    and c.deleted_at is null;

  if v_customer_id is null then
    return new;
  end if;

  select coalesce(sum(p.points_delta), 0)
  into v_original_points
  from public.crm_point_transactions p
  where p.tenant_id = new.tenant_id
    and p.customer_id = v_customer_id
    and p.transaction_type = 'earn'
    and p.reference = v_order.order_number
    and p.deleted_at is null;

  if v_original_points <= 0 then
    return new;
  end if;

  select coalesce(-sum(p.points_delta), 0)
  into v_reversed_points
  from public.crm_point_transactions p
  where p.tenant_id = new.tenant_id
    and p.customer_id = v_customer_id
    and p.transaction_type = 'adjustment'
    and p.description = 'POS order points reversal'
    and p.reference = v_order.order_number
    and p.deleted_at is null;

  select coalesce(sum(r.amount), 0)
  into v_total_refunded
  from public.refunds r
  where r.tenant_id = new.tenant_id
    and r.outlet_id = new.outlet_id
    and r.order_id = new.order_id;

  v_target_reversed_points := case
    when v_total_refunded >= v_order.total then v_original_points
    else floor(v_original_points::numeric * v_total_refunded / v_order.total)::bigint
  end;
  v_points_delta := v_target_reversed_points - v_reversed_points;

  if v_points_delta > 0 then
    update public.crm_customers
    set points = greatest(points - v_points_delta, 0),
        updated_at = now()
    where tenant_id = new.tenant_id
      and id = v_customer_id
      and deleted_at is null;

    insert into public.crm_point_transactions(
      tenant_id, customer_id, legacy_id, points_delta, transaction_type,
      description, reference, created_by
    ) values (
      new.tenant_id, v_customer_id, 'pos-refund:' || new.id::text, -v_points_delta,
      'adjustment', 'POS order points reversal', v_order.order_number,
      new.requested_by_staff_id::text
    )
    on conflict (tenant_id, legacy_id) do nothing;
  end if;

  return new;
end;
$$;

revoke all on function public.sync_crm_customer_on_pos_refund()
  from public, anon, authenticated;
grant execute on function public.sync_crm_customer_on_pos_refund()
  to service_role;

drop trigger if exists refunds_sync_crm_customer on public.refunds;
create trigger refunds_sync_crm_customer
after insert on public.refunds
for each row execute function public.sync_crm_customer_on_pos_refund();

do $$
declare
  v_sql text;
  v_updated text;
begin
  select pg_get_functiondef('public.crm_cost_command(uuid,uuid,uuid,text,jsonb,uuid)'::regprocedure)
  into v_sql;

  v_updated := replace(
    v_sql,
    'select coalesce(sum(o.total),0) total_spent, count(*) visit_count',
    'select coalesce(sum(public.pos_order_net_total(o.tenant_id,o.outlet_id,o.id,o.total)),0) total_spent, count(*) visit_count'
  );

  v_updated := replace(
    v_updated,
    'select coalesce(sum(o.total),0) total_spent, count(*) visit_count, max(o.created_at) last_transaction_at',
    'select coalesce(sum(public.pos_order_net_total(o.tenant_id,o.outlet_id,o.id,o.total)),0) total_spent, count(*) visit_count, max(o.created_at) last_transaction_at'
  );

  v_updated := replace(
    v_updated,
    'select o.id,c.id customer_id,coalesce(o.customer_name,c.name) customer_name,o.total amount,o.order_number receipt_number,',
    'select o.id,c.id customer_id,coalesce(o.customer_name,c.name) customer_name,public.pos_order_net_total(o.tenant_id,o.outlet_id,o.id,o.total) amount,o.order_number receipt_number,'
  );

  if v_updated = v_sql then
    raise exception 'crm_cost_command net POS total patch did not match the current function definition';
  end if;

  execute v_updated;
end $$;

commit;
