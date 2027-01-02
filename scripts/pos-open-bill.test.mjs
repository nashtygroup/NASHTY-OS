import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const posOrders = await readFile(new URL('../pos/frontend/js/orders.js', import.meta.url), 'utf8');
const posHistory = await readFile(new URL('../pos/frontend/js/history.js', import.meta.url), 'utf8');
const apiClient = await readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8');
const shiftSql = await readFile(new URL('../supabase/migrations/0008_shift_reports.sql', import.meta.url), 'utf8');
const createOrderSql = await readFile(new URL('../supabase/migrations/0041_create_order_open_bill_support.sql', import.meta.url), 'utf8');
const settleSql = await readFile(new URL('../supabase/migrations/0040_settle_open_bill_command.sql', import.meta.url), 'utf8');

test('POS checkout can create an open bill without a payment row', () => {
  assert.match(posOrders, /id: 'openbill'/);
  assert.match(posOrders, /var isOpenBill = pmSel === 'openbill'/);
  assert.match(posOrders, /paymentStatus: isOpenBill \? 'pending' : 'paid'/);
  assert.match(posOrders, /payments: isOpenBill \? \[\] : \[\{/);
  assert.match(apiClient, /paymentStatus: orderData\.paymentStatus \|\| \(orderData\.payments\?\.length \? 'paid' : 'pending'\)/);
});

test('POS history keeps unpaid open bills first and exposes settlement action', () => {
  assert.match(posHistory, /function isOpenBillTxn\(h\)/);
  assert.match(posHistory, /openBillsFirst/);
  assert.match(posHistory, /OPEN BILL/);
  assert.match(posHistory, /showSettleOpenBillModal/);
  assert.match(posHistory, /API\.orders\.settle/);
  assert.match(apiClient, /CLOUD\.invoke\('settle-open-bill'/);
});

test('cloud order and shift commands preserve unpaid bills and block settlement close', () => {
  assert.match(createOrderSql, /v_is_open_bill boolean := false/);
  assert.match(createOrderSql, /v_is_open_bill := coalesce\(p_order ->> 'paymentStatus', ''\) = 'pending'/);
  assert.match(createOrderSql, /case when v_is_open_bill then 'pending' else 'paid' end/);
  assert.match(settleSql, /create or replace function public\.settle_open_bill_command/i);
  assert.match(settleSql, /insert into public\.payments/i);
  assert.match(settleSql, /payment_status='paid'/i);
  assert.match(shiftSql, /open bill must be settled before closing shift/i);
  assert.match(apiClient, /open bill must be settled before closing shift/i);
});
