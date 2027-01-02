import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

import { createReverseOrderHandler } from '../supabase/functions/reverse-order/handler.ts';
import { createManagerApprovalHandler } from '../supabase/functions/manager-approval/handler.ts';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const [migration, history, cart, orders, auth, cloud, apiClient] = await Promise.all([
  read('../supabase/migrations/0062_cashier_controls.sql'),
  read('../pos/frontend/js/history.js'),
  read('../pos/frontend/js/cart.js'),
  read('../pos/frontend/js/orders.js'),
  read('../pos/frontend/js/auth.js'),
  read('../browser/nashty-cloud.mjs'),
  read('../api-client-v2.js'),
]);

const authUserId = '10000000-0000-4000-8000-000000000001';
const idempotencyKey = '90000000-0000-4000-8000-000000000001';
const orderId = '20000000-0000-4000-8000-000000000001';
const session = {
  id: '30000000-0000-4000-8000-000000000001', tenantId: 't', outletId: 'o', terminalId: 'term',
  staffId: 'kasir', staffRole: 'cashier', terminalAuthUserId: authUserId, lastSeenAt: null, idleTimeoutSeconds: 3600,
  expiresAt: '2030-01-01T00:00:00Z', revokedAt: null, staffStatus: 'active', terminalStatus: 'active',
};
const verifier = { getUser: async () => ({ data: { user: { id: authUserId } }, error: null }) };
const voidRequest = (body, headers = {}) => new Request('https://api.example/reverse-order', {
  method: 'POST',
  headers: { authorization: 'Bearer jwt', 'x-staff-session': 's'.repeat(43), 'x-idempotency-key': idempotencyKey, 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

test('1. a sign-in lasts 12 hours and still ends after 1 hour without use', () => {
  assert.match(migration, /check \(staff_session_seconds between 300 and 43200\)/);
  assert.match(migration, /set staff_session_seconds = 43200,\s+staff_session_idle_seconds = 3600/);
  assert.match(migration, /v_session_seconds:=coalesce\(v_session_seconds,43200\)/);
  assert.match(cloud, /const STAFF_IDLE_MS = 60 \* 60 \* 1000/);
});

test('1. the cart is kept on the device and comes back after signing in again', () => {
  const store = new Map();
  const context = {
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    API: { session: { outletId: 'o' } },
    MENU: [{ id: 'ayam', n: 'Ayam', p: 30000 }, { id: 'teh', n: 'Teh', p: 8000, sold: true }],
    toast() {}, fr: (n) => String(n), escHtml: (s) => s, encArg: (s) => s, renderMenu() {}, window: {},
  };
  const state = `let cart = [], discount = 0, discountApproval = null, curMember = null, curMemberPhone = null, curMemberId = null, orderType = 'dine', guestCount = 1, favorites = new Set();`;
  // renderCart needs the DOM; keep only the draft functions and a stub render.
  const draftCode = cart.slice(cart.indexOf('const CART_DRAFT_KEY'), cart.indexOf('    function renderCart()'));
  vm.runInNewContext(`${state}\n${draftCode}\nfunction renderCart() { saveCartDraft(); }\nfunction setType() {}\n
    this.run = (fn) => eval(fn);`, context);
  context.run(`restoreCartDraft(); cart = [{ id: 'ayam', qty: 2, p: 30000, cartKey: 'ayam' }, { id: 'teh', qty: 1, p: 8000, cartKey: 'teh' }]; discount = 5000; renderCart();`);
  assert.ok(store.get('nashty_pos_cart_draft_v1'));
  // The page reloads after the sign-in ends: memory is empty, storage is not.
  const restored = context.run(`cart = []; discount = 0; restoreCartDraft() && JSON.stringify({ cart, discount })`);
  const value = JSON.parse(restored);
  assert.equal(value.cart.length, 1, 'sold-out items are left out');
  assert.equal(value.cart[0].qty, 2);
  assert.equal(value.discount, 5000);
  assert.match(auth, /if \(typeof clearCartDraft === 'function'\) clearCartDraft\(\)/);
  assert.match(auth, /initCats\(\); renderMenu\(\); loadHist\(\);[\s\S]*restoreCartDraft\(\)/);
});

test('2. five wrong void PINs lock the PIN for five minutes', () => {
  assert.match(migration, /v_pin_locked_until := case when v_pin_failed >= 5 then now\(\) \+ interval '5 minutes' else null end/);
  assert.match(migration, /'code','VOID_PIN_LOCKED'/);
});

test('2. the void names the staff signed in, not the cashier who made the order', async () => {
  let args;
  const handler = createReverseOrderHandler({
    auth: verifier, sessions: { findByTokenHash: async () => session },
    service: { rpc: async (name, input) => { args = { name, input }; return { data: { refundId: 'r', voidedByStaffId: 'kasir' }, error: null }; } },
  }, { rpcName: 'reverse_order_command', payloadParameter: 'p_action' });
  const response = await handler(voidRequest({ orderId, type: 'void', reason: 'Salah input', voidPin: '4321', actorSessionId: 'forged' }), { requestId: 'r', cors: {} });
  assert.equal(response.status, 200);
  assert.equal(args.name, 'void_order_with_pin_command');
  assert.equal(args.input.p_action.actorSessionId, session.id);
  assert.match(migration, /v_actor_staff_id,coalesce\(v_void_manager_id,v_actor_staff_id\),'void',v_void_approval_id/);
});

test('2. a wrong or locked PIN keeps the cashier signed in', async () => {
  const answers = [
    { ok: false, code: 'VOID_PIN_INVALID', attemptsLeft: 2 },
    { ok: false, code: 'VOID_PIN_LOCKED', lockedUntil: '2027-01-02T10:05:00Z', attemptsLeft: 0 },
    { ok: false, code: 'CLOSED_SHIFT_MANAGER_REQUIRED' },
  ];
  const handler = createReverseOrderHandler({
    auth: verifier, sessions: { findByTokenHash: async () => session },
    service: { rpc: async () => ({ data: answers.shift(), error: null }) },
  }, { rpcName: 'reverse_order_command', payloadParameter: 'p_action' });
  const body = { orderId, type: 'void', reason: 'Salah input', voidPin: '0000' };
  await assert.rejects(handler(voidRequest(body), { requestId: 'r', cors: {} }), (e) => e.code === 'VOID_PIN_INVALID' && e.status === 422 && e.details.attemptsLeft === 2 && /Sisa 2 kali/.test(e.message));
  await assert.rejects(handler(voidRequest(body), { requestId: 'r', cors: {} }), (e) => e.code === 'VOID_PIN_LOCKED' && e.status === 423);
  await assert.rejects(handler(voidRequest(body), { requestId: 'r', cors: {} }), (e) => e.code === 'CLOSED_SHIFT_MANAGER_REQUIRED' && e.status === 409);
  assert.match(cloud, /const KEEP_SESSION_CODES = new Set\(\['42501', 'PIN_INVALID', 'STAFF_LOCKED', 'MANAGER_REQUIRED', 'APPROVAL_FAILED'\]\)/);
});

test('3. a discount above 20% needs a manager approval; 20% and below do not', () => {
  assert.match(migration, /if v_discount > v_discount_limit or v_discount \* 5 > v_subtotal then/);
  assert.match(migration, /a\.purpose = 'discount' and a\.consumed_at is null/);
  assert.match(migration, /p_purpose in \('discount','closed_shift_void'\) or coalesce\(v_void_pin,''\) <> p_pin/);
  const needs = new Function(`${history.match(/function discountNeedsManager[^\n]+/)[0]}; return discountNeedsManager;`)();
  assert.equal(needs(20000, 100000), false);
  assert.equal(needs(20001, 100000), true);
  assert.equal(needs(0, 100000), false);
  assert.match(orders, /discountApprovalId: \(typeof discountNeedsManager === 'function' && discountNeedsManager\(disc, sub\) && discountApproval\)/);
  assert.match(orders, /toast\('Diskon di atas 20% perlu PIN manager\. Atur ulang diskonnya\.', 'err'\)/);
});

test('3. a discount approval needs no order yet', async () => {
  let args;
  const handler = createManagerApprovalHandler({
    auth: verifier, sessions: { findByTokenHash: async () => session },
    service: { rpc: async (name, input) => { args = input; return { data: { ok: true, approvalId: 'a', maxAmount: 25000 }, error: null }; } },
  });
  const response = await handler(new Request('https://api.example/manager-approval', {
    method: 'POST', headers: { authorization: 'Bearer jwt', 'x-staff-session': 's'.repeat(43), 'content-type': 'application/json' },
    body: JSON.stringify({ purpose: 'discount', managerStaffId: '40000000-0000-4000-8000-000000000001', pin: '9999', maxAmount: 25000, reason: 'Diskon 25%' }),
  }), { requestId: 'r', cors: {} });
  assert.equal(response.status, 200);
  assert.equal(args.p_order_id, null);
  assert.equal(args.p_purpose, 'discount');
});

test('4. the void dialog has no Refund switch', () => {
  assert.doesNotMatch(history, /Proses Refund/);
  assert.doesNotMatch(history, /void-refund-chk/);
  assert.doesNotMatch(history, /REFUNDS\.push/);
});

test('5. a closed-shift void needs a manager and is cash out of the open shift', () => {
  assert.match(migration, /'code','CLOSED_SHIFT_MANAGER_REQUIRED'/);
  assert.match(migration, /a\.purpose='closed_shift_void'/);
  assert.match(migration, /insert into public\.shift_cash_movements/);
  assert.match(migration, /v_expected_cash = v_opening_cash\+v_cash_collected\+v_petty_cash-v_cash_out_total;/);
  assert.match(history, /purpose: 'closed_shift_void'/);
  assert.match(apiClient, /expectedCash: openingCash \+ cashCollected \+ pettyCash - cashOut/);
  assert.match(auth, /Kas Keluar \(void shift sebelumnya\)/);
});

test('2. browsers no longer read the void PIN, only whether one is set', () => {
  assert.match(migration, /create policy hide_void_pin_from_browsers on public\.settings as restrictive\s+for select to authenticated\s+using \(key <> 'voidPin'\)/);
  assert.match(migration, /create or replace function public\.void_pin_configured\(\)/);
  assert.match(apiClient, /delete settings\.voidPin;/);
  assert.match(apiClient, /rpc\('void_pin_configured'\)/);
});
