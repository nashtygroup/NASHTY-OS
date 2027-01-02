alter table public.crm_transaction_sync
  alter column firebase_customer_id drop not null;

alter table public.crm_transaction_sync
  add column if not exists next_attempt_at timestamptz,
  add column if not exists last_attempt_at timestamptz;

create or replace function public.enqueue_crm_transaction_sync_for_order_id(p_order_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
begin
  select *
  into v_order
  from public.orders
  where id = p_order_id;

  if not found then
    return false;
  end if;

  if v_order.payment_status <> 'paid'
    or v_order.member_id is null
    or v_order.deleted_at is not null
    or v_order.voided_at is not null
    or v_order.order_status in ('voided', 'cancelled')
  then
    return false;
  end if;

  insert into public.crm_transaction_sync (
    tenant_id,
    order_id,
    firebase_transaction_id,
    crm_receipt_number,
    sync_status,
    attempts,
    last_error,
    is_test,
    next_attempt_at,
    updated_at
  ) values (
    v_order.tenant_id,
    v_order.id,
    'pos_' || v_order.id::text,
    v_order.order_number,
    'pending',
    0,
    null,
    false,
    now(),
    now()
  )
  on conflict (tenant_id, order_id) do update
    set firebase_transaction_id = coalesce(public.crm_transaction_sync.firebase_transaction_id, excluded.firebase_transaction_id),
        crm_receipt_number = excluded.crm_receipt_number,
        sync_status = case
          when public.crm_transaction_sync.sync_status = 'synced' then public.crm_transaction_sync.sync_status
          else 'pending'
        end,
        last_error = case
          when public.crm_transaction_sync.sync_status = 'synced' then public.crm_transaction_sync.last_error
          else null
        end,
        next_attempt_at = case
          when public.crm_transaction_sync.sync_status = 'synced' then public.crm_transaction_sync.next_attempt_at
          else now()
        end,
        updated_at = now()
  where public.crm_transaction_sync.sync_status <> 'synced';

  return true;
end;
$$;

create or replace function public.enqueue_crm_transaction_sync_for_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.enqueue_crm_transaction_sync_for_order_id(new.id);
  return new;
end;
$$;

drop trigger if exists orders_enqueue_crm_transaction_sync on public.orders;
create trigger orders_enqueue_crm_transaction_sync
  after insert or update of payment_status, order_status, deleted_at, voided_at, member_id, order_number
  on public.orders
  for each row
  execute function public.enqueue_crm_transaction_sync_for_order();

create or replace function public.claim_crm_transaction_sync(
  p_order_id uuid default null,
  p_max_attempts integer default 3
)
returns public.crm_transaction_sync
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.crm_transaction_sync%rowtype;
begin
  select *
  into v_row
  from public.crm_transaction_sync
  where sync_status in ('pending', 'failed')
    and attempts < p_max_attempts
    and (p_order_id is null or order_id = p_order_id)
    and coalesce(next_attempt_at, now()) <= now()
  order by updated_at asc, created_at asc
  for update skip locked
  limit 1;

  if not found then
    return null;
  end if;

  update public.crm_transaction_sync
  set sync_status = 'processing',
      attempts = attempts + 1,
      last_error = null,
      last_attempt_at = now(),
      updated_at = now()
  where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.enqueue_crm_transaction_sync_for_order_id(uuid)
  from public, anon, authenticated;
revoke all on function public.enqueue_crm_transaction_sync_for_order()
  from public, anon, authenticated;
revoke all on function public.claim_crm_transaction_sync(uuid, integer)
  from public, anon, authenticated;

grant execute on function public.enqueue_crm_transaction_sync_for_order_id(uuid)
  to service_role;
grant execute on function public.claim_crm_transaction_sync(uuid, integer)
  to service_role;
