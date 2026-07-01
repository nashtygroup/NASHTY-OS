begin;

create or replace function public.backoffice_activity_logs(
  p_tenant_id uuid,
  p_outlet_id uuid,
  p_staff_id uuid,
  p_action text,
  p_payload jsonb default '{}'::jsonb,
  p_idempotency_key uuid default null
) returns jsonb language sql stable security definer set search_path = '' as $$
  with limited as (
    select e.id, e.occurred_at, e.event_type, e.entity_type, e.details, s.name as staff_name
    from public.audit_events e
    left join public.staff_profiles s on s.tenant_id = e.tenant_id and s.id = e.actor_staff_id
    where p_action = 'backoffice.listActivityLogs'
      and e.tenant_id = p_tenant_id
      and (e.outlet_id is null or e.outlet_id = p_outlet_id)
    order by e.occurred_at desc
    limit least(greatest(coalesce((p_payload->>'limit')::integer, 100), 1), 200)
  )
  select jsonb_build_object(
    'success', true,
    'logs', coalesce(jsonb_agg(jsonb_build_object(
      'id', limited.id,
      'created_at', limited.occurred_at,
      'user_name', coalesce(limited.staff_name, 'Admin'),
      'action', split_part(limited.event_type, '.', array_length(string_to_array(limited.event_type, '.'), 1)),
      'entity_type', limited.entity_type,
      'description', coalesce(limited.details->>'action', limited.event_type)
    ) order by limited.occurred_at desc), '[]'::jsonb),
    'pagination', jsonb_build_object('total', (select count(*) from public.audit_events e where e.tenant_id = p_tenant_id and (e.outlet_id is null or e.outlet_id = p_outlet_id)))
  )
  from limited;
$$;

revoke all on function public.backoffice_activity_logs(uuid,uuid,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.backoffice_activity_logs(uuid,uuid,uuid,text,jsonb,uuid) to service_role;

commit;
