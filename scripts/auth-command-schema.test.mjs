import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migrationUrl = new URL('../supabase/migrations/0009_auth_commands.sql', import.meta.url);

test('staff login is atomic, hashes credentials, and persists lockout failures', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /function public\.staff_login_command\b/i);
  assert.match(sql, /security definer\s+set search_path\s*=\s*''/i);
  assert.match(sql, /extensions\.crypt\s*\(p_pin,\s*sp\.pin_hash\)/i);
  assert.match(sql, /for update/i);
  assert.match(sql, /failed_attempts\s*=\s*v_failed_attempts/i);
  assert.match(sql, /insert into public\.staff_login_attempts/i);
  assert.match(sql, /insert into public\.staff_sessions/i);
  assert.match(sql, /insert into public\.staff_sessions\(id,tenant_id,outlet_id,terminal_id,staff_id,token_hash,expires_at,last_seen_at\)/i);
  assert.match(sql, /grant execute on function public\.staff_login_command[\s\S]*?to service_role/i);
  assert.match(sql, /revoke all on function public\.staff_login_command[\s\S]*?from public, anon, authenticated/i);
});

test('manager approval is role-bound, short-lived, and one-time consumable', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /function public\.manager_approval_command\b/i);
  assert.match(sql, /sp\.role not in \('owner',\s*'manager'\)/i);
  assert.match(sql, /manager_approval_seconds/i);
  assert.match(sql, /insert into public\.manager_approvals/i);
  assert.match(sql, /'consumedAt',null/i);
  assert.match(sql, /grant execute on function public\.manager_approval_command[\s\S]*?to service_role/i);
});
