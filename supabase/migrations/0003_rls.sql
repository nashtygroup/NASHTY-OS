begin;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create type private.terminal_context as (
  tenant_id uuid,
  outlet_id uuid,
  terminal_id uuid
);

-- Source: https://supabase.com/docs/guides/database/postgres/row-level-security
-- Security-definer lookup avoids recursive RLS on terminal_devices. Every
-- policy wraps it in SELECT so PostgreSQL can cache it once per statement.
create or replace function private.current_terminal_context()
returns private.terminal_context
language sql
stable
security definer
set search_path = ''
as $$
  select row(td.tenant_id, td.outlet_id, td.id)::private.terminal_context
  from public.terminal_devices td
  where auth.uid() is not null
    and td.auth_user_id = auth.uid()
    and td.status = 'active'
    and td.revoked_at is null
  limit 1
$$;

revoke all on function private.current_terminal_context() from public;
grant execute on function private.current_terminal_context() to authenticated;

create index terminal_devices_auth_active_idx
  on public.terminal_devices (auth_user_id)
  where status = 'active' and revoked_at is null;

-- Start from no browser privileges, then add read-only access explicitly.
revoke all on all tables in schema public from anon, authenticated;

grant select on public.tenants to authenticated;
grant select on public.outlets to authenticated;
grant select on public.categories to authenticated;
grant select on public.products to authenticated;
grant select on public.modifier_groups to authenticated;
grant select on public.modifier_options to authenticated;
grant select on public.product_modifiers to authenticated;
grant select on public.shifts to authenticated;
grant select on public.orders to authenticated;
grant select on public.order_items to authenticated;
grant select on public.order_item_modifiers to authenticated;
grant select on public.payments to authenticated;
grant select on public.settings to authenticated;

create policy terminal_read_own_tenant
  on public.tenants for select to authenticated
  using (
    id = (select (private.current_terminal_context()).tenant_id)
  );

create policy terminal_read_own_outlet
  on public.outlets for select to authenticated
  using (
    tenant_id = (select (private.current_terminal_context()).tenant_id)
    and id = (select (private.current_terminal_context()).outlet_id)
    and deleted_at is null
  );

create policy terminal_read_categories
  on public.categories for select to authenticated
  using (
    tenant_id = (select (private.current_terminal_context()).tenant_id)
    and deleted_at is null
  );

create policy terminal_read_products
  on public.products for select to authenticated
  using (
    tenant_id = (select (private.current_terminal_context()).tenant_id)
    and deleted_at is null
  );

create policy terminal_read_modifier_groups
  on public.modifier_groups for select to authenticated
  using (
    tenant_id = (select (private.current_terminal_context()).tenant_id)
    and deleted_at is null
  );

create policy terminal_read_modifier_options
  on public.modifier_options for select to authenticated
  using (
    tenant_id = (select (private.current_terminal_context()).tenant_id)
    and deleted_at is null
  );

create policy terminal_read_product_modifiers
  on public.product_modifiers for select to authenticated
  using (
    tenant_id = (select (private.current_terminal_context()).tenant_id)
  );

create policy terminal_read_shifts
  on public.shifts for select to authenticated
  using (
    tenant_id = (select (private.current_terminal_context()).tenant_id)
    and outlet_id = (select (private.current_terminal_context()).outlet_id)
  );

create policy terminal_read_orders
  on public.orders for select to authenticated
  using (
    tenant_id = (select (private.current_terminal_context()).tenant_id)
    and outlet_id = (select (private.current_terminal_context()).outlet_id)
    and deleted_at is null
  );

create policy terminal_read_order_items
  on public.order_items for select to authenticated
  using (
    tenant_id = (select (private.current_terminal_context()).tenant_id)
    and exists (
      select 1
      from public.orders parent_order
      where parent_order.id = order_items.order_id
        and parent_order.tenant_id = (select (private.current_terminal_context()).tenant_id)
        and parent_order.outlet_id = (select (private.current_terminal_context()).outlet_id)
        and parent_order.deleted_at is null
    )
  );

create policy terminal_read_order_item_modifiers
  on public.order_item_modifiers for select to authenticated
  using (
    tenant_id = (select (private.current_terminal_context()).tenant_id)
    and exists (
      select 1
      from public.order_items parent_item
      join public.orders parent_order
        on parent_order.id = parent_item.order_id
       and parent_order.tenant_id = parent_item.tenant_id
      where parent_item.id = order_item_modifiers.order_item_id
        and parent_item.tenant_id = (select (private.current_terminal_context()).tenant_id)
        and parent_order.outlet_id = (select (private.current_terminal_context()).outlet_id)
        and parent_order.deleted_at is null
    )
  );

create policy terminal_read_payments
  on public.payments for select to authenticated
  using (
    tenant_id = (select (private.current_terminal_context()).tenant_id)
    and exists (
      select 1
      from public.orders parent_order
      where parent_order.id = payments.order_id
        and parent_order.tenant_id = (select (private.current_terminal_context()).tenant_id)
        and parent_order.outlet_id = (select (private.current_terminal_context()).outlet_id)
        and parent_order.deleted_at is null
    )
  );

create policy terminal_read_settings
  on public.settings for select to authenticated
  using (
    tenant_id = (select (private.current_terminal_context()).tenant_id)
    and (
      outlet_id is null
      or outlet_id = (select (private.current_terminal_context()).outlet_id)
    )
    and deleted_at is null
  );

commit;
