-- Checks that the critical fixes of 1 January 2027 (migration 0061) still hold after 0062.
-- Runs in one transaction that is rolled back at the end.
begin;

insert into auth.users(id) values ('00000000-0000-0000-0000-000000000163');
insert into public.tenants(id, name, slug) values ('10000000-0000-0000-0000-000000000163', 'Regresi', 'regresi-163');
insert into public.outlets(id, tenant_id, name, slug, timezone)
values ('20000000-0000-0000-0000-000000000163', '10000000-0000-0000-0000-000000000163', 'Regresi Outlet', 'regresi-outlet', 'Asia/Jakarta');
update public.outlets set tax_enabled = false, service_charge_enabled = false where id = '20000000-0000-0000-0000-000000000163';
insert into public.staff_profiles(id, tenant_id, outlet_id, name, role, pin_hash) values
  ('30000000-0000-0000-0000-000000000163', '10000000-0000-0000-0000-000000000163', '20000000-0000-0000-0000-000000000163', 'Kasir', 'cashier', 'x'),
  ('32000000-0000-0000-0000-000000000163', '10000000-0000-0000-0000-000000000163', '20000000-0000-0000-0000-000000000163', 'Manager', 'manager', 'x');
insert into public.terminal_devices(id, tenant_id, outlet_id, auth_user_id, name, device_key_hash)
values ('40000000-0000-0000-0000-000000000163', '10000000-0000-0000-0000-000000000163', '20000000-0000-0000-0000-000000000163',
  '00000000-0000-0000-0000-000000000163', 'POS', repeat('a', 64));
insert into public.staff_sessions(id, tenant_id, outlet_id, terminal_id, staff_id, token_hash, expires_at) values
  ('41000000-0000-0000-0000-000000000163', '10000000-0000-0000-0000-000000000163', '20000000-0000-0000-0000-000000000163',
   '40000000-0000-0000-0000-000000000163', '30000000-0000-0000-0000-000000000163', repeat('c', 64), now() + interval '1 hour'),
  ('42000000-0000-0000-0000-000000000163', '10000000-0000-0000-0000-000000000163', '20000000-0000-0000-0000-000000000163',
   '40000000-0000-0000-0000-000000000163', '32000000-0000-0000-0000-000000000163', repeat('d', 64), now() + interval '1 hour');
insert into public.categories(id, tenant_id, name, slug) values ('50000000-0000-0000-0000-000000000163', '10000000-0000-0000-0000-000000000163', 'Cat', 'cat-163');
insert into public.products(id, tenant_id, category_id, name, slug, unit_price, stock_tracking, stock_quantity)
values ('51000000-0000-0000-0000-000000000163', '10000000-0000-0000-0000-000000000163', '50000000-0000-0000-0000-000000000163', 'Ayam', 'ayam-163', 30000, false, 0);
insert into public.modifier_groups(id, tenant_id, name, selection_type) values ('52000000-0000-0000-0000-000000000163', '10000000-0000-0000-0000-000000000163', 'Level', 'single');
insert into public.modifier_options(id, tenant_id, group_id, name, unit_price)
values ('53000000-0000-0000-0000-000000000163', '10000000-0000-0000-0000-000000000163', '52000000-0000-0000-0000-000000000163', 'Extra keju', 5000);
insert into public.product_modifiers(tenant_id, product_id, modifier_group_id)
values ('10000000-0000-0000-0000-000000000163', '51000000-0000-0000-0000-000000000163', '52000000-0000-0000-0000-000000000163');
insert into public.settings(tenant_id, outlet_id, key, value)
values ('10000000-0000-0000-0000-000000000163', '20000000-0000-0000-0000-000000000163', 'voidPin', '"4321"');

create temporary table r_ctx as select
  '{"tenantId":"10000000-0000-0000-0000-000000000163","outletId":"20000000-0000-0000-0000-000000000163","terminalId":"40000000-0000-0000-0000-000000000163","staffSessionId":"41000000-0000-0000-0000-000000000163"}'::jsonb as kasir,
  '{"tenantId":"10000000-0000-0000-0000-000000000163","outletId":"20000000-0000-0000-0000-000000000163","terminalId":"40000000-0000-0000-0000-000000000163","staffSessionId":"42000000-0000-0000-0000-000000000163"}'::jsonb as manager;
create temporary table r_out(name text primary key, payload jsonb);
grant all on r_ctx, r_out to service_role;
set local role service_role;

insert into r_out select 'shift', public.manage_shift_command((select kasir from r_ctx),
  '{"action":"open","openingCash":100000,"pettyCash":200000}', '71000000-0000-4000-8000-000000000163');
-- No. 2: a paid option, quantity 3: (30.000 + 5.000) x 3 = 105.000.
insert into r_out select 'options', public.create_order_command((select kasir from r_ctx),
  jsonb_build_object('shiftId',(select payload->>'shiftId' from r_out where name='shift'),'orderType','takeaway',
    'items',jsonb_build_array(jsonb_build_object('productId','51000000-0000-0000-0000-000000000163','quantity',3,
      'modifiers',jsonb_build_array(jsonb_build_object('optionId','53000000-0000-0000-0000-000000000163')))),
    'payments',jsonb_build_array(jsonb_build_object('method','tunai','amount',200000,'changeAmount',95000))),
  '72000000-0000-4000-8000-000000000163');
-- No. 7: the same sale sent again is stored once.
insert into r_out select 'optionsAgain', public.create_order_command((select kasir from r_ctx),
  jsonb_build_object('shiftId',(select payload->>'shiftId' from r_out where name='shift'),'orderType','takeaway',
    'items',jsonb_build_array(jsonb_build_object('productId','51000000-0000-0000-0000-000000000163','quantity',3,
      'modifiers',jsonb_build_array(jsonb_build_object('optionId','53000000-0000-0000-0000-000000000163')))),
    'payments',jsonb_build_array(jsonb_build_object('method','tunai','amount',200000,'changeAmount',95000))),
  '72000000-0000-4000-8000-000000000163');
-- No. 4: an unpaid open bill can be voided.
insert into r_out select 'openBill', public.create_order_command((select kasir from r_ctx),
  jsonb_build_object('shiftId',(select payload->>'shiftId' from r_out where name='shift'),'orderType','dine-in','paymentStatus','pending',
    'items',jsonb_build_array(jsonb_build_object('productId','51000000-0000-0000-0000-000000000163','quantity',1)),'payments','[]'::jsonb),
  '73000000-0000-4000-8000-000000000163');
insert into r_out select 'openBillVoid', public.void_order_with_pin_command('00000000-0000-0000-0000-000000000163',
  jsonb_build_object('type','void','orderId',(select payload->>'orderId' from r_out where name='openBill'),'reason','Batal',
    'voidPin','4321','actorSessionId','41000000-0000-0000-0000-000000000163'),
  '74000000-0000-4000-8000-000000000163');
-- No. 5: the manager closes the shift the cashier left open. No. 3: change does not lower petty cash.
insert into r_out select 'managerClose', public.manage_shift_command((select manager from r_ctx),
  jsonb_build_object('action','close','shiftId',(select payload->>'shiftId' from r_out where name='shift'),'closingCash',405000),
  '75000000-0000-4000-8000-000000000163');
reset role;

do $$
declare v_close jsonb := (select payload from r_out where name='managerClose');
begin
  if (select (payload->>'total')::bigint from r_out where name='options') <> 105000 then
    raise exception 'paid option not charged per item: %', (select payload from r_out where name='options');
  end if;
  if (select payload from r_out where name='options') <> (select payload from r_out where name='optionsAgain') then
    raise exception 'resent sale was answered differently';
  end if;
  if (select count(*) from public.orders where tenant_id='10000000-0000-0000-0000-000000000163' and payment_status <> 'cancelled' and order_status <> 'voided') <> 1 then
    raise exception 'resent sale was stored twice';
  end if;
  if (select payload->>'refundId' from r_out where name='openBillVoid') is null then
    raise exception 'open bill void failed: %', (select payload from r_out where name='openBillVoid');
  end if;
  -- 100.000 opening + 200.000 petty + 105.000 cash kept = 405.000.
  if (v_close->>'expectedCash')::bigint <> 405000 or (v_close->>'variance')::bigint <> 0 then
    raise exception 'expected cash is wrong after change: %', v_close;
  end if;
  if (v_close->>'shiftStaffId') <> '30000000-0000-0000-0000-000000000163' then
    raise exception 'manager close did not keep the cashier on the report: %', v_close;
  end if;
end $$;

select 'ok: critical flow regression' as result;
rollback;
