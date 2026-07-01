drop policy if exists terminal_read_own_device on public.terminal_devices;

create policy terminal_read_own_device on public.terminal_devices
for select to authenticated using (
  auth_user_id = (select auth.uid())
  and status = 'active'
  and revoked_at is null
);
