import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8');

test('cloud API request helper fails unknown routes before static fetch fallback', () => {
  assert.match(source, /Cloud API route is not implemented:/);
  assert.match(source, /const cloudResponse = await handleCloudRequest\(endpoint, options\);/);
});

test('API request helper tolerates empty or non-JSON error bodies', () => {
  assert.match(source, /const text = await response\.text\(\);/);
  assert.match(source, /text \? JSON\.parse\(text\) : \{\}/);
  assert.doesNotMatch(source, /const data = await response\.json\(\);/);
});

test('Backoffice catalog and settings writes are routed through cloud module actions', () => {
  for (const action of [
    'backoffice.saveSettings',
    'backoffice.saveCategory',
    'backoffice.saveProduct',
    'backoffice.saveOutlet',
    'backoffice.saveUser',
    'backoffice.listUsers',
    'backoffice.saveModifierGroup',
    'backoffice.assignProductModifier',
    'backoffice.updateCategoryProductionTime',
  ]) {
    assert.match(source, new RegExp(action.replace('.', '\\.')));
  }
  assert.match(source, /cloudModule\('backoffice\.duplicateProduct'/);
  assert.match(source, /cloudModule\('backoffice\.deleteUser'/);
  assert.match(source, /return cloudModule\('backoffice\.listActivityLogs', \{ limit: 100 \}\);/);
  assert.match(source, /async function cloudTeamUsers\(filters = \{\}\)/);
  assert.match(source, /return cloudTeamUsers\(filters\);/);
  assert.doesNotMatch(source, /users:[\s\S]*from\('staff_profiles'\)[\s\S]*phone,email/);
});

test('Backoffice cloud writes require manager or owner staff verification before invoke', () => {
  assert.match(source, /async function ensureCloudBackofficeStaff\(action\)/);
  assert.match(source, /action\.startsWith\('backoffice\.'\)/);
  assert.match(source, /CLOUD\.staffLogin\(select\.value, pin\.value\)/);
  assert.match(source, /Manager or owner access is required/);
  assert.match(source, /CLOUD\.clearStaffSession\?\.\(\)/);
});

test('Backoffice cloud product writes preserve Cost HPP fields', () => {
  assert.match(source, /function normalizeCloudProduct\(product\)/);
  assert.match(source, /costAmount: cost/);
  assert.match(source, /margin: price - cost/);
  assert.match(source, /foodCostBps: price > 0 \? Math\.round\(cost \* 10000 \/ price\) : 0/);
  assert.match(source, /costAmount: data\.costAmount \?\? data\.cost/);
  assert.match(source, /costAmount: current\.data\.cost_amount/);
  assert.match(source, /status: product\.is_sold_out \? 'soldout' : product\.status/);
  assert.match(source, /isSoldOut: status === 'soldout' \|\| status === 'sold_out'/);
});

test('POS cloud routes include order detail, recent orders, and petty cash adjustment', () => {
  assert.match(source, /async function cloudRecentOrders\(url\)/);
  assert.match(source, /url\.pathname === '\/dashboard\/recent-orders'/);
  assert.match(source, /from\('orders'\)\.select\('\*,order_items\(\*\),payments\(\*\)'\)\.eq\('id', id\)\.maybeSingle\(\)/);
  assert.match(source, /action: 'adjustPettyCash'/);
  assert.doesNotMatch(source, /Petty cash adjustment requires a dedicated audited cloud command/);
});

test('staff logout preserves launcher auth and only clears staff session', () => {
  assert.match(source, /logout\(\) \{[\s\S]*localStorage\.removeItem\('nashty_session'\)/);
  assert.doesNotMatch(source, /logout\(\) \{[\s\S]{0,360}localStorage\.removeItem\('nashty_token'\)/);
  assert.doesNotMatch(source, /logout\(\) \{[\s\S]{0,360}localStorage\.removeItem\('nashty_user'\)/);
  assert.doesNotMatch(source, /logout\(\) \{[\s\S]{0,360}localStorage\.removeItem\('nashty_outlet'\)/);
  assert.match(source, /API\.session\.user = storedNashtyUser \|\| null/);
});

test('legacy staff sessions are stamped instead of forcing logout loop', () => {
  assert.match(source, /function hasSessionTimestamp\(saved\)/);
  assert.match(source, /if \(staff && !hasSessionTimestamp\(staff\)\) writeSession\('nashty_session', staff\)/);
  assert.match(source, /if \(!hasSessionTimestamp\(saved\)\) \{[\s\S]*writeSession\('nashty_session', saved\)/);
  assert.match(source, /persistSession\(\) \{[\s\S]*writeSession\('nashty_session', API\.session\)/);
});

test('KDS cloud stats are derived from order items and product production targets', () => {
  assert.match(source, /async function cloudKdsItems\(orders, products = null\)/);
  assert.match(source, /overSlaItemsCount = items\.filter\(\(item\) => item\.elapsed_seconds > item\.production_time \* 60\)\.length/);
  assert.match(source, /total_items_today: categoryItems\.length/);
  assert.match(source, /on_time_items_today: onTime/);
  assert.match(source, /production_time: numberOrZero\(product\.production_time_minutes\) \|\| 10/);
  assert.doesNotMatch(source, /overSlaItemsCount: 0/);
});
