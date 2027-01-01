import assert from 'node:assert/strict';
import test from 'node:test';

import { createModuleDataHandler } from '../supabase/functions/module-data/handler.ts';

const userId = '10000000-0000-4000-8000-000000000001';
const auth = { getUser: async () => ({ data: { user: { id: userId } }, error: null }) };
const context = { requestId: 'req-module', cors: {} };

function session(role = 'manager') {
  return {
    id: 'session-1', tenantId: 'tenant-from-session', outletId: 'outlet-from-session', terminalId: 'terminal-1',
    staffId: 'staff-from-session', staffRole: role, terminalAuthUserId: userId,
    expiresAt: '2030-01-01T00:00:00Z', revokedAt: null, staffStatus: 'active', terminalStatus: 'active',
  };
}

function request(action, payload = {}, idempotencyKey) {
  return new Request('https://api.example/module-data', {
    method: 'POST',
    headers: { authorization: 'Bearer jwt', 'x-staff-session': 'x'.repeat(43), 'content-type': 'application/json', ...(idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : {}) },
    body: JSON.stringify({ action, payload, tenantId: 'forged-tenant' }),
  });
}

test('module actions derive tenant, outlet, and staff scope from the verified session', async () => {
  let args;
  const handler = createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session() },
    service: { rpc: async (_name, input) => { args = input; return { data: { ok: true, items: [] }, error: null }; } },
  });
  const response = await handler(request('crm.listCustomers', { query: 'A' }), context);
  assert.equal(response.status, 200);
  assert.equal(args.p_tenant_id, 'tenant-from-session');
  assert.equal(args.p_outlet_id, 'outlet-from-session');
  assert.equal(args.p_staff_id, 'staff-from-session');
  assert.equal(args.p_action, 'crm.listCustomers');
  assert.deepEqual(args.p_payload, { query: 'A' });
});

test('module mutations require a UUID idempotency key', async () => {
  let called = false;
  const handler = createModuleDataHandler({ auth, sessions: { findByTokenHash: async () => session() }, service: { rpc: async () => { called = true; return { data: {}, error: null }; } } });
  await assert.rejects(() => handler(request('crm.saveCustomer', { name: 'Ayu' }), context), (error) => error.code === 'IDEMPOTENCY_KEY_REQUIRED');
  const response = await handler(request('crm.saveCustomer', { name: 'Ayu' }, '550e8400-e29b-41d4-a716-446655440000'), context);
  assert.equal(response.status, 200);
  assert.equal(called, true);
});

test('backoffice catalog and settings actions use the audited backoffice RPC', async () => {
  let rpcName;
  let args;
  const handler = createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session('manager') },
    service: { rpc: async (name, input) => { rpcName = name; args = input; return { data: { success: true }, error: null }; } },
  });
  const response = await handler(request('backoffice.saveProduct', { name: 'Ayam', price: 38000, categoryId: '20000000-0000-4000-8000-000000000001' }, '550e8400-e29b-41d4-a716-446655440001'), context);
  assert.equal(response.status, 200);
  assert.equal(rpcName, 'backoffice_command');
  assert.equal(args.p_action, 'backoffice.saveProduct');
  assert.equal(args.p_tenant_id, 'tenant-from-session');
});

test('only owners can change the POS void PIN setting', async () => {
  let called = false;
  const managerHandler = createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session('manager') },
    service: { rpc: async () => { called = true; return { data: { success: true }, error: null }; } },
  });
  await assert.rejects(
    () => managerHandler(request('backoffice.saveSettings', { settings: { voidPin: '4321' } }, '550e8400-e29b-41d4-a716-446655440031')),
    (error) => error.status === 403,
  );
  assert.equal(called, false);

  const ownerHandler = createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session('owner') },
    service: { rpc: async () => { called = true; return { data: { success: true }, error: null }; } },
  });
  const response = await ownerHandler(request('backoffice.saveSettings', { settings: { voidPin: '4321' } }, '550e8400-e29b-41d4-a716-446655440032'), context);
  assert.equal(response.status, 200);
  assert.equal(called, true);
});

test('backoffice receipt settings accept logo and QR data URLs within the UI upload limit', async () => {
  let args;
  const handler = createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session('manager') },
    service: { rpc: async (_name, input) => { args = input; return { data: { success: true }, error: null }; } },
  });
  const imageDataUrl = `data:image/png;base64,${'a'.repeat(60_000)}`;
  const response = await handler(request('backoffice.saveSettings', {
    settings: {
      receiptName: 'Nashty Hot Chicken',
      receiptLogo: imageDataUrl,
      receiptQr: imageDataUrl,
      receiptReviewQr: imageDataUrl,
      receiptWaQr: imageDataUrl,
      receiptLoyalty: true,
    },
  }, '550e8400-e29b-41d4-a716-446655440033'), context);
  assert.equal(response.status, 200);
  assert.equal(args.p_action, 'backoffice.saveSettings');
  assert.equal(args.p_payload.settings.receiptLogo, imageDataUrl);
  assert.equal(args.p_payload.settings.receiptQr, imageDataUrl);
  assert.equal(args.p_payload.settings.receiptReviewQr, imageDataUrl);
  assert.equal(args.p_payload.settings.receiptWaQr, imageDataUrl);
});

test('backoffice outlet, staff, and KDS production mutations are allowed cloud actions', async () => {
  const seen = [];
  const handler = createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session('owner') },
    service: { rpc: async (name, input) => { seen.push([name, input.p_action]); return { data: { success: true }, error: null }; } },
  });
  for (const [action, payload, key] of [
    ['backoffice.saveOutlet', { name: 'SNY Test' }, '550e8400-e29b-41d4-a716-446655440011'],
    ['backoffice.saveUser', { name: 'Ayu', role: 'cashier', pin: '1234' }, '550e8400-e29b-41d4-a716-446655440012'],
    ['backoffice.updateCategoryProductionTime', { categoryId: '20000000-0000-4000-8000-000000000001', timeMinutes: 12 }, '550e8400-e29b-41d4-a716-446655440013'],
  ]) {
    const response = await handler(request(action, payload, key), context);
    assert.equal(response.status, 200);
  }
  assert.deepEqual(seen, [
    ['backoffice_command', 'backoffice.saveOutlet'],
    ['backoffice_command', 'backoffice.saveUser'],
    ['backoffice_command', 'backoffice.updateCategoryProductionTime'],
  ]);
});

test('expanded Cost actions use the audited CRM/Cost RPC with manager access', async () => {
  const seen = [];
  const handler = createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session('manager') },
    service: { rpc: async (name, input) => { seen.push([name, input.p_action, Boolean(input.p_idempotency_key)]); return { data: { ok: true }, error: null }; } },
  });
  await handler(request('cost.listMenus'), context);
  await handler(request('cost.getSettings'), context);
  await handler(request('cost.listInventoryLogs'), context);
  await handler(request('cost.saveMenu', { name: 'Nashty Burger', category: 'Main', salePrice: 55000, totalHpp: 23000 }, '550e8400-e29b-41d4-a716-446655440021'), context);
  await handler(request('cost.adjustStock', { id: '20000000-0000-4000-8000-000000000001', stockQuantity: 12 }, '550e8400-e29b-41d4-a716-446655440022'), context);
  await handler(request('cost.updateIngredientPrice', { id: '20000000-0000-4000-8000-000000000001', purchasePrice: 12000 }, '550e8400-e29b-41d4-a716-446655440023'), context);
  await handler(request('cost.promoteRecipe', { id: '20000000-0000-4000-8000-000000000002' }, '550e8400-e29b-41d4-a716-446655440024'), context);
  assert.deepEqual(seen, [
    ['cost_command', 'cost.listMenus', false],
    ['cost_command', 'cost.getSettings', false],
    ['cost_command', 'cost.listInventoryLogs', false],
    ['cost_command', 'cost.saveMenu', true],
    ['cost_command', 'cost.adjustStock', true],
    ['cost_command', 'cost.updateIngredientPrice', true],
    ['cost_command', 'cost.promoteRecipe', true],
  ]);
});

test('backoffice activity logs use the service-role read RPC without idempotency', async () => {
  let rpcName;
  let args;
  const handler = createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session('cashier') },
    service: { rpc: async (name, input) => { rpcName = name; args = input; return { data: { success: true, logs: [] }, error: null }; } },
  });
  const response = await handler(request('backoffice.listActivityLogs', { limit: 100 }), context);
  assert.equal(response.status, 200);
  assert.equal(rpcName, 'backoffice_activity_logs');
  assert.equal(args.p_action, 'backoffice.listActivityLogs');
  assert.equal(args.p_tenant_id, 'tenant-from-session');
});

test('backoffice team users use the service-role read RPC without idempotency', async () => {
  let rpcName;
  let args;
  const handler = createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session('manager') },
    service: { rpc: async (name, input) => { rpcName = name; args = input; return { data: { success: true, users: [] }, error: null }; } },
  });
  const response = await handler(request('backoffice.listUsers', { role: 'cashier' }), context);
  assert.equal(response.status, 200);
  assert.equal(rpcName, 'backoffice_team_users');
  assert.equal(args.p_action, 'backoffice.listUsers');
  assert.deepEqual(args.p_payload, { role: 'cashier' });
});

test('cashiers cannot list backoffice team users', async () => {
  let called = false;
  const handler = createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session('cashier') },
    service: { rpc: async () => { called = true; return { data: null, error: null }; } },
  });
  await assert.rejects(() => handler(request('backoffice.listUsers', { role: 'owner' }), context), (error) => error.status === 403);
  assert.equal(called, false);
});

test('cashiers cannot access Cost or CRM administrative actions', async () => {
  let called = false;
  const handler = createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session('cashier') },
    service: { rpc: async () => { called = true; return { data: null, error: null }; } },
  });
  await assert.rejects(() => handler(request('cost.listIngredients'), context), (error) => error.status === 403);
  await assert.rejects(() => handler(request('crm.adjustPoints'), context), (error) => error.status === 403);
  await assert.rejects(() => handler(request('backoffice.saveSettings', {}, '550e8400-e29b-41d4-a716-446655440002'), context), (error) => error.status === 403);
  assert.equal(called, false);
});

test('unknown actions and oversized payloads are rejected before database access', async () => {
  let called = false;
  const handler = createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session('owner') },
    service: { rpc: async () => { called = true; return { data: null, error: null }; } },
  });
  await assert.rejects(() => handler(request('database.rawSql', { sql: 'drop table tenants' }), context), /action/i);
  await assert.rejects(() => handler(request('crm.listCustomers', { query: 'x'.repeat(1_100_000) }), context), (error) => error.status === 413);
  assert.equal(called, false);
});

test('module data maps database validation errors to safe non-500 responses', async () => {
  const handler = createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session('manager') },
    service: { rpc: async () => ({ data: null, error: { code: '22023', message: 'module validation failed' } }) },
  });
  await assert.rejects(
    () => handler(request('crm.saveCustomer', { name: 'Ayu' }, '550e8400-e29b-41d4-a716-446655440003'), context),
    (error) => error.code === '22023' && error.status === 422 && error.message === 'module validation failed',
  );
});

test('category reorder needs a manager and uses its own RPC', async () => {
  const calls = [];
  const build = role => createModuleDataHandler({
    auth, sessions: { findByTokenHash: async () => session(role) },
    service: { rpc: async (name, input) => { calls.push([name, input.p_action]); return { data: { success: true }, error: null }; } },
  });
  const send = role => build(role)(request('backoffice.reorderCategories', { categoryIds: [] }, '550e8400-e29b-41d4-a716-446655440009'), context);
  await assert.rejects(() => send('cashier'), (error) => error.code === 'FORBIDDEN');
  assert.equal((await send('manager')).status, 200);
  assert.deepEqual(calls, [['backoffice_reorder_categories', 'backoffice.reorderCategories']]);
});
