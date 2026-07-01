import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migrationUrl = new URL('../supabase/migrations/0006_kds_transitions.sql', import.meta.url);
const itemSyncMigrationUrl = new URL('../supabase/migrations/0017_kds_order_completion_updates_items.sql', import.meta.url);

test('KDS command exposes one internal, idempotent transition contract', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /create or replace function public\.transition_kds_command\s*\(/i);
  assert.match(sql, /returns jsonb/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /command_type[^;]*'kds_transition'/is);
  assert.match(sql, /return v_existing_response/i);
  assert.match(sql, /revoke all on function public\.transition_kds_command[\s\S]*from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.transition_kds_command[\s\S]*to service_role/i);
});

test('order and item state machines allow only the next forward state', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  for (const pair of [
    "'confirmed' then 'preparing'",
    "'preparing' then 'ready'",
    "'ready' then 'completed'",
  ]) assert.match(sql, new RegExp(pair, 'i'));

  assert.match(sql, /invalid KDS transition/i);
  assert.match(sql, /from public\.orders[\s\S]*for update/is);
  assert.match(sql, /from public\.order_items[\s\S]*for update/is);
});

test('ready is durable and completion is explicit and audited', async () => {
  const sql = await readFile(migrationUrl, 'utf8');
  assert.match(sql, /completed_at\s*=\s*case\s+when v_target_status = 'completed'/i);
  assert.doesNotMatch(sql, /ready[^;]{0,200}(delete|archive)/i);
  assert.match(sql, /insert into public\.audit_events/i);
  assert.match(sql, /'kds\.transitioned'/i);
});

test('order-level KDS transitions also update item statuses for prep stats', async () => {
  const sql = await readFile(itemSyncMigrationUrl, 'utf8');
  assert.match(sql, /create or replace function public\.transition_kds_command\s*\(/i);
  assert.match(sql, /if v_item_id is null then[\s\S]*update public\.orders[\s\S]*update public\.order_items/is);
  assert.match(sql, /set kitchen_status = v_target_status,\s*updated_at = now\(\)/i);
  assert.match(sql, /and kitchen_status <> 'completed'/i);
});
