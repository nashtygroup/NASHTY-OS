import assert from 'node:assert/strict';
import test from 'node:test';

import { createCommandHandler } from '../supabase/functions/_shared/command.ts';

const authUserId = '10000000-0000-4000-8000-000000000001';
const idempotencyKey = '90000000-0000-4000-8000-000000000001';
const session = {
  id: 'session-server', tenantId: 'tenant-server', outletId: 'outlet-server', terminalId: 'terminal-server',
  staffId: 'staff-server', staffRole: 'cashier', terminalAuthUserId: authUserId,
  expiresAt: '2030-01-01T00:00:00Z', revokedAt: null, staffStatus: 'active', terminalStatus: 'active',
};
const auth = { getUser: async () => ({ data: { user: { id: authUserId } }, error: null }) };

test('command context is derived from authenticated staff and ignores forged browser scope', async () => {
  let rpcName; let args;
  const handler = createCommandHandler({ auth, sessions: { findByTokenHash: async () => session }, service: {
    rpc: async (name, input) => { rpcName = name; args = input; return { data: { orderId: 'order-1' }, error: null }; },
  } }, { rpcName: 'create_order_command', payloadParameter: 'p_order' });
  const response = await handler(new Request('https://api.example/create-order', {
    method: 'POST', headers: {
      authorization: 'Bearer jwt', 'x-staff-session': 's'.repeat(43),
      'x-idempotency-key': idempotencyKey, 'content-type': 'application/json',
    }, body: JSON.stringify({ tenantId: 'forged', items: [{ productId: 'p' }] }),
  }), { requestId: 'req-command', cors: {} });
  assert.equal(response.status, 200);
  assert.equal(rpcName, 'create_order_command');
  assert.deepEqual(args.p_context, {
    tenantId: 'tenant-server', outletId: 'outlet-server', terminalId: 'terminal-server', staffSessionId: 'session-server',
  });
  assert.equal(args.p_order.tenantId, 'forged');
  assert.equal(args.p_idempotency_key, idempotencyKey);
});

test('command rejects missing idempotency before invoking financial RPC', async () => {
  let called = false;
  const handler = createCommandHandler({ auth, sessions: { findByTokenHash: async () => session }, service: {
    rpc: async () => { called = true; return { data: null, error: null }; },
  } }, { rpcName: 'reverse_order_command', payloadParameter: 'p_action' });
  await assert.rejects(() => handler(new Request('https://api.example/reverse-order', {
    method: 'POST', headers: { authorization: 'Bearer jwt', 'x-staff-session': 's'.repeat(43), 'content-type': 'application/json' },
    body: '{}',
  }), { requestId: 'req-command', cors: {} }), (error) => error.code === 'IDEMPOTENCY_KEY_REQUIRED');
  assert.equal(called, false);
});

test('command maps database validation errors to safe non-500 responses', async () => {
  const handler = createCommandHandler({ auth, sessions: { findByTokenHash: async () => session }, service: {
    rpc: async () => ({ data: null, error: { code: '22023', message: 'payment total must equal order total' } }),
  } }, { rpcName: 'create_order_command', payloadParameter: 'p_order' });
  await assert.rejects(() => handler(new Request('https://api.example/create-order', {
    method: 'POST', headers: {
      authorization: 'Bearer jwt', 'x-staff-session': 's'.repeat(43),
      'x-idempotency-key': idempotencyKey, 'content-type': 'application/json',
    }, body: JSON.stringify({ items: [{ productId: 'p' }] }),
  }), { requestId: 'req-command', cors: {} }), (error) => (
    error.code === '22023' && error.status === 422 && error.message === 'payment total must equal order total'
  ));
});
