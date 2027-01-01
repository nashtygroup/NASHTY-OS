import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const [app, orders, history] = await Promise.all([
  readFile(new URL('../pos/frontend/js/app.js', import.meta.url), 'utf8'),
  readFile(new URL('../pos/frontend/js/orders.js', import.meta.url), 'utf8'),
  readFile(new URL('../pos/frontend/js/history.js', import.meta.url), 'utf8'),
]);

test('POS laporan labels use configured tax and service rates', () => {
  assert.match(app, /function posRateLabel\(name, value, fallback\)/);
  assert.match(app, /var taxLabel = posTaxLabel\(\)/);
  assert.match(app, /var serviceLabel = posServiceLabel\(\)/);
  assert.match(app, /lR\(taxLabel, fr\(tTax\)/);
  assert.match(app, /lR\(serviceLabel, fr\(tSvc\)/);
  assert.match(app, /row\(s\.taxLabel \|\| posTaxLabel\(\), money\(s\.tTax\)\)/);
  assert.match(app, /row\(s\.serviceLabel \|\| posServiceLabel\(\), money\(s\.tSvc\)\)/);
  assert.doesNotMatch(app, /lR\('Pajak \(11%\)'/);
  assert.doesNotMatch(app, /lR\('Service \(5%\)'/);
  assert.doesNotMatch(app, /row\('Pajak \(11%\)'/);
  assert.doesNotMatch(app, /row\('Service \(5%\)'/);
});

test('POS laporan reports gross payment totals without deductions', () => {
  assert.doesNotMatch(app, /POS_PAYMENT_DEDUCTION_RULES|calculatePaymentDeductions|[pP]aymentDeductions\b/);
  assert.doesNotMatch(app, /Potongan|Net Diterima/);
  assert.match(app, /function paymentDeductionKey\(label\)/);
});

test('POS laporan print uses full text and WhatsApp/email use compact finance format', () => {
  assert.match(app, /'LAPORAN POS HARIAN'/);
  assert.match(app, /s\.reportDate \|\| s\.ds/);
  assert.match(app, /section\('Ringkasan Penjualan'\)/);
  assert.match(app, /section\('Kontrol Transaksi'\)/);
  assert.match(app, /section\('Tipe Order'\)/);
  assert.match(app, /section\('Metode Pembayaran'\)/);
  assert.match(app, /section\('Produk Terjual'\)/);
  assert.match(app, /section\('Refund'\)/);
  assert.match(app, /window\.NashtyReceipt\.reportRow\(label, value, THERMAL_REPORT_WIDTH\)/);
  assert.match(app, /window\.NashtyReceipt\.wrapText\(text, THERMAL_REPORT_WIDTH\)/);
  assert.match(app, /row\(count\(p\.qty\) \+ ' item', money\(p\.rev\)\)/);
  assert.match(app, /prods, tItems, tPRev/);
  assert.doesNotMatch(app, /prods: prods\.slice\(0, 10\)/);
  assert.match(app, /return requestReportPrint\(laporanText\(\)\)/);
  assert.match(app, /function laporanShareText\(\)/);
  assert.match(app, /'Nashty Report : '/);
  assert.match(app, /'GROSS SALES : ' \+ money\(s\.gSales\)/);
  assert.match(app, /'NET SALES : ' \+ money\(s\.netSales\)/);
  assert.match(app, /'Gopay\/ Gofood : ' \+ money\(laporanPaymentTotal\('gofood'\)\)/);
  assert.match(app, /'Shoppefood : ' \+ money\(laporanPaymentTotal\('shopeefood'\)\)/);
  assert.match(app, /const text = laporanShareText\(\)/);
  assert.doesNotMatch(app, /window\.open\('', '_blank'\)/);
});

test('POS thermal report output is 32 columns and includes every sold item without deductions', async () => {
  const formatterContext = { module: { exports: {} }, globalThis: {} };
  formatterContext.globalThis = formatterContext;
  vm.runInNewContext(await readFile(new URL('../shared/receipt-format.js', import.meta.url), 'utf8'), formatterContext);

  const start = app.indexOf('const THERMAL_REPORT_WIDTH = 32;');
  const end = app.indexOf('function laporanPaymentKey(label)', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);

  const context = {
    window: { NashtyReceipt: formatterContext.module.exports },
    TYL: { dine: 'Dine In' },
    fr: value => 'Rp ' + Math.round(Number(value) || 0).toLocaleString('id-ID'),
    posTaxLabel: () => 'Pajak (0%)',
    posServiceLabel: () => 'Service (0%)',
    lastLaporanSummary: {
      reportDate: 'Jumat, 17 Juli 2026', generatedAt: '17/7/2026, 10.30.00',
      gSales: 2865000, tDisc: 0, tRefund: 0, netSales: 2865000, tTax: 0, tSvc: 0,
      totalCogs: 0, tColl: 2865000,
      done: 17, voided: 0, refundCount: 0, tItems: 3, tPRev: 2865000,
      taxLabel: 'Pajak (0%)', serviceLabel: 'Service (0%)',
      types: [{ type: 'dine', count: 17, total: 2865000 }],
      pms: [{ label: 'QRIS', count: 17, total: 2865000 }],
      prods: [
        { name: 'Nashville Creamy Mushroom Extra Large', qty: 2, rev: 1800000 },
        { name: 'Nashville Original', qty: 1, rev: 1065000 },
      ],
      refunds: [],
    },
  };
  vm.runInNewContext(`${app.slice(start, end)}\nthis.buildLaporanText = laporanText;`, context);

  const lines = context.buildLaporanText().split('\n');
  assert.equal(lines.every(line => line.length <= 32), true);
  assert.equal(lines.includes('Gross Sales         Rp 2.865.000'), true);
  assert.equal(lines.some(line => line.includes('Potongan')), false);
  assert.equal(lines.includes('1. Nashville Creamy Mushroom'), true);
  assert.equal(lines.includes('Extra Large'), true);
  assert.equal(lines.includes('2. Nashville Original'), true);
  assert.equal(lines.some(line => line.endsWith('Rp 1.800.000')), true);
});

test('POS delivery payment buttons are clickable and sync order type', () => {
  assert.match(app, /function paymentDeductionKey\(label\)/);
  assert.match(orders, /function paymentDeliveryOrderType\(method\)/);
  assert.match(orders, /var effectiveOrderType = paymentDeliveryOrderType\(pmSel\) \|\| orderType/);
  assert.doesNotMatch(orders, /cursor:not-allowed;pointer-events:none/);
});

test('POS history receipt labels prefer order rates and fall back to active settings', () => {
  assert.match(history, /function historyTaxLabel\(h\)/);
  assert.match(history, /function historyServiceLabel\(h\)/);
  assert.match(history, /taxRateBps: o\.tax_rate_bps/);
  assert.match(history, /serviceChargeRateBps: o\.service_charge_rate_bps/);
  assert.match(history, /const taxLabel = historyTaxLabel\(h\)/);
  assert.match(history, /const serviceLabel = historyServiceLabel\(h\)/);
  assert.match(history, /taxLabel: historyTaxLabel\(h\)/);
  assert.match(history, /serviceLabel: historyServiceLabel\(h\)/);
  assert.match(history, /Number\(h\.tax \|\| 0\) > 0/);
  assert.match(history, /Number\(h\.svc \|\| 0\) > 0/);
  assert.doesNotMatch(history, /Pajak \(11%\)/);
  assert.doesNotMatch(history, /Service \(5%\)/);
  assert.doesNotMatch(history, /Pajak 11%/);
  assert.doesNotMatch(history, /Service 5%/);
});

test('POS history shows payment deductions for existing delivery transactions', () => {
  assert.match(history, /function historyPaymentDeduction\(h\)/);
  assert.match(history, /paymentDeductionKey\(h\.method\)/);
  assert.match(history, /Potongan Platform/);
  assert.match(history, /Net Diterima/);
  assert.match(history, /historyPaymentDeduction\(h\)/);
});
