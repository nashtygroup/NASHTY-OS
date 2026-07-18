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
    const adapter = window.NashtyPrinter?.printer;
    const transports = [];
    if (adapter?.bluetoothDevice) transports.push('bluetooth');
    if (adapter?.usbDevice) transports.push('usb');
    return transports;
  }

  connectedPrinters() {
    const adapter = window.NashtyPrinter?.printer;
    return Object.entries(this.printerSlots)
      .filter(([slot, meta]) => meta.transport && (meta.transport === 'usb' ? adapter?.usbPrinters?.[slot] : adapter?.bluetoothPrinters?.[slot]))
      .map(([slot, meta]) => ({ slot, label: meta.label, transport: meta.transport }));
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

  async printReceipt(receipt, slot) {
    const connectedPrinters = this.connectedPrinters();
    if(!this.device && this.connectedTransports().length === 0 && connectedPrinters.length === 0) {
      const capabilities = window.NashtyPrinter?.printer.capabilities || {};
      const preferred = capabilities.bluetooth ? 'bluetooth' : 'usb';
      await this.connect(preferred, slot || 'receipt');
    }
    const slotPrinter = slot ? this.connectedPrinters().find(item => item.slot === slot) : null;
    if (slot && !slotPrinter) {
      toast(`${this.printerSlots[slot]?.label || 'Printer'} belum terhubung`, 'err');
      return false;
    }
    const transports = this.connectedTransports();
    if(this.device || transports.length || slotPrinter) {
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
       
       const targets = slotPrinter ? [slotPrinter] : (this.connectedPrinters().length ? this.connectedPrinters() : transports.map(t => ({ transport: t, slot: 'default' })));
       const copies = Math.max(1, Math.min(3, Number.parseInt(settings.receiptCopies ?? settings.receipt_copies ?? 1, 10) || 1));
       const jobs = targets.flatMap(t => Array.from({ length: copies }, () => t));
       const results = [];
       const dataByCopyStatus = new Map();
       for (const target of jobs) {
         const counterSlot = target.slot === 'default' ? (slot || 'receipt') : target.slot;
         const isCopy = this.receiptPrintCount(receipt, counterSlot) > 0;
         if (!dataByCopyStatus.has(isCopy)) {
           dataByCopyStatus.set(isCopy, this.getPrintData({ ...receipt, isCopy }, settings));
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
  }
}

window.printer = new ThermalPrinter();

function showPrinterConnectModal(replace = false) {
  document.getElementById('printer-connect-modal')?.remove();
  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.id = 'printer-connect-modal';
  const slots = Object.entries(printer.printerSlots).map(([slot, meta]) => {
    const status = meta.transport ? `Terhubung via ${meta.transport.toUpperCase()}` : 'Belum terhubung';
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
  ov.innerHTML = `<div class="mo" style="width:390px"><div class="mo-h"><div class="mo-t">Cetak Struk</div><div class="mo-x" onclick="document.getElementById('receipt-printer-modal')?.remove()">×</div></div><div class="mo-b" style="display:flex;flex-direction:column;gap:10px">${slotButtons}<button class="sbtn" onclick="showPrinterConnectModal()">Connect Printer</button><p style="font-size:12px;color:var(--txt3);line-height:1.4;margin:0">Modal ini tetap terbuka setelah cetak. Tutup dengan tombol × kalau sudah selesai.</p></div></div>`;
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
  document.body.appendChild(ov);
}
