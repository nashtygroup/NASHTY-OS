import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const sql = await Promise.all([
  '../supabase/migrations/0013_backoffice_catalog_settings_command.sql',
  '../supabase/migrations/0015_backoffice_staff_crud.sql',
  '../supabase/migrations/0024_backoffice_team_users_read.sql',
  '../supabase/migrations/0027_backoffice_cost_product_sync.sql',
].map((path) => readFile(new URL(path, import.meta.url), 'utf8'))).then((parts) => parts.join('\n'));

test('backoffice command is a service-role-only audited mutation surface', () => {
  assert.match(sql, /create or replace function public\.backoffice_command\s*\(/i);
  assert.match(sql, /security definer set search_path = ''/i);
  assert.match(sql, /revoke all on function public\.backoffice_command[\s\S]*from public,anon,authenticated/i);
  assert.match(sql, /grant execute on function public\.backoffice_command[\s\S]*to service_role/i);
  assert.match(sql, /command_idempotency[\s\S]*command_type='backoffice_data'/i);
  assert.match(sql, /insert into public\.audit_events/i);
});

test('backoffice command covers settings, catalog, and modifier integration actions', () => {
  for (const action of [
    'backoffice.saveSettings',
    'backoffice.saveOutlet',
    'backoffice.saveUser',
    'backoffice.deleteUser',
    'backoffice.saveCategory',
    'backoffice.saveProduct',
    'backoffice.duplicateProduct',
    'backoffice.updateCategoryProductionTime',
    'backoffice.saveModifierGroup',
    'backoffice.saveModifierOption',
    'backoffice.assignProductModifier',
    'backoffice.unassignProductModifier',
  ]) {
    assert.match(sql, new RegExp(action.replace('.', '\\.')));
  }
});

test('backoffice product saves preserve and sync Cost HPP data', () => {
  assert.match(sql, /cost_amount=case when p_payload \? 'costAmount' or p_payload \? 'cost' or p_payload \? 'cost_amount' then excluded\.cost_amount else products\.cost_amount end/i);
  assert.match(sql, /update public\.cost_recipes r[\s\S]*sale_price=v_unit_price[\s\S]*food_cost_bps=/i);
  assert.match(sql, /coalesce\(\(p_payload->>'costAmount'\)::bigint,\(p_payload->>'cost'\)::bigint,\(p_payload->>'cost_amount'\)::bigint,0\)/i);
});

test('product table changes are mirrored into Cost menus', () => {
  assert.match(sql, /create or replace function public\.sync_product_cost_recipe\s*\(/i);
  assert.match(sql, /create trigger products_sync_cost_recipe[\s\S]*after insert or update or delete on public\.products/i);
  assert.match(sql, /insert into public\.cost_recipes\([\s\S]*is_menu[\s\S]*hpp_total[\s\S]*sale_price[\s\S]*food_cost_bps[\s\S]*margin/i);
  assert.match(sql, /on conflict\(id\) do update set[\s\S]*hpp_total=excluded\.hpp_total[\s\S]*sale_price=excluded\.sale_price/i);
  assert.match(sql, /where p\.deleted_at is null and p\.status <> 'inactive'/i);
});

test('backoffice staff CRUD stores Supabase staff profiles without exposing raw PINs', () => {
  assert.match(sql, /alter table public\.staff_profiles[\s\S]*add column if not exists phone text[\s\S]*add column if not exists email text/i);
  assert.match(sql, /when 'backoffice\.saveUser'/);
  assert.match(sql, /extensions\.crypt\(p_payload->>'pin',extensions\.gen_salt\('bf',10\)\)/);
  assert.match(sql, /when 'backoffice\.deleteUser'[\s\S]*update public\.staff_sessions set revoked_at/i);
  assert.doesNotMatch(sql, /grant select \([^)]*pin_hash[^)]*\) on public\.staff_profiles/i);
});

test('backoffice team user reads use service-role RPC and include outlet names', () => {
  assert.match(sql, /create or replace function public\.backoffice_team_users\s*\(/i);
  assert.match(sql, /o\.name as outlet_name/i);
  assert.match(sql, /left join public\.outlets o/i);
  assert.match(sql, /p_action = 'backoffice\.listUsers'/i);
  assert.match(sql, /revoke all on function public\.backoffice_team_users[\s\S]*from public,anon,authenticated/i);
  assert.match(sql, /grant execute on function public\.backoffice_team_users[\s\S]*to service_role/i);
  assert.doesNotMatch(sql.match(/create or replace function public\.backoffice_team_users[\s\S]*?\$\$/i)?.[0] ?? '', /pin_hash/i);
});
