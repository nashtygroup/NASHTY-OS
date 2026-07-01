begin;

-- Browser roles receive only non-secret identity columns. PIN and device hashes
-- remain inaccessible even when a client changes its PostgREST select list.
grant select (id,tenant_id,outlet_id,name,role,status,created_at,updated_at)
  on public.staff_profiles to authenticated;
grant select (id,tenant_id,outlet_id,auth_user_id,name,status,last_seen_at,created_at,updated_at)
  on public.terminal_devices to authenticated;

create policy terminal_read_available_staff on public.staff_profiles
for select to authenticated using (
  tenant_id=(select (private.current_terminal_context()).tenant_id)
  and (outlet_id is null or outlet_id=(select (private.current_terminal_context()).outlet_id))
  and status='active' and deleted_at is null
);

create policy terminal_read_own_device on public.terminal_devices
for select to authenticated using (
  auth_user_id=auth.uid() and status='active' and revoked_at is null
);

-- Supabase Cloud creates this publication. The guard keeps clean PostgreSQL
-- migration tests portable while enabling committed order signals in Cloud.
do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime')
     and not exists(
       select 1 from pg_publication_tables
       where pubname='supabase_realtime' and schemaname='public' and tablename='orders'
     ) then
    alter publication supabase_realtime add table public.orders;
  end if;
end $$;

commit;
