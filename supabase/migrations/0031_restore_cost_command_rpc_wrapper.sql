create or replace function public.cost_command(
  p_tenant_id uuid,
  p_outlet_id uuid,
  p_staff_id uuid,
  p_action text,
  p_payload jsonb default '{}'::jsonb,
  p_idempotency_key uuid default null
) returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.crm_cost_command(p_tenant_id, p_outlet_id, p_staff_id, p_action, p_payload, p_idempotency_key);
$$;

revoke all on function public.cost_command(uuid,uuid,uuid,text,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.cost_command(uuid,uuid,uuid,text,jsonb,uuid) to service_role;
