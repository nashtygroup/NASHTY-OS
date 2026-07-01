import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const formatterSource = await readFile(new URL('../shared/receipt-format.js', import.meta.url), 'utf8');
const source = await readFile(new URL('../pos/frontend/js/printer.js', import.meta.url), 'utf8');

function loadPrinter() {
  return loadPrinterContext().window.printer;
}

function loadPrinterContext() {
  const context = {
    TextEncoder,
    console,
    document: { createElement: () => ({ addEventListener() {} }), body: { appendChild() {} } },
    toast() {},
  };
  context.window = context;
  vm.runInNewContext(formatterSource, context);
  vm.runInNewContext(source, context);
  return context;
}

test('POS thermal receipt emits ESC/POS bytes instead of literal escape text', () => {
  const printer = loadPrinter();
  const bytes = printer.getPrintData({
    no: 'SNY-20260623-0005',
    date: '2026-06-23 16:44 WIB',
    cashier: 'System',
    items: [{ name: 'Ngado-Gado', qty: 1, price: 'Rp 28.000', total: 'Rp 28.000' }],
    subtotal: 'Rp 28.000',
    tax: 'Rp 3.080',
    total: 'Rp 31.080',
    method: 'BCA',
  }, { receiptFooter: 'TEST', receiptLoyalty: true });
  const text = new TextDecoder().decode(bytes);

  assert.equal(bytes[0], 0x1b);
  assert.equal(bytes[1], 0x40);
  assert.equal(text.includes('\\x1B'), false);
  assert.equal(text.includes('\\n'), false);
  assert.match(text, /NASHTY HOT CHICKEN\n/);
  assert.match(text, /Receipt\s+SNY-20260623-0005/);
  assert.match(text, /Loyalty: scan QR di kasir/);
});

test('shared receipt formatter drives the backoffice preview shape', () => {
  const context = { module: { exports: {} }, globalThis: {} };
  context.globalThis = context;
  vm.runInNewContext(formatterSource, context);
  const html = context.module.exports.renderHtml({
    no: '20260629-0001',
    date: '2026-06-29 12:50 WIB',
    cashier: 'System',
    type: 'dine',
    table: 'T01',
    subtotal: 28000,
    tax: 3080,
    service: 1400,
    total: 32480,
    method: 'Tunai',
    items: [{ name: 'Gado-Gado', qty: 1, price: 28000, total: 28000 }]
  }, { receiptName: 'Nashty Hot Chicken', receiptFooter: 'TEST' });

  assert.match(html, /Receipt\s+20260629-0001/);
  assert.match(html, /\* Dine In - Meja T01 \*/);
  assert.match(html, /Service 5%\s+1\.400/);
  assert.doesNotMatch(html, /Ayam Bakar Madu|No Order/);
});

test('shared receipt paper fixes the visible preview size and chrome', () => {
  const context = { module: { exports: {} }, globalThis: {} };
  context.globalThis = context;
  vm.runInNewContext(formatterSource, context);
  const html = context.module.exports.renderPaper({
    no: '20260629-0001',
    cashier: 'System',
    total: 32480,
    items: []
  }, {});

  assert.match(html, /width:274px/);
  assert.match(html, /font-family:'Courier New',monospace/);
  assert.match(html, /class="perf"/);
});

test('POS printer tracks client and kitchen printer slots separately', () => {
  const context = loadPrinterContext();
  context.window.NashtyPrinter = { printer: {
    bluetoothPrinters: { receipt: { characteristic: {} } },
    usbPrinters: { kitchen: {} }
  } };
  context.window.printer.printerSlots.receipt.transport = 'bluetooth';
  context.window.printer.printerSlots.kitchen.transport = 'usb';

  assert.equal(JSON.stringify(context.window.printer.connectedPrinters()), JSON.stringify([
    { slot: 'receipt', label: 'Printer 1 - Client Receipt', transport: 'bluetooth' },
    { slot: 'kitchen', label: 'Printer 2 - Checker Kitchen', transport: 'usb' }
  ]));
});

test('POS printer does not fallback to another printer when a selected slot is disconnected', async () => {
  const context = loadPrinterContext();
  let printed = false;
  context.window.NashtyPrinter = { printer: {
    bluetoothPrinters: { receipt: { characteristic: {} } },
    usbPrinters: {},
    printBytes: async () => { printed = true; }
  } };
  context.window.printer.printerSlots.receipt.transport = 'bluetooth';
  context.window.printer.printerSlots.kitchen.transport = 'usb';

  const ok = await context.window.printer.printReceipt({ no: 'R-1', items: [] }, 'kitchen');

  assert.equal(ok, false);
  assert.equal(printed, false);
});
