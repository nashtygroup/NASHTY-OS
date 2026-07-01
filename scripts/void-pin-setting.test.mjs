import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [backofficePos, backofficeIndex, backofficeNav, orderService, apiClient, migration] = await Promise.all([
  readFile(new URL('../backoffice/frontend/js/pages/pos.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/js/nav.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/services/OrderService.ts', import.meta.url), 'utf8'),
  readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/0019_void_pin_approval.sql', import.meta.url), 'utf8'),
]);

test('Backoffice has a dedicated POS void PIN section without echoing the old value', () => {
  assert.match(backofficeIndex, /nav\('pos-void-pin',this\)/);
  assert.match(backofficeIndex, /PIN Void POS/);
  assert.match(backofficeNav, /PAGE_TITLES\['pos-void-pin'\] = 'POS - PIN Void'/);
  assert.match(backofficePos, /PAGES\['pos-void-pin'\]/);
  assert.match(backofficePos, /Konfigurasi PIN VOID POS/);
  assert.match(backofficePos, /id="voidPin"/);
  assert.match(backofficePos, /Hanya owner yang bisa mengubah PIN void/);
  assert.match(backofficePos, /PIN void harus 4-8 digit angka/);
  assert.match(backofficePos, /API\.settings\.update\(\{ voidPin \}\)/);
  assert.match(backofficePos, /placeholder="\$\{settings\.voidPin \? 'PIN void sudah diset' : '4-8 digit'\}"/);
  assert.doesNotMatch(backofficePos, /id="voidPin"[^>]*value="\$\{settings\.voidPin/);
});

test('local void order accepts configured voidPin before falling back to manager PIN', () => {
  assert.match(orderService, /SettingsService\.resolveSettings\(order\.tenant_id, order\.outlet_id\)/);
  assert.match(orderService, /configuredVoidPin && configuredVoidPin === String\(managerPin \|\| ''\)/);
  assert.match(orderService, /bcrypt\.compare\(managerPin, mgr\.pin\)/);
});

test('cloud void approval chooses a manager or owner account for the approval', () => {
  assert.match(apiClient, /\['manager', 'owner'\]\.includes\(entry\.role\)/);
  assert.match(apiClient, /\|\| staff\.find\(\(entry\) => \['manager', 'owner'\]\.includes\(entry\.role\)\)/);
});

test('Supabase manager approval accepts outlet voidPin from settings', () => {
  assert.match(migration, /create or replace function public\.manager_approval_command/i);
  assert.match(migration, /key='voidPin'/);
  assert.match(migration, /value #>> '\{\}'/);
  assert.match(migration, /coalesce\(v_void_pin,''\) <> p_pin/);
  assert.match(migration, /grant execute on function public\.manager_approval_command[\s\S]*to service_role/i);
});
