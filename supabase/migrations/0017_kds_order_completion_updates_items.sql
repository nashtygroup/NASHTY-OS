begin;

create or replace function public.transition_kds_command(
  p_context jsonb,
  p_transition jsonb,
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
  v_order_id uuid := (p_transition ->> 'orderId')::uuid;
  v_item_id uuid := nullif(p_transition ->> 'itemId', '')::uuid;
  v_target_status text := p_transition ->> 'targetStatus';
  v_current_status text;
  v_expected_status text;
  v_entity_type text;
  v_entity_id uuid;
  v_request_hash text;
  v_existing_hash text;
  v_existing_status text;
  v_existing_response jsonb;
  v_response jsonb;
begin
  if p_context is null or jsonb_typeof(p_context) <> 'object' then
    raise exception 'context must be an object' using errcode = '22023';
  end if;
  if p_transition is null or jsonb_typeof(p_transition) <> 'object' then
    raise exception 'transition must be an object' using errcode = '22023';
  end if;
  if p_idempotency_key is null then
    raise exception 'idempotency key is required' using errcode = '22023';
  end if;
  if v_target_status not in ('preparing', 'ready', 'completed') then
    raise exception 'invalid KDS target status' using errcode = '22023';
  end if;

  select s.staff_id
  into v_staff_id
  from public.staff_sessions s
  join public.terminal_devices t
    on t.tenant_id = s.tenant_id
   and t.outlet_id = s.outlet_id
   and t.id = s.terminal_id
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
    and sp.role in ('owner', 'manager', 'cashier', 'kitchen')
    and (sp.outlet_id is null or sp.outlet_id = v_outlet_id);

  if v_staff_id is null then
    raise exception 'active staff session is required' using errcode = '28000';
  end if;

  v_request_hash := encode(extensions.digest(
    convert_to(jsonb_build_object(
      'tenantId', v_tenant_id,
      'outletId', v_outlet_id,
      'staffId', v_staff_id,
      'transition', p_transition
    )::text, 'UTF8'),
    'sha256'
  ), 'hex');

  insert into public.command_idempotency (
    tenant_id, outlet_id, command_type, idempotency_key, request_hash
  ) values (
    v_tenant_id, v_outlet_id, 'kds_transition', p_idempotency_key, v_request_hash
  )
  on conflict (tenant_id, outlet_id, command_type, idempotency_key) do nothing;

  if not found then
    select c.request_hash, c.status, c.response_body
    into v_existing_hash, v_existing_status, v_existing_response
    from public.command_idempotency c
    where c.tenant_id = v_tenant_id
      and c.outlet_id = v_outlet_id
      and c.command_type = 'kds_transition'
      and c.idempotency_key = p_idempotency_key
    for update;

    if v_existing_hash <> v_request_hash then
      raise exception 'idempotency key was already used with a different payload'
        using errcode = '23505';
    end if;
    if v_existing_status = 'completed' then
      return v_existing_response;
    end if;
    raise exception 'idempotent command is already processing' using errcode = '55000';
  end if;

  if v_item_id is null then
    select o.order_status
    into v_current_status
    from public.orders o
    where o.tenant_id = v_tenant_id
      and o.outlet_id = v_outlet_id
      and o.id = v_order_id
      and o.deleted_at is null
    for update;

    if not found then
      raise exception 'order was not found' using errcode = 'P0002';
    end if;
    v_entity_type := 'order';
    v_entity_id := v_order_id;
  else
    select oi.kitchen_status
    into v_current_status
    from public.order_items oi
    join public.orders o
      on o.tenant_id = oi.tenant_id and o.id = oi.order_id
    where oi.tenant_id = v_tenant_id
      and oi.order_id = v_order_id
      and oi.id = v_item_id
      and o.outlet_id = v_outlet_id
      and o.deleted_at is null
    for update of oi;

    if not found then
      raise exception 'order item was not found' using errcode = 'P0002';
    end if;
    v_entity_type := 'order_item';
    v_entity_id := v_item_id;
  end if;

  v_expected_status := case v_current_status
    when 'confirmed' then 'preparing'
    when 'preparing' then 'ready'
    when 'ready' then 'completed'
    else null
  end;

  if v_target_status is distinct from v_expected_status then
    raise exception 'invalid KDS transition from % to %', v_current_status, v_target_status
      using errcode = '22023';
  end if;

  if v_item_id is null then
    update public.orders
    set order_status = v_target_status,
        completed_at = case when v_target_status = 'completed' then now() else completed_at end,
        updated_at = now()
    where tenant_id = v_tenant_id and outlet_id = v_outlet_id and id = v_order_id;

    update public.order_items
    set kitchen_status = v_target_status,
        updated_at = now()
    where tenant_id = v_tenant_id
      and order_id = v_order_id
      and kitchen_status <> 'completed';
  else
    update public.order_items
    set kitchen_status = v_target_status, updated_at = now()
    where tenant_id = v_tenant_id and order_id = v_order_id and id = v_item_id;
  end if;

  insert into public.audit_events (
    tenant_id, outlet_id, actor_staff_id, event_type, entity_type,
    entity_id, request_id, details
  ) values (
    v_tenant_id, v_outlet_id, v_staff_id, 'kds.transitioned', v_entity_type,
    v_entity_id, p_idempotency_key, jsonb_build_object(
      'orderId', v_order_id,
      'fromStatus', v_current_status,
      'toStatus', v_target_status
    )
  );

  v_response := jsonb_build_object(
    'orderId', v_order_id,
    'itemId', v_item_id,
    'entityType', v_entity_type,
    'previousStatus', v_current_status,
    'status', v_target_status
  );

  update public.command_idempotency
  set status = 'completed',
      response_status = 200,
      response_body = v_response,
      resource_type = v_entity_type,
      resource_id = v_entity_id,
      completed_at = now()
  where tenant_id = v_tenant_id
    and outlet_id = v_outlet_id
    and command_type = 'kds_transition'
    and idempotency_key = p_idempotency_key;

  return v_response;
end;
$$;

revoke all on function public.transition_kds_command(jsonb, jsonb, uuid)
  from public, anon, authenticated;
grant execute on function public.transition_kds_command(jsonb, jsonb, uuid)
  to service_role;

commit;
