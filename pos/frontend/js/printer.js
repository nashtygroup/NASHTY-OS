class ThermalPrinter {
  constructor() {
    this.device = null;
    this.transport = 'bluetooth';
    this.encoder = new TextEncoder();
    this.printerSlots = {
      receipt: { label: 'Printer 1 - Client Receipt', transport: null },
      kitchen: { label: 'Printer 2 - Checker Kitchen', transport: null }
    };
    this.printCounts = this.loadPrintCounts();
  }

  async connect(transport = 'bluetooth', slot = 'receipt') {
    try {
      if (!window.NashtyPrinter) throw new Error('Modul printer belum tersedia');
      const adapter = window.NashtyPrinter.printer;
      const name = transport === 'usb'
        ? await adapter.connectUsb(slot)
        : await adapter.connectBluetooth(slot);
      this.device = transport === 'usb' ? adapter.usbDevice : adapter.bluetoothDevice;
      this.transport = transport;
      this.printerSlots[slot].transport = transport;
      toast(`${this.printerSlots[slot].label} terhubung: ${name}`, 'success');
      this.refreshPrinterModals();
      return true;
    } catch (err) {
      console.error(err);
      toast('Gagal menghubungkan printer: ' + err.message, 'err');
      return false;
    }
  }

  connectedTransports() {
    return [...new Set(this.connectedPrinters().map(item => item.transport))];
  }

  isSlotConnected(adapter, slot, transport) {
    if (transport === 'usb') {
      if (typeof adapter?.isUsbConnected === 'function') return adapter.isUsbConnected(slot);
      const device = adapter?.usbPrinters?.[slot];
      return Boolean(device && (typeof device.opened !== 'boolean' || device.opened));
    }
    if (typeof adapter?.isBluetoothConnected === 'function') return adapter.isBluetoothConnected(slot);
    const connection = adapter?.bluetoothPrinters?.[slot];
    if (!connection?.characteristic) return false;
    return !connection.device?.gatt || connection.device.gatt.connected === true;
  }

  connectedPrinters() {
    const adapter = window.NashtyPrinter?.printer;
    return Object.entries(this.printerSlots)
      .filter(([slot, meta]) => meta.transport && this.isSlotConnected(adapter, slot, meta.transport))
      .map(([slot, meta]) => ({ slot, label: meta.label, transport: meta.transport }));
  }

  async print(data, transport = this.transport, slot = 'default') {
    try {
      if (!window.NashtyPrinter) throw new Error('Modul printer belum tersedia');
      await window.NashtyPrinter.printer.printBytes(data, { transport, slot });
      return true;
    } catch (err) {
      console.error('Print error:', err);
      toast('Gagal mencetak: ' + err.message, 'err');
      return false;
    }
  }

  async autoConnectSavedBluetooth(slot) {
    const adapter = window.NashtyPrinter?.printer;
    if (!adapter || typeof adapter.connectSavedBluetooth !== 'function') return 0;
    const slots = slot ? [slot] : Object.keys(this.printerSlots);
    let connected = 0;
    for (const targetSlot of slots) {
      if (this.isSlotConnected(adapter, targetSlot, 'bluetooth')) continue;
      try {
        const name = await adapter.connectSavedBluetooth(targetSlot);
        if (!name) continue;
        this.device = adapter.bluetoothDevice;
        this.transport = 'bluetooth';
        this.printerSlots[targetSlot].transport = 'bluetooth';
        connected += 1;
      } catch (err) {
        console.warn('Bluetooth printer auto-connect failed:', err);
      }
    }
    if (connected) this.refreshPrinterModals();
    return connected;
  }

  async autoConnectSavedUsb(slot) {
    const adapter = window.NashtyPrinter?.printer;
    if (!adapter || typeof adapter.connectSavedUsb !== 'function') return 0;
    const slots = slot ? [slot] : Object.keys(this.printerSlots);
    let connected = 0;
    for (const targetSlot of slots) {
      if (this.isSlotConnected(adapter, targetSlot, 'usb')) continue;
      try {
        const name = await adapter.connectSavedUsb(targetSlot);
        if (!name) continue;
        this.device = adapter.usbDevice;
        this.transport = 'usb';
        this.printerSlots[targetSlot].transport = 'usb';
        connected += 1;
      } catch (err) {
        console.warn('USB printer auto-connect failed:', err);
      }
    }
    if (connected) this.refreshPrinterModals();
    return connected;
  }

  async autoConnectSavedPrinter(slot) {
    const adapter = window.NashtyPrinter?.printer;
    if (!adapter) return 0;
    const slots = slot ? [slot] : Object.keys(this.printerSlots);
    let connected = 0;
    for (const targetSlot of slots) {
      if (this.connectedPrinters().some(item => item.slot === targetSlot)) continue;
      const preferred = typeof adapter.savedTransport === 'function' ? adapter.savedTransport(targetSlot) : null;
      if (preferred === 'usb') connected += await this.autoConnectSavedUsb(targetSlot);
      else if (preferred === 'bluetooth') connected += await this.autoConnectSavedBluetooth(targetSlot);
      else {
        connected += await this.autoConnectSavedBluetooth(targetSlot);
        if (!this.connectedPrinters().some(item => item.slot === targetSlot)) {
          connected += await this.autoConnectSavedUsb(targetSlot);
        }
      }
    }
    return connected;
  }

  concatBytes(chunks) {
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const output = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.length;
    }
    return output;
  }

  commandBytes(text) {
    return this.encoder.encode(text);
  }

  loadPrintCounts() {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage?.getItem('nashty:receipt-print-counts:v1') : null;
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  savePrintCounts() {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage?.setItem('nashty:receipt-print-counts:v1', JSON.stringify(this.printCounts));
      }
    } catch (_) {
      // In-memory counts still keep direct print and history reprints integrated for this session.
    }
  }

  receiptPrintKey(receipt, slot = 'receipt') {
    const receiptNo = String(receipt?.no ?? receipt?.receiptNo ?? receipt?.receipt_no ?? receipt?.orderNumber ?? receipt?.order_number ?? '').trim();
    return receiptNo ? `${slot}:${receiptNo}` : '';
  }

  receiptPrintCount(receipt, slot = 'receipt') {
    const key = this.receiptPrintKey(receipt, slot);
    if (!key) return 0;
    const count = Number(this.printCounts[key]);
    return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  }

  recordSuccessfulReceiptPrint(receipt, slot = 'receipt') {
    const key = this.receiptPrintKey(receipt, slot);
    if (!key) return;
    this.printCounts[key] = this.receiptPrintCount(receipt, slot) + 1;
    this.savePrintCounts();
  }

  getPrintData(receipt, settings = {}) {
    const ESC = '\x1B';
    const GS = '\x1D';
    const formatter = window.NashtyReceipt;
    if (!formatter) throw new Error('Formatter struk belum tersedia');

    let text = "";
    text += ESC + "@";
    text += formatter.renderLines(receipt, settings).join('\n') + '\n';
    text += GS + "V" + "\x41" + "\x03";
    
    return this.encoder.encode(text);
  }

  async getPrintDataWithImages(receipt, settings = {}) {
    const ESC = '\x1B';
    const GS = '\x1D';
    const formatter = window.NashtyReceipt;
    if (!formatter) throw new Error('Formatter struk belum tersedia');
    const normalized = formatter.normalizeSettings ? formatter.normalizeSettings(settings) : {};
    const kitchenReceipt = settings.kitchenReceipt === true || settings.kitchenReceipt === 'true'
      || settings.receiptKitchen === true || settings.receiptKitchen === 'true'
      || settings.kitchen_receipt === true || settings.kitchen_receipt === 'true';
    const chunks = [this.commandBytes(ESC + '@')];
    const warnings = [];

    if (!kitchenReceipt) {
      const logo = await this.receiptImageBytes(normalized.logo, { maxWidth: 160, maxHeight: 80 });
      if (logo) chunks.push(logo, this.commandBytes('\n'));
      else if (normalized.logo) warnings.push('Logo struk gagal dikonversi untuk printer thermal');
    }

    chunks.push(this.commandBytes(formatter.renderLines(receipt, settings).join('\n') + '\n'));

    const qrImages = kitchenReceipt ? [] : [
      normalized.loyalty && normalized.qr ? ['QR Loyalty', normalized.qr] : null,
      normalized.review && normalized.reviewQr ? ['QR Google Review', normalized.reviewQr] : null,
      normalized.wa && normalized.waQr ? ['QR WhatsApp', normalized.waQr] : null
    ].filter(Boolean);

    for (const [label, src] of qrImages) {
      const image = await this.receiptImageBytes(src, { maxWidth: 192, square: true });
      if (image) chunks.push(this.commandBytes('\n'), image, this.commandBytes('\n'));
      else warnings.push(`${label} gagal dikonversi untuk printer thermal`);
    }

    if (warnings.length) console.warn('Receipt image print warnings:', warnings);
    chunks.push(this.commandBytes('\n' + GS + 'V' + '\x41' + '\x03'));
    return this.concatBytes(chunks);
  }

  async receiptImageBytes(src, options = {}) {
    if (!src || typeof Image === 'undefined' || typeof document === 'undefined') return null;
    try {
      const image = await this.loadReceiptImage(src);
      const canvas = document.createElement('canvas');
      const sourceWidth = image.naturalWidth || image.width;
      const sourceHeight = image.naturalHeight || image.height;
      if (!sourceWidth || !sourceHeight) return null;
      const maxWidth = Math.max(8, options.maxWidth || 384);
      const maxHeight = options.maxHeight ? Math.max(8, options.maxHeight) : Number.POSITIVE_INFINITY;
      const scale = Math.min(1, maxWidth / sourceWidth, maxHeight / sourceHeight);
      let width = Math.max(8, Math.round(sourceWidth * scale));
      let height = Math.max(8, Math.round(sourceHeight * scale));
      if (options.square) {
        const size = Math.min(maxWidth, Math.max(width, height));
        width = size;
        height = size;
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      if (options.square) ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      const drawWidth = options.square ? Math.round(sourceWidth * Math.min(width / sourceWidth, height / sourceHeight)) : width;
      const drawHeight = options.square ? Math.round(sourceHeight * Math.min(width / sourceWidth, height / sourceHeight)) : height;
      ctx.drawImage(image, Math.floor((width - drawWidth) / 2), Math.floor((height - drawHeight) / 2), drawWidth, drawHeight);
      const rgba = ctx.getImageData(0, 0, width, height).data;
      return this.rasterImageDataToEscpos(rgba, width, height);
    } catch (error) {
      console.warn('Failed to convert receipt image for thermal print:', error);
      return null;
    }
  }

  loadReceiptImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Gambar struk tidak bisa dimuat'));
      if (!String(src).startsWith('data:')) img.crossOrigin = 'anonymous';
      img.src = src;
    });
  }

  rasterImageDataToEscpos(rgba, width, height) {
    const ESC = '\x1B';
    const GS = '\x1D';
    const bytesPerRow = Math.ceil(width / 8);
    const raster = new Uint8Array(bytesPerRow * height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const pixel = (y * width + x) * 4;
        const alpha = rgba[pixel + 3];
        const luminance = (rgba[pixel] * 0.299) + (rgba[pixel + 1] * 0.587) + (rgba[pixel + 2] * 0.114);
        if (alpha > 127 && luminance < 170) {
          raster[(y * bytesPerRow) + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
    }
    return this.concatBytes([
      this.commandBytes(ESC + 'a' + '\x01'),
      Uint8Array.from([0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, (bytesPerRow >> 8) & 0xff, height & 0xff, (height >> 8) & 0xff]),
      raster,
      this.commandBytes(ESC + 'a' + '\x00')
    ]);
  }

  getTextPrintData(text) {
    const ESC = '\x1B';
    const GS = '\x1D';
    return this.encoder.encode(ESC + '@' + String(text || '') + '\n\n' + GS + 'V' + '\x41' + '\x03');
  }

  async printText(text, slot = 'receipt') {
    let slotPrinter = this.connectedPrinters().find(item => item.slot === slot);
    if (!slotPrinter) {
      await this.autoConnectSavedPrinter(slot);
      slotPrinter = this.connectedPrinters().find(item => item.slot === slot);
    }
    if (!slotPrinter) {
      toast(`${this.printerSlots[slot]?.label || 'Printer'} belum terhubung`, 'err');
      return false;
    }
    const ok = await this.print(this.getTextPrintData(text), slotPrinter.transport, slotPrinter.slot);
    if (ok) toast('Laporan dikirim ke printer', 'success');
    return ok;
  }

  async printReceipt(receipt, slot) {
    let connectedPrinters = this.connectedPrinters();
    if (connectedPrinters.length === 0) {
      await this.autoConnectSavedPrinter(slot || 'receipt');
      connectedPrinters = this.connectedPrinters();
    }
    if (connectedPrinters.length === 0) {
      const capabilities = window.NashtyPrinter?.printer.capabilities || {};
      const preferred = capabilities.bluetooth ? 'bluetooth' : 'usb';
      await this.connect(preferred, slot || 'receipt');
      connectedPrinters = this.connectedPrinters();
    }
    const slotPrinter = slot ? connectedPrinters.find(item => item.slot === slot) : null;
    if (slot && !slotPrinter) {
      toast(`${this.printerSlots[slot]?.label || 'Printer'} belum terhubung`, 'err');
      return false;
    }
    const transports = this.connectedTransports();
    if (connectedPrinters.length || transports.length || slotPrinter) {
       // Fetch receipt settings from backend
       let settings = {};
       try {
         settings = slot === 'kitchen' && API.settings.getKitchenReceiptSettings
           ? await API.settings.getKitchenReceiptSettings()
           : await API.settings.getReceiptSettings();
         if (slot === 'kitchen') settings.kitchenReceipt = true;
         console.log('📄 Receipt settings loaded:', settings);
       } catch (err) {
         console.warn('⚠️ Failed to load receipt settings, using defaults:', err);
       }
       
       const targets = slotPrinter ? [slotPrinter] : (connectedPrinters.length ? connectedPrinters : transports.map(t => ({ transport: t, slot: 'default' })));
       const copies = Math.max(1, Math.min(3, Number.parseInt(settings.receiptCopies ?? settings.receipt_copies ?? 1, 10) || 1));
       const jobs = targets.flatMap(t => Array.from({ length: copies }, () => t));
       const results = [];
       const dataByCopyStatus = new Map();
       for (const target of jobs) {
         const counterSlot = target.slot === 'default' ? (slot || 'receipt') : target.slot;
         const isCopy = this.receiptPrintCount(receipt, counterSlot) > 0;
         if (!dataByCopyStatus.has(isCopy)) {
           dataByCopyStatus.set(isCopy, await this.getPrintDataWithImages({ ...receipt, isCopy }, settings));
         }
         const ok = await this.print(dataByCopyStatus.get(isCopy), target.transport, target.slot);
         results.push(ok);
         if (ok) this.recordSuccessfulReceiptPrint(receipt, counterSlot);
       }
       if (results.some(Boolean)) toast(`Struk dikirim (${results.filter(Boolean).length} job cetak)`, 'success');
       return results.some(Boolean);
    }
    return false;
  }

  refreshPrinterModals() {
    if (document.getElementById('printer-connect-modal')) showPrinterConnectModal(true);
    if (document.getElementById('receipt-printer-modal')) showReceiptPrinterModal(window.__lastReceiptPrintPayload, true);
    if (document.getElementById('report-printer-modal')) showReportPrinterModal(window.__lastReportPrintPayload, true);
  }
}

window.printer = new ThermalPrinter();
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  const autoConnectPrinters = () => window.printer.autoConnectSavedPrinter();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoConnectPrinters, { once: true });
  else autoConnectPrinters();
}
if (typeof window.addEventListener === 'function') {
  window.addEventListener('nashty-printer-disconnected', () => {
    if (!window.printer.connectedPrinters().length) window.printer.device = null;
    window.printer.refreshPrinterModals();
    toast('Koneksi printer terputus. Hubungkan kembali sebelum mencetak.', 'err');
  });
}

function showPrinterConnectModal(replace = false) {
  document.getElementById('printer-connect-modal')?.remove();
  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.id = 'printer-connect-modal';
  ov.style.zIndex = '12000';
  const adapter = window.NashtyPrinter?.printer;
  const connected = printer.connectedPrinters();
  const slots = Object.entries(printer.printerSlots).map(([slot, meta]) => {
    const live = connected.find(item => item.slot === slot);
    const hasSaved = Boolean(
      (typeof adapter?.hasSavedBluetooth === 'function' && adapter.hasSavedBluetooth(slot)) ||
      (typeof adapter?.hasSavedUsb === 'function' && adapter.hasSavedUsb(slot))
    );
    const status = live ? `Terhubung via ${live.transport.toUpperCase()}` : hasSaved ? 'Tersimpan, tetapi belum tersambung' : 'Belum terhubung';
    return `<div style="border:1px solid var(--brd2);border-radius:12px;padding:12px;background:var(--sf2)">
      <div style="font-size:13px;font-weight:800;color:var(--txt);margin-bottom:3px">${meta.label}</div>
      <div style="font-size:11px;color:var(--txt3);margin-bottom:10px">${status}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <button class="sbtn" onclick="printer.connect('bluetooth','${slot}')">Bluetooth</button>
        <button class="sbtn" onclick="printer.connect('usb','${slot}')">USB</button>
      </div>
    </div>`;
  }).join('');
  ov.innerHTML = `<div class="mo" style="width:390px"><div class="mo-h"><div class="mo-t">Connect Printer</div><div class="mo-x" onclick="document.getElementById('printer-connect-modal')?.remove()">×</div></div><div class="mo-b" style="display:flex;flex-direction:column;gap:10px">${slots}<p style="font-size:12px;color:var(--txt3);line-height:1.4;margin:0">Sambungkan printer sesuai fungsi. Cetak struk nanti bisa dipilih ke printer client atau kitchen.</p></div></div>`;
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
  document.body.appendChild(ov);
}

function showReceiptPrinterModal(receipt, replace = false) {
  if (!receipt) return toast('Belum ada struk untuk dicetak', 'err');
  window.__lastReceiptPrintPayload = receipt;
  document.getElementById('receipt-printer-modal')?.remove();
  const connected = printer.connectedPrinters();
  const slotButtons = Object.entries(printer.printerSlots).map(([slot, meta]) => {
    const isReady = connected.some(item => item.slot === slot);
    return `<button class="btn-new" style="margin:0;background:${isReady ? 'var(--or)' : 'var(--sf3)'};color:${isReady ? '#fff' : 'var(--txt3)'}" ${isReady ? '' : 'disabled'} onclick="printer.printReceipt(window.__lastReceiptPrintPayload,'${slot}')">${meta.label}</button>`;
  }).join('');
  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.id = 'receipt-printer-modal';
  ov.style.zIndex = '11000';
  ov.innerHTML = `<div class="mo" style="width:390px"><div class="mo-h"><div class="mo-t">Cetak Struk</div><div class="mo-x" onclick="document.getElementById('receipt-printer-modal')?.remove()">×</div></div><div class="mo-b" style="display:flex;flex-direction:column;gap:10px">${slotButtons}<button class="sbtn" onclick="showPrinterConnectModal()">Connect Printer</button><p style="font-size:12px;color:var(--txt3);line-height:1.4;margin:0">Modal ini tetap terbuka setelah cetak. Tutup dengan tombol × kalau sudah selesai.</p></div></div>`;
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
  document.body.appendChild(ov);
}

async function printReportFromModal(button = null, reportText = null) {
  const pendingPayload = reportText == null ? window.__lastReportPrintPayload : reportText;
  if (!pendingPayload) return toast('Laporan belum siap dicetak', 'err');
  if (window.__reportPrintInFlight) {
    toast('Laporan sedang dicetak, mohon tunggu...', 'info');
    return window.__reportPrintInFlight;
  }
  const payload = String(pendingPayload);
  const idleLabel = button?.textContent || printer.printerSlots.receipt.label;
  const printJob = (async () => {
    let ok = false;
    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      button.textContent = 'Mencetak Laporan...';
    } else {
      toast('Mencetak laporan thermal...', 'info');
    }
    try {
      ok = await printer.printText(payload, 'receipt');
      if (ok && button) button.textContent = 'Laporan Terkirim';
      return ok;
    } catch (error) {
      console.error('Report print error:', error);
      toast('Gagal mencetak laporan: ' + error.message, 'err');
      return false;
    } finally {
      if (button) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        if (!ok) button.textContent = idleLabel;
      }
    }
  })();
  window.__reportPrintInFlight = printJob;
  try {
    return await printJob;
  } finally {
    if (window.__reportPrintInFlight === printJob) window.__reportPrintInFlight = null;
  }
}

async function connectAndPrintReport(transport, button = null) {
  if (!window.__lastReportPrintPayload) return toast('Laporan belum siap dicetak', 'err');
  const activeOperation = window.__reportRequestInFlight || window.__reportPrintInFlight;
  if (activeOperation) {
    toast('Permintaan cetak laporan sedang diproses...', 'info');
    return activeOperation;
  }
  if (window.__reportConnectInFlight) {
    toast('Printer sedang dihubungkan, mohon tunggu...', 'info');
    return window.__reportConnectInFlight;
  }
  const payload = String(window.__lastReportPrintPayload);
  const idleLabel = button?.textContent || '';
  const connectJob = (async () => {
    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      button.textContent = transport === 'usb' ? 'Menghubungkan USB...' : 'Menghubungkan Bluetooth...';
    }
    try {
      const connected = await printer.connect(transport, 'receipt');
      if (!connected) return false;
      document.getElementById('report-printer-modal')?.remove();
      return await printReportFromModal(null, payload);
    } finally {
      if (button) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        button.textContent = idleLabel;
      }
    }
  })();
  window.__reportConnectInFlight = connectJob;
  try {
    return await connectJob;
  } finally {
    if (window.__reportConnectInFlight === connectJob) window.__reportConnectInFlight = null;
  }
}

async function requestReportPrint(reportText) {
  if (!reportText) return toast('Laporan belum siap dicetak', 'err');
  const activeOperation = window.__reportRequestInFlight || window.__reportConnectInFlight || window.__reportPrintInFlight;
  if (activeOperation) {
    toast('Permintaan cetak laporan sedang diproses...', 'info');
    return activeOperation;
  }
  const payload = String(reportText);
  window.__lastReportPrintPayload = payload;
  const requestJob = (async () => {
    document.getElementById('report-printer-modal')?.remove();
    let receiptPrinter = printer.connectedPrinters().find(item => item.slot === 'receipt');
    if (!receiptPrinter) {
      const adapter = window.NashtyPrinter?.printer;
      const hasSavedPrinter = Boolean(
        (typeof adapter?.hasSavedBluetooth === 'function' && adapter.hasSavedBluetooth('receipt')) ||
        (typeof adapter?.hasSavedUsb === 'function' && adapter.hasSavedUsb('receipt'))
      );
      if (hasSavedPrinter) {
        showReportPrinterModal(payload, false, 'checking');
        await printer.autoConnectSavedPrinter('receipt');
        receiptPrinter = printer.connectedPrinters().find(item => item.slot === 'receipt');
      }
    }
    if (receiptPrinter) {
      document.getElementById('report-printer-modal')?.remove();
      return printReportFromModal();
    }
    showReportPrinterModal(payload);
    return false;
  })();
  window.__reportRequestInFlight = requestJob;
  try {
    return await requestJob;
  } finally {
    if (window.__reportRequestInFlight === requestJob) window.__reportRequestInFlight = null;
  }
}

function showReportPrinterModal(reportText, replace = false, state = 'idle') {
  if (!reportText) return toast('Laporan belum siap dicetak', 'err');
  window.__lastReportPrintPayload = reportText;
  document.getElementById('report-printer-modal')?.remove();
  const connected = printer.connectedPrinters();
  const isReady = connected.some(item => item.slot === 'receipt');
  const adapter = window.NashtyPrinter?.printer;
  const hasSavedBluetooth = typeof adapter?.hasSavedBluetooth === 'function' && adapter.hasSavedBluetooth('receipt');
  const hasSavedUsb = typeof adapter?.hasSavedUsb === 'function' && adapter.hasSavedUsb('receipt');
  const isChecking = state === 'checking' && !isReady;
  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.id = 'report-printer-modal';
  ov.style.zIndex = '11000';
  const body = isReady
    ? `<p style="font-size:13px;color:var(--txt2);line-height:1.5;margin:0">Printer 1 sudah terhubung. Laporan akan dicetak sebagai thermal 32 kolom.</p><button class="btn-new" style="margin:0;background:var(--or);color:#fff" onclick="printReportFromModal(this)">Cetak Laporan Thermal</button>`
    : isChecking
      ? `<p style="font-size:13px;color:var(--txt2);line-height:1.5;margin:0">Mengecek printer thermal yang pernah disimpan di perangkat ini. Pastikan printer menyala dan berada dalam jangkauan.</p><button type="button" class="sbtn" disabled aria-busy="true">Mengecek koneksi...</button>`
      : `<p style="font-size:13px;color:var(--txt2);line-height:1.5;margin:0">Printer 1 belum terhubung di perangkat ini. Hubungkan printer terlebih dahulu untuk melanjutkan cetak laporan thermal.</p>${hasSavedBluetooth || hasSavedUsb ? '<p style="font-size:12px;color:var(--ye);line-height:1.45;margin:0">Printer tersimpan ditemukan, tetapi sedang tidak tersambung. Pastikan printer menyala lalu hubungkan kembali.</p>' : ''}<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button type="button" class="sbtn" onclick="connectAndPrintReport('bluetooth',this)">Hubungkan Bluetooth</button><button type="button" class="sbtn" onclick="connectAndPrintReport('usb',this)">Hubungkan USB</button></div><p style="font-size:12px;color:var(--txt3);line-height:1.45;margin:0">Setelah berhasil dipasangkan, pilihan Printer 1 disimpan di perangkat ini dan akan dicoba tersambung otomatis saat POS dibuka kembali.</p>`;
  const title = isReady ? 'Cetak Laporan Thermal' : isChecking ? 'Mengecek Printer Thermal' : 'Printer Thermal Belum Terhubung';
  ov.innerHTML = `<div class="mo" role="dialog" aria-modal="true" aria-labelledby="report-printer-title" style="width:min(430px,calc(100vw - 24px))"><div class="mo-h"><div class="mo-t" id="report-printer-title">${title}</div><button type="button" class="mo-x" aria-label="Tutup pemilih printer laporan" onclick="document.getElementById('report-printer-modal')?.remove()">×</button></div><div class="mo-b" style="display:flex;flex-direction:column;gap:12px">${body}</div></div>`;
  ov.addEventListener('click', event => { if (event.target === ov) ov.remove(); });
  document.body.appendChild(ov);
  return true;
}
