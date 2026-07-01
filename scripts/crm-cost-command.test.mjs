import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migration = new URL('../supabase/migrations/0012_crm_cost_commands.sql', import.meta.url);

test('CRM and Cost commands are tenant-scoped, allowlisted, atomic, and browser-inaccessible', async () => {
  const sql = await Promise.all([
    readFile(migration, 'utf8'),
    readFile(new URL('../supabase/migrations/0026_cost_firebase_parity.sql', import.meta.url), 'utf8'),
  ]).then((parts) => parts.join('\n'));
  assert.match(sql, /create or replace function public\.crm_cost_command\s*\(/i);
  assert.match(sql, /create or replace function public\.cost_command\s*\(/i);
  assert.match(sql, /p_tenant_id uuid/i);
  assert.match(sql, /case p_action/i);
  assert.match(sql, /crm\.recordTransaction/i);
  assert.match(sql, /floor\(v_amount \/ 20000\.0\)::bigint \* 2/i);
  assert.match(sql, /cost\.saveIngredient/i);
  assert.match(sql, /cost\.updateIngredientPrice/i);
  assert.match(sql, /cost\.listMenus/i);
  assert.match(sql, /cost\.saveMenu/i);
  assert.match(sql, /cost\.listInventoryLogs/i);
  assert.match(sql, /cost\.promoteRecipe/i);
  assert.match(sql, /public\.products/i);
  assert.match(sql, /cost\.getSettings/i);
  assert.match(sql, /cost\.listCategories/i);
  assert.match(sql, /cost\.adjustStock/i);
  assert.match(sql, /public\.cost_inventory_logs/i);
  assert.match(sql, /include_overhead/i);
  assert.match(sql, /suggested_price/i);
  assert.match(sql, /responsible_chef/i);
  assert.match(sql, /insert into public\.command_idempotency/i);
  assert.match(sql, /idempotency key reused with different payload/i);
  assert.match(sql, /insert into public\.cost_price_history/i);
  assert.match(sql, /cascade cost recalculation/i);
  assert.match(sql, /v_matched_count<>v_item_count/i);
  assert.match(sql, /insert into public\.audit_events/i);
  assert.match(sql, /update public\.crm_customers[\s\S]*points\s*=\s*points\s*\+\s*v_points_delta/i);
  assert.match(sql, /revoke all on function public\.crm_cost_command/i);
  assert.match(sql, /grant execute on function public\.crm_cost_command[\s\S]*service_role/i);
});
