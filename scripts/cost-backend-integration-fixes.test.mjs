import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('Cost mutations refresh mounted resource subscribers', async () => {
  const services = await read('../docs/nashty-cost-main/src/lib/services.ts');

  assert.match(services, /const resourceSubscribers = new Map/);
  assert.match(services, /async function refreshResources/);
  assert.match(services, /refreshResources\('ingredients','recipes','menus'\)/);
  assert.match(services, /refreshResources\('priceHistory','ingredients','recipes','menus'\)/);
  assert.match(services, /refreshResources\('inventory','ingredients'\)/);
  assert.match(services, /refreshResources\('settings','menus'\)/);
});

test('ingredient edits preserve stock fields unless stock is explicitly changed', async () => {
  const [services, page] = await Promise.all([
    read('../docs/nashty-cost-main/src/lib/services.ts'),
    read('../docs/nashty-cost-main/src/pages/BahanPage.tsx'),
  ]);

  assert.match(services, /if \(data\.stok !== undefined\) payload\.stockQuantity = num\(data\.stok\)/);
  assert.match(services, /if \(data\.stokMin !== undefined\) payload\.minimumStock = num\(data\.stokMin\)/);
  assert.doesNotMatch(page, /stok:0,\s*stokMin:0/);
});

test('menu mapping and saves use live Supabase settings', async () => {
  const services = await read('../docs/nashty-cost-main/src/lib/services.ts');

  assert.match(services, /function menu\(row: Record<string, unknown>, settings: Settings\)/);
  assert.match(services, /const loadMenus = async \(settings: Settings\)/);
  assert.match(services, /SettingsService\.get\(\)/);
  assert.match(services, /const current = \(await loadMenus\(settings\)\)\.find\(item => item\.id === id\)/);
  assert.match(services, /menuPayload\(\{ \.\.\.current, \.\.\.data \}, settings\.target\)/);
  assert.match(services, /menuPayload\(data, settings\.target\)/);
  assert.doesNotMatch(services, /const commission = DEFAULT_SETTINGS\.commission/);
  assert.doesNotMatch(services, /target: DEFAULT_SETTINGS\.target/);
});

test('category edits and deletes retain their correct group', async () => {
  const [services, page] = await Promise.all([
    read('../docs/nashty-cost-main/src/lib/services.ts'),
    read('../docs/nashty-cost-main/src/pages/SettingsPage.tsx'),
  ]);

  assert.match(services, /async update\(id: string, nama: string, grup:/);
  assert.match(services, /async delete\(id: string, grup:/);
  assert.match(services, /async updateGrup\(id: string, nama: string, grup:/);
  assert.match(page, /KategoriService\.update\(id,editKatNama\.trim\(\),grup\)/);
  assert.match(page, /KategoriService\.delete\(id,grup\)/);
  assert.match(page, /KategoriService\.updateGrup\(k\.id, k\.nama,/);
});

test('settings context immediately exposes saved settings', async () => {
  const context = await read('../docs/nashty-cost-main/src/context/SettingsContext.tsx');

  assert.match(context, /const saveSettings = async \(next: Settings\)/);
  assert.match(context, /await SettingsService\.save\(next\)/);
  assert.match(context, /setSettings\(next\)/);
});

test('inventory is a functional routed Cost feature', async () => {
  const [app, shell, page] = await Promise.all([
    read('../docs/nashty-cost-main/src/App.tsx'),
    read('../docs/nashty-cost-main/src/components/layout/AppShell.tsx'),
    read('../docs/nashty-cost-main/src/pages/InventoriPage.tsx'),
  ]);

  assert.match(app, /path="inventori"\s+element=\{<InventoriPage/);
  assert.match(shell, /to="\/inventori"\s+label="Inventory"/);
  assert.match(page, /InventoriService\.subscribe/);
  assert.match(page, /InventoriService\.logMasuk/);
  assert.match(page, /InventoriService\.logKeluar/);
  assert.match(page, /InventoriService\.logAdjust/);
});

test('Cost PWA manifest icons exist in the source public directory', async () => {
  await Promise.all([
    access(new URL('../docs/nashty-cost-main/public/pwa-192x192.png', import.meta.url)),
    access(new URL('../docs/nashty-cost-main/public/pwa-512x512.png', import.meta.url)),
  ]);
});

test('Supabase migration keeps tenant and outlet Cost settings synchronized', async () => {
  const sql = await read('../supabase/migrations/0056_cost_backend_integration_fixes.sql');

  assert.match(sql, /create or replace function public\.sync_cost_settings_to_tenant\(\)/i);
  assert.match(sql, /new\.key <> 'cost\.settings'/i);
  assert.match(sql, /jsonb_build_object\('cost_management',new\.value\)/i);
  assert.match(sql, /create trigger settings_sync_cost_settings_to_tenant/i);
  assert.match(sql, /value->'cost_management'/i);
  assert.match(sql, /perform public\.recalculate_cost_recipes/i);
  assert.match(sql, /cost_inventory_logs_tenant_ingredient_created_idx/i);
});
