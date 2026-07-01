import assert from 'node:assert/strict';
import test from 'node:test';

import { authenticateRequest, getRequestId } from '../supabase/functions/_shared/auth.ts';
import { AppError, errorResponse, jsonResponse } from '../supabase/functions/_shared/http.ts';
import { corsHeaders, handlePreflight } from '../supabase/functions/_shared/cors.ts';
import { loadEdgeConfig } from '../supabase/functions/_shared/env.ts';
import { readJsonBody } from '../supabase/functions/_shared/input.ts';
import { withEdgeKernel } from '../supabase/functions/_shared/kernel.ts';
import { redactLogData } from '../supabase/functions/_shared/logger.ts';
import { authenticateStaffSession } from '../supabase/functions/_shared/staff.ts';

test('CORS permits configured origins and rejects unknown origins', () => {
  const allowed = new Set(['https://pos.example.com']);
  assert.equal(corsHeaders('https://pos.example.com', allowed)['Access-Control-Allow-Origin'], 'https://pos.example.com');
  assert.throws(() => corsHeaders('https://evil.example', allowed), /origin is not allowed/i);

  const response = handlePreflight(new Request('https://api.example', {
    method: 'OPTIONS', headers: { origin: 'https://pos.example.com' },
  }), allowed);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('vary'), 'Origin');
  assert.match(response.headers.get('access-control-allow-headers'), /(?:^|,\s*)x-idempotency-key(?:,|$)/i);
});

test('authentication is fail-closed and never trusts an unverified bearer token', async () => {
  const missing = new Request('https://api.example');
  await assert.rejects(() => authenticateRequest(missing, { getUser: async () => ({ data: { user: null }, error: null }) }), /authorization/i);

  const request = new Request('https://api.example', { headers: { authorization: 'Bearer signed-token' } });
  const user = await authenticateRequest(request, {
    getUser: async (token) => ({ data: { user: token === 'signed-token' ? { id: 'user-1' } : null }, error: null }),
  });
  assert.equal(user.id, 'user-1');
});

test('JSON input is bounded and must use application/json', async () => {
  const valid = new Request('https://api.example', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"ok":true}',
  });
  assert.deepEqual(await readJsonBody(valid, 64), { ok: true });

  const oversized = new Request('https://api.example', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: 'x'.repeat(100) }),
  });
  await assert.rejects(() => readJsonBody(oversized, 32), /too large/i);
});

test('responses share one request-correlated contract without leaking internals', async () => {
  const requestId = getRequestId(new Request('https://api.example', { headers: { 'x-request-id': 'req_123' } }));
  const ok = jsonResponse({ value: 1 }, { requestId });
  assert.deepEqual(await ok.json(), { data: { value: 1 }, requestId: 'req_123' });

  const failure = errorResponse(new Error('database password leaked'), { requestId });
  assert.equal(failure.status, 500);
  assert.deepEqual(await failure.json(), {
    error: { code: 'INTERNAL_ERROR', message: 'Internal server error' }, requestId: 'req_123',
  });
  assert.equal(errorResponse(new AppError('NOPE', 'Denied', 403), { requestId }).status, 403);
});

test('structured logging recursively redacts credentials', () => {
  assert.deepEqual(redactLogData({ authorization: 'Bearer secret', nested: { token: 'abc', orderId: '1' } }), {
    authorization: '[REDACTED]', nested: { token: '[REDACTED]', orderId: '1' },
  });
});

test('kernel applies CORS and normalizes thrown errors', async () => {
  const handler = withEdgeKernel(async (_request, { requestId }) => {
    throw new AppError('VALIDATION_ERROR', `Bad request ${requestId}`, 422);
  }, new Set(['https://pos.example.com']));
  const response = await handler(new Request('https://api.example', {
    headers: { origin: 'https://pos.example.com', 'x-request-id': 'req-kernel' },
  }));
  assert.equal(response.status, 422);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://pos.example.com');
  assert.equal((await response.json()).error.code, 'VALIDATION_ERROR');
});

test('server configuration requires explicit origins and secret credentials', () => {
  const values = new Map([
    ['SUPABASE_URL', 'https://project.supabase.co'],
    ['SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test'],
    ['SUPABASE_SERVICE_ROLE_KEY', 'server-only-secret'],
    ['ALLOWED_ORIGINS', 'https://pos.example.com,https://kds.example.com'],
  ]);
  const config = loadEdgeConfig((name) => values.get(name));
  assert.equal(config.allowedOrigins.size, 2);
  values.set('ALLOWED_ORIGINS', '*');
  assert.throws(() => loadEdgeConfig((name) => values.get(name)), /explicit allowlist/i);
});

test('staff session hashes the raw credential and binds it to the terminal auth user', async () => {
  const token = 'staff-session-credential-with-enough-entropy';
  let receivedHash = '';
  let seenAt = null;
  const request = new Request('https://api.example', { headers: { 'x-staff-session': token } });
  const session = await authenticateStaffSession(request, {
    findByTokenHash: async (hash) => {
      receivedHash = hash;
      return {
        id: 'session-1', tenantId: 'tenant-1', outletId: 'outlet-1', terminalId: 'terminal-1',
        staffId: 'staff-1', staffRole: 'cashier', terminalAuthUserId: 'user-1',
        expiresAt: '2030-01-01T00:00:00.000Z', lastSeenAt: '2029-01-01T00:10:00.000Z',
        idleTimeoutSeconds: 3600, revokedAt: null,
        staffStatus: 'active', terminalStatus: 'active',
      };
    },
    markSeen: async (_sessionId, timestamp) => { seenAt = timestamp; },
  }, 'user-1', new Date('2029-01-01T00:20:00.000Z'));
  assert.equal(session.staffId, 'staff-1');
  assert.equal(seenAt.toISOString(), '2029-01-01T00:20:00.000Z');
  assert.match(receivedHash, /^[0-9a-f]{64}$/);
  assert.notEqual(receivedHash, token);
  await assert.rejects(() => authenticateStaffSession(request, {
    findByTokenHash: async () => ({ ...session, terminalAuthUserId: 'another-user' }),
  }, 'user-1'), /invalid or expired/i);
});

test('staff session rejects tokens idle beyond the configured timeout', async () => {
  const request = new Request('https://api.example', { headers: { 'x-staff-session': 'x'.repeat(43) } });
  await assert.rejects(() => authenticateStaffSession(request, {
    findByTokenHash: async () => ({
      id: 'session-1', tenantId: 'tenant-1', outletId: 'outlet-1', terminalId: 'terminal-1',
      staffId: 'staff-1', staffRole: 'cashier', terminalAuthUserId: 'user-1',
      expiresAt: '2030-01-01T00:00:00.000Z', lastSeenAt: '2029-01-01T00:00:00.000Z',
      idleTimeoutSeconds: 1800, revokedAt: null, staffStatus: 'active', terminalStatus: 'active',
    }),
  }, 'user-1', new Date('2029-01-01T00:31:00.000Z')), /invalid or expired/i);
});
