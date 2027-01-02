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
        attempts = case
          when public.crm_transaction_sync.sync_status = 'synced' then public.crm_transaction_sync.attempts
          else 0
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

revoke all on function public.enqueue_crm_transaction_sync_for_order_id(uuid)
  from public, anon, authenticated;
grant execute on function public.enqueue_crm_transaction_sync_for_order_id(uuid)
  to service_role;
