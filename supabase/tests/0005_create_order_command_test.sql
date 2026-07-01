begin;

insert into auth.users(id) values ('00000000-0000-0000-0000-000000000091');
insert into public.tenants(id, name, slug)
values ('10000000-0000-0000-0000-000000000091', 'Order Test', 'order-test');
insert into public.outlets(id, tenant_id, name, slug, timezone)
values (
  '20000000-0000-0000-0000-000000000091',
  '10000000-0000-0000-0000-000000000091',
  'Order Test Outlet', 'order-test-outlet', 'Asia/Jakarta'
);
insert into public.staff_profiles(id, tenant_id, outlet_id, name, role, pin_hash)
values (
  '30000000-0000-0000-0000-000000000091',
  '10000000-0000-0000-0000-000000000091',
  '20000000-0000-0000-0000-000000000091',
  'Order Test Cashier', 'cashier', 'test-only-hash'
);
insert into public.terminal_devices(
  id, tenant_id, outlet_id, auth_user_id, name, device_key_hash
) values (
  '40000000-0000-0000-0000-000000000091',
  '10000000-0000-0000-0000-000000000091',
  '20000000-0000-0000-0000-000000000091',
  '00000000-0000-0000-0000-000000000091',
  'Order Test POS', repeat('a', 64)
);
insert into public.staff_sessions(
  id, tenant_id, outlet_id, terminal_id, staff_id, token_hash, expires_at
) values (
  '41000000-0000-0000-0000-000000000091',
  '10000000-0000-0000-0000-000000000091',
  '20000000-0000-0000-0000-000000000091',
  '40000000-0000-0000-0000-000000000091',
  '30000000-0000-0000-0000-000000000091',
  repeat('c', 64), now() + interval '1 hour'
);
insert into public.categories(id, tenant_id, name, slug)
values (
  '50000000-0000-0000-0000-000000000091',
  '10000000-0000-0000-0000-000000000091',
  'Order Test Category', 'order-test-category'
);
insert into public.products(
  id, tenant_id, category_id, name, slug, unit_price, stock_tracking, stock_quantity
) values (
  '51000000-0000-0000-0000-000000000091',
  '10000000-0000-0000-0000-000000000091',
  '50000000-0000-0000-0000-000000000091',
  'Order Test Product', 'order-test-product', 100000, true, 2
);

set local role service_role;
create temporary table order_command_results(payload jsonb);
insert into order_command_results
select public.create_order_command(
  '{"tenantId":"10000000-0000-0000-0000-000000000091","outletId":"20000000-0000-0000-0000-000000000091","terminalId":"40000000-0000-0000-0000-000000000091","staffSessionId":"41000000-0000-0000-0000-000000000091"}',
  '{"orderType":"takeaway","items":[{"productId":"51000000-0000-0000-0000-000000000091","quantity":1}],"payments":[{"method":"cash","amount":111000}]}',
  '70000000-0000-0000-0000-000000000091'
);
insert into order_command_results
select public.create_order_command(
  '{"tenantId":"10000000-0000-0000-0000-000000000091","outletId":"20000000-0000-0000-0000-000000000091","terminalId":"40000000-0000-0000-0000-000000000091","staffSessionId":"41000000-0000-0000-0000-000000000091"}',
  '{"orderType":"takeaway","items":[{"productId":"51000000-0000-0000-0000-000000000091","quantity":1}],"payments":[{"method":"cash","amount":111000}]}',
  '70000000-0000-0000-0000-000000000091'
);
reset role;

do $$
declare
  v_first jsonb;
  v_second jsonb;
begin
  select payload into v_first from order_command_results limit 1;
  select payload into v_second from order_command_results offset 1 limit 1;
  if v_first <> v_second then raise exception 'retry response changed'; end if;
  if v_first ->> 'orderNumber' !~ '^SNY-[0-9]{8}-0001$' then
    raise exception 'daily order number is invalid';
  end if;
  if (v_first ->> 'total')::bigint <> 111000 then raise exception 'server total is invalid'; end if;
  if (select count(*) from public.orders where tenant_id = '10000000-0000-0000-0000-000000000091') <> 1 then
    raise exception 'retry duplicated the order';
  end if;
  if (select stock_quantity from public.products where id = '51000000-0000-0000-0000-000000000091') <> 1 then
    raise exception 'stock was not decremented exactly once';
  end if;
  if (select count(*) from public.stock_movements where tenant_id = '10000000-0000-0000-0000-000000000091') <> 1 then
    raise exception 'stock ledger is incomplete';
  end if;
  if (select count(*) from public.audit_events where tenant_id = '10000000-0000-0000-0000-000000000091') <> 1 then
    raise exception 'audit ledger is incomplete';
  end if;
  if has_function_privilege('authenticated', 'public.create_order_command(jsonb,jsonb,uuid)', 'execute') then
    raise exception 'authenticated role can execute internal order command';
  end if;
end;
$$;

rollback;
