(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.NashtyPrinter = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  const SERVICE_UUID = '000018f0-0000-1000-8000-00805f9b34fb';
  const CHARACTERISTIC_UUID = '00002af1-0000-1000-8000-00805f9b34fb';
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

  class RealPrinter {
    constructor() {
      this.bluetoothDevice = null;
      this.characteristic = null;
      this.usbDevice = null;
      this.bluetoothPrinters = {};
      this.usbPrinters = {};
      this.encoder = new TextEncoder();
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
      if (!device.gatt) throw new Error('Perangkat tidak menyediakan koneksi GATT.');
      if (device.gatt.connected) device.gatt.disconnect();
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(SERVICE_UUID);
      const characteristic = await service.getCharacteristic(CHARACTERISTIC_UUID);
      this.characteristic = characteristic;
      this.bluetoothDevice = device;
      this.bluetoothPrinters[slot] = { device, characteristic };
      return device.name || 'Bluetooth Printer';
    }

    async connectUsb(slot = 'default') {
      if (!this.capabilities.usb) throw new Error('WebUSB tidak didukung browser ini.');
      const device = await root.navigator.usb.requestDevice({ filters: [{ classCode: 7 }] });
      await device.open();
      if (!device.configuration) await device.selectConfiguration(1);
      await device.claimInterface(0);
      this.usbDevice = device;
      this.usbPrinters[slot] = device;
      return device.productName || 'USB Printer';
    }

    async writeBluetooth(bytes, slot = 'default') {
      let characteristic = this.bluetoothPrinters[slot]?.characteristic || (slot === 'default' ? this.characteristic : null);
      if (!characteristic) {
        await this.connectBluetooth(slot);
        characteristic = this.bluetoothPrinters[slot]?.characteristic || (slot === 'default' ? this.characteristic : null);
      }
      for (const chunk of chunkBytes(bytes, 20)) {
        if (characteristic.writeValueWithoutResponse) await characteristic.writeValueWithoutResponse(chunk);
        else await characteristic.writeValue(chunk);
        await new Promise(resolve => setTimeout(resolve, 40));
      }
    }

    async writeUsb(bytes, slot = 'default') {
      let device = this.usbPrinters[slot] || (slot === 'default' ? this.usbDevice : null);
      if (!device) {
        await this.connectUsb(slot);
        device = this.usbPrinters[slot] || (slot === 'default' ? this.usbDevice : null);
      }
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
      if (transport === 'usb') await this.writeUsb(payload, slot);
      else await this.writeBluetooth(payload, slot);
      return true;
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
