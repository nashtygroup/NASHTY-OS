import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const NashtyPayments = createRequire(import.meta.url)('../shared/payment-methods.js');
const source = await readFile(new URL('../pos/frontend/js/app.js', import.meta.url), 'utf8');

function loadReport(pms) {
  const slice = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
  const context = { window: { NashtyPayments }, lastLaporanSummary: { ds: 'hari ini', gSales: 0, netSales: 0, pms } };
  vm.runInNewContext(slice('function mergeSettlementPaymentRows', 'const laporanState')
    + slice('function laporanPaymentKey', 'async function printLaporan')
    + '\nthis.share = laporanShareText; this.merge = mergeSettlementPaymentRows;', context);
  return context;
}

test('shared report shows full payment totals, without commission or fixed fees', () => {
  const text = loadReport([
    { label: 'GoFood', count: 3, total: 300_000 },
    { label: 'Debit', count: 1, total: 200_000 },
    { label: 'Debit BCA', count: 1, total: 50_000 },
    { label: 'Kredit AMEX', count: 1, total: 75_000 },
  ]).share();
  assert.match(text, /Gofood : Rp\. 300\.000/);
  assert.match(text, /^Debit {2}: Rp\. 200\.000$/m);
  assert.match(text, /^Debit BCA : Rp\. 50\.000$/m);
  assert.match(text, /^Kredit AMEX : Rp\. 75\.000$/m);
});

test('closing a shift matches stored codes to labelled rows', () => {
  const { merge } = loadReport([]);
  const rows = merge([{ label: 'Debit BCA', count: 2, total: 1 }, { label: 'Kredit BCA', count: 1, total: 1 }], { bca: 90_000, kredit_bca: 40_000, voucher_tiktok: 10_000, debit: 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(rows)), [
    { label: 'Debit BCA', count: 2, total: 90_000 },
    { label: 'Kredit BCA', count: 1, total: 40_000 },
    { label: 'Voucher Tiktok', count: 0, total: 10_000 },
  ]);
});
