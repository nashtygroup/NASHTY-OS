begin;

-- Saves the order of all categories in one transaction. Signature matches the other
-- module-data RPCs so the Edge Function can call it the same way.
create or replace function public.backoffice_reorder_categories(
  p_tenant_id uuid, p_outlet_id uuid, p_staff_id uuid, p_action text, p_payload jsonb default '{}'::jsonb,
  p_idempotency_key uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_live_count integer;
  v_matched_count integer;
  v_request_hash text;
  v_existing record;
  v_result jsonb;
begin
  if p_action is distinct from 'backoffice.reorderCategories' then
    raise exception 'unsupported action' using errcode = '22023';
  end if;
  if p_idempotency_key is null then
    raise exception 'idempotency key is required' using errcode = '22023';
  end if;
  if jsonb_typeof(p_payload -> 'categoryIds') is distinct from 'array' then
    raise exception 'categoryIds must be an array' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.staff_profiles
    where tenant_id = p_tenant_id and id = p_staff_id and role in ('owner','manager')
      and status = 'active' and deleted_at is null
  ) then
    raise exception 'manager access is required' using errcode = '42501';
  end if;

  v_request_hash := encode(extensions.digest(convert_to(jsonb_build_object('action',p_action,'payload',p_payload)::text,'UTF8'),'sha256'),'hex');
  insert into public.command_idempotency(tenant_id,outlet_id,command_type,idempotency_key,request_hash)
  values(p_tenant_id,p_outlet_id,'backoffice_data',p_idempotency_key,v_request_hash)
  on conflict(tenant_id,outlet_id,command_type,idempotency_key) do nothing;
  if not found then
    select request_hash,status,response_body into v_existing
    from public.command_idempotency
    where tenant_id=p_tenant_id and outlet_id=p_outlet_id and command_type='backoffice_data'
      and idempotency_key=p_idempotency_key
    for update;
    if v_existing.request_hash <> v_request_hash then
      raise exception 'idempotency key reused with different payload' using errcode='23505';
    end if;
    if v_existing.status = 'completed' then return v_existing.response_body; end if;
    raise exception 'idempotent command is already processing' using errcode='55000';
  end if;

  select array_agg(value::uuid order by position) into v_ids
  from jsonb_array_elements_text(p_payload -> 'categoryIds') with ordinality as item(value, position);

  perform 1 from public.categories
  where tenant_id = p_tenant_id and deleted_at is null
  order by id for update;
  select count(*), count(*) filter (where id = any(v_ids)) into v_live_count, v_matched_count
  from public.categories where tenant_id = p_tenant_id and deleted_at is null;

  -- The list must be exactly the current categories, otherwise the screen was stale.
  if v_ids is null or cardinality(v_ids) <> v_live_count or v_matched_count <> v_live_count then
    raise exception 'category list is out of date, reload and try again' using errcode = '22023';
  end if;

  update public.categories c
  set display_order = item.position, updated_at = now()
  from unnest(v_ids) with ordinality as item(id, position)
  where c.tenant_id = p_tenant_id and c.id = item.id and c.display_order is distinct from item.position;

  v_result := jsonb_build_object('success', true, 'updated', v_live_count);
  insert into public.audit_events(tenant_id,outlet_id,actor_staff_id,event_type,entity_type,entity_id,request_id,details)
  values(p_tenant_id,p_outlet_id,p_staff_id,p_action,'backoffice',null,p_idempotency_key,
    jsonb_build_object('action',p_action,'categoryIds',p_payload -> 'categoryIds'));
  update public.command_idempotency
  set status='completed',response_status=200,response_body=v_result,completed_at=now()
  where tenant_id=p_tenant_id and outlet_id=p_outlet_id and command_type='backoffice_data'
    and idempotency_key=p_idempotency_key;
  return v_result;
end;
$$;

revoke all on function public.backoffice_reorder_categories(uuid,uuid,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.backoffice_reorder_categories(uuid,uuid,uuid,text,jsonb,uuid) to service_role;

commit;
