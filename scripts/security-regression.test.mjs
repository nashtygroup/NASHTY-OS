import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const files = [
  'api-client-v2.js',
  'backoffice/backend/src/supabase/supabase-client.ts',
  'backoffice/backend/src/middleware/auth.ts',
  'backoffice/backend/src/routes/members.ts',
  'README.md',
  'docs/PROJECT_SOURCE_OF_TRUTH.md',
];
const serviceOnlyRlsMigration = new URL('../supabase/migrations/0021_explicit_service_role_only_rls.sql', import.meta.url);
const optimizedRlsMigration = new URL('../supabase/migrations/0022_optimize_terminal_device_rls.sql', import.meta.url);
const backendIndex = new URL('../backoffice/backend/src/index.ts', import.meta.url);

test('tracked runtime and deployment docs contain no credentials or auth bypasses', async () => {
  const contents = await Promise.all(files.map(async (path) => ({
    path,
    text: await readFile(new URL(`../${path}`, import.meta.url), 'utf8'),
  })));

  const forbidden = [
    ['Supabase secret key', /sb_secret_[A-Za-z0-9_-]{16,}/],
    ['hardcoded database password', /SUPABASE_DB_PASSWORD\s*\|\|\s*['"][^'"]+['"]/],
    ['hardcoded JWT fallback', /process\.env\.JWT_SECRET\s*\|\|\s*['"][^'"]+['"]/],
    ['plaintext demo admin password', /password:\s*['"]admin\d+['"]/],
    ['development admin token bypass', /adminToken:\s*['"]dev-token['"]/],
    ['forced auth restore bypass', /restoreSession\(\)\s*\{[\s\S]{0,100}return true/],
  ];

  for (const { path, text } of contents) {
    for (const [label, pattern] of forbidden) {
      assert.doesNotMatch(text, pattern, `${label} remains in ${path}`);
    }
  }
});

test('service-role-only tables have explicit no-client RLS policies', async () => {
  const sql = await readFile(serviceOnlyRlsMigration, 'utf8');

  for (const table of [
    'audit_events',
    'command_idempotency',
    'manager_approvals',
    'staff_sessions',
    'crm_customers',
    'crm_transactions',
    'crm_rewards',
    'cost_ingredients',
    'cost_recipes',
    'cost_price_history',
  ]) {
    assert.match(sql, new RegExp(`create policy no_client_access on public\\.${table}\\b`, 'i'), `${table} is missing explicit deny policy`);
    assert.match(sql, /to anon,\s*authenticated using \(false\) with check \(false\)/i);
  }
});

test('terminal device RLS uses initplan-friendly auth lookup', async () => {
  const sql = await readFile(optimizedRlsMigration, 'utf8');

  assert.match(sql, /drop policy if exists terminal_read_own_device/i);
  assert.match(sql, /auth_user_id\s*=\s*\(select auth\.uid\(\)\)/i);
  assert.doesNotMatch(sql, /auth_user_id\s*=\s*auth\.uid\(\)/i);
});

test('backend deploy hardening keeps CORS, headers, sanitization, and errors safe', async () => {
  const source = await readFile(backendIndex, 'utf8');

  assert.doesNotMatch(source, /origin:\s*process\.env\.CORS_ORIGIN\s*\|\|\s*['"]\*['"]/);
  assert.match(source, /allowedCorsOrigins\.includes\(origin\)/);
  assert.match(source, /X-Content-Type-Options/);
  assert.match(source, /Strict-Transport-Security/);
  assert.match(source, /const sanitizeRequestBody[\s\S]+app\.use\(express\.static/);
  assert.match(source, /error:\s*isProduction\s*\?\s*['"]Internal server error['"]/);
});
