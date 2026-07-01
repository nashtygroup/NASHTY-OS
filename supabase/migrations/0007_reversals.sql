begin;

create table public.manager_approvals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  outlet_id uuid not null,
  terminal_id uuid not null,
  staff_session_id uuid not null,
  manager_staff_id uuid not null,
  order_id uuid not null,
  purpose text not null check (purpose in ('void', 'refund')),
  max_amount bigint not null check (max_amount >= 0),
  reason text not null check (length(btrim(reason)) between 3 and 500),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  consumed_by_command_id uuid,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, outlet_id, terminal_id)
    references public.terminal_devices(tenant_id, outlet_id, id),
  foreign key (tenant_id, outlet_id, staff_session_id)
    references public.staff_sessions(tenant_id, outlet_id, id),
  foreign key (tenant_id, manager_staff_id)
    references public.staff_profiles(tenant_id, id),
  foreign key (tenant_id, outlet_id, order_id)
    references public.orders(tenant_id, outlet_id, id),
  check (expires_at > created_at),
  check ((consumed_at is null) = (consumed_by_command_id is null)),
  unique (tenant_id, id)
);

alter table public.refunds
  add column kind text not null default 'refund' check (kind in ('void', 'refund')),
  add column approval_id uuid,
  add constraint refunds_tenant_id_approval_id_fkey
    foreign key (tenant_id, approval_id) references public.manager_approvals(tenant_id, id);

create table public.refund_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  refund_id uuid not null,
  order_item_id uuid not null,
  product_id uuid,
  quantity numeric(14, 3) not null check (quantity > 0),
  restock boolean not null,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, refund_id) references public.refunds(tenant_id, id),
  foreign key (tenant_id, order_item_id) references public.order_items(tenant_id, id),
  foreign key (tenant_id, product_id) references public.products(tenant_id, id),
  unique (tenant_id, refund_id, order_item_id),
  unique (tenant_id, id)
);

create trigger reject_refund_item_mutation
before update or delete on public.refund_items
for each row execute function private.reject_append_only_mutation();
create trigger reject_refund_item_truncate
before truncate on public.refund_items
for each statement execute function private.reject_append_only_mutation();

alter table public.manager_approvals enable row level security;
alter table public.refund_items enable row level security;
revoke all on public.manager_approvals, public.refund_items from anon, authenticated;
grant select on public.refund_items to authenticated;
create policy terminal_read_refund_items on public.refund_items
for select to authenticated
using (
  tenant_id = (select (private.current_terminal_context()).tenant_id)
  and exists (
    select 1 from public.refunds r
    where r.tenant_id = refund_items.tenant_id
      and r.id = refund_items.refund_id
      and r.outlet_id = (select (private.current_terminal_context()).outlet_id)
  )
);

create or replace function public.reverse_order_command(
  p_context jsonb,
  p_action jsonb,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid := (p_context ->> 'tenantId')::uuid;
  v_outlet_id uuid := (p_context ->> 'outletId')::uuid;
  v_terminal_id uuid := (p_context ->> 'terminalId')::uuid;
  v_staff_session_id uuid := (p_context ->> 'staffSessionId')::uuid;
  v_staff_id uuid;
  v_order_id uuid := (p_action ->> 'orderId')::uuid;
  v_approval_id uuid := (p_action ->> 'approvalId')::uuid;
  v_action_type text := p_action ->> 'type';
  v_reason text := btrim(p_action ->> 'reason');
  v_refund_id uuid := gen_random_uuid();
  v_order_total bigint;
  v_previous_refunded bigint;
  v_new_refunded_total bigint;
  v_refund_amount bigint;
  v_allocation_total bigint := 0;
  v_manager_staff_id uuid;
  v_approval_purpose text;
  v_approval_max_amount bigint;
  v_request_hash text;
  v_existing_hash text;
  v_existing_status text;
  v_existing_response jsonb;
  v_response jsonb;
  v_payment jsonb;
  v_payment_id uuid;
  v_payment_amount bigint;
  v_payment_capacity bigint;
  v_item jsonb;
  v_order_item_id uuid;
  v_product_id uuid;
  v_quantity numeric(14,3);
  v_sold_quantity numeric(14,3);
  v_returned_quantity numeric(14,3);
  v_restock boolean;
  v_refund_item_id uuid;
  v_original_points bigint;
  v_reversed_points bigint;
  v_target_reversed_points bigint;
  v_points_delta bigint;
begin
  if p_context is null or jsonb_typeof(p_context) <> 'object'
     or p_action is null or jsonb_typeof(p_action) <> 'object' then
    raise exception 'context and action must be objects' using errcode = '22023';
  end if;
  if p_idempotency_key is null or v_action_type not in ('void', 'refund')
     or length(v_reason) not between 3 and 500 then
    raise exception 'reversal input is invalid' using errcode = '22023';
  end if;

  select s.staff_id into v_staff_id
  from public.staff_sessions s
  join public.terminal_devices t
    on t.tenant_id=s.tenant_id and t.outlet_id=s.outlet_id and t.id=s.terminal_id
  join public.staff_profiles sp on sp.tenant_id=s.tenant_id and sp.id=s.staff_id
  where s.id=v_staff_session_id and s.tenant_id=v_tenant_id
    and s.outlet_id=v_outlet_id and s.terminal_id=v_terminal_id
    and s.revoked_at is null and s.expires_at>now()
    and t.status='active' and t.revoked_at is null
    and sp.status='active' and sp.deleted_at is null
    and (sp.outlet_id is null or sp.outlet_id=v_outlet_id);
  if v_staff_id is null then
    raise exception 'active staff session is required' using errcode = '28000';
  end if;

  v_request_hash := encode(extensions.digest(convert_to(jsonb_build_object(
    'tenantId',v_tenant_id,'outletId',v_outlet_id,'staffId',v_staff_id,'action',p_action
  )::text,'UTF8'),'sha256'),'hex');
  insert into public.command_idempotency(tenant_id,outlet_id,command_type,idempotency_key,request_hash)
  values(v_tenant_id,v_outlet_id,'order_reversal',p_idempotency_key,v_request_hash)
  on conflict (tenant_id,outlet_id,command_type,idempotency_key) do nothing;
  if not found then
    select request_hash,status,response_body
    into v_existing_hash,v_existing_status,v_existing_response
    from public.command_idempotency
    where tenant_id=v_tenant_id and outlet_id=v_outlet_id
      and command_type='order_reversal' and idempotency_key=p_idempotency_key
    for update;
    if v_existing_hash<>v_request_hash then
      raise exception 'idempotency key was already used with a different payload' using errcode='23505';
    end if;
    if v_existing_status='completed' then return v_existing_response; end if;
    raise exception 'idempotent command is already processing' using errcode='55000';
  end if;

  select total into v_order_total from public.orders
  where tenant_id=v_tenant_id and outlet_id=v_outlet_id and id=v_order_id
    and deleted_at is null and order_status not in ('voided','cancelled')
  for update;
  if not found then raise exception 'reversible order was not found' using errcode='P0002'; end if;
  select coalesce(sum(amount),0) into v_previous_refunded
  from public.refunds where tenant_id=v_tenant_id and order_id=v_order_id;
  if v_previous_refunded>=v_order_total then
    raise exception 'order is already fully reversed' using errcode='22023';
  end if;
  v_refund_amount := case when v_action_type='void' then v_order_total-v_previous_refunded
    else (p_action->>'amount')::bigint end;
  if v_refund_amount<=0 or v_refund_amount>v_order_total-v_previous_refunded then
    raise exception 'refund amount exceeds refundable order balance' using errcode='22023';
  end if;

  select a.purpose,a.max_amount,a.manager_staff_id
  into v_approval_purpose,v_approval_max_amount,v_manager_staff_id
  from public.manager_approvals a
  join public.staff_profiles sp
    on sp.tenant_id=a.tenant_id and sp.id=a.manager_staff_id
  join public.staff_sessions ms
    on ms.tenant_id=a.tenant_id and ms.outlet_id=a.outlet_id
   and ms.id=a.staff_session_id and ms.staff_id=a.manager_staff_id
  where a.id=v_approval_id and a.tenant_id=v_tenant_id and a.outlet_id=v_outlet_id
    and a.terminal_id=v_terminal_id and a.order_id=v_order_id
    and a.consumed_at is null and a.expires_at>now()
    and ms.terminal_id=v_terminal_id and ms.revoked_at is null and ms.expires_at>now()
    and sp.status='active' and sp.deleted_at is null
    and sp.role in ('owner', 'manager')
  for update of a;
  if not found or v_approval_purpose<>v_action_type or v_approval_max_amount<v_refund_amount then
    raise exception 'valid manager approval is required' using errcode='42501';
  end if;

  insert into public.refunds(
    id,tenant_id,outlet_id,order_id,idempotency_key,amount,reason,
    requested_by_staff_id,approved_by_staff_id,kind,approval_id
  ) values(
    v_refund_id,v_tenant_id,v_outlet_id,v_order_id,p_idempotency_key,v_refund_amount,v_reason,
    v_staff_id,v_manager_staff_id,v_action_type,v_approval_id
  );

  if v_action_type='void' then
    for v_payment_id,v_payment_capacity in
      select p.id,(p.amount-p.change_amount)-coalesce((
        select sum(rp.amount) from public.refund_payments rp
        where rp.tenant_id=p.tenant_id and rp.payment_id=p.id
      ),0) from public.payments p
      where p.tenant_id=v_tenant_id and p.order_id=v_order_id
    loop
      if v_payment_capacity>0 then
        insert into public.refund_payments(tenant_id,refund_id,payment_id,amount)
        values(v_tenant_id,v_refund_id,v_payment_id,v_payment_capacity);
        v_allocation_total:=v_allocation_total+v_payment_capacity;
      end if;
    end loop;
  else
    if jsonb_typeof(p_action->'payments')<>'array' then
      raise exception 'refund payments must be an array' using errcode='22023';
    end if;
    for v_payment in select value from jsonb_array_elements(p_action->'payments') loop
      v_payment_id:=(v_payment->>'paymentId')::uuid;
      v_payment_amount:=(v_payment->>'amount')::bigint;
      select (p.amount-p.change_amount)-coalesce((select sum(rp.amount)
        from public.refund_payments rp where rp.tenant_id=p.tenant_id and rp.payment_id=p.id),0)
      into v_payment_capacity from public.payments p
      where p.tenant_id=v_tenant_id and p.order_id=v_order_id and p.id=v_payment_id;
      if not found or v_payment_amount<=0 or v_payment_amount>v_payment_capacity then
        raise exception 'refund payment exceeds refundable payment balance' using errcode='22023';
      end if;
      insert into public.refund_payments(tenant_id,refund_id,payment_id,amount)
      values(v_tenant_id,v_refund_id,v_payment_id,v_payment_amount);
      v_allocation_total:=v_allocation_total+v_payment_amount;
    end loop;
  end if;
  if v_allocation_total<>v_refund_amount then
    raise exception 'refund payment allocation must equal refund amount' using errcode='22023';
  end if;

  if v_action_type='void' then
    for v_order_item_id,v_product_id,v_sold_quantity in
      select oi.id,oi.product_id,oi.quantity from public.order_items oi
      join public.products p on p.tenant_id=oi.tenant_id and p.id=oi.product_id
      where oi.tenant_id=v_tenant_id and oi.order_id=v_order_id and p.stock_tracking
    loop
      select coalesce(sum(quantity),0) into v_returned_quantity from public.refund_items
      where tenant_id=v_tenant_id and order_item_id=v_order_item_id;
      v_quantity:=v_sold_quantity-v_returned_quantity;
      v_restock:=true;
      if v_quantity>0 then
        v_refund_item_id:=gen_random_uuid();
        insert into public.refund_items(id,tenant_id,refund_id,order_item_id,product_id,quantity,restock)
        values(v_refund_item_id,v_tenant_id,v_refund_id,v_order_item_id,v_product_id,v_quantity,true);
        update public.products set stock_quantity=stock_quantity+v_quantity,updated_at=now()
        where tenant_id=v_tenant_id and id=v_product_id;
        insert into public.stock_movements(tenant_id,outlet_id,product_id,order_item_id,
          source_type,source_id,movement_type,quantity_delta,actor_staff_id)
        values(v_tenant_id,v_outlet_id,v_product_id,v_order_item_id,
          'refund',v_refund_item_id,'sale_reversal',v_quantity,v_staff_id);
      end if;
    end loop;
  else
    if jsonb_typeof(coalesce(p_action->'items','[]'::jsonb))<>'array' then
      raise exception 'refund items must be an array' using errcode='22023';
    end if;
    for v_item in select value from jsonb_array_elements(coalesce(p_action->'items','[]'::jsonb)) loop
      v_order_item_id:=(v_item->>'orderItemId')::uuid;
      v_quantity:=(v_item->>'quantity')::numeric;
      v_restock:=coalesce((v_item->>'restock')::boolean,false);
      select quantity,product_id into v_sold_quantity,v_product_id from public.order_items
      where tenant_id=v_tenant_id and order_id=v_order_id and id=v_order_item_id;
      if not found then
        raise exception 'refund order item was not found' using errcode='P0002';
      end if;
      select coalesce(sum(quantity),0) into v_returned_quantity from public.refund_items
      where tenant_id=v_tenant_id and order_item_id=v_order_item_id;
      if v_quantity<=0 or v_quantity>v_sold_quantity-v_returned_quantity then
        raise exception 'refund quantity exceeds refundable item quantity' using errcode='22023';
      end if;
      v_refund_item_id:=gen_random_uuid();
      insert into public.refund_items(id,tenant_id,refund_id,order_item_id,product_id,quantity,restock)
      values(v_refund_item_id,v_tenant_id,v_refund_id,v_order_item_id,v_product_id,v_quantity,v_restock);
      if v_restock and v_product_id is not null then
        update public.products set stock_quantity=stock_quantity+v_quantity,updated_at=now()
        where tenant_id=v_tenant_id and id=v_product_id and stock_tracking;
        if found then
          insert into public.stock_movements(tenant_id,outlet_id,product_id,order_item_id,
            source_type,source_id,movement_type,quantity_delta,actor_staff_id)
          values(v_tenant_id,v_outlet_id,v_product_id,v_order_item_id,
            'refund',v_refund_item_id,'refund_return',v_quantity,v_staff_id);
        end if;
      end if;
    end loop;
  end if;

  v_new_refunded_total:=v_previous_refunded+v_refund_amount;
  select coalesce(sum(points_delta),0) into v_original_points from public.point_transactions
  where tenant_id=v_tenant_id and order_id=v_order_id and transaction_type='earn';
  select coalesce(-sum(points_delta),0) into v_reversed_points from public.point_transactions
  where tenant_id=v_tenant_id and order_id=v_order_id and transaction_type='earn_reversal';
  v_target_reversed_points:=case when v_new_refunded_total=v_order_total then v_original_points
    else floor(v_original_points::numeric*v_new_refunded_total/v_order_total)::bigint end;
  v_points_delta:=v_target_reversed_points-v_reversed_points;
  if v_points_delta>0 then
    insert into public.point_transactions(tenant_id,outlet_id,member_id,order_id,
      source_type,source_id,transaction_type,points_delta,reason,actor_staff_id)
    select v_tenant_id,v_outlet_id,o.member_id,v_order_id,'refund',v_refund_id,
      'earn_reversal',-v_points_delta,v_reason,v_staff_id from public.orders o
    where o.id=v_order_id and o.member_id is not null;
  end if;

  update public.orders set
    payment_status = case when v_new_refunded_total = v_order_total then 'refunded' else 'partially_refunded' end,
    order_status = case when v_action_type='void' then 'voided' else order_status end,
    voided_at = case when v_action_type='void' then now() else voided_at end,
    updated_at=now()
  where tenant_id=v_tenant_id and outlet_id=v_outlet_id and id=v_order_id;
  update public.manager_approvals set consumed_at=now(),consumed_by_command_id=p_idempotency_key
  where tenant_id=v_tenant_id and id=v_approval_id;
  insert into public.audit_events(tenant_id,outlet_id,actor_staff_id,event_type,
    entity_type,entity_id,request_id,details)
  values(v_tenant_id,v_outlet_id,v_staff_id,'order.'||v_action_type||'ed','refund',
    v_refund_id,p_idempotency_key,jsonb_build_object('orderId',v_order_id,'amount',v_refund_amount));
  v_response:=jsonb_build_object('refundId',v_refund_id,'orderId',v_order_id,
    'type',v_action_type,'amount',v_refund_amount,'paymentStatus',
    case when v_new_refunded_total=v_order_total then 'refunded' else 'partially_refunded' end,
    'pointsReversed',v_points_delta);
  update public.command_idempotency set status='completed',response_status=200,
    response_body=v_response,resource_type='refund',resource_id=v_refund_id,completed_at=now()
  where tenant_id=v_tenant_id and outlet_id=v_outlet_id
    and command_type='order_reversal' and idempotency_key=p_idempotency_key;
  return v_response;
end;
$$;

revoke all on function public.reverse_order_command(jsonb,jsonb,uuid)
  from public, anon, authenticated;
grant execute on function public.reverse_order_command(jsonb,jsonb,uuid)
  to service_role;

commit;
