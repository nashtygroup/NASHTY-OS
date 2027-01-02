-- Checks migration 0062 on a database that has every migration applied.
-- Everything runs in one transaction that is rolled back at the end.
begin;

insert into auth.users(id) values ('00000000-0000-0000-0000-000000000162');
insert into public.tenants(id, name, slug)
values ('10000000-0000-0000-0000-000000000162', 'Controls Test', 'controls-test');
insert into public.outlets(id, tenant_id, name, slug, timezone)
values ('20000000-0000-0000-0000-000000000162', '10000000-0000-0000-0000-000000000162',
  'Controls Outlet', 'controls-outlet', 'Asia/Jakarta');
insert into public.staff_profiles(id, tenant_id, outlet_id, name, role, pin_hash) values
  ('30000000-0000-0000-0000-000000000162', '10000000-0000-0000-0000-000000000162',
   '20000000-0000-0000-0000-000000000162', 'Kasir Satu', 'cashier', extensions.crypt('1111', extensions.gen_salt('bf'))),
  ('31000000-0000-0000-0000-000000000162', '10000000-0000-0000-0000-000000000162',
   '20000000-0000-0000-0000-000000000162', 'Kasir Dua', 'cashier', extensions.crypt('2222', extensions.gen_salt('bf'))),
  ('32000000-0000-0000-0000-000000000162', '10000000-0000-0000-0000-000000000162',
   '20000000-0000-0000-0000-000000000162', 'Manager Satu', 'manager', extensions.crypt('9999', extensions.gen_salt('bf')));
insert into public.terminal_devices(id, tenant_id, outlet_id, auth_user_id, name, device_key_hash)
values ('40000000-0000-0000-0000-000000000162', '10000000-0000-0000-0000-000000000162',
  '20000000-0000-0000-0000-000000000162', '00000000-0000-0000-0000-000000000162', 'Controls POS', repeat('a', 64));
insert into public.staff_sessions(id, tenant_id, outlet_id, terminal_id, staff_id, token_hash, expires_at) values
  ('41000000-0000-0000-0000-000000000162', '10000000-0000-0000-0000-000000000162', '20000000-0000-0000-0000-000000000162',
   '40000000-0000-0000-0000-000000000162', '30000000-0000-0000-0000-000000000162', repeat('c', 64), now() + interval '1 hour'),
  ('42000000-0000-0000-0000-000000000162', '10000000-0000-0000-0000-000000000162', '20000000-0000-0000-0000-000000000162',
   '40000000-0000-0000-0000-000000000162', '31000000-0000-0000-0000-000000000162', repeat('d', 64), now() + interval '1 hour');
insert into public.categories(id, tenant_id, name, slug)
values ('50000000-0000-0000-0000-000000000162', '10000000-0000-0000-0000-000000000162', 'Cat', 'cat-162');
insert into public.products(id, tenant_id, category_id, name, slug, unit_price, stock_tracking, stock_quantity)
values ('51000000-0000-0000-0000-000000000162', '10000000-0000-0000-0000-000000000162',
  '50000000-0000-0000-0000-000000000162', 'Ayam', 'ayam-162', 100000, false, 0);
insert into public.settings(tenant_id, outlet_id, key, value)
values ('10000000-0000-0000-0000-000000000162', '20000000-0000-0000-0000-000000000162', 'voidPin', '"4321"');
update public.outlets set tax_enabled = false, service_charge_enabled = false
where id = '20000000-0000-0000-0000-000000000162';

create temporary table t_ctx as select
  '{"tenantId":"10000000-0000-0000-0000-000000000162","outletId":"20000000-0000-0000-0000-000000000162","terminalId":"40000000-0000-0000-0000-000000000162","staffSessionId":"41000000-0000-0000-0000-000000000162"}'::jsonb as kasir1,
  '{"tenantId":"10000000-0000-0000-0000-000000000162","outletId":"20000000-0000-0000-0000-000000000162","terminalId":"40000000-0000-0000-0000-000000000162","staffSessionId":"42000000-0000-0000-0000-000000000162"}'::jsonb as kasir2;
create temporary table t_out(name text primary key, payload jsonb);
grant all on t_ctx, t_out to service_role;

set local role service_role;

-- 1. Sign-in lasts 12 hours.
insert into t_out select 'login', public.staff_login_command('00000000-0000-0000-0000-000000000162',
  '30000000-0000-0000-0000-000000000162', '1111', repeat('e', 64));

-- Shift A by Kasir Satu.
insert into t_out select 'shiftA', public.manage_shift_command((select kasir1 from t_ctx),
  '{"action":"open","openingCash":100000,"pettyCash":0}', '71000000-0000-0000-0000-000000000162');
reset role;
do $$ begin
  if (select (payload->>'expiresAt')::timestamptz from t_out where name='login') < now() + interval '11 hours 59 minutes' then
    raise exception 'staff session is shorter than 12 hours';
  end if;
end $$;
set local role service_role;

-- 3. Discounts: 20% is free, 25% needs a manager approval, used once.
insert into t_out select 'disc20', public.create_order_command((select kasir1 from t_ctx),
  jsonb_build_object('shiftId', (select payload->>'shiftId' from t_out where name='shiftA'), 'orderType', 'takeaway', 'discount', 20000,
    'items', jsonb_build_array(jsonb_build_object('productId','51000000-0000-0000-0000-000000000162','quantity',1)),
    'payments', jsonb_build_array(jsonb_build_object('method','tunai','amount',80000))),
  '72000000-0000-0000-0000-000000000162');
reset role;

do $$ begin
  set local role service_role;
  perform public.create_order_command((select kasir1 from t_ctx),
    jsonb_build_object('shiftId', (select payload->>'shiftId' from t_out where name='shiftA'), 'orderType', 'takeaway', 'discount', 25000,
      'items', jsonb_build_array(jsonb_build_object('productId','51000000-0000-0000-0000-000000000162','quantity',1)),
      'payments', jsonb_build_array(jsonb_build_object('method','tunai','amount',75000))),
    '72100000-0000-0000-0000-000000000162');
  raise exception 'discount of 25 percent passed without approval';
exception when insufficient_privilege then null;
end $$;

set local role service_role;
-- The outlet void PIN is not accepted for a discount.
insert into t_out select 'discVoidPin', public.manager_approval_command('00000000-0000-0000-0000-000000000162',
  '41000000-0000-0000-0000-000000000162', '32000000-0000-0000-0000-000000000162', '4321', repeat('f', 64),
  null, 'discount', 25000, 'Diskon 25 persen');
insert into t_out select 'discApproval', public.manager_approval_command('00000000-0000-0000-0000-000000000162',
  '41000000-0000-0000-0000-000000000162', '32000000-0000-0000-0000-000000000162', '9999', repeat('1', 64),
  null, 'discount', 25000, 'Diskon 25 persen');
insert into t_out select 'disc25', public.create_order_command((select kasir1 from t_ctx),
  jsonb_build_object('shiftId', (select payload->>'shiftId' from t_out where name='shiftA'), 'orderType', 'takeaway', 'discount', 25000,
    'discountApprovalId', (select payload->>'approvalId' from t_out where name='discApproval'),
    'items', jsonb_build_array(jsonb_build_object('productId','51000000-0000-0000-0000-000000000162','quantity',1)),
    'payments', jsonb_build_array(jsonb_build_object('method','tunai','amount',75000))),
  '72200000-0000-0000-0000-000000000162');
-- The same sale sent again (offline resend) gets the stored answer.
insert into t_out select 'disc25again', public.create_order_command((select kasir1 from t_ctx),
  jsonb_build_object('shiftId', (select payload->>'shiftId' from t_out where name='shiftA'), 'orderType', 'takeaway', 'discount', 25000,
    'discountApprovalId', (select payload->>'approvalId' from t_out where name='discApproval'),
    'items', jsonb_build_array(jsonb_build_object('productId','51000000-0000-0000-0000-000000000162','quantity',1)),
    'payments', jsonb_build_array(jsonb_build_object('method','tunai','amount',75000))),
  '72200000-0000-0000-0000-000000000162');
reset role;

do $$ begin
  if (select payload->>'code' from t_out where name='discVoidPin') <> 'PIN_INVALID' then
    raise exception 'void PIN was accepted as a manager PIN for a discount';
  end if;
  if (select payload->'ok' from t_out where name='discApproval') <> 'true'::jsonb then
    raise exception 'manager discount approval failed: %', (select payload from t_out where name='discApproval');
  end if;
  if (select payload from t_out where name='disc25') <> (select payload from t_out where name='disc25again') then
    raise exception 'resend of an approved discount changed the answer';
  end if;
  if not exists (select 1 from public.audit_events where event_type='order.discount_approved'
      and actor_staff_id='32000000-0000-0000-0000-000000000162') then
    raise exception 'discount approval was not audited';
  end if;
end $$;

-- A used approval cannot be used again for another sale.
do $$ begin
  set local role service_role;
  perform public.create_order_command((select kasir1 from t_ctx),
    jsonb_build_object('shiftId', (select payload->>'shiftId' from t_out where name='shiftA'), 'orderType', 'takeaway', 'discount', 25000,
      'discountApprovalId', (select payload->>'approvalId' from t_out where name='discApproval'),
      'items', jsonb_build_array(jsonb_build_object('productId','51000000-0000-0000-0000-000000000162','quantity',1)),
      'payments', jsonb_build_array(jsonb_build_object('method','tunai','amount',75000))),
    '72300000-0000-0000-0000-000000000162');
  raise exception 'a used discount approval was accepted again';
exception when insufficient_privilege then null;
end $$;

-- 2. Void PIN: five wrong tries lock it; the staff who voids is recorded.
set local role service_role;
insert into t_out select 'sale2', public.create_order_command((select kasir1 from t_ctx),
  jsonb_build_object('shiftId', (select payload->>'shiftId' from t_out where name='shiftA'), 'orderType', 'takeaway',
    'items', jsonb_build_array(jsonb_build_object('productId','51000000-0000-0000-0000-000000000162','quantity',1)),
    'payments', jsonb_build_array(jsonb_build_object('method','tunai','amount',100000))),
  '72400000-0000-0000-0000-000000000162');
insert into t_out select 'wrong' || n, public.void_order_with_pin_command('00000000-0000-0000-0000-000000000162',
  jsonb_build_object('type','void','orderId',(select payload->>'orderId' from t_out where name='sale2'),
    'reason','Salah input','voidPin','0000','actorSessionId','42000000-0000-0000-0000-000000000162'),
  ('73' || lpad(n::text, 6, '0') || '-0000-4000-8000-000000000162')::uuid)
from generate_series(1, 5) n;
insert into t_out select 'rightWhileLocked', public.void_order_with_pin_command('00000000-0000-0000-0000-000000000162',
  jsonb_build_object('type','void','orderId',(select payload->>'orderId' from t_out where name='sale2'),
    'reason','Salah input','voidPin','4321','actorSessionId','42000000-0000-0000-0000-000000000162'),
  '74000000-0000-4000-8000-000000000162');
reset role;
do $$ begin
  if (select payload->>'code' from t_out where name='wrong4') <> 'VOID_PIN_INVALID'
     or (select (payload->>'attemptsLeft')::int from t_out where name='wrong4') <> 1 then
    raise exception 'fourth wrong PIN should leave one try: %', (select payload from t_out where name='wrong4');
  end if;
  if (select payload->>'code' from t_out where name='wrong5') <> 'VOID_PIN_LOCKED' then
    raise exception 'fifth wrong PIN should lock: %', (select payload from t_out where name='wrong5');
  end if;
  if (select payload->>'code' from t_out where name='rightWhileLocked') <> 'VOID_PIN_LOCKED' then
    raise exception 'locked void PIN accepted the right PIN';
  end if;
end $$;
-- Five minutes later the right PIN works.
update public.void_pin_state set locked_until = now() - interval '1 second'
where tenant_id = '10000000-0000-0000-0000-000000000162';
set local role service_role;
insert into t_out select 'void2', public.void_order_with_pin_command('00000000-0000-0000-0000-000000000162',
  jsonb_build_object('type','void','orderId',(select payload->>'orderId' from t_out where name='sale2'),
    'reason','Salah input','voidPin','4321','actorSessionId','42000000-0000-0000-0000-000000000162'),
  '75000000-0000-4000-8000-000000000162');
reset role;
do $$ begin
  if (select payload->>'voidedByStaffId' from t_out where name='void2') <> '31000000-0000-0000-0000-000000000162' then
    raise exception 'void did not name Kasir Dua: %', (select payload from t_out where name='void2');
  end if;
  if (select requested_by_staff_id from public.refunds where id = (select (payload->>'refundId')::uuid from t_out where name='void2'))
     <> '31000000-0000-0000-0000-000000000162' then
    raise exception 'refund row does not name who voided';
  end if;
  if (select failed_attempts from public.void_pin_state where tenant_id='10000000-0000-0000-0000-000000000162') <> 0 then
    raise exception 'right PIN did not reset the count';
  end if;
  if exists (select 1 from public.shift_cash_movements where tenant_id='10000000-0000-0000-0000-000000000162') then
    raise exception 'void in the open shift must not create cash out';
  end if;
end $$;

-- 5. Void of an order from a closed shift.
set local role service_role;
insert into t_out select 'sale3', public.create_order_command((select kasir1 from t_ctx),
  jsonb_build_object('shiftId', (select payload->>'shiftId' from t_out where name='shiftA'), 'orderType', 'takeaway',
    'items', jsonb_build_array(jsonb_build_object('productId','51000000-0000-0000-0000-000000000162','quantity',1)),
    'payments', jsonb_build_array(jsonb_build_object('method','tunai','amount',150000,'changeAmount',50000))),
  '72500000-0000-0000-0000-000000000162');
insert into t_out select 'closeA', public.manage_shift_command((select kasir1 from t_ctx),
  '{"action":"close","shiftId":"__A__","closingCash":0}'::jsonb || jsonb_build_object('shiftId',(select payload->>'shiftId' from t_out where name='shiftA')),
  '76000000-0000-4000-8000-000000000162');
-- Shift B by Kasir Dua on the same terminal.
insert into t_out select 'shiftB', public.manage_shift_command((select kasir2 from t_ctx),
  '{"action":"open","openingCash":200000,"pettyCash":0}', '77000000-0000-4000-8000-000000000162');
-- Kasir Dua knows the void PIN, but the order is from shift A.
insert into t_out select 'closedNoManager', public.void_order_with_pin_command('00000000-0000-0000-0000-000000000162',
  jsonb_build_object('type','void','orderId',(select payload->>'orderId' from t_out where name='sale3'),
    'reason','Pembatalan pesanan online','voidPin','4321','actorSessionId','42000000-0000-0000-0000-000000000162'),
  '78000000-0000-4000-8000-000000000162');
insert into t_out select 'closedApproval', public.manager_approval_command('00000000-0000-0000-0000-000000000162',
  '42000000-0000-0000-0000-000000000162', '32000000-0000-0000-0000-000000000162', '9999', repeat('2', 64),
  (select (payload->>'orderId')::uuid from t_out where name='sale3'), 'closed_shift_void', 100000, 'Void order shift sebelumnya');
insert into t_out select 'closedVoid', public.void_order_with_pin_command('00000000-0000-0000-0000-000000000162',
  jsonb_build_object('type','void','orderId',(select payload->>'orderId' from t_out where name='sale3'),
    'reason','Pembatalan pesanan online','voidPin','4321','actorSessionId','42000000-0000-0000-0000-000000000162',
    'approvalId',(select payload->>'approvalId' from t_out where name='closedApproval')),
  '79000000-0000-4000-8000-000000000162');
insert into t_out select 'closeB', public.manage_shift_command((select kasir2 from t_ctx),
  jsonb_build_object('action','close','shiftId',(select payload->>'shiftId' from t_out where name='shiftB'),'closingCash',100000),
  '7a000000-0000-4000-8000-000000000162');
reset role;

do $$
declare v_b jsonb := (select payload from t_out where name='closeB');
begin
  if (select payload->>'code' from t_out where name='closedNoManager') <> 'CLOSED_SHIFT_MANAGER_REQUIRED' then
    raise exception 'cashier voided an order of a closed shift: %', (select payload from t_out where name='closedNoManager');
  end if;
  if (select payload->>'refundId' from t_out where name='closedVoid') is null then
    raise exception 'manager-approved void failed: %', (select payload from t_out where name='closedVoid');
  end if;
  if (select (payload->>'cashOut')::bigint from t_out where name='closedVoid') <> 100000 then
    raise exception 'cash out should be the cash kept, 100000: %', (select payload from t_out where name='closedVoid');
  end if;
  if (select approved_by_staff_id from public.shift_cash_movements
      where shift_id = (select (payload->>'shiftId')::uuid from t_out where name='shiftB')) <> '32000000-0000-0000-0000-000000000162' then
    raise exception 'cash out is not booked to shift B with the manager';
  end if;
  -- Shift B: 200000 opening, no sales, 100000 cash out.
  if (v_b->>'expectedCash')::bigint <> 100000 or (v_b->>'cashOutTotal')::bigint <> 100000 or (v_b->>'variance')::bigint <> 0 then
    raise exception 'shift B close is wrong: %', v_b;
  end if;
  if (select cash_out_total from public.shift_reports where shift_id = (select (payload->>'shiftId')::uuid from t_out where name='shiftB')) <> 100000 then
    raise exception 'shift report does not keep the cash out';
  end if;
  -- Shift A's stored report is unchanged by the later void.
  if (select void_total from public.shift_reports where shift_id = (select (payload->>'shiftId')::uuid from t_out where name='shiftA')) <> 100000 then
    raise exception 'shift A report changed: void_total %', (select void_total from public.shift_reports where shift_id = (select (payload->>'shiftId')::uuid from t_out where name='shiftA'));
  end if;
end $$;

-- 2. Browsers cannot read the void PIN, but can see that one is set.
create or replace function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
set local test.uid = '00000000-0000-0000-0000-000000000162';
insert into public.settings(tenant_id, outlet_id, key, value)
values ('10000000-0000-0000-0000-000000000162', '20000000-0000-0000-0000-000000000162', 'receiptFooter', '"Terima kasih"');
set local role authenticated;
create temporary table t_browser as
select (select count(*) from public.settings where key = 'voidPin') as pin_rows,
       (select count(*) from public.settings where key = 'receiptFooter') as other_rows,
       public.void_pin_configured() as pin_set;
reset role;
do $$ begin
  if (select pin_rows from t_browser) <> 0 then raise exception 'browser can still read the void PIN'; end if;
  if (select other_rows from t_browser) <> 1 then raise exception 'browser lost access to other settings'; end if;
  if not (select pin_set from t_browser) then raise exception 'browser cannot tell that a void PIN is set'; end if;
end $$;

select 'ok: cashier controls' as result;
rollback;
