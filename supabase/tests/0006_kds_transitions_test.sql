begin;

insert into auth.users(id) values ('00000000-0000-0000-0000-000000000092');
insert into public.tenants(id, name, slug)
values ('10000000-0000-0000-0000-000000000092', 'KDS Test', 'kds-test');
insert into public.outlets(id, tenant_id, name, slug)
values (
  '20000000-0000-0000-0000-000000000092',
  '10000000-0000-0000-0000-000000000092',
  'KDS Test Outlet', 'kds-test-outlet'
);
insert into public.staff_profiles(id, tenant_id, outlet_id, name, role, pin_hash)
values (
  '30000000-0000-0000-0000-000000000092',
  '10000000-0000-0000-0000-000000000092',
  '20000000-0000-0000-0000-000000000092',
  'KDS Test Staff', 'kitchen', 'test-only-hash'
);
insert into public.terminal_devices(
  id, tenant_id, outlet_id, auth_user_id, name, device_key_hash
) values (
  '40000000-0000-0000-0000-000000000092',
  '10000000-0000-0000-0000-000000000092',
  '20000000-0000-0000-0000-000000000092',
  '00000000-0000-0000-0000-000000000092',
  'KDS Test Device', repeat('d', 64)
);
insert into public.staff_sessions(
  id, tenant_id, outlet_id, terminal_id, staff_id, token_hash, expires_at
) values (
  '41000000-0000-0000-0000-000000000092',
  '10000000-0000-0000-0000-000000000092',
  '20000000-0000-0000-0000-000000000092',
  '40000000-0000-0000-0000-000000000092',
  '30000000-0000-0000-0000-000000000092',
  repeat('e', 64), now() + interval '1 hour'
);
insert into public.orders(
  id, tenant_id, outlet_id, staff_id, idempotency_key, order_number,
  order_type, subtotal, total
) values (
  '60000000-0000-0000-0000-000000000092',
  '10000000-0000-0000-0000-000000000092',
  '20000000-0000-0000-0000-000000000092',
  '30000000-0000-0000-0000-000000000092',
  '70000000-0000-0000-0000-000000000092',
  'KDS-TEST-1', 'takeaway', 1000, 1000
);
insert into public.order_items(
  id, tenant_id, order_id, product_name, quantity, unit_price, subtotal
) values (
  '61000000-0000-0000-0000-000000000092',
  '10000000-0000-0000-0000-000000000092',
  '60000000-0000-0000-0000-000000000092',
  'KDS Test Item', 1, 1000, 1000
);

set local role service_role;
select public.transition_kds_command(
  '{"tenantId":"10000000-0000-0000-0000-000000000092","outletId":"20000000-0000-0000-0000-000000000092","terminalId":"40000000-0000-0000-0000-000000000092","staffSessionId":"41000000-0000-0000-0000-000000000092"}',
  '{"orderId":"60000000-0000-0000-0000-000000000092","targetStatus":"preparing"}',
  '71000000-0000-0000-0000-000000000092'
);
select public.transition_kds_command(
  '{"tenantId":"10000000-0000-0000-0000-000000000092","outletId":"20000000-0000-0000-0000-000000000092","terminalId":"40000000-0000-0000-0000-000000000092","staffSessionId":"41000000-0000-0000-0000-000000000092"}',
  '{"orderId":"60000000-0000-0000-0000-000000000092","targetStatus":"preparing"}',
  '71000000-0000-0000-0000-000000000092'
);
select public.transition_kds_command(
  '{"tenantId":"10000000-0000-0000-0000-000000000092","outletId":"20000000-0000-0000-0000-000000000092","terminalId":"40000000-0000-0000-0000-000000000092","staffSessionId":"41000000-0000-0000-0000-000000000092"}',
  '{"orderId":"60000000-0000-0000-0000-000000000092","targetStatus":"ready"}',
  '72000000-0000-0000-0000-000000000092'
);
select public.transition_kds_command(
  '{"tenantId":"10000000-0000-0000-0000-000000000092","outletId":"20000000-0000-0000-0000-000000000092","terminalId":"40000000-0000-0000-0000-000000000092","staffSessionId":"41000000-0000-0000-0000-000000000092"}',
  '{"orderId":"60000000-0000-0000-0000-000000000092","itemId":"61000000-0000-0000-0000-000000000092","targetStatus":"preparing"}',
  '73000000-0000-0000-0000-000000000092'
);
reset role;

do $$
begin
  if (select order_status from public.orders where id = '60000000-0000-0000-0000-000000000092') <> 'ready' then
    raise exception 'ready order was changed or archived';
  end if;
  if (select kitchen_status from public.order_items where id = '61000000-0000-0000-0000-000000000092') <> 'preparing' then
    raise exception 'item transition failed';
  end if;
  if (select count(*) from public.audit_events where tenant_id = '10000000-0000-0000-0000-000000000092') <> 3 then
    raise exception 'idempotent retry duplicated the audit event';
  end if;
  begin
    perform public.transition_kds_command(
      '{"tenantId":"10000000-0000-0000-0000-000000000092","outletId":"20000000-0000-0000-0000-000000000092","terminalId":"40000000-0000-0000-0000-000000000092","staffSessionId":"41000000-0000-0000-0000-000000000092"}',
      '{"orderId":"60000000-0000-0000-0000-000000000092","itemId":"61000000-0000-0000-0000-000000000092","targetStatus":"completed"}',
      '74000000-0000-0000-0000-000000000092');
    raise exception 'skipped item transition succeeded';
  exception when invalid_parameter_value then null;
  end;
  perform public.transition_kds_command(
    '{"tenantId":"10000000-0000-0000-0000-000000000092","outletId":"20000000-0000-0000-0000-000000000092","terminalId":"40000000-0000-0000-0000-000000000092","staffSessionId":"41000000-0000-0000-0000-000000000092"}',
    '{"orderId":"60000000-0000-0000-0000-000000000092","itemId":"61000000-0000-0000-0000-000000000092","targetStatus":"ready"}',
    '75000000-0000-0000-0000-000000000092');
  perform public.transition_kds_command(
    '{"tenantId":"10000000-0000-0000-0000-000000000092","outletId":"20000000-0000-0000-0000-000000000092","terminalId":"40000000-0000-0000-0000-000000000092","staffSessionId":"41000000-0000-0000-0000-000000000092"}',
    '{"orderId":"60000000-0000-0000-0000-000000000092","itemId":"61000000-0000-0000-0000-000000000092","targetStatus":"completed"}',
    '76000000-0000-0000-0000-000000000092');
  perform public.transition_kds_command(
    '{"tenantId":"10000000-0000-0000-0000-000000000092","outletId":"20000000-0000-0000-0000-000000000092","terminalId":"40000000-0000-0000-0000-000000000092","staffSessionId":"41000000-0000-0000-0000-000000000092"}',
    '{"orderId":"60000000-0000-0000-0000-000000000092","targetStatus":"completed"}',
    '77000000-0000-0000-0000-000000000092');
  if (select kitchen_status from public.order_items where id = '61000000-0000-0000-0000-000000000092') <> 'completed' then
    raise exception 'item did not complete explicitly';
  end if;
  if not exists (
    select 1 from public.orders
    where id = '60000000-0000-0000-0000-000000000092'
      and order_status = 'completed' and completed_at is not null
  ) then raise exception 'order completion timestamp is missing'; end if;
  if (select count(*) from public.audit_events where tenant_id = '10000000-0000-0000-0000-000000000092') <> 6 then
    raise exception 'completed transition audit count is invalid';
  end if;
  if has_function_privilege('authenticated', 'public.transition_kds_command(jsonb,jsonb,uuid)', 'execute') then
    raise exception 'authenticated role can execute KDS command';
  end if;
end;
$$;

rollback;
