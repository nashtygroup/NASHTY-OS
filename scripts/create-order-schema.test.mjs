import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migrationUrl = new URL('../supabase/migrations/0005_create_order_command.sql', import.meta.url);
const guestMigrationUrl = new URL('../supabase/migrations/0018_order_guest_count.sql', import.meta.url);
const openBillMigrationUrl = new URL('../supabase/migrations/0041_create_order_open_bill_support.sql', import.meta.url);

test('daily outlet order numbering is server-owned and concurrency safe', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  assert.match(sql, /create table private\.daily_order_counters/i);
  assert.match(sql, /primary key \(tenant_id, outlet_id, operational_date\)/i);
  assert.match(sql, /on conflict \(tenant_id, outlet_id, operational_date\).*do update/is);
  assert.match(sql, /'SNY-'\s*\|\|\s*to_char\(.*'YYYYMMDD'\).*lpad/is);
  assert.match(sql, /timezone\(v_outlet_timezone, now\(\)\)::date/i);
});

test('create order is an internal atomic command with a stable JSON contract', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  assert.match(sql, /create or replace function public\.create_order_command\s*\(/i);
  assert.match(sql, /returns jsonb/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = ''/i);
  assert.match(sql, /revoke all on function public\.create_order_command[\s\S]*from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.create_order_command[\s\S]*to service_role/i);
});

test('prices, totals, stock, payments, points, and audit are committed together', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  assert.match(sql, /from public\.products/i);
  assert.match(sql, /insert into public\.order_items/i);
  assert.match(sql, /insert into public\.payments/i);
  assert.match(sql, /guest_count/i);
  assert.match(sql, /p_order ->> 'guestCount'/i);
  assert.match(sql, /insert into public\.stock_movements/i);
  assert.match(sql, /insert into public\.point_transactions/i);
  assert.match(sql, /insert into public\.audit_events/i);
  assert.match(sql, /update public\.products[\s\S]*stock_quantity/i);
  assert.match(sql, /payment total must equal order total/i);
});

test('POS orders with customer phone are linked into CRM', async () => {
  const sql = await readFile(guestMigrationUrl, 'utf8');

  assert.match(sql, /v_customer_phone/i);
  assert.match(sql, /insert into public\.crm_customers/i);
  assert.match(sql, /on conflict \(tenant_id, phone\) do update/i);
  assert.match(sql, /insert into public\.crm_point_transactions/i);
  assert.match(sql, /crmCustomerId/i);
  assert.match(sql, /crmPointsEarned/i);
});

test('create order accepts camelCase memberId and validates active tenant member', async () => {
  const sql = await readFile(openBillMigrationUrl, 'utf8');

  assert.match(sql, /p_order ->> 'memberId'/i);
  assert.match(sql, /from public\.members m/i);
  assert.match(sql, /m\.tenant_id = v_tenant_id/i);
  assert.match(sql, /m\.id = v_member_id/i);
  assert.match(sql, /m\.status = 'active'/i);
  assert.match(sql, /m\.deleted_at is null/i);
  assert.match(sql, /member_id/i);
  assert.match(sql, /v_member_id/i);
});

test('idempotency binds one payload to one key and returns the completed response', async () => {
  const sql = await readFile(migrationUrl, 'utf8');

  assert.match(sql, /insert into public\.command_idempotency/i);
  assert.match(sql, /request_hash/i);
  assert.match(sql, /idempotency key was already used with a different payload/i);
  assert.match(sql, /status = 'completed'/i);
  assert.match(sql, /return v_existing_response/i);
});
