drop policy if exists no_client_access on public.audit_events;
create policy no_client_access on public.audit_events as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.auth_security_config;
create policy no_client_access on public.auth_security_config as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.command_idempotency;
create policy no_client_access on public.command_idempotency as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.cost_ingredients;
create policy no_client_access on public.cost_ingredients as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.cost_price_history;
create policy no_client_access on public.cost_price_history as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.cost_recipes;
create policy no_client_access on public.cost_recipes as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.crm_customers;
create policy no_client_access on public.crm_customers as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.crm_point_transactions;
create policy no_client_access on public.crm_point_transactions as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.crm_reviews;
create policy no_client_access on public.crm_reviews as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.crm_rewards;
create policy no_client_access on public.crm_rewards as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.crm_transactions;
create policy no_client_access on public.crm_transactions as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.manager_approvals;
create policy no_client_access on public.manager_approvals as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.staff_login_attempts;
create policy no_client_access on public.staff_login_attempts as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.staff_login_state;
create policy no_client_access on public.staff_login_state as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists no_client_access on public.staff_sessions;
create policy no_client_access on public.staff_sessions as restrictive for all to anon, authenticated using (false) with check (false);
