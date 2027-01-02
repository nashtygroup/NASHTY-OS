begin;

create or replace function public.settle_open_bill_command(
  p_context jsonb,
  p_input jsonb,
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
  v_order_id uuid := (p_input ->> 'orderId')::uuid;
  v_method text := p_input ->> 'method';
  v_amount bigint := (p_input ->> 'amount')::bigint;
  v_change_amount bigint := coalesce((p_input ->> 'changeAmount')::bigint, 0);
  v_order record;
  v_payment_id uuid := gen_random_uuid();
  v_request_hash text;
  v_existing_hash text;
  v_existing_status text;
  v_existing_response jsonb;
  v_response jsonb;
begin
  if p_context is null or jsonb_typeof(p_context) <> 'object'
     or p_input is null or jsonb_typeof(p_input) <> 'object'
     or p_idempotency_key is null then
    raise exception 'settle open bill input is invalid' using errcode = '22023';
  end if;

  v_method := case v_method when 'cash' then 'tunai' when 'shopeefood' then 'shopee' else v_method end;
  if v_method not in ('tunai','qris','transfer','bca','debit','gofood','grabfood','shopee') then
    raise exception 'payment method is invalid' using errcode = '22023';
  end if;
  if v_amount <= 0 or v_change_amount < 0 or v_change_amount > v_amount then
    raise exception 'payment amount or change is invalid' using errcode = '22023';
  end if;

  select s.staff_id
  into v_staff_id
  from public.staff_sessions s
  join public.terminal_devices t
    on t.tenant_id = s.tenant_id and t.outlet_id = s.outlet_id and t.id = s.terminal_id
  join public.staff_profiles sp
    on sp.tenant_id = s.tenant_id and sp.id = s.staff_id
  where s.id = v_staff_session_id
    and s.tenant_id = v_tenant_id
    and s.outlet_id = v_outlet_id
    and s.terminal_id = v_terminal_id
    and s.revoked_at is null
    and s.expires_at > now()
    and t.status = 'active'
    and t.revoked_at is null
    and sp.status = 'active'
    and sp.deleted_at is null
    and (sp.outlet_id is null or sp.outlet_id = v_outlet_id);
  if v_staff_id is null then
    raise exception 'active staff session is required' using errcode = '28000';
  end if;

  v_request_hash := encode(extensions.digest(convert_to(jsonb_build_object(
    'tenantId', v_tenant_id, 'outletId', v_outlet_id, 'staffId', v_staff_id, 'input', p_input
  )::text, 'UTF8'), 'sha256'), 'hex');

  insert into public.command_idempotency(tenant_id,outlet_id,command_type,idempotency_key,request_hash)
  values(v_tenant_id,v_outlet_id,'settle_open_bill',p_idempotency_key,v_request_hash)
  on conflict (tenant_id,outlet_id,command_type,idempotency_key) do nothing;
  if not found then
    select request_hash,status,response_body
    into v_existing_hash,v_existing_status,v_existing_response
    from public.command_idempotency
    where tenant_id=v_tenant_id and outlet_id=v_outlet_id
      and command_type='settle_open_bill' and idempotency_key=p_idempotency_key
    for update;
    if v_existing_hash <> v_request_hash then
      raise exception 'idempotency key was already used with a different payload' using errcode='23505';
    end if;
    if v_existing_status = 'completed' then return v_existing_response; end if;
    raise exception 'idempotent command is already processing' using errcode='55000';
  end if;

  select *
  into v_order
  from public.orders
  where tenant_id=v_tenant_id and outlet_id=v_outlet_id and id=v_order_id
  for update;
  if not found then raise exception 'order was not found' using errcode='P0002'; end if;
  if v_order.payment_status <> 'pending' then
    raise exception 'open bill is already settled' using errcode='22023';
  end if;
  if v_order.order_status in ('voided','cancelled') then
    raise exception 'voided order cannot be settled' using errcode='22023';
  end if;
  if v_amount - v_change_amount <> v_order.total then
    raise exception 'payment total must equal order total' using errcode='22023';
  end if;

  insert into public.payments(id,tenant_id,order_id,method,amount,change_amount,platform_reference)
  values(v_payment_id,v_tenant_id,v_order_id,v_method,v_amount,v_change_amount,
    nullif(left(p_input ->> 'platformReference', 200), ''));

  update public.orders
  set payment_status='paid', updated_at=now()
  where tenant_id=v_tenant_id and id=v_order_id;

  v_response := jsonb_build_object(
    'orderId', v_order_id,
    'paymentId', v_payment_id,
    'paymentStatus', 'paid',
    'method', v_method,
    'amount', v_amount,
    'changeAmount', v_change_amount
  );

  insert into public.audit_events(tenant_id,outlet_id,actor_staff_id,event_type,
    entity_type,entity_id,request_id,details)
  values(v_tenant_id,v_outlet_id,v_staff_id,'order.settled','order',v_order_id,
    p_idempotency_key,v_response);

  update public.command_idempotency
  set status='completed',response_status=200,response_body=v_response,
      resource_type='order',resource_id=v_order_id,completed_at=now()
  where tenant_id=v_tenant_id and outlet_id=v_outlet_id
    and command_type='settle_open_bill' and idempotency_key=p_idempotency_key;

  return v_response;
end;
$$;

revoke all on function public.settle_open_bill_command(jsonb,jsonb,uuid)
  from public, anon, authenticated;
grant execute on function public.settle_open_bill_command(jsonb,jsonb,uuid) to service_role;

commit;
