import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const apiClient = await readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8');
const posApp = await readFile(new URL('../pos/frontend/js/app.js', import.meta.url), 'utf8');
const migration = await readFile(new URL('../supabase/migrations/0050_shift_history_read_rpc.sql', import.meta.url), 'utf8');

function loadApiWithShiftRows(rows) {
  const store = new Map();
  const sandbox = {
    console,
    URL,
    URLSearchParams,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    JSON,
    crypto: { randomUUID: () => '11111111-1111-4111-8111-111111111111' },
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    },
  };
  sandbox.window = {
    NashtyCloud: {
      enabled: true,
      client: {
        rpc: async (name, args) => {
          assert.equal(name, 'get_shift_history');
          assert.equal(args.p_limit, 7);
          return { data: { shifts: rows }, error: null };
        },
      },
    },
    NashtyConfig: { getApiBaseUrl: () => '' },
  };
  sandbox.window.window = sandbox.window;
  sandbox.window.localStorage = sandbox.localStorage;
  sandbox.window.crypto = sandbox.crypto;
  sandbox.window.URLSearchParams = URLSearchParams;
  sandbox.window.console = console;
  sandbox.globalThis = sandbox.window;
  vm.runInNewContext(apiClient, sandbox);
  return sandbox.window.API;
}

test('cloud shift history maps RPC rows defensively and returns the seven newest closed shifts', async () => {
  const rows = Array.from({ length: 8 }, (_, index) => ({
    id: `shift-${index}`,
    status: 'closed',
    report_status: index === 3 ? 'reconstructed' : 'snapshot',
    ended_at: `2026-07-${String(index + 1).padStart(2, '0')}T10:00:00.000Z`,
    order_count: index,
    actual_closing_cash: index === 3 ? null : 100000 + index,
    expected_cash: index === 3 ? null : 90000 + index,
    variance: index === 3 ? null : 10000,
    opened_by: index === 2 ? null : { id: `staff-${index}`, name: index === 4 ? null : `Kasir ${index}` },
    payment_breakdown: { tunai: index * 1000 },
  })).concat({
    id: 'open-shift',
    status: 'open',
    ended_at: '2026-07-31T10:00:00.000Z',
  });

  const API = loadApiWithShiftRows(rows);
  const result = await API.shifts.getHistory({ limit: 7 });

  assert.equal(result.success, true);
  assert.equal(result.shifts.length, 7);
  assert.equal(result.shifts[0].id, 'shift-7');
  assert.equal(result.shifts.at(-1).id, 'shift-1');
  assert.equal(result.shifts.some((shift) => shift.id === 'open-shift'), false);
  const reconstructed = result.shifts.find((shift) => shift.id === 'shift-3');
  assert.equal(reconstructed.report_status, 'reconstructed');
  assert.equal(reconstructed.actual_closing_cash, null);
  assert.equal(reconstructed.variance, null);
});

test('shift history SQL is read-only, terminal scoped, and left joins shift report snapshots', () => {
  assert.match(migration, /create or replace function public\.get_shift_history/i);
  assert.match(migration, /private\.current_terminal_context\(\)/i);
  assert.match(migration, /s\.status = 'closed'/i);
  assert.match(migration, /left join public\.shift_reports/i);
  assert.match(migration, /case when sr\.shift_id is null then 'reconstructed' else 'snapshot' end/i);
  assert.match(migration, /limit least\(greatest\(coalesce\(p_limit, 7\), 1\), 7\)/i);
  assert.doesNotMatch(migration, /\binsert into public\.shift_reports\b/i);
  assert.doesNotMatch(migration, /\bupdate public\.shift_reports\b/i);
});

test('POS shift report history copy does not expose settlement wording', () => {
  assert.match(posApp, /7 Laporan Shift Terakhir/);
  assert.match(posApp, /Belum ada laporan shift\./);
  assert.match(posApp, /Gagal memuat laporan shift\. Coba muat ulang\./);
  assert.doesNotMatch(posApp, />Settlement</);
  assert.doesNotMatch(posApp, /Settlement<\/[a-z]/);
  assert.doesNotMatch(posApp, />settlement</);
  assert.doesNotMatch(posApp, /settlement<\/[a-z]/);
});
