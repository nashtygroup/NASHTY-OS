begin;

insert into public.tenants(id, name, slug)
values ('10000000-0000-0000-0000-000000000137', 'KDS Autocomplete Test', 'kds-autocomplete-test');

insert into public.outlets(id, tenant_id, name, slug)
values (
  '20000000-0000-0000-0000-000000000137',
  '10000000-0000-0000-0000-000000000137',
  'KDS Autocomplete Outlet', 'kds-autocomplete-outlet'
);

insert into public.staff_profiles(id, tenant_id, outlet_id, name, role, pin_hash)
values (
  '30000000-0000-0000-0000-000000000137',
  '10000000-0000-0000-0000-000000000137',
  '20000000-0000-0000-0000-000000000137',
  'KDS Test Staff', 'cashier', 'test-only-hash'
);

insert into public.settings(tenant_id, outlet_id, key, value)
values (
  '10000000-0000-0000-0000-000000000137',
  '20000000-0000-0000-0000-000000000137',
  'kdsEnabled',
  'false'::jsonb
);

insert into public.orders(
  id, tenant_id, outlet_id, staff_id, idempotency_key, order_number,
  order_type, subtotal, total
) values (
  '60000000-0000-0000-0000-000000000137',
  '10000000-0000-0000-0000-000000000137',
  '20000000-0000-0000-0000-000000000137',
  '30000000-0000-0000-0000-000000000137',
  '70000000-0000-0000-0000-000000000137',
  'KDS-AUTO-1', 'takeaway', 1000, 1000
);

insert into public.order_items(
  id, tenant_id, order_id, product_name, quantity, unit_price, subtotal
) values (
  '61000000-0000-0000-0000-000000000137',
  '10000000-0000-0000-0000-000000000137',
  '60000000-0000-0000-0000-000000000137',
  'KDS Auto Item', 1, 1000, 1000
);

do $$
begin
  if not exists (
    select 1
    from public.orders
    where id = '60000000-0000-0000-0000-000000000137'
      and order_status = 'completed'
      and completed_at is not null
      and kds_auto_completed
  ) then
    raise exception 'KDS-off order was not marked as auto completed with timestamp';
  end if;

  if not exists (
    select 1
    from public.order_items
    where id = '61000000-0000-0000-0000-000000000137'
      and kitchen_status = 'completed'
      and kds_auto_completed
  ) then
    raise exception 'KDS-off item was not marked as auto completed';
  end if;
end;
$$;

rollback;
