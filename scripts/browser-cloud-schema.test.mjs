import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const sqlUrl = new URL('../supabase/migrations/0010_browser_reads_realtime.sql', import.meta.url);

test('browser identity reads expose explicit columns and never credential hashes', async () => {
  const sql = await readFile(sqlUrl, 'utf8');
  assert.match(sql, /grant select \(id,tenant_id,outlet_id,name,role,status,created_at,updated_at\)[\s\S]*staff_profiles/i);
  assert.doesNotMatch(sql.match(/grant select \([^)]+\)[\s\S]*?staff_profiles/i)?.[0] ?? '', /pin_hash/i);
  assert.match(sql, /auth_user_id=auth\.uid\(\)/i);
  assert.match(sql, /alter publication supabase_realtime add table public\.orders/i);
});

test('browser cloud transport normalizes KDS order fields before render', async () => {
  const source = await readFile(new URL('../browser/nashty-cloud.mjs', import.meta.url), 'utf8');
  assert.match(source, /function normalizeOrderType/);
  assert.match(source, /function isoOrNow/);
  assert.match(source, /order_type: normalizeOrderType\(order\.order_type\)/);
  assert.match(source, /created_at: isoOrNow\(order\.created_at\)/);
  assert.match(source, /order_item_modifiers\(option_name,unit_price,quantity,kind,group_name\)/);
  assert.match(source, /optionName: modifier\.option_name/);
  assert.match(source, /priceAdjustment: Number\(modifier\.unit_price\) \|\| 0/);
});
