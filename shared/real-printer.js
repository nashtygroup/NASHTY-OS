(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.NashtyPrinter = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  const SERVICE_UUID = '000018f0-0000-1000-8000-00805f9b34fb';
  const CHARACTERISTIC_UUID = '00002af1-0000-1000-8000-00805f9b34fb';
  const BLUETOOTH_SLOTS_KEY = 'nashty:printer:bluetoothSlots';
  const USB_SLOTS_KEY = 'nashty:printer:usbSlots';
  const TRANSPORT_SLOTS_KEY = 'nashty:printer:slotTransports';
  const ESC = '\x1b';
  const GS = '\x1d';

  function sanitizeText(value) {
    return String(value == null ? '' : value)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[–—]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
      .replace(/[^\x09\x0a\x0d\x20-\x7e]/g, '?');
  }

  function chunkBytes(bytes, size = 20) {
    const chunks = [];
    for (let offset = 0; offset < bytes.length; offset += size) chunks.push(bytes.slice(offset, offset + size));
    return chunks;
  }

  function readBluetoothSlots() {
    try { return JSON.parse(root.localStorage?.getItem(BLUETOOTH_SLOTS_KEY) || '{}') || {}; }
    catch { return {}; }
  }

  function writeBluetoothSlot(slot, device) {
    try {
      const slots = readBluetoothSlots();
      slots[slot] = { id: device.id, name: device.name || '' };
      root.localStorage?.setItem(BLUETOOTH_SLOTS_KEY, JSON.stringify(slots));
    } catch {}
  }

  function readUsbSlots() {
    try { return JSON.parse(root.localStorage?.getItem(USB_SLOTS_KEY) || '{}') || {}; }
    catch { return {}; }
  }

  function readTransportSlots() {
    try { return JSON.parse(root.localStorage?.getItem(TRANSPORT_SLOTS_KEY) || '{}') || {}; }
    catch { return {}; }
  }

  function writeTransportSlot(slot, transport) {
    try {
      const slots = readTransportSlots();
      slots[slot] = transport;
      root.localStorage?.setItem(TRANSPORT_SLOTS_KEY, JSON.stringify(slots));
    } catch {}
  }

  function writeUsbSlot(slot, device) {
    try {
      const slots = readUsbSlots();
      slots[slot] = {
        vendorId: device.vendorId,
        productId: device.productId,
        serialNumber: device.serialNumber || '',
        productName: device.productName || ''
      };
      root.localStorage?.setItem(USB_SLOTS_KEY, JSON.stringify(slots));
    } catch {}
  }

  function matchesSavedUsb(device, saved) {
    if (!device || !saved) return false;
    if (device.vendorId !== saved.vendorId || device.productId !== saved.productId) return false;
    if (saved.serialNumber) return device.serialNumber === saved.serialNumber;
    return !saved.productName || device.productName === saved.productName;
  }

  class RealPrinter {
    constructor() {
      this.bluetoothDevice = null;
      this.characteristic = null;
      this.usbDevice = null;
      this.bluetoothPrinters = {};
      this.usbPrinters = {};
      this.printQueues = {};
      this.encoder = new TextEncoder();
      if (root.navigator?.usb && typeof root.navigator.usb.addEventListener === 'function') {
        root.navigator.usb.addEventListener('disconnect', event => this.clearDisconnectedUsb(event.device));
      }
    }

    get capabilities() {
      return {
        bluetooth: Boolean(root.navigator && root.navigator.bluetooth),
        usb: Boolean(root.navigator && root.navigator.usb),
        browser: Boolean(root.print)
      };
    }

    async connectBluetooth(slot = 'default') {
      if (!this.capabilities.bluetooth) throw new Error('Web Bluetooth tidak didukung browser ini. Gunakan Chrome/Edge di Android atau desktop yang kompatibel.');
      const device = await root.navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [SERVICE_UUID]
      });
      return this.connectBluetoothDevice(device, slot, true);
    }

    async connectSavedBluetooth(slot = 'default') {
      if (!this.capabilities.bluetooth || typeof root.navigator.bluetooth.getDevices !== 'function') return null;
      const saved = readBluetoothSlots()[slot];
      if (!saved?.id) return null;
      const preferredTransport = readTransportSlots()[slot];
      if (preferredTransport && preferredTransport !== 'bluetooth') return null;
      const devices = await root.navigator.bluetooth.getDevices();
      const device = devices.find(item => item.id === saved.id);
      return device ? this.connectBluetoothDevice(device, slot, true) : null;
    }

    hasSavedBluetooth(slot = 'default') {
      return Boolean(readBluetoothSlots()[slot]?.id);
    }

    hasSavedUsb(slot = 'default') {
      const saved = readUsbSlots()[slot];
      return Number.isInteger(saved?.vendorId) && Number.isInteger(saved?.productId);
    }

    savedTransport(slot = 'default') {
      return readTransportSlots()[slot] || null;
    }

    isBluetoothConnected(slot = 'default') {
      const connection = this.bluetoothPrinters[slot];
      return Boolean(connection?.characteristic && connection.device?.gatt?.connected === true);
    }

    isUsbConnected(slot = 'default') {
      const device = this.usbPrinters[slot];
      return Boolean(device && device.opened === true);
    }

    clearDisconnectedBluetooth(device) {
      Object.entries(this.bluetoothPrinters).forEach(([slot, connection]) => {
        if (connection?.device === device) delete this.bluetoothPrinters[slot];
      });
      if (this.bluetoothDevice === device) {
        this.bluetoothDevice = null;
        this.characteristic = null;
      }
      this.notifyDisconnected('bluetooth');
    }

    clearDisconnectedUsb(device) {
      Object.entries(this.usbPrinters).forEach(([slot, connectedDevice]) => {
        if (connectedDevice === device) delete this.usbPrinters[slot];
      });
      if (this.usbDevice === device) this.usbDevice = null;
      this.notifyDisconnected('usb');
    }

    notifyDisconnected(transport) {
      if (typeof root.dispatchEvent !== 'function' || typeof root.CustomEvent !== 'function') return;
      root.dispatchEvent(new root.CustomEvent('nashty-printer-disconnected', { detail: { transport } }));
    }

    async connectBluetoothDevice(device, slot = 'default', remember = true) {
      if (!device.gatt) throw new Error('Perangkat tidak menyediakan koneksi GATT.');
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(SERVICE_UUID);
      const characteristic = await service.getCharacteristic(CHARACTERISTIC_UUID);
      this.characteristic = characteristic;
      this.bluetoothDevice = device;
      this.bluetoothPrinters[slot] = { device, characteristic };
      if (typeof device.addEventListener === 'function') {
        device.addEventListener('gattserverdisconnected', () => this.clearDisconnectedBluetooth(device), { once: true });
      }
      if (remember) {
        writeBluetoothSlot(slot, device);
        writeTransportSlot(slot, 'bluetooth');
      }
      return device.name || 'Bluetooth Printer';
    }

    async connectUsb(slot = 'default') {
      if (!this.capabilities.usb) throw new Error('WebUSB tidak didukung browser ini.');
      const device = await root.navigator.usb.requestDevice({ filters: [{ classCode: 7 }] });
      return this.connectUsbDevice(device, slot, true);
    }

    async connectSavedUsb(slot = 'default') {
      if (!this.capabilities.usb || typeof root.navigator.usb.getDevices !== 'function') return null;
      const savedSlots = readUsbSlots();
      const saved = savedSlots[slot];
      if (!saved || !this.hasSavedUsb(slot)) return null;
      const preferredTransport = readTransportSlots()[slot];
      if (preferredTransport && preferredTransport !== 'usb') return null;
      if (!saved.serialNumber) {
        const identicalSavedSlots = Object.values(savedSlots)
          .filter(item => !item?.serialNumber && matchesSavedUsb(item, saved));
        if (identicalSavedSlots.length !== 1) return null;
      }
      const devices = await root.navigator.usb.getDevices();
      const matches = devices.filter(item => matchesSavedUsb(item, saved));
      if (matches.length !== 1) return null;
      const [device] = matches;
      return device ? this.connectUsbDevice(device, slot, true) : null;
    }

    async connectUsbDevice(device, slot = 'default', remember = true) {
      if (!device.opened) await device.open();
      if (!device.configuration) await device.selectConfiguration(1);
      await device.claimInterface(0);
      this.usbDevice = device;
      this.usbPrinters[slot] = device;
      if (remember) {
        writeUsbSlot(slot, device);
        writeTransportSlot(slot, 'usb');
      }
      return device.productName || 'USB Printer';
    }

    async writeBluetooth(bytes, slot = 'default') {
      if (!this.isBluetoothConnected(slot)) {
        await this.connectSavedBluetooth(slot);
      }
      const characteristic = this.bluetoothPrinters[slot]?.characteristic || (slot === 'default' ? this.characteristic : null);
      if (!characteristic || !this.isBluetoothConnected(slot)) throw new Error('Printer Bluetooth belum terhubung. Hubungkan printer terlebih dahulu.');
      for (const chunk of chunkBytes(bytes, 20)) {
        if (characteristic.writeValueWithoutResponse) await characteristic.writeValueWithoutResponse(chunk);
        else await characteristic.writeValue(chunk);
        await new Promise(resolve => setTimeout(resolve, 40));
      }
    }

    async writeUsb(bytes, slot = 'default') {
      if (!this.isUsbConnected(slot)) await this.connectSavedUsb(slot);
      const device = this.usbPrinters[slot] || (slot === 'default' ? this.usbDevice : null);
      if (!device || !this.isUsbConnected(slot)) throw new Error('Printer USB belum terhubung. Hubungkan printer terlebih dahulu.');
      const endpoints = device.configuration.interfaces.flatMap(item => item.alternates || [item.alternate]);
      const output = endpoints.flatMap(item => item.endpoints || []).find(endpoint => endpoint.direction === 'out');
      if (!output) throw new Error('Endpoint printer USB tidak ditemukan.');
      await device.transferOut(output.endpointNumber, bytes);
    }

    async printText(text, options = {}) {
      const payload = this.encoder.encode(`${ESC}@${sanitizeText(text)}\n\n\n${options.cut === false ? '' : `${GS}VA\x03`}`);
      return this.printBytes(payload, options);
    }

    async printBytes(payload, options = {}) {
      const slot = options.slot || 'default';
      const transport = options.transport || (this.characteristic ? 'bluetooth' : this.usbDevice ? 'usb' : 'bluetooth');
      const queueKey = 'physical-printer';
      const previous = this.printQueues[queueKey] || Promise.resolve();
      const queued = previous.catch(() => {}).then(async () => {
        if (transport === 'usb') await this.writeUsb(payload, slot);
        else await this.writeBluetooth(payload, slot);
        return true;
      });
      this.printQueues[queueKey] = queued;
      try {
        return await queued;
      } finally {
        if (this.printQueues[queueKey] === queued) delete this.printQueues[queueKey];
      }
    }

    printPage() {
      root.print();
      return true;
    }

    printPdf(doc) {
      if (!doc || typeof doc.output !== 'function') throw new Error('Dokumen PDF tidak valid.');
      const iframe = root.document.createElement('iframe');
      iframe.style.cssText = 'position:fixed;width:1px;height:1px;right:0;bottom:0;border:0;opacity:0';
      iframe.src = doc.output('bloburl');
      iframe.onload = () => { iframe.contentWindow.focus(); iframe.contentWindow.print(); setTimeout(() => iframe.remove(), 30000); };
      root.document.body.appendChild(iframe);
      return true;
    }
  }

  function installPhysicalPrintButtons(printer) {
    if (!root.document || root.__nashtyPrintObserver) return;
    const scan = () => root.document.querySelectorAll('button,a').forEach(element => {
      if (element.dataset.nashtyPhysicalPrint || element.dataset.nashtyPrintClone) return;
      const label = (element.textContent || '').trim();
      if (!/(export\s*pdf|cetak\s*pdf|download\s*pdf)/i.test(label)) return;
      const button = root.document.createElement('button');
      button.type = 'button';
      button.textContent = 'Print Fisik';
      button.dataset.nashtyPrintClone = 'true';
      button.title = 'Cetak langsung melalui dialog printer perangkat';
      button.className = element.className;
      button.style.marginLeft = '8px';
      button.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); printer.printPage(); });
      element.dataset.nashtyPhysicalPrint = 'true';
      element.insertAdjacentElement('afterend', button);
    });
    scan();
    root.__nashtyPrintObserver = new MutationObserver(scan);
    root.__nashtyPrintObserver.observe(root.document.documentElement, { childList: true, subtree: true });
  }

  const printer = new RealPrinter();
  if (root.document) root.addEventListener('DOMContentLoaded', () => installPhysicalPrintButtons(printer));
  return { printer, RealPrinter, sanitizeText, chunkBytes, SERVICE_UUID, CHARACTERISTIC_UUID, installPhysicalPrintButtons };
});
