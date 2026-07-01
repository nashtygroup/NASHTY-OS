import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migrationUrl = new URL('../supabase/migrations/0007_reversals.sql', import.meta.url);

test('reversals require a scoped, expiring, one-time manager approval', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /create table public\.manager_approvals/i);
  assert.match(sql, /purpose text[^;]*check \(purpose in \('void', 'refund'\)\)/is);
  assert.match(sql, /expires_at timestamptz not null/i);
  assert.match(sql, /consumed_at timestamptz/i);
  assert.match(sql, /from public\.manager_approvals[\s\S]*for update/is);
  assert.match(sql, /sp\.role in \('owner', 'manager'\)/i);
});

test('refund policy separates payment allocation from explicit stock return', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /create table public\.refund_items/i);
  assert.match(sql, /restock boolean not null/i);
  assert.match(sql, /refund payment allocation must equal refund amount/i);
  assert.match(sql, /refund quantity exceeds refundable item quantity/i);
  assert.match(sql, /insert into public\.refund_payments/i);
  assert.match(sql, /insert into public\.stock_movements/i);
  assert.match(sql, /movement_type[^;]*'refund_return'/is);
});

test('void and refund preserve originals and append proportional point reversals', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /create or replace function public\.reverse_order_command/i);
  assert.match(sql, /insert into public\.refunds/i);
  assert.match(sql, /insert into public\.point_transactions/i);
  assert.match(sql, /transaction_type[^;]*'earn_reversal'/is);
  assert.match(sql, /payment_status = case when v_new_refunded_total = v_order_total/i);
  assert.match(sql, /order_status\s*=\s*case when v_action_type='void' then 'voided'/i);
  assert.doesNotMatch(sql, /delete from public\.(payments|point_transactions|stock_movements)/i);
});

test('POS refund keeps CRM points and projected spending aligned', async () => {
  const sql = await readFile(new URL('../supabase/migrations/0028_pos_crm_refund_sync.sql', import.meta.url), 'utf8');

  assert.match(sql, /create or replace function public\.pos_order_net_total/i);
  assert.match(sql, /from public\.refunds r[\s\S]*r\.order_id = p_order_id/i);
  assert.match(sql, /create trigger refunds_sync_crm_customer/i);
  assert.match(sql, /public\.sync_crm_customer_on_pos_refund/i);
  assert.match(sql, /POS order points reversal/i);
  assert.match(sql, /points = greatest\(points - v_points_delta, 0\)/i);
  assert.match(sql, /public\.pos_order_net_total\(o\.tenant_id,o\.outlet_id,o\.id,o\.total\)/i);
  assert.match(sql, /pg_get_functiondef\('public\.crm_cost_command/i);
  assert.match(sql, /revoke all on function public\.sync_crm_customer_on_pos_refund\(\)[\s\S]*from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.sync_crm_customer_on_pos_refund\(\)[\s\S]*to service_role/i);
});

test('reversal command is idempotent and unavailable to browser roles', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /command_type[^;]*'order_reversal'/is);
  assert.match(sql, /return v_existing_response/i);
  assert.match(sql, /revoke all on function public\.reverse_order_command[\s\S]*from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.reverse_order_command[\s\S]*to service_role/i);
});
