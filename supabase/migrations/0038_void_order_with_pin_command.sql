begin;

create or replace function public.void_order_with_pin_command(
  p_terminal_auth_user_id uuid,
  p_action jsonb,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_terminal public.terminal_devices%rowtype;
  v_order_id uuid := (p_action ->> 'orderId')::uuid;
  v_action_type text := p_action ->> 'type';
  v_reason text := btrim(p_action ->> 'reason');
  v_pin text := p_action ->> 'voidPin';
  v_configured_pin text;
  v_refund_id uuid := gen_random_uuid();
  v_order_total bigint;
  v_order_staff_id uuid;
  v_previous_refunded bigint;
  v_new_refunded_total bigint;
  v_refund_amount bigint;
  v_allocation_total bigint := 0;
  v_request_hash text;
  v_existing_hash text;
  v_existing_status text;
  v_existing_response jsonb;
  v_response jsonb;
  v_payment_id uuid;
  v_payment_capacity bigint;
  v_order_item_id uuid;
  v_product_id uuid;
  v_sold_quantity numeric(14,3);
  v_returned_quantity numeric(14,3);
  v_quantity numeric(14,3);
  v_refund_item_id uuid;
  v_original_points bigint;
  v_reversed_points bigint;
  v_target_reversed_points bigint;
  v_points_delta bigint;
begin
  if p_terminal_auth_user_id is null
     or p_action is null or jsonb_typeof(p_action) <> 'object'
     or p_idempotency_key is null
     or v_action_type <> 'void'
     or v_pin !~ '^[0-9]{4,8}$'
     or length(v_reason) not between 3 and 500
     or v_order_id is null then
    raise exception 'void PIN command input is invalid' using errcode='22023';
  end if;

  select * into v_terminal from public.terminal_devices
  where auth_user_id=p_terminal_auth_user_id and status='active' and revoked_at is null;
  if not found then raise exception 'active terminal is required' using errcode='28000'; end if;

  select nullif(value #>> '{}','') into v_configured_pin
  from public.settings
  where tenant_id=v_terminal.tenant_id
    and key='voidPin'
    and deleted_at is null
    and (outlet_id=v_terminal.outlet_id or outlet_id is null)
  order by (outlet_id is null), updated_at desc
  limit 1;
  if coalesce(v_configured_pin,'') = '' or v_configured_pin <> v_pin then
    raise exception 'void PIN is invalid' using errcode='42501';
  end if;

  select total, staff_id into v_order_total, v_order_staff_id
  from public.orders
  where tenant_id=v_terminal.tenant_id and outlet_id=v_terminal.outlet_id and id=v_order_id
    and deleted_at is null;
  if not found then raise exception 'reversible order was not found' using errcode='P0002'; end if;

  v_request_hash := encode(extensions.digest(convert_to(jsonb_build_object(
    'tenantId',v_terminal.tenant_id,'outletId',v_terminal.outlet_id,'staffId',v_order_staff_id,
    'action',p_action - 'voidPin'
  )::text,'UTF8'),'sha256'),'hex');
  insert into public.command_idempotency(tenant_id,outlet_id,command_type,idempotency_key,request_hash)
  values(v_terminal.tenant_id,v_terminal.outlet_id,'order_void_pin',p_idempotency_key,v_request_hash)
  on conflict (tenant_id,outlet_id,command_type,idempotency_key) do nothing;
  if not found then
    select request_hash,status,response_body
    into v_existing_hash,v_existing_status,v_existing_response
    from public.command_idempotency
    where tenant_id=v_terminal.tenant_id and outlet_id=v_terminal.outlet_id
      and command_type='order_void_pin' and idempotency_key=p_idempotency_key
    for update;
    if v_existing_hash<>v_request_hash then
      raise exception 'idempotency key was already used with a different payload' using errcode='23505';
    end if;
    if v_existing_status='completed' then return v_existing_response; end if;
    raise exception 'idempotent command is already processing' using errcode='55000';
  end if;

  select total, staff_id into v_order_total, v_order_staff_id
  from public.orders
  where tenant_id=v_terminal.tenant_id and outlet_id=v_terminal.outlet_id and id=v_order_id
    and deleted_at is null and order_status not in ('voided','cancelled')
  for update;
  if not found then raise exception 'reversible order was not found' using errcode='P0002'; end if;

  select coalesce(sum(amount),0) into v_previous_refunded
  from public.refunds where tenant_id=v_terminal.tenant_id and order_id=v_order_id;
  if v_previous_refunded>=v_order_total then
    raise exception 'order is already fully reversed' using errcode='22023';
  end if;
  v_refund_amount := v_order_total-v_previous_refunded;
  if v_refund_amount<=0 then
    raise exception 'refund amount exceeds refundable order balance' using errcode='22023';
  end if;

  insert into public.refunds(
    id,tenant_id,outlet_id,order_id,idempotency_key,amount,reason,
    requested_by_staff_id,approved_by_staff_id,kind,approval_id
  ) values(
    v_refund_id,v_terminal.tenant_id,v_terminal.outlet_id,v_order_id,p_idempotency_key,v_refund_amount,v_reason,
    v_order_staff_id,v_order_staff_id,'void',null
  );

  for v_payment_id,v_payment_capacity in
    select p.id,(p.amount-p.change_amount)-coalesce((
      select sum(rp.amount) from public.refund_payments rp
      where rp.tenant_id=p.tenant_id and rp.payment_id=p.id
    ),0) from public.payments p
    where p.tenant_id=v_terminal.tenant_id and p.order_id=v_order_id
  loop
    if v_payment_capacity>0 then
      insert into public.refund_payments(tenant_id,refund_id,payment_id,amount)
      values(v_terminal.tenant_id,v_refund_id,v_payment_id,v_payment_capacity);
      v_allocation_total:=v_allocation_total+v_payment_capacity;
    end if;
  end loop;
  if v_allocation_total<>v_refund_amount then
    raise exception 'refund payment allocation must equal refund amount' using errcode='22023';
  end if;

  for v_order_item_id,v_product_id,v_sold_quantity in
    select oi.id,oi.product_id,oi.quantity from public.order_items oi
    join public.products p on p.tenant_id=oi.tenant_id and p.id=oi.product_id
    where oi.tenant_id=v_terminal.tenant_id and oi.order_id=v_order_id and p.stock_tracking
  loop
    select coalesce(sum(quantity),0) into v_returned_quantity from public.refund_items
    where tenant_id=v_terminal.tenant_id and order_item_id=v_order_item_id;
    v_quantity:=v_sold_quantity-v_returned_quantity;
    if v_quantity>0 then
      v_refund_item_id:=gen_random_uuid();
      insert into public.refund_items(id,tenant_id,refund_id,order_item_id,product_id,quantity,restock)
      values(v_refund_item_id,v_terminal.tenant_id,v_refund_id,v_order_item_id,v_product_id,v_quantity,true);
      update public.products set stock_quantity=stock_quantity+v_quantity,updated_at=now()
      where tenant_id=v_terminal.tenant_id and id=v_product_id;
      insert into public.stock_movements(tenant_id,outlet_id,product_id,order_item_id,
        source_type,source_id,movement_type,quantity_delta,actor_staff_id)
      values(v_terminal.tenant_id,v_terminal.outlet_id,v_product_id,v_order_item_id,
        'refund',v_refund_item_id,'sale_reversal',v_quantity,v_order_staff_id);
    end if;
  end loop;

  v_new_refunded_total:=v_previous_refunded+v_refund_amount;
  select coalesce(sum(points_delta),0) into v_original_points from public.point_transactions
  where tenant_id=v_terminal.tenant_id and order_id=v_order_id and transaction_type='earn';
  select coalesce(-sum(points_delta),0) into v_reversed_points from public.point_transactions
  where tenant_id=v_terminal.tenant_id and order_id=v_order_id and transaction_type='earn_reversal';
  v_target_reversed_points:=case when v_new_refunded_total=v_order_total then v_original_points
    else floor(v_original_points::numeric*v_new_refunded_total/v_order_total)::bigint end;
  v_points_delta:=v_target_reversed_points-v_reversed_points;
  if v_points_delta>0 then
    insert into public.point_transactions(tenant_id,outlet_id,member_id,order_id,
      source_type,source_id,transaction_type,points_delta,reason,actor_staff_id)
    select v_terminal.tenant_id,v_terminal.outlet_id,o.member_id,v_order_id,'refund',v_refund_id,
      'earn_reversal',-v_points_delta,v_reason,v_order_staff_id from public.orders o
    where o.id=v_order_id and o.member_id is not null;
  end if;

  update public.orders set
    payment_status = case when v_new_refunded_total = v_order_total then 'refunded' else 'partially_refunded' end,
    order_status = 'voided',
    voided_at = now(),
    updated_at=now()
  where tenant_id=v_terminal.tenant_id and outlet_id=v_terminal.outlet_id and id=v_order_id;
  insert into public.audit_events(tenant_id,outlet_id,actor_staff_id,event_type,
    entity_type,entity_id,request_id,details)
  values(v_terminal.tenant_id,v_terminal.outlet_id,v_order_staff_id,'order.voided','refund',
    v_refund_id,p_idempotency_key,jsonb_build_object('orderId',v_order_id,'amount',v_refund_amount,'method','voidPin'));
  v_response:=jsonb_build_object('refundId',v_refund_id,'orderId',v_order_id,
    'type','void','amount',v_refund_amount,'paymentStatus',
    case when v_new_refunded_total=v_order_total then 'refunded' else 'partially_refunded' end,
    'pointsReversed',v_points_delta);
  update public.command_idempotency set status='completed',response_status=200,
    response_body=v_response,resource_type='refund',resource_id=v_refund_id,completed_at=now()
  where tenant_id=v_terminal.tenant_id and outlet_id=v_terminal.outlet_id
    and command_type='order_void_pin' and idempotency_key=p_idempotency_key;
  return v_response;
end;
$$;

revoke all on function public.void_order_with_pin_command(uuid,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.void_order_with_pin_command(uuid,jsonb,uuid) to service_role;

commit;
