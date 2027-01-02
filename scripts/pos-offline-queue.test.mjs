import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [source, orders, migration] = await Promise.all([
  read('../pos/frontend/js/sync-manager.js'),
  read('../pos/frontend/js/orders.js'),
  read('../supabase/migrations/0061_critical_sales_flow.sql'),
]);

// Just enough IndexedDB for one object store.
function fakeIndexedDB() {
  const rows = new Map();
  const store = {
    put: (row) => { rows.set(row.id, structuredClone(row)); return {}; },
    getAll: () => ({ result: structuredClone([...rows.values()]) }),
    delete: (id) => { rows.delete(id); return {}; },
  };
  const db = { transaction() { const t = { objectStore: () => store }; queueMicrotask(() => t.oncomplete()); return t; } };
  return { open() { const r = {}; queueMicrotask(() => r.onsuccess({ target: { result: db } })); return r; } };
}

async function load(create, { signedIn = true } = {}) {
  const state = { signedIn, calls: [] };
  const context = {
    indexedDB: fakeIndexedDB(), navigator: { onLine: true }, document: { getElementById: () => null }, crypto, console: { error() {} },
    setInterval() {}, toast() {}, queueMicrotask,
    API: { session: { user: { id: 'staff' } }, orders: { create: async (payload, options) => { state.calls.push(options.idempotencyKey); return create(payload, state); } } },
  };
  context.window = { NashtyCloud: { enabled: true, hasStaffSession: () => state.signedIn } };
  vm.runInNewContext(`${source}\nthis.SyncManager = SyncManager;`, context);
  await context.SyncManager.init();
  return { queue: context.SyncManager, state };
}
const fail = (message, status, code) => { throw Object.assign(new Error(message), { status, code }); };
const sale = { shiftId: 'shift-1', total: 50_000, items: [] };

test('queued sales are not sent or lost before the cashier signs in', async () => {
  const { queue, state } = await load(async () => ({ success: true }), { signedIn: false });
  await queue.saveOrder(sale);
  await queue.syncOrders();
  assert.equal(state.calls.length, 0);
  assert.equal((await queue.getOrders()).length, 1);
});

test('an unreachable server or expired sign-in keeps the sale and its key', async () => {
  const answers = [() => fail('Failed to send a request to the Edge Function'), () => fail('Staff session is invalid or expired', 401, 'STAFF_SESSION_INVALID'), () => fail('Internal server error', 500), () => ({ success: true })];
  const { queue, state } = await load(async () => answers.shift()());
  await queue.saveOrder(sale, '11111111-1111-4111-8111-111111111111');
  for (let left = 1; left <= 3; left++) { await queue.syncOrders(); assert.equal((await queue.getOrders()).length, 1); }
  await queue.syncOrders();
  assert.equal((await queue.getOrders()).length, 0);
  assert.deepEqual(new Set(state.calls), new Set(['11111111-1111-4111-8111-111111111111']));
});

test('a refused sale is kept for review and does not hold up the others', async () => {
  const { queue } = await load(async payload => payload.total === 1 ? fail('active product was not found', 422, '22023') : { success: true });
  await queue.saveOrder({ ...sale, total: 1 });
  await queue.saveOrder(sale);
  await queue.syncOrders();
  const left = await queue.getOrders();
  assert.equal(left.length, 1);
  assert.equal(left[0].status, 'rejected');
  assert.equal(left[0].reason, 'active product was not found');
  const unsent = await queue.beforeShiftClose('shift-1');
  assert.equal(unsent.waiting.length, 0);
  assert.equal(unsent.rejected.length, 1);
  assert.equal((await queue.beforeShiftClose('another-shift')).rejected.length, 0);
});

test('checkout sends one key per sale and giving change leaves petty cash alone', () => {
  assert.match(orders, /API\.orders\.create\(orderData, \{ idempotencyKey: requestKey \}\)/);
  assert.match(orders, /SyncManager\.saveOrder\(orderData, requestKey\)/);
  assert.doesNotMatch(orders, /updatePettyCash\(/);
});

test('the sales flow migration removes no data', () => {
  assert.doesNotMatch(migration, /\b(delete from|truncate|drop table|insert into)\b/i);
  assert.match(migration, /v_option_price::numeric \* v_modifier_quantity \* v_quantity/);
});
