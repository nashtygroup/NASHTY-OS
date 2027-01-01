import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const apiClient = await readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8');
const posApp = await readFile(new URL('../pos/frontend/js/app.js', import.meta.url), 'utf8');
const migration = await readFile(new URL('../supabase/migrations/0049_shift_isolation_runtime_guard.sql', import.meta.url), 'utf8');

test('current POS laporan uses the active shift instead of today-only totals', () => {
  assert.match(posApp, /const activeShiftId = API\.session && API\.session\.shiftId/);
  assert.match(posApp, /activeShiftId \? \{ shiftId: activeShiftId \} : \{ orders: \[\] \}/);
  assert.doesNotMatch(posApp, /const reportOptions = options\.date \|\| options\.shiftId \|\| Array\.isArray\(options\.orders\) \? options : \{ date: today \}/);
});

test('recent shift reports use the closed-shift history contract, not a seven day direct snapshot query', () => {
  assert.match(apiClient, /CLOUD\.client\.rpc\('get_shift_history'/);
  assert.match(posApp, /API\.shifts\.getHistory\(\{ limit: 7 \}\)/);
  assert.doesNotMatch(posApp, /\.gte\('started_at', cutoff\.toISOString\(\)\)/);
  assert.doesNotMatch(posApp, /\.from\('shift_reports'\)/);
  assert.match(posApp, /7 Laporan Shift Terakhir/);
  assert.match(posApp, /Gagal memuat laporan shift\. Coba muat ulang\./);
  assert.match(posApp, /Belum ada laporan shift\./);
  assert.match(apiClient, /async getByShift\(shiftId\)/);
  assert.match(posApp, /API\.orders\.getByShift\(options\.shiftId\)/);
  assert.match(posApp, /renderLaporan\(\{ shiftId: shift\.id, settlement: shift/);
  assert.doesNotMatch(posApp, /renderLaporan\(\{ orders: \[\], shiftId: shift\.id, settlement: shift/);
});

test('cloud session restore clears stale closed shifts and checkout requires an active shift', () => {
  assert.match(apiClient, /\.eq\('outlet_id', API\.session\.outletId\)\s*\n\s*\.eq\('status', 'open'\)/);
  assert.match(apiClient, /API\.session\.shiftId = null;\s*\n\s*API\.session\.shift = null;/);
  assert.match(apiClient, /const shiftId = orderData\.shiftId \|\| API\.session\.shiftId;\s+if \(!shiftId\) throw new Error\('Open staff shift is required'\)/);
});

test('migration enforces runtime shift isolation in database commands', () => {
  assert.match(migration, /add column if not exists terminal_device_id uuid/i);
  assert.match(migration, /shifts_one_open_per_terminal/i);
  assert.match(migration, /for update;\s*\n\s*if not found then\s*\n\s*raise exception ''open staff shift is required''/i);
  assert.match(migration, /open bill must be settled before closing shift/i);
  assert.match(migration, /shift_reports_tenant_outlet_ended_idx/i);
});
