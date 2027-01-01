import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const formatterSource = await readFile(new URL('../shared/receipt-format.js', import.meta.url), 'utf8');
const source = await readFile(new URL('../pos/frontend/js/printer.js', import.meta.url), 'utf8');
const deployedFormatterSource = await readFile(new URL('../deploy-customer-analytics/shared/receipt-format.js', import.meta.url), 'utf8');
const deployedPrinterSource = await readFile(new URL('../deploy-customer-analytics/pos/js/printer.js', import.meta.url), 'utf8');
const ordersSource = await readFile(new URL('../pos/frontend/js/orders.js', import.meta.url), 'utf8');
const backofficeUtils = await readFile(new URL('../backoffice/frontend/js/utils.js', import.meta.url), 'utf8');
// The page relies on the shared helper that index.html loads first.
const backofficePosSource = backofficeUtils.match(/^function escHtml.*$/m)[0] + '\n'
  + await readFile(new URL('../backoffice/frontend/js/pages/pos.js', import.meta.url), 'utf8');

function loadPrinter() {
  return loadPrinterContext().window.printer;
}

function loadPrinterContext(options = {}) {
  const context = {
    TextEncoder,
    TextDecoder,
    console,
    localStorage: options.localStorage,
    document: { createElement: () => ({ addEventListener() {} }), getElementById: () => null, body: { appendChild() {} } },
    toast() {},
  };
  context.window = context;
  context.globalThis = context;
  vm.runInNewContext(options.formatterSource || formatterSource, context);
  vm.runInNewContext(options.printerSource || source, context);
  return context;
}

function createMemoryStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
  };
}

function loadFreshTransactionReceiptBuilder() {
  const start = ordersSource.indexOf('function txnReceipt(txn) {');
  const end = ordersSource.indexOf('function txnReceiptText(txn) {', start);
  assert.notEqual(start, -1, 'txnReceipt must exist');
  assert.notEqual(end, -1, 'txnReceiptText must follow txnReceipt');

  const context = {
    queueNoFromOrderNumber(orderNumber) {
      return String(orderNumber || '').split('-').at(-1);
    },
  };
  context.window = context;
  vm.runInNewContext(`${ordersSource.slice(start, end)}\nthis.buildReceipt = txnReceipt;`, context);
  return context.buildReceipt;
}

test('fresh member transaction prints the member on cashier and kitchen receipts', () => {
  const buildReceipt = loadFreshTransactionReceiptBuilder();
  const receipt = buildReceipt({
    no: 'SNY-20260712-0023',
    queueNo: '23',
    date: '2026-07-12',
    time: '17:00',
    cashier: 'Ahmad Wijaya',
    member: 'Octya',
    type: 'take',
    table: 'TAKE',
    method: 'QRIS',
    sub: 62000,
    disc: 0,
    tax: 0,
    svc: 0,
    total: 62000,
    items: [{ n: 'Nashville Creamy Mushroom', qty: 1, p: 62000, mods: [] }],
  });
  const formatContext = { module: { exports: {} }, globalThis: {} };
  formatContext.globalThis = formatContext;
  vm.runInNewContext(formatterSource, formatContext);

  const cashierText = formatContext.module.exports.renderLines(receipt, {}).join('\n');
  const kitchenText = formatContext.module.exports.renderLines(receipt, { kitchenReceipt: true }).join('\n');

  assert.equal(receipt.member, 'Octya');
  assert.match(cashierText, /Member\s+Octya/);
  assert.match(kitchenText, /Member\s+Octya/);
});

function loadBackofficePosContext({ settings = {}, elements = {}, onUpdate = () => {} } = {}) {
  const context = {
    console,
    PAGES: {},
    API: {
      settings: {
        get: async () => ({ success: true, settings }),
        update: async payload => {
          onUpdate(payload);
          return { success: true };
        }
      }
    },
    document: {
      getElementById: id => elements[id] || null
    },
    toast() {}
  };
  context.window = context;
  context.globalThis = context;
  vm.runInNewContext(formatterSource, context);
  vm.runInNewContext(backofficePosSource, context);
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
  assert.match(text, /Scan QR Loyalty kami/);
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

test('shared receipt formatter derives queue number from receipt number when missing', () => {
  const context = { module: { exports: {} }, globalThis: {} };
  context.globalThis = context;
  vm.runInNewContext(formatterSource, context);
  const cashierLines = context.module.exports.renderLines({
    no: 'SNY-20260708-0042',
    cashier: 'Kasir',
    total: 1,
    items: []
  }, {});
  const kitchenLines = context.module.exports.renderLines({
    no: 'SNY-20260708-0042',
    cashier: 'Kasir',
    total: 1,
    items: []
  }, { kitchenReceipt: true });

  assert.match(cashierLines.join('\n'), /Queue No:\s+42/);
  assert.match(kitchenLines.join('\n'), /Queue No:\s+42/);
});

test('shared receipt formatter hides empty table and supports table_number', () => {
  const context = { module: { exports: {} }, globalThis: {} };
  context.globalThis = context;
  vm.runInNewContext(formatterSource, context);

  const noTable = context.module.exports.renderLines({ type: 'dine', table_number: '', items: [] }, {});
  const withTable = context.module.exports.renderLines({ type: 'dine', table_number: 'T09', items: [] }, {});

  assert.match(noTable.join('\n'), /\* Dine In \*/);
  assert.doesNotMatch(noTable.join('\n'), /Meja/);
  assert.match(withTable.join('\n'), /\* Dine In - Meja T09 \*/);
});

test('shared receipt formatter renders delivery labels and notes on thermal lines', () => {
  const context = { module: { exports: {} }, globalThis: {} };
  context.globalThis = context;
  vm.runInNewContext(formatterSource, context);
  const lines = context.module.exports.renderLines({
    no: 'SNY-20260704-0007',
    cashier: 'Ahmad',
    type: 'shopeefood',
    table: 'ShopeeFood',
    deliveryNote: 'Driver PIN 34',
    total: 79200,
    method: 'ShopeeFood',
    items: [{ name: 'Ayam Bakar', qty: 1, price: 60000, total: 60000, notes: 'Sangat Pedas' }]
  }, { receiptFooter: 'TEST' });
  const text = lines.join('\n');

  assert.match(text, /\* ShopeeFood \*/);
  assert.doesNotMatch(text, /Dine In - Meja ShopeeFood/);
  assert.match(text, /\+ Sangat Pedas/);
  assert.match(text, /Catatan: Driver PIN 34/);
});

test('shared receipt formatter keeps kitchen receipts simple', () => {
  const context = { module: { exports: {} }, globalThis: {} };
  context.globalThis = context;
  vm.runInNewContext(formatterSource, context);
  const lines = context.module.exports.renderLines({
    no: 'K-1',
    cashier: 'Ahmad',
    type: 'dine',
    table: 'T07',
    subtotal: 56000,
    tax: 6160,
    service: 2800,
    total: 64960,
    method: 'Tunai',
    items: [{ name: 'Ayam Bakar', qty: 2, price: 28000, total: 56000, notes: 'Pedas' }]
  }, {
    kitchenReceipt: true,
    receiptName: 'Kitchen Receipt',
    receiptAddress: 'Jl. Kitchen No. 7',
    receiptPhone: '08123456789',
    receiptFooter: 'Footer kasir',
    receiptLoyalty: true,
    receiptLoyaltyText: 'Scan QR Loyalty kami'
  });
  const text = lines.join('\n');

  assert.match(text, /Kitchen Receipt/);
  assert.match(text, /Receipt\s+K-1/);
  assert.match(text, /Ayam Bakar/);
  assert.match(text, /\n2x\n/);
  assert.match(text, /\+ Pedas/);
  assert.doesNotMatch(text, /28\.000|56\.000|64\.960|Subtotal|TOTAL|Tunai/);
  assert.doesNotMatch(text, /Meja|T07|Jl\. Kitchen|08123456789|Footer kasir|Scan QR/);
});

test('shared receipt paper hides logo and promo assets on kitchen receipts', () => {
  const context = { module: { exports: {} }, globalThis: {} };
  context.globalThis = context;
  vm.runInNewContext(formatterSource, context);
  const html = context.module.exports.renderPaper({
    no: 'K-2',
    items: [{ name: 'Ayam Bakar', qty: 1, price: 28000, total: 28000 }]
  }, {
    kitchenReceipt: true,
    receiptLogo: 'data:image/png;base64,TE9HTw==',
    receiptQr: 'data:image/png;base64,UVI=',
    receiptLoyalty: true,
    receiptLoyaltyText: 'Scan QR Loyalty kami'
  });

  assert.doesNotMatch(html, /Logo Struk|QR Loyalty|data:image\/png|Scan QR/);
  assert.match(html, /Ayam Bakar/);
});

test('POS printer skips receipt images for kitchen receipts', async () => {
  const printer = loadPrinter();
  let imageLoads = 0;
  printer.loadReceiptImage = async () => {
    imageLoads += 1;
    return { naturalWidth: 1, naturalHeight: 1, width: 1, height: 1 };
  };

  await printer.getPrintDataWithImages({
    no: 'K-3',
    items: [{ name: 'Ayam Bakar', qty: 1, price: 28000, total: 28000 }]
  }, {
    kitchenReceipt: true,
    receiptLogo: 'data:image/png;base64,TE9HTw==',
    receiptQr: 'data:image/png;base64,UVI=',
    receiptLoyalty: true
  });

  assert.equal(imageLoads, 0);
});

test('shared receipt formatter wraps long promo text for thermal paper width', () => {
  const context = { module: { exports: {} }, globalThis: {} };
  context.globalThis = context;
  vm.runInNewContext(formatterSource, context);
  const lines = context.module.exports.renderLines({ no: 'R-1', items: [], total: 1 }, {
    receiptWa: true,
    receiptWaText: 'WhatsApp kami untuk order berikutnya',
    receiptFooter: "it ain't TASTY if it ain't NASHTY"
  });

  assert.equal(lines.every(line => line.length <= 32), true);
  assert.equal(lines.some(line => line.includes('berikutnya')), true);
});

test('shared thermal report rows keep values right aligned within 32 columns', () => {
  const context = { module: { exports: {} }, globalThis: {} };
  context.globalThis = context;
  vm.runInNewContext(formatterSource, context);

  const formatter = context.module.exports;
  const shortRow = formatter.reportRow('Gross Sales', 'Rp 2.865.000');
  const longRow = formatter.reportRow('Total Potongan Pembayaran', 'Rp 150.470');

  assert.deepEqual(Array.from(shortRow), ['Gross Sales         Rp 2.865.000']);
  assert.deepEqual(Array.from(longRow), ['Total Potongan Pembayaran', '                      Rp 150.470']);
  assert.equal([...shortRow, ...longRow].every(line => line.length <= 32), true);
  assert.equal(shortRow[0].endsWith('Rp 2.865.000'), true);
  assert.equal(longRow.at(-1).endsWith('Rp 150.470'), true);
});

test('shared receipt formatter uses transaction tax/service rates and hides inactive fees', () => {
  const context = { module: { exports: {} }, globalThis: {} };
  context.globalThis = context;
  vm.runInNewContext(formatterSource, context);
  const lines = context.module.exports.renderLines({
    no: 'R-FEE',
    items: [],
    subtotal: 100000,
    tax: 12000,
    taxRate: 12,
    service: 0,
    serviceRate: 7,
    total: 112000
  }, { taxRate: 11, serviceCharge: 5 });
  const text = lines.join('\n');

  assert.match(text, /Pajak 12%\s+12\.000/);
  assert.doesNotMatch(text, /Service/);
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

test('shared receipt paper renders uploaded logo, loyalty, review, and WhatsApp QR assets', () => {
  const context = { module: { exports: {} }, globalThis: {} };
  context.globalThis = context;
  vm.runInNewContext(formatterSource, context);
  const logo = 'data:image/png;base64,TE9HTw==';
  const qr = 'data:image/png;base64,UVI=';
  const reviewQr = 'data:image/png;base64,UkVWSUVX';
  const waQr = 'data:image/png;base64,V0E=';
  const html = context.module.exports.renderPaper({
    no: '20260703-0001',
    cashier: 'System',
    total: 12000,
    items: []
  }, {
    receiptLogo: logo,
    receiptQr: qr,
    receiptReviewQr: reviewQr,
    receiptWaQr: waQr,
    receiptLoyaltyText: 'Scan QR Loyalty kami',
    receiptReviewText: 'Review kami di Google ya',
    receiptWaText: 'WhatsApp kami untuk order berikutnya',
    receiptLoyalty: true,
    receiptReview: true,
    receiptWa: true
  });
  const lines = context.module.exports.renderLines({ no: '20260703-0001', items: [] }, {
    receiptLogo: logo,
    receiptQr: qr,
    receiptReviewQr: reviewQr,
    receiptWaQr: waQr,
    receiptLoyaltyText: 'Scan QR Loyalty kami',
    receiptReviewText: 'Review kami di Google ya',
    receiptWaText: 'WhatsApp kami untuk order berikutnya',
    receiptLoyalty: true,
    receiptReview: true,
    receiptWa: true
  });

  assert.match(html, /alt="Logo Struk"/);
  assert.match(html, /alt="QR Loyalty"/);
  assert.match(html, /alt="QR Google Review"/);
  assert.match(html, /alt="QR WhatsApp"/);
  assert.match(html, /data:image\/png;base64,TE9HTw==/);
  assert.match(html, /data:image\/png;base64,UVI=/);
  assert.match(html, /data:image\/png;base64,UkVWSUVX/);
  assert.match(html, /data:image\/png;base64,V0E=/);
  assert.ok(html.indexOf('Scan QR Loyalty kami') < html.indexOf('data:image/png;base64,UVI='));
  assert.ok(html.indexOf('Review kami di Google ya') < html.indexOf('data:image/png;base64,UkVWSUVX'));
  assert.ok(html.indexOf('WhatsApp kami untuk order berikutnya') < html.indexOf('data:image/png;base64,V0E='));
  assert.equal(lines.some(line => line.includes('data:image')), false);
  assert.equal(lines.some(line => line.includes('Scan QR Loyalty kami')), true);
  assert.equal(lines.some(line => line.includes('Review kami di Google ya')), true);
  assert.equal(lines.some(line => line.includes('WhatsApp kami untuk order')), true);
  assert.equal(lines.some(line => line.includes('berikutnya')), true);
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

test('POS printer can restore a saved Bluetooth printer slot without opening picker', async () => {
  const context = loadPrinterContext();
  let requestedPicker = false;
  context.window.NashtyPrinter = { printer: {
    bluetoothDevice: null,
    bluetoothPrinters: {},
    connectSavedBluetooth: async slot => {
      assert.equal(slot, 'receipt');
      context.window.NashtyPrinter.printer.bluetoothDevice = { name: 'Saved Printer' };
      context.window.NashtyPrinter.printer.bluetoothPrinters.receipt = { characteristic: {} };
      return 'Saved Printer';
    },
    connectBluetooth: async () => { requestedPicker = true; }
  } };

  const restored = await context.window.printer.autoConnectSavedBluetooth('receipt');

  assert.equal(restored, 1);
  assert.equal(requestedPicker, false);
  assert.equal(JSON.stringify(context.window.printer.connectedPrinters()), JSON.stringify([
    { slot: 'receipt', label: 'Printer 1 - Client Receipt', transport: 'bluetooth' }
  ]));
});

test('POS printer tries saved Bluetooth before asking the user to connect', async () => {
  const context = loadPrinterContext();
  let requestedPicker = false;
  let printed = null;
  context.window.NashtyPrinter = { printer: {
    capabilities: { bluetooth: true },
    bluetoothDevice: null,
    bluetoothPrinters: {},
    usbPrinters: {},
    connectSavedBluetooth: async () => {
      context.window.NashtyPrinter.printer.bluetoothDevice = { name: 'Saved Printer' };
      context.window.NashtyPrinter.printer.bluetoothPrinters.receipt = { characteristic: {} };
      return 'Saved Printer';
    },
    connectBluetooth: async () => { requestedPicker = true; },
    printBytes: async (bytes, options) => { printed = { bytes, options }; }
  } };

  const ok = await context.window.printer.printText('Auto report', 'receipt');

  assert.equal(ok, true);
  assert.equal(requestedPicker, false);
  assert.equal(printed.options.transport, 'bluetooth');
  assert.equal(printed.options.slot, 'receipt');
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

test('POS printer uses kitchen receipt settings for the kitchen printer slot', async () => {
  const context = loadPrinterContext();
  let settingsSource = '';
  let printed = null;
  context.window.NashtyPrinter = { printer: {
    bluetoothPrinters: {},
    usbPrinters: { kitchen: {} },
    printBytes: async (bytes, options) => { printed = { text: new TextDecoder().decode(bytes), options }; }
  } };
  context.window.API = { settings: {
    getReceiptSettings: async () => ({ receiptName: 'Kasir Receipt' }),
    getKitchenReceiptSettings: async () => {
      settingsSource = 'kitchen';
      return { receiptName: 'Kitchen Receipt' };
    }
  } };
  context.window.printer.printerSlots.kitchen.transport = 'usb';

  const ok = await context.window.printer.printReceipt({ no: 'R-2', items: [], total: 1 }, 'kitchen');

  assert.equal(ok, true);
  assert.equal(settingsSource, 'kitchen');
  assert.equal(printed.options.slot, 'kitchen');
  assert.match(printed.text, /Kitchen Receipt/);
  assert.doesNotMatch(printed.text, /Kasir Receipt/);
});

test('POS printer prints the configured number of receipt copies', async () => {
  const context = loadPrinterContext();
  const printed = [];
  context.window.NashtyPrinter = { printer: {
    bluetoothPrinters: { receipt: { characteristic: {} } },
    usbPrinters: {},
    printBytes: async (bytes, options) => { printed.push({ text: new TextDecoder().decode(bytes), options }); }
  } };
  context.window.API = { settings: {
    getReceiptSettings: async () => ({ receiptName: 'Kasir Receipt', receiptCopies: '2' })
  } };
  context.window.printer.printerSlots.receipt.transport = 'bluetooth';

  const ok = await context.window.printer.printReceipt({ no: 'R-COPY', items: [], total: 1 }, 'receipt');

  assert.equal(ok, true);
  assert.equal(printed.length, 2);
  assert.equal(printed.every(job => job.options.slot === 'receipt'), true);
  assert.equal(printed.every(job => /Kasir Receipt/.test(job.text)), true);
  assert.doesNotMatch(printed[0].text, /THIS IS A COPY/);
  assert.match(printed[1].text, /THIS IS A COPY/);
});

test('receipt and kitchen reprints share the order but track copy status separately', async () => {
  const context = loadPrinterContext();
  const printed = [];
  context.window.NashtyPrinter = { printer: {
    bluetoothPrinters: { receipt: { characteristic: {} } },
    usbPrinters: { kitchen: {} },
    printBytes: async (bytes, options) => { printed.push({ text: new TextDecoder().decode(bytes), options }); }
  } };
  context.window.API = { settings: {
    getReceiptSettings: async () => ({ receiptName: 'Kasir Receipt', receiptCopies: '1' }),
    getKitchenReceiptSettings: async () => ({ receiptName: 'Kitchen Receipt', receiptCopies: '1' })
  } };
  context.window.printer.printerSlots.receipt.transport = 'bluetooth';
  context.window.printer.printerSlots.kitchen.transport = 'usb';
  const order = {
    no: 'SNY-20260712-0023',
    member: 'Octya',
    items: [{ name: 'Nashville Creamy Mushroom', qty: 1, price: 62000, total: 62000 }],
    total: 62000
  };

  await context.window.printer.printReceipt(order, 'receipt');
  await context.window.printer.printReceipt(order, 'kitchen');
  await context.window.printer.printReceipt(order, 'receipt');
  await context.window.printer.printReceipt(order, 'kitchen');

  assert.deepEqual(printed.map(job => job.options.slot), ['receipt', 'kitchen', 'receipt', 'kitchen']);
  assert.doesNotMatch(printed[0].text, /THIS IS A COPY/);
  assert.doesNotMatch(printed[1].text, /THIS IS A COPY/);
  assert.match(printed[2].text, /THIS IS A COPY/);
  assert.match(printed[3].text, /THIS IS A COPY/);
  assert.equal(printed.every(job => /Member\s+Octya/.test(job.text)), true);
});

test('receipt reprint status survives a POS page reload', async () => {
  const localStorage = createMemoryStorage();
  const printOnce = async () => {
    const context = loadPrinterContext({ localStorage });
    let text = '';
    context.window.NashtyPrinter = { printer: {
      bluetoothPrinters: { receipt: { characteristic: {} } },
      usbPrinters: {},
      printBytes: async bytes => { text = new TextDecoder().decode(bytes); }
    } };
    context.window.API = { settings: {
      getReceiptSettings: async () => ({ receiptName: 'Kasir Receipt', receiptCopies: '1' })
    } };
    context.window.printer.printerSlots.receipt.transport = 'bluetooth';
    await context.window.printer.printReceipt({ no: 'SNY-RELOAD-0001', items: [], total: 1 }, 'receipt');
    return text;
  };

  const firstPrint = await printOnce();
  const printAfterReload = await printOnce();

  assert.doesNotMatch(firstPrint, /THIS IS A COPY/);
  assert.match(printAfterReload, /THIS IS A COPY/);
});

test('deployment printer also marks its second configured receipt copy', async () => {
  const context = loadPrinterContext({
    formatterSource: deployedFormatterSource,
    printerSource: deployedPrinterSource,
  });
  const printed = [];
  context.window.NashtyPrinter = { printer: {
    bluetoothPrinters: { receipt: { characteristic: {} } },
    usbPrinters: {},
    printBytes: async (bytes, options) => { printed.push({ text: new TextDecoder().decode(bytes), options }); }
  } };
  context.window.API = { settings: {
    getReceiptSettings: async () => ({ receiptName: 'Kasir Receipt', receiptCopies: '2' })
  } };
  context.window.printer.printerSlots.receipt.transport = 'bluetooth';

  await context.window.printer.printReceipt({ no: 'SNY-DEPLOY-COPY-0001', items: [], total: 1 }, 'receipt');

  assert.equal(printed.length, 2);
  assert.doesNotMatch(printed[0].text, /THIS IS A COPY/);
  assert.match(printed[1].text, /THIS IS A COPY/);
});

test('POS printer can send text reports as ESC/POS bytes', async () => {
  const context = loadPrinterContext();
  let printed = null;
  context.window.NashtyPrinter = { printer: {
    bluetoothPrinters: { receipt: { characteristic: {} } },
    usbPrinters: {},
    printBytes: async (bytes, options) => { printed = { text: new TextDecoder().decode(bytes), options }; }
  } };
  context.window.printer.printerSlots.receipt.transport = 'bluetooth';

  const ok = await context.window.printer.printText('Nashty Report :\nCash : Rp 10.000', 'receipt');

  assert.equal(ok, true);
  assert.equal(printed.options.slot, 'receipt');
  assert.equal(printed.options.transport, 'bluetooth');
  assert.equal(printed.text.charCodeAt(0), 0x1b);
  assert.match(printed.text, /Nashty Report :\nCash : Rp 10\.000/);
});

test('POS printer encodes receipt images as ESC/POS raster bytes', () => {
  const printer = loadPrinter();
  const rgba = new Uint8ClampedArray([
    0, 0, 0, 255,
    255, 255, 255, 255,
    0, 0, 0, 255,
    255, 255, 255, 255,
    0, 0, 0, 255,
    255, 255, 255, 255,
    0, 0, 0, 255,
    255, 255, 255, 255
  ]);
  const bytes = printer.rasterImageDataToEscpos(rgba, 8, 1);

  assert.equal(bytes[0], 0x1b);
  assert.equal(bytes[1], 0x61);
  assert.equal(bytes[2], 0x01);
  assert.equal(bytes[3], 0x1d);
  assert.equal(bytes[4], 0x76);
  assert.equal(bytes[5], 0x30);
  assert.equal(bytes[7], 0x01);
  assert.equal(bytes[9], 0x01);
  assert.equal(bytes[11], 0xaa);
  assert.equal(bytes.at(-3), 0x1b);
  assert.equal(bytes.at(-2), 0x61);
  assert.equal(bytes.at(-1), 0x00);
});

test('POS printer keeps receipt logos within a compact 160x80 raster budget', async () => {
  const context = loadPrinterContext();
  const imageOptions = [];
  context.window.printer.receiptImageBytes = async (_src, options) => {
    imageOptions.push(options);
    return Uint8Array.of(0x01);
  };

  await context.window.printer.getPrintDataWithImages({ no: 'R-LOGO', items: [] }, {
    receiptLogo: 'data:image/png;base64,TE9HTw=='
  });

  assert.equal(imageOptions[0].maxWidth, 160);
  assert.equal(imageOptions[0].maxHeight, 80);
});

test('POS printer preserves logo aspect ratio when applying a height limit', async () => {
  const context = loadPrinterContext();
  const canvas = {
    width: 0,
    height: 0,
    getContext() {
      return {
        fillRect() {},
        drawImage() {},
        getImageData: () => ({ data: new Uint8ClampedArray(canvas.width * canvas.height * 4) })
      };
    }
  };
  context.Image = function Image() {};
  context.document.createElement = () => canvas;
  context.window.printer.loadReceiptImage = async () => ({ naturalWidth: 400, naturalHeight: 400 });

  const bytes = await context.window.printer.receiptImageBytes('data:image/png;base64,TE9HTw==', {
    maxWidth: 160,
    maxHeight: 80
  });

  assert.equal(bytes[7], 10, '80 pixels should use 10 raster bytes per row');
  assert.equal(bytes[9], 80, 'height should be capped at 80 pixels');
});

test('POS printer keeps QR codes at the scan-safe 192px square budget', async () => {
  const context = loadPrinterContext();
  const imageOptions = [];
  context.window.printer.receiptImageBytes = async (_src, options) => {
    imageOptions.push(options);
    return Uint8Array.of(0x01);
  };

  await context.window.printer.getPrintDataWithImages({ no: 'R-QR', items: [] }, {
    receiptLoyalty: true,
    receiptQr: 'data:image/png;base64,UVI='
  });

  const qrOptions = imageOptions.find(options => options.square === true);
  assert.equal(qrOptions.maxWidth, 192);
  assert.equal(qrOptions.square, true);
});

test('POS printer disables canvas smoothing for sharp QR modules', async () => {
  const context = loadPrinterContext();
  const canvasContext = {
    imageSmoothingEnabled: true,
    fillRect() {},
    drawImage() {},
    getImageData: () => ({ data: new Uint8ClampedArray(192 * 192 * 4) })
  };
  const canvas = { width: 0, height: 0, getContext: () => canvasContext };
  context.Image = function Image() {};
  context.document.createElement = () => canvas;
  context.window.printer.loadReceiptImage = async () => ({ naturalWidth: 256, naturalHeight: 256 });

  await context.window.printer.receiptImageBytes('data:image/png;base64,UVI=', {
    maxWidth: 192,
    square: true
  });

  assert.equal(canvasContext.imageSmoothingEnabled, false);
});

test('backoffice receipt settings expose logo and QR upload controls', () => {
  assert.match(backofficePosSource, /id="receiptLogoFile"/);
  assert.match(backofficePosSource, /id="receiptQrFile"/);
  assert.match(backofficePosSource, /id="receiptReviewQrFile"/);
  assert.match(backofficePosSource, /id="receiptWaQrFile"/);
  assert.match(backofficePosSource, /receiptLogo: document\.getElementById\('receiptLogo'\)\.value/);
  assert.match(backofficePosSource, /receiptQr: document\.getElementById\('receiptQr'\)\.value/);
  assert.match(backofficePosSource, /receiptReviewQr: document\.getElementById\('receiptReviewQr'\)\.value/);
  assert.match(backofficePosSource, /receiptWaQr: document\.getElementById\('receiptWaQr'\)\.value/);
});

test('backoffice exposes separate kitchen receipt settings page', () => {
  assert.match(backofficePosSource, /PAGES\['pos-kitchen-receipt'\]/);
  assert.match(backofficePosSource, /kitchenReceiptName: document\.getElementById\('receiptName'\)\.value/);
  assert.doesNotMatch(backofficePosSource, /kitchenReceiptWa: document\.getElementById\('receiptWa'\)\.checked/);
  assert.doesNotMatch(backofficePosSource, /kitchenReceiptQr: document\.getElementById\('receiptQr'\)\.value/);
});

test('backoffice kitchen receipt page hides logo and promo controls', async () => {
  const context = loadBackofficePosContext({
    settings: {
      kitchenReceiptName: 'Kitchen Receipt',
      kitchenReceiptCopies: '2',
      receiptLogo: 'data:image/png;base64,TE9HTw==',
      receiptQr: 'data:image/png;base64,UVI=',
      receiptLoyalty: true,
      receiptLoyaltyText: 'Scan QR Loyalty kami'
    }
  });

  const html = await context.PAGES['pos-kitchen-receipt']();

  assert.match(html, /Pengaturan Struk Kitchen/);
  assert.match(html, /id="receiptCopies"/);
  assert.doesNotMatch(html, /id="receiptLogoFile"|id="receiptQrFile"|id="receiptReviewQrFile"|id="receiptWaQrFile"/);
  assert.doesNotMatch(html, /QR Loyalty Bawah|QR Google Review|QR WhatsApp|Teks QR Loyalty|Scan QR Loyalty kami/);
});

test('backoffice receipt previews include queue number for cashier and kitchen', async () => {
  const context = loadBackofficePosContext();

  const cashierHtml = await context.PAGES['pos-receipt']();
  const kitchenHtml = await context.PAGES['pos-kitchen-receipt']();

  assert.match(cashierHtml, /Queue No:\s+1/);
  assert.match(kitchenHtml, /Queue No:\s+1/);
});

test('backoffice kitchen receipt save only persists printed kitchen settings', async () => {
  let saved = null;
  const element = (value = '', checked = false) => ({ value, checked });
  const elements = {
    receiptName: element('Kitchen Receipt'),
    receiptCity: element('Surabaya'),
    receiptPhone: element('031'),
    receiptAddress: element('Kitchen address'),
    receiptFooter: element('Kitchen footer'),
    receiptCopies: element('3'),
    'page-area': { innerHTML: '' }
  };
  const context = loadBackofficePosContext({
    elements,
    onUpdate: payload => { saved = payload; }
  });
  await context.PAGES['pos-kitchen-receipt']();

  await context.window.saveKitchenReceipt();

  assert.equal(JSON.stringify(saved), JSON.stringify({
    kitchenReceiptName: 'Kitchen Receipt',
    kitchenReceiptCity: 'Surabaya',
    kitchenReceiptPhone: '031',
    kitchenReceiptAddress: 'Kitchen address',
    kitchenReceiptFooter: 'Kitchen footer',
    kitchenReceiptCopies: '3'
  }));
});
