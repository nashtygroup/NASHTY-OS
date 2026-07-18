// POS GENERAL 
PAGES['pos-general'] = async () => {
  let settings = { brandName: 'Nashty Hot Chicken', invoiceFormat: 'NST-{YYYYMMDD}-{NNNN}', taxEnabled: true, taxRate: 11, serviceChargeEnabled: true, serviceCharge: 5, rounding: 'up' };
  try {
    const res = await API.settings.get();
    if (res.success && res.settings) {
      Object.assign(settings, res.settings);
    }
  } catch (e) {}

  const enabled = (value, fallback = true) => value === undefined || value === null ? fallback : value !== false && value !== 'false' && value !== 0 && value !== '0';
  window.savePosGeneral = async () => {
    const s = {
      brandName: document.getElementById('brandName').value,
      invoiceFormat: document.getElementById('invoiceFormat').value,
      taxEnabled: document.getElementById('taxEnabled').checked,
      taxRate: parseFloat(document.getElementById('taxRate').value) || 0,
      serviceChargeEnabled: document.getElementById('serviceChargeEnabled').checked,
      serviceCharge: parseFloat(document.getElementById('serviceCharge').value) || 0,
      rounding: document.getElementById('rounding').value
    };
    try {
      await API.settings.update(s);
      toast('Pengaturan disimpan', 'ok');
    } catch (e) {
      toast('Gagal menyimpan', 'err');
    }
  };

  return `
<div class="ph"><div class="ph-title">Pengaturan Umum POS</div><div class="ph-sub">Konfigurasi dasar POS Terminal</div></div>
<div class="two-equal">
 <div class="card">
 <div class="card-h"><div class="card-t">Informasi Brand</div></div>
 <div class="card-b" style="display:flex;flex-direction:column;gap:14px">
 <div class="fld"><label>Nama Brand</label><input id="brandName" value="${settings.brandName || ''}"></div>
 <div class="fld"><label>Format Nomor Invoice</label><input id="invoiceFormat" value="${settings.invoiceFormat || ''}"><div class="fld-hint">Contoh: NST-20260602-0001</div></div>
 </div>
 </div>
 <div class="card">
 <div class="card-h"><div class="card-t">Pajak & Service</div></div>
 <div class="card-b" style="display:flex;flex-direction:column;gap:14px">
 <div class="toggle-row">
 <div class="toggle-info"><div class="tl">Pajak Aktif</div><div class="ts">Hitung pajak di POS dan transaksi baru</div></div>
 <label class="toggle"><input id="taxEnabled" type="checkbox" ${enabled(settings.taxEnabled, true)?'checked':''}><div class="toggle-track"></div><div class="toggle-thumb"></div></label>
 </div>
 <div class="fld"><label>Pajak (%)</label><input type="number" id="taxRate" value="${settings.taxRate !== undefined ? settings.taxRate : 11}"><div class="fld-hint">PPN sesuai regulasi</div></div>
 <div class="toggle-row">
 <div class="toggle-info"><div class="tl">Service Charge Aktif</div><div class="ts">Hitung service charge di POS dan transaksi baru</div></div>
 <label class="toggle"><input id="serviceChargeEnabled" type="checkbox" ${enabled(settings.serviceChargeEnabled, enabled(settings.service_charge_enabled, Number(settings.serviceCharge ?? 5) > 0))?'checked':''}><div class="toggle-track"></div><div class="toggle-thumb"></div></label>
 </div>
 <div class="fld"><label>Service Charge (%)</label><input type="number" id="serviceCharge" value="${settings.serviceCharge !== undefined ? settings.serviceCharge : 5}"></div>
 <div class="fld"><label>Aturan Pembulatan</label><select id="rounding"><option value="up" ${settings.rounding==='up'?'selected':''}>Pembulatan ke atas (nearest 100)</option><option value="none" ${settings.rounding==='none'?'selected':''}>Tanpa pembulatan</option></select></div>
 </div>
 </div>
</div>
<div style="margin-top:18px;display:flex;justify-content:flex-end;gap:8px">
 <button class="btn" onclick="PAGES['pos-general']().then(h=>document.getElementById('page-area').innerHTML=h)">Reset</button>
 <button class="btn btn-primary" onclick="savePosGeneral()">Simpan Perubahan</button>
</div>`;
};

// POS VOID PIN
PAGES['pos-void-pin'] = async () => {
  let settings = { voidPin: '' };
  const role = (window.NashtyCloud?.staffRole?.() || API.session.user?.role || '').toLowerCase();
  const isOwner = role === 'owner';
  const canOpenVoidPin = isOwner || Boolean(window.NashtyCloud?.enabled);
  try {
    const res = await API.settings.get();
    if (res.success && res.settings) Object.assign(settings, res.settings);
  } catch (e) {}

  window.saveVoidPin = async () => {
    const voidPin = document.getElementById('voidPin').value.trim();
    if (!canOpenVoidPin) return toast('Hanya owner yang bisa mengubah PIN void', 'err');
    if (!/^\d{4,8}$/.test(voidPin)) return toast('PIN void harus 4-8 digit angka', 'err');
    try {
      await API.settings.update({ voidPin });
      document.getElementById('voidPin').value = '';
      document.getElementById('voidPin').placeholder = 'PIN void sudah diset';
      toast('PIN void POS disimpan', 'ok');
    } catch (e) {
      toast('Gagal menyimpan PIN void', 'err');
    }
  };

  return `
<div class="ph"><div class="ph-title">Konfigurasi PIN VOID POS</div><div class="ph-sub">PIN ini dipakai saat kasir melakukan void transaksi di POS</div></div>
 <div class="card">
 <div class="card-h"><div class="card-t">PIN Void</div></div>
 <div class="card-b" style="display:flex;flex-direction:column;gap:14px;max-width:520px">
 <div class="fld"><label>PIN Void POS</label><input id="voidPin" type="password" inputmode="numeric" maxlength="8" ${canOpenVoidPin ? '' : 'disabled'} placeholder="${settings.voidPin ? 'PIN void sudah diset' : '4-8 digit'}"><div class="fld-hint">${canOpenVoidPin ? 'Masukkan 4-8 digit angka. Owner akan diverifikasi saat menyimpan.' : 'Hanya owner yang bisa mengubah PIN void POS.'}</div></div>
 <div style="display:flex;justify-content:flex-end;gap:8px">
 <button class="btn" onclick="PAGES['pos-void-pin']().then(h=>document.getElementById('page-area').innerHTML=h)">Reset</button>
 <button class="btn btn-primary" onclick="saveVoidPin()" ${canOpenVoidPin ? '' : 'disabled'}>Simpan PIN Void</button>
 </div>
 </div>
</div>`;
};

// POS PAYMENT METHODS 
PAGES['pos-payment'] = async () => {
  let settings = { paymentMethods: {}, paymentMethodsFromDB: [] };
  
  // Default payment methods configuration
  const defaultMethods = [
    ['Tunai','Uang fisik â€” konfirmasi kembalian otomatis','#22C55E',true],
    ['Transfer','Transfer bank manual â€” tanpa numpad','#06B6D4',true],
    ['QRIS','QR code terpadu','#3B82F6',true],
    ['BCA','Virtual Account BCA','#1E40AF',true],
    ['Debit','Kartu debit EDC','#A855F7',true],
    ['GoFood','Order dari GoFood â€” numpad terkunci','#E3175B',true],
    ['GrabFood','Order dari GrabFood â€” numpad terkunci','#00B14F',true],
    ['ShopeeFood','Order dari ShopeeFood â€” numpad terkunci','#EE4D2D',true]
  ];
  const canonicalPaymentName = (name) => ({
    tunai: 'Tunai',
    cash: 'Tunai',
    transfer: 'Transfer',
    qris: 'QRIS',
    bca: 'BCA',
    debit: 'Debit',
    gofood: 'GoFood',
    grabfood: 'GrabFood',
    shopee: 'ShopeeFood',
    shopeefood: 'ShopeeFood'
  }[String(name || '').trim().toLowerCase()] || name);
  
  // Load existing payment methods from database
  try {
    const res = await API.settings.get();
    if (res.success) {
      // Load payment methods from database (correct source)
      if (res.paymentMethods && Array.isArray(res.paymentMethods)) {
        settings.paymentMethodsFromDB = res.paymentMethods.map(pm => ({ ...pm, name: canonicalPaymentName(pm.name) }));
        // Convert array to object for display
        settings.paymentMethodsFromDB.forEach(pm => {
          settings.paymentMethods[pm.name] = (pm.status === 'active');
        });
      }
      
      // If no payment methods in database, initialize with defaults
      if (settings.paymentMethodsFromDB.length === 0) {
        defaultMethods.forEach(([name, , , defaultEnabled]) => {
          settings.paymentMethods[name] = defaultEnabled;
        });
      }
    }
  } catch (e) {
    // On error, use defaults
    defaultMethods.forEach(([name, , , defaultEnabled]) => {
      settings.paymentMethods[name] = defaultEnabled;
    });
  }

  // Helper function to map payment method name to type
  function mapPaymentType(name) {
    const typeMap = {
      'Tunai': 'cash',
      'Transfer': 'transfer',
      'QRIS': 'qris',
      'BCA': 'transfer',
      'Debit': 'card',
      'GoFood': 'other',
      'GrabFood': 'other',
      'ShopeeFood': 'other'
    };
    return typeMap[name] || 'other';
  }

  window.togglePayment = async (name, checked) => {
    settings.paymentMethods[name] = checked;
    
    // Convert payment methods object to array format backend expects
    const paymentMethodsArray = defaultMethods.map(([methodName, description, color, defaultEnabled]) => {
      const isEnabled = settings.paymentMethods[methodName] !== undefined 
        ? settings.paymentMethods[methodName] 
        : defaultEnabled;
      
      // Find existing payment method ID if any
      const existing = settings.paymentMethodsFromDB.find(pm => pm.name === methodName);
      
      return {
        id: existing?.id || null,  // null for new methods
        name: methodName,
        type: mapPaymentType(methodName),
        icon: color,  // Store color as icon
        status: isEnabled ? 'active' : 'inactive',
        display_order: defaultMethods.findIndex(([n]) => n === methodName)
      };
    });
    
    try {
      await API.settings.update({ paymentMethods: paymentMethodsArray });
      toast(name + ' ' + (checked ? 'diaktifkan' : 'dinonaktifkan'), 'ok');
    } catch (e) {
      toast('Gagal menyimpan', 'err');
    }
  };

  return `
<div class="ph"><div class="ph-title">Metode Pembayaran</div><div class="ph-sub">Aktifkan atau nonaktifkan metode yang tersedia di POS</div></div>
<div class="card">
 <div class="card-h"><div class="card-t">Metode Aktif di POS</div></div>
 <div class="card-b" style="display:flex;flex-direction:column;gap:10px">
 ${defaultMethods.map(([n,d,c,def])=>{
   const on = settings.paymentMethods[n] !== undefined ? settings.paymentMethods[n] : def;
   return `
 <div class="toggle-row">
 <div style="display:flex;align-items:center;gap:10px">
 <div style="width:36px;height:36px;border-radius:9px;background:${c}18;display:flex;align-items:center;justify-content:center">
 <span style="width:10px;height:10px;border-radius:50%;background:${c};display:block"></span>
 </div>
 <div class="toggle-info"><div class="tl">${n}</div><div class="ts">${d}</div></div>
 </div>
 <label class="toggle">
 <input type="checkbox" ${on?'checked':''} onchange="togglePayment('${n}', this.checked)">
 <div class="toggle-track"></div>
 <div class="toggle-thumb"></div>
 </label>
 </div>`;
 }).join('')}
 </div>
</div>`;
};

// POS RECEIPT 
PAGES['pos-receipt'] = async () => {
  const isKitchenReceipt = window.__nashtyKitchenReceiptPage === true;
  const yes = value => value === true || value === 'true' || value === 1 || value === '1';
  let settings = { 
    receiptName: 'Nashty Hot Chicken', 
    receiptCity: 'Surabaya', 
    receiptPhone: '031-8123456', 
    receiptAddress: 'Galaxy Mall Lt. 3, Surabaya', 
    receiptFooter: "IT AIN'T TASTY IF IT AIN'T NASHTY\\nIG: @nashtychicken | WA: 081234567890",
    receiptLogo: '',
    receiptQr: '',
    receiptReviewQr: '',
    receiptWaQr: '',
    receiptLoyaltyText: 'Scan QR Loyalty kami',
    receiptReviewText: 'Review kami di Google',
    receiptWaText: 'WhatsApp kami untuk order berikutnya',
    receiptCopies: '2',
    receiptLoyalty: true,
    receiptReview: true,
    receiptWa: false
  };
  try {
    const res = await API.settings.get();
    if (res.success && res.settings) {
      Object.assign(settings, res.settings);
    }
  } catch (e) {}

  const escAttr = value => String(value || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const isQrAsset = id => /Qr$/.test(id);
  const assetThumb = (id, value) => value ? `<img id="${id}Thumb" src="${escAttr(value)}" style="max-width:${isQrAsset(id) ? '86px' : '116px'};max-height:${isQrAsset(id) ? '86px' : '64px'};object-fit:contain;border:1px solid var(--brd2);border-radius:8px;background:#fff;padding:6px">` : `<div id="${id}Thumb" style="height:${isQrAsset(id) ? '86px' : '64px'};display:flex;align-items:center;justify-content:center;border:1px dashed var(--brd2);border-radius:8px;color:var(--txt3);font-size:12px;background:var(--sf2)">Belum ada file</div>`;
  const receiptAssetFields = isKitchenReceipt ? '' : `
 <div class="form-grid form-2">
 <div class="fld"><label>Logo Atas Struk</label><input id="receiptLogo" type="hidden" value="${escAttr(settings.receiptLogo || '')}"><input id="receiptLogoFile" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onchange="uploadReceiptAsset('receiptLogo', this)"><div style="margin-top:8px">${assetThumb('receiptLogo', settings.receiptLogo)}</div><button class="btn" type="button" style="margin-top:8px;width:100%;justify-content:center" onclick="clearReceiptAsset('receiptLogo')">Hapus Logo</button></div>
 <div class="fld"><label>QR Loyalty Bawah</label><input id="receiptQr" type="hidden" value="${escAttr(settings.receiptQr || '')}"><input id="receiptQrFile" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onchange="uploadReceiptAsset('receiptQr', this)"><div style="margin-top:8px">${assetThumb('receiptQr', settings.receiptQr)}</div><button class="btn" type="button" style="margin-top:8px;width:100%;justify-content:center" onclick="clearReceiptAsset('receiptQr')">Hapus QR</button></div>
 <div class="fld"><label>QR Google Review</label><input id="receiptReviewQr" type="hidden" value="${escAttr(settings.receiptReviewQr || '')}"><input id="receiptReviewQrFile" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onchange="uploadReceiptAsset('receiptReviewQr', this)"><div style="margin-top:8px">${assetThumb('receiptReviewQr', settings.receiptReviewQr)}</div><button class="btn" type="button" style="margin-top:8px;width:100%;justify-content:center" onclick="clearReceiptAsset('receiptReviewQr')">Hapus QR Review</button></div>
 <div class="fld"><label>QR WhatsApp</label><input id="receiptWaQr" type="hidden" value="${escAttr(settings.receiptWaQr || '')}"><input id="receiptWaQrFile" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onchange="uploadReceiptAsset('receiptWaQr', this)"><div style="margin-top:8px">${assetThumb('receiptWaQr', settings.receiptWaQr)}</div><button class="btn" type="button" style="margin-top:8px;width:100%;justify-content:center" onclick="clearReceiptAsset('receiptWaQr')">Hapus QR WhatsApp</button></div>
 </div>
 <div style="display:flex;flex-direction:column;gap:8px">
 <div class="toggle-row">
 <div class="toggle-info"><div class="tl">QR Loyalty Program</div></div>
 <label class="toggle"><input id="receiptLoyalty" type="checkbox" ${yes(settings.receiptLoyalty)?'checked':''} onchange="refreshReceiptPreview()"><div class="toggle-track"></div><div class="toggle-thumb"></div></label>
 </div>
 <div class="fld"><label>Teks QR Loyalty</label><input id="receiptLoyaltyText" value="${escAttr(settings.receiptLoyaltyText || 'Scan QR Loyalty kami')}" oninput="refreshReceiptPreview()"></div>
 <div class="toggle-row">
 <div class="toggle-info"><div class="tl">QR Google Review</div></div>
 <label class="toggle"><input id="receiptReview" type="checkbox" ${yes(settings.receiptReview)?'checked':''} onchange="refreshReceiptPreview()"><div class="toggle-track"></div><div class="toggle-thumb"></div></label>
 </div>
 <div class="fld"><label>Teks QR Google Review</label><input id="receiptReviewText" value="${escAttr(settings.receiptReviewText || 'Review kami di Google')}" oninput="refreshReceiptPreview()"></div>
 <div class="toggle-row">
 <div class="toggle-info"><div class="tl">QR WhatsApp</div></div>
 <label class="toggle"><input id="receiptWa" type="checkbox" ${yes(settings.receiptWa)?'checked':''} onchange="refreshReceiptPreview()"><div class="toggle-track"></div><div class="toggle-thumb"></div></label>
 </div>
 <div class="fld"><label>Teks QR WhatsApp</label><input id="receiptWaText" value="${escAttr(settings.receiptWaText || 'WhatsApp kami untuk order berikutnya')}" oninput="refreshReceiptPreview()"></div>
 </div>`;
  window.uploadReceiptAsset = (id, input) => {
    const file = input.files && input.files[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|svg\+xml)$/.test(file.type)) {
      input.value = '';
      return toast('Format harus PNG, JPG, WebP, atau SVG', 'err');
    }
    if (file.size > 300 * 1024) {
      input.value = '';
      return toast('Ukuran gambar maksimal 300 KB', 'err');
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result || '';
      const target = document.getElementById(id);
      if (target) target.value = dataUrl;
      const thumb = document.getElementById(id + 'Thumb');
      if (thumb) thumb.outerHTML = assetThumb(id, dataUrl);
      refreshReceiptPreview();
    };
    reader.readAsDataURL(file);
  };
  window.clearReceiptAsset = id => {
    const target = document.getElementById(id);
    if (target) target.value = '';
    const file = document.getElementById(id + 'File');
    if (file) file.value = '';
    const thumb = document.getElementById(id + 'Thumb');
    if (thumb) thumb.outerHTML = assetThumb(id, '');
    refreshReceiptPreview();
  };

  const sampleReceipt = {
    no: '20260629-0001',
    queueNo: '1',
    date: '2026-06-29 12:50 WIB',
    cashier: 'System',
    type: 'dine',
    table: 'T01',
    method: 'Tunai',
    subtotal: 28000,
    tax: 3080,
    service: 1400,
    total: 32480,
    items: [{ name: 'Gado-Gado', qty: 1, price: 28000, total: 28000 }]
  };

  window.refreshReceiptPreview = () => {
    const preview = document.getElementById('receiptPreview');
    if (!preview || !window.NashtyReceipt) return;
    const value = (id, fallback) => document.getElementById(id)?.value ?? fallback;
    preview.innerHTML = window.NashtyReceipt.renderPaper(sampleReceipt, {
      kitchenReceipt: isKitchenReceipt,
      receiptName: value('receiptName', settings.receiptName),
      receiptCity: value('receiptCity', settings.receiptCity),
      receiptPhone: value('receiptPhone', settings.receiptPhone),
      receiptAddress: value('receiptAddress', settings.receiptAddress),
      receiptFooter: value('receiptFooter', settings.receiptFooter),
      receiptLogo: value('receiptLogo', settings.receiptLogo),
      receiptQr: value('receiptQr', settings.receiptQr),
      receiptReviewQr: value('receiptReviewQr', settings.receiptReviewQr),
      receiptWaQr: value('receiptWaQr', settings.receiptWaQr),
      receiptLoyaltyText: value('receiptLoyaltyText', settings.receiptLoyaltyText),
      receiptReviewText: value('receiptReviewText', settings.receiptReviewText),
      receiptWaText: value('receiptWaText', settings.receiptWaText),
      receiptLoyalty: document.getElementById('receiptLoyalty')?.checked ?? settings.receiptLoyalty,
      receiptReview: document.getElementById('receiptReview')?.checked ?? settings.receiptReview,
      receiptWa: document.getElementById('receiptWa')?.checked ?? settings.receiptWa
    });
  };

  window.savePosReceipt = async () => {
    const s = {
      receiptName: document.getElementById('receiptName').value,
      receiptCity: document.getElementById('receiptCity').value,
      receiptPhone: document.getElementById('receiptPhone').value,
      receiptAddress: document.getElementById('receiptAddress').value,
      receiptFooter: document.getElementById('receiptFooter').value,
      receiptLogo: document.getElementById('receiptLogo').value,
      receiptQr: document.getElementById('receiptQr').value,
      receiptReviewQr: document.getElementById('receiptReviewQr').value,
      receiptWaQr: document.getElementById('receiptWaQr').value,
      receiptLoyaltyText: document.getElementById('receiptLoyaltyText').value,
      receiptReviewText: document.getElementById('receiptReviewText').value,
      receiptWaText: document.getElementById('receiptWaText').value,
      receiptCopies: document.getElementById('receiptCopies').value,
      receiptLoyalty: document.getElementById('receiptLoyalty').checked,
      receiptReview: document.getElementById('receiptReview').checked,
      receiptWa: document.getElementById('receiptWa').checked
    };
    try {
      await API.settings.update(s);
      toast('Pengaturan struk disimpan', 'ok');
      PAGES['pos-receipt']().then(h=>document.getElementById('page-area').innerHTML=h);
    } catch (e) {
      toast('Gagal menyimpan', 'err');
    }
  };

  return `
<div class="ph"><div class="ph-title">Pengaturan Struk</div><div class="ph-sub">Konfigurasi tampilan struk thermal</div></div>
<div class="two-col">
 <div style="display:flex;flex-direction:column;gap:18px">
 <div class="card">
 <div class="card-h"><div class="card-t">Informasi Outlet di Struk</div></div>
 <div class="card-b" style="display:flex;flex-direction:column;gap:12px">
 <div class="fld"><label>Nama Restoran</label><input id="receiptName" value="${settings.receiptName || ''}" oninput="refreshReceiptPreview()"></div>
 <div class="form-grid form-2">
 <div class="fld"><label>Kota</label><input id="receiptCity" value="${settings.receiptCity || ''}" oninput="refreshReceiptPreview()"></div>
 <div class="fld"><label>Telepon</label><input id="receiptPhone" value="${settings.receiptPhone || ''}" oninput="refreshReceiptPreview()"></div>
 </div>
 <div class="fld"><label>Alamat</label><textarea id="receiptAddress" oninput="refreshReceiptPreview()">${settings.receiptAddress || ''}</textarea></div>
 <div class="fld"><label>Footer Pesan</label><textarea id="receiptFooter" style="height:60px" oninput="refreshReceiptPreview()">${settings.receiptFooter || ''}</textarea></div>
 </div>
 </div>
 <div class="card">
 <div class="card-h"><div class="card-t">Cetak & Logo</div></div>
 <div class="card-b" style="display:flex;flex-direction:column;gap:12px">
 <div class="fld"><label>Jumlah Salinan</label><select id="receiptCopies"><option ${settings.receiptCopies==='1'?'selected':''}>1</option><option ${settings.receiptCopies==='2'?'selected':''}>2</option><option ${settings.receiptCopies==='3'?'selected':''}>3</option></select></div>
 ${receiptAssetFields}
 </div>
 </div>
 </div>
 <div class="card" style="position:sticky;top:0">
 <div class="card-h"><div class="card-t">Preview Struk</div></div>
 <div class="card-b">
 <div id="receiptPreview" style="color:#000">${window.NashtyReceipt ? window.NashtyReceipt.renderPaper(sampleReceipt, { ...settings, kitchenReceipt: isKitchenReceipt }) : ''}</div>
 </div>
 </div>
 </div>
</div>
<div style="margin-top:18px;display:flex;justify-content:flex-end;gap:8px">
 <button class="btn" onclick="PAGES['pos-receipt']().then(h=>document.getElementById('page-area').innerHTML=h)">Reset</button>
 <button class="btn btn-primary" onclick="savePosReceipt()">Simpan</button>
</div>`;
};

PAGES['pos-kitchen-receipt'] = async () => {
  window.__nashtyKitchenReceiptPage = true;
  const kitchenKeys = [
    'Name', 'City', 'Phone', 'Address', 'Footer', 'Logo', 'Qr', 'ReviewQr', 'WaQr',
    'LoyaltyText', 'ReviewText', 'WaText', 'Copies', 'Loyalty', 'Review', 'Wa'
  ];
  const originalGet = API.settings.get;
  API.settings.get = async function () {
    const res = await originalGet.call(API.settings);
    if (!res.success || !res.settings) return res;
    const settings = { ...res.settings };
    kitchenKeys.forEach(suffix => {
      const kitchenKey = `kitchenReceipt${suffix}`;
      if (Object.prototype.hasOwnProperty.call(settings, kitchenKey)) {
        settings[`receipt${suffix}`] = settings[kitchenKey];
      }
    });
    return { ...res, settings };
  };
  let html = '';
  try {
    html = await PAGES['pos-receipt']();
  } finally {
    API.settings.get = originalGet;
    window.__nashtyKitchenReceiptPage = false;
  }

  window.saveKitchenReceipt = async () => {
    const s = {
      kitchenReceiptName: document.getElementById('receiptName').value,
      kitchenReceiptCity: document.getElementById('receiptCity').value,
      kitchenReceiptPhone: document.getElementById('receiptPhone').value,
      kitchenReceiptAddress: document.getElementById('receiptAddress').value,
      kitchenReceiptFooter: document.getElementById('receiptFooter').value,
      kitchenReceiptCopies: document.getElementById('receiptCopies').value
    };
    try {
      await API.settings.update(s);
      toast('Pengaturan struk kitchen disimpan', 'ok');
      PAGES['pos-kitchen-receipt']().then(h=>document.getElementById('page-area').innerHTML=h);
    } catch (e) {
      toast('Gagal menyimpan', 'err');
    }
  };

  return html
    .replace('Pengaturan Struk</div><div class="ph-sub">Konfigurasi tampilan struk thermal', 'Pengaturan Struk Kitchen</div><div class="ph-sub">Konfigurasi tampilan struk printer 2 kitchen')
    .replace('Informasi Outlet di Struk', 'Informasi Outlet di Struk Kitchen')
    .replace('Preview Struk', 'Preview Struk Kitchen')
    .replaceAll("PAGES['pos-receipt']()", "PAGES['pos-kitchen-receipt']()")
    .replace('onclick="savePosReceipt()">Simpan</button>', 'onclick="saveKitchenReceipt()">Simpan</button>');
};
