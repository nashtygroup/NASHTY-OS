create or replace function public.claim_next_crm_transaction_sync(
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

revoke all on function public.claim_next_crm_transaction_sync(integer)
  from public, anon, authenticated;
grant execute on function public.claim_next_crm_transaction_sync(integer)
  to service_role;
