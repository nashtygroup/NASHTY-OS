import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [backofficePos, backofficeIndex, backofficeNav, orderService, apiClient, migration, directVoidMigration, reverseHandler] = await Promise.all([
  readFile(new URL('../backoffice/frontend/js/pages/pos.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/js/nav.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/services/OrderService.ts', import.meta.url), 'utf8'),
  readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/0019_void_pin_approval.sql', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/0038_void_order_with_pin_command.sql', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/functions/reverse-order/handler.ts', import.meta.url), 'utf8'),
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
  assert.match(backofficePos, /window\.NashtyCloud\?\.staffRole\?\.\(\)/);
  assert.match(backofficePos, /const canOpenVoidPin = isOwner \|\| Boolean\(window\.NashtyCloud\?\.enabled\)/);
  assert.match(backofficePos, /placeholder="\$\{settings\.voidPinSet \|\| settings\.voidPin \? 'PIN void sudah diset' : '4-8 digit'\}"/);
  assert.doesNotMatch(backofficePos, /id="voidPin"[^>]*value="\$\{settings\.voidPin/);
});

test('local void order accepts configured voidPin before falling back to manager PIN', () => {
  assert.match(orderService, /SettingsService\.resolveSettings\(order\.tenant_id, order\.outlet_id\)/);
  assert.match(orderService, /configuredVoidPin && configuredVoidPin === String\(managerPin \|\| ''\)/);
  assert.match(orderService, /bcrypt\.compare\(managerPin, mgr\.pin\)/);
});

test('cloud void sends the configured void PIN directly to reverse-order without manager approval', () => {
  assert.match(apiClient, /CLOUD\.invoke\('reverse-order'/);
  assert.match(apiClient, /voidPin: managerPin/);
  assert.doesNotMatch(apiClient, /CLOUD\.invoke\('manager-approval'[\s\S]*purpose: 'void'/);
  assert.match(reverseHandler, /void_order_with_pin_command/);
  assert.match(reverseHandler, /payload\.type !== 'void' \|\| typeof payload\.voidPin !== 'string'/);
});

test('cloud saveSettings requires owner verification when changing voidPin', () => {
  assert.match(apiClient, /payload\.settings[\s\S]*hasOwnProperty\.call\(payload\.settings, 'voidPin'\)/);
  assert.match(apiClient, /const allowedRoles = needsOwner \? \['owner'\] : \['manager', 'owner'\]/);
  assert.match(apiClient, /ensureCloudBackofficeStaff\(action, payload\)/);
});

test('cloud settings reads prefer outlet values over tenant defaults', () => {
  assert.match(apiClient, /select\('key,value,outlet_id'\)/);
  assert.match(apiClient, /function mergeCloudSettings\(rows\)/);
  assert.match(apiClient, /entry\.outlet_id === API\.session\.outletId/);
});

test('Supabase manager approval accepts outlet voidPin from settings', () => {
  assert.match(migration, /create or replace function public\.manager_approval_command/i);
  assert.match(migration, /key='voidPin'/);
  assert.match(migration, /value #>> '\{\}'/);
  assert.match(migration, /coalesce\(v_void_pin,''\) <> p_pin/);
  assert.match(migration, /grant execute on function public\.manager_approval_command[\s\S]*to service_role/i);
});

test('Supabase direct void command accepts configured voidPin without staff session or manager approval', () => {
  assert.match(directVoidMigration, /create or replace function public\.void_order_with_pin_command/i);
  assert.match(directVoidMigration, /auth_user_id=p_terminal_auth_user_id/);
  assert.match(directVoidMigration, /key='voidPin'/);
  assert.match(directVoidMigration, /v_configured_pin <> v_pin/);
  assert.match(directVoidMigration, /command_type='order_void_pin'/);
  assert.match(directVoidMigration, /approval_id[\s\S]*null/);
  assert.match(directVoidMigration, /grant execute on function public\.void_order_with_pin_command[\s\S]*to service_role/i);
  assert.doesNotMatch(directVoidMigration, /staff_sessions s/);
  assert.doesNotMatch(directVoidMigration, /manager_approvals a/);
});
