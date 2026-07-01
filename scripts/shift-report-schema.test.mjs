import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migrationUrl = new URL('../supabase/migrations/0008_shift_reports.sql', import.meta.url);

test('shift report is an immutable, outlet-scoped financial snapshot', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /create table public\.shift_reports/i);
  assert.match(sql, /payment_breakdown jsonb not null/i);
  assert.match(sql, /create trigger reject_shift_report_mutation/i);
  assert.match(sql, /alter table public\.shift_reports enable row level security/i);
  assert.match(sql, /terminal_read_shift_reports/i);
});

test('shift command safely opens and closes one staff shift', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /create or replace function public\.manage_shift_command/i);
  assert.match(sql, /v_action not in \('open','close','adjustPettyCash'\)/i);
  assert.match(sql, /from public\.shifts[\s\S]*for update/is);
  assert.match(sql, /closing_cash must be a non-negative integer/i);
  assert.match(sql, /revoke all on function public\.manage_shift_command[\s\S]*from public, anon, authenticated/i);
});

test('cash change can adjust open shift petty cash through audited command', async () => {
  const sql = await readFile(new URL('../supabase/migrations/0016_shift_petty_cash_adjustment.sql', import.meta.url), 'utf8');
  assert.match(sql, /adjustPettyCash/i);
  assert.match(sql, /insufficient petty cash/i);
  assert.match(sql, /update public\.shifts set petty_cash=petty_cash-v_adjustment/i);
  assert.match(sql, /'shift\.'\|\|v_action/i);
});

test('shift close expected cash includes remaining petty cash', async () => {
  const sql = await readFile(new URL('../supabase/migrations/0025_shift_expected_cash_includes_petty_cash.sql', import.meta.url), 'utf8');
  assert.match(sql, /v_expected_cash = v_opening_cash\+v_cash_collected\+v_petty_cash;/i);
  assert.match(sql, /position\('v_expected_cash = v_opening_cash\+v_cash_collected-v_petty_cash;'/i);
});

test('Z report excludes void sales, counts voids, and reconciles payment methods', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /order_status not in \('voided','cancelled'\)/i);
  assert.match(sql, /order_status='voided'/i);
  assert.match(sql, /jsonb_object_agg\(method,net_amount\)/i);
  assert.match(sql, /payment breakdown does not reconcile/i);
  assert.doesNotMatch(sql, /expected_cash\s*=\s*v_opening_cash\+v_cash_collected-v_petty_cash/i);
});

test('existing shift reports with the old petty cash formula are repaired once', async () => {
  const sql = await readFile(new URL('../supabase/migrations/0029_repair_shift_report_cash_formula.sql', import.meta.url), 'utf8');
  assert.match(sql, /alter table public\.shift_reports disable trigger reject_shift_report_mutation/i);
  assert.match(sql, /sr\.opening_cash \+ coalesce\(\(sr\.payment_breakdown ->> 'tunai'\)::bigint, 0\) \+ sr\.petty_cash/i);
  assert.match(sql, /update public\.shifts s[\s\S]*s\.status = 'closed'/i);
  assert.match(sql, /alter table public\.shift_reports enable trigger reject_shift_report_mutation/i);
});

test('open and close retries are idempotent and audited', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /command_type[^;]*'shift_'\|\|v_action/is);
  assert.match(sql, /return v_existing_response/i);
  assert.match(sql, /insert into public\.audit_events/i);
  assert.match(sql, /'shift\.'\|\|v_action/i);
});
