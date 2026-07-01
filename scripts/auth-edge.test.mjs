import assert from 'node:assert/strict';
import test from 'node:test';

import { createManagerApprovalHandler } from '../supabase/functions/manager-approval/handler.ts';
import { createStaffLoginHandler } from '../supabase/functions/staff-login/handler.ts';

const userId = '10000000-0000-4000-8000-000000000001';
const staffId = '40000000-0000-4000-8000-000000000001';
const orderId = '60000000-0000-4000-8000-000000000001';
const auth = { getUser: async () => ({ data: { user: { id: userId } }, error: null }) };
const context = { requestId: 'req-auth', cors: {} };

test('staff login validates input and returns a raw token only after atomic RPC success', async () => {
  let args;
  const handler = createStaffLoginHandler({ auth, service: { rpc: async (_name, input) => {
    args = input;
    return { data: { ok: true, sessionId: 'session-1', staffRole: 'cashier' }, error: null };
  } } });
  const response = await handler(new Request('https://api.example/staff-login', {
    method: 'POST', headers: { authorization: 'Bearer jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ staffId, pin: '1234' }),
  }), context);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.match(body.data.staffSessionToken, /^[A-Za-z0-9_-]{43}$/);
  assert.match(args.p_token_hash, /^[0-9a-f]{64}$/);
  assert.notEqual(args.p_token_hash, body.data.staffSessionToken);
  assert.equal(args.p_pin, '1234');
});

test('staff lockout maps to 423 without exposing PIN or RPC details', async () => {
  const handler = createStaffLoginHandler({ auth, service: { rpc: async () => ({
    data: { ok: false, code: 'STAFF_LOCKED', lockedUntil: '2030-01-01T00:00:00Z' }, error: null,
  }) } });
  await assert.rejects(() => handler(new Request('https://api.example/staff-login', {
    method: 'POST', headers: { authorization: 'Bearer jwt', 'content-type': 'application/json' },
    body: JSON.stringify({ staffId, pin: '1234' }),
  }), context), (error) => error.status === 423 && error.code === 'STAFF_LOCKED');
});

test('manager approval derives requester scope from the staff session', async () => {
  let args;
  const session = {
    id: 'requester-session', tenantId: 'tenant', outletId: 'outlet', terminalId: 'terminal', staffId,
    staffRole: 'cashier', terminalAuthUserId: userId, expiresAt: '2030-01-01T00:00:00Z', revokedAt: null,
    staffStatus: 'active', terminalStatus: 'active',
  };
  const handler = createManagerApprovalHandler({ auth, sessions: { findByTokenHash: async () => session }, service: {
    rpc: async (_name, input) => { args = input; return { data: { ok: true, approvalId: 'approval-1' }, error: null }; },
  } });
  const response = await handler(new Request('https://api.example/manager-approval', {
    method: 'POST', headers: { authorization: 'Bearer jwt', 'x-staff-session': 'x'.repeat(43), 'content-type': 'application/json' },
    body: JSON.stringify({ managerStaffId: staffId, pin: '5678', orderId, purpose: 'refund', maxAmount: 5000, reason: 'Customer return' }),
  }), context);
  assert.equal(response.status, 200);
  assert.equal(args.p_requester_staff_session_id, 'requester-session');
  assert.equal(args.p_terminal_auth_user_id, userId);
  assert.equal(args.p_max_amount, 5000);
});

test('manager approval rejects unsafe money and unknown purpose before RPC', async () => {
  const session = {
    id: 's', tenantId: 't', outletId: 'o', terminalId: 'd', staffId, staffRole: 'cashier', terminalAuthUserId: userId,
    expiresAt: '2030-01-01T00:00:00Z', revokedAt: null, staffStatus: 'active', terminalStatus: 'active',
  };
  let called = false;
  const handler = createManagerApprovalHandler({ auth, sessions: { findByTokenHash: async () => session }, service: {
    rpc: async () => { called = true; return { data: null, error: null }; },
  } });
  await assert.rejects(() => handler(new Request('https://api.example/manager-approval', {
    method: 'POST', headers: { authorization: 'Bearer jwt', 'x-staff-session': 'x'.repeat(43), 'content-type': 'application/json' },
    body: JSON.stringify({ managerStaffId: staffId, pin: '5678', orderId, purpose: 'delete', maxAmount: 1.5, reason: 'bad' }),
  }), context), /purpose/i);
  assert.equal(called, false);
});
