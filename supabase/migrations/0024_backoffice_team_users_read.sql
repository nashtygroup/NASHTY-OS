begin;

create or replace function public.backoffice_team_users(
  p_tenant_id uuid,
  p_outlet_id uuid,
  p_staff_id uuid,
  p_action text,
  p_payload jsonb default '{}'::jsonb,
  p_idempotency_key uuid default null
) returns jsonb language sql stable security definer set search_path = '' as $$
  with filtered as (
    select
      s.id,
      s.tenant_id,
      s.outlet_id,
      s.name,
      s.role,
      s.status,
      s.created_at,
      s.updated_at,
      s.phone,
      s.email,
      o.name as outlet_name
    from public.staff_profiles s
    left join public.outlets o
      on o.tenant_id = s.tenant_id and o.id = s.outlet_id
    where p_action = 'backoffice.listUsers'
      and s.tenant_id = p_tenant_id
      and s.deleted_at is null
      and (nullif(p_payload->>'role', '') is null or s.role = p_payload->>'role')
    order by s.name
  )
  select jsonb_build_object(
    'success', true,
    'users', coalesce(jsonb_agg(to_jsonb(filtered) order by filtered.name), '[]'::jsonb)
  )
  from filtered;
$$;

revoke all on function public.backoffice_team_users(uuid,uuid,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.backoffice_team_users(uuid,uuid,uuid,text,jsonb,uuid) to service_role;

commit;
