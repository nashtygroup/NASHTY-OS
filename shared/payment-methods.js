// Shared payment method catalog for POS and Backoffice.
//
// `code` is what is stored in payments.method and must never change once used.
// The configured list lives in settings.paymentMethods and is edited in Backoffice.
(function initializePaymentMethods(root) {
  const BUILTIN = [
    { code: 'tunai', posId: 'cash', name: 'Tunai', description: 'Uang fisik — konfirmasi kembalian otomatis', color: '#22C55E', type: 'cash', aliases: ['cash'] },
    { code: 'transfer', name: 'Transfer', description: 'Transfer bank manual — tanpa numpad', color: '#06B6D4', type: 'transfer' },
    { code: 'qris', name: 'QRIS', description: 'QR code terpadu', color: '#3B82F6', type: 'qris' },
    { code: 'bca', name: 'Debit BCA', description: 'Kartu debit BCA', color: '#1E40AF', type: 'card', aliases: ['debitbca'] },
    { code: 'debit', name: 'Debit', description: 'Kartu debit EDC', color: '#A855F7', type: 'card', aliases: ['debitnonbca'] },
    { code: 'gofood', name: 'GoFood', description: 'Order dari GoFood — numpad terkunci', color: '#E3175B', type: 'other' },
    { code: 'grabfood', name: 'GrabFood', description: 'Order dari GrabFood — numpad terkunci', color: '#00B14F', type: 'other', aliases: ['grab'] },
    { code: 'shopee', name: 'ShopeeFood', description: 'Order dari ShopeeFood — numpad terkunci', color: '#EE4D2D', type: 'other', aliases: ['shopeefood'] },
  ];
  // Offered in Backoffice from the start; they stay off until an admin (or the migration) enables them.
  const PRESETS = [
    { code: 'kredit_bca', name: 'Kredit BCA', description: 'Kartu kredit BCA', color: '#2563EB', type: 'card' },
    { code: 'kartu_kredit', name: 'Kartu Kredit', description: 'Kartu kredit bank lain', color: '#7C3AED', type: 'card' },
    { code: 'kredit_amex', name: 'Kredit AMEX', description: 'Kartu kredit American Express', color: '#0E7490', type: 'card' },
    { code: 'voucher_tiktok', name: 'Voucher Tiktok', description: 'Voucher dari TikTok', color: '#DB2777', type: 'other' },
  ];
  const DEFAULT_COLOR = '#64748B';
  const CODE_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;
  const RESERVED_CODES = new Set(['cash', 'openbill', 'open_bill', 'pending', 'lainnya']);
  const compact = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

  const builtinByKey = new Map();
  BUILTIN.forEach(method => [method.code, method.name, ...(method.aliases || [])].forEach(key => builtinByKey.set(compact(key), method)));
  const builtinFor = value => builtinByKey.get(compact(value));

  let current = null;

  function slugify(name) {
    let code = String(name ?? '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (code && !/^[a-z]/.test(code)) code = 'm_' + code;
    return code.slice(0, 40).replace(/_+$/, '');
  }

  function catalog(configured) {
    const entries = Array.isArray(configured) ? configured.filter(Boolean) : [];
    const configuredBuiltin = new Map();
    const custom = new Map();
    entries.forEach(entry => {
      const builtin = builtinFor(entry.code || entry.name);
      if (builtin) {
        configuredBuiltin.set(builtin.code, entry);
        return;
      }
      const code = entry.code || slugify(entry.name);
      if (!CODE_PATTERN.test(code) || RESERVED_CODES.has(code)) return;
      const preset = PRESETS.find(method => method.code === code);
      custom.set(code, {
        id: entry.id || null,
        code,
        posId: code,
        name: String(entry.name || preset?.name || code),
        description: entry.description ?? preset?.description ?? '',
        color: /^#[0-9a-f]{6}$/i.test(entry.icon || '') ? entry.icon : (preset?.color || DEFAULT_COLOR),
        type: entry.type || preset?.type || 'other',
        status: entry.status === 'active' ? 'active' : 'inactive',
        builtin: false,
      });
    });
    PRESETS.forEach(preset => {
      if (!custom.has(preset.code)) custom.set(preset.code, { ...preset, id: null, posId: preset.code, status: 'inactive', builtin: false });
    });
    const builtins = BUILTIN.map(method => {
      const entry = configuredBuiltin.get(method.code);
      // Without any saved configuration every standard method is available.
      const active = entries.length ? entry?.status === 'active' : true;
      return {
        id: entry?.id || null, code: method.code, posId: method.posId || method.code, name: method.name,
        description: method.description, color: method.color, type: method.type,
        status: active ? 'active' : 'inactive', builtin: true,
      };
    });
    return [...builtins, ...custom.values()];
  }

  function remember(configured) {
    current = catalog(configured);
    return current;
  }

  function find(value) {
    const builtin = builtinFor(value);
    const methods = current || catalog([]);
    if (builtin) return methods.find(method => method.code === builtin.code);
    const key = compact(value);
    if (!key) return undefined;
    return methods.find(method => compact(method.code) === key) || methods.find(method => compact(method.name) === key);
  }

  const label = value => find(value)?.name || value;
  const codeFor = value => find(value)?.code || compact(value);
  const color = value => find(value)?.color || '#E4540C';

  function toSettings(methods) {
    return methods.map((method, index) => ({
      id: method.id || null, code: method.code, name: method.name, description: method.description,
      type: method.type, icon: method.color, status: method.status, display_order: index,
    }));
  }

  function createCustom(methods, { name, description = '', color: chosenColor = DEFAULT_COLOR }) {
    const cleanName = validName(methods, name);
    const code = slugify(cleanName);
    if (!CODE_PATTERN.test(code) || RESERVED_CODES.has(code)) throw new Error('Nama metode tidak bisa dipakai');
    if (methods.some(method => compact(method.code) === compact(code))) throw new Error('Metode pembayaran sudah ada');
    return { id: null, code, posId: code, name: cleanName, description: String(description).trim().slice(0, 120), color: chosenColor, type: 'other', status: 'active', builtin: false };
  }

  function validName(methods, name, ownCode = null) {
    const cleanName = String(name ?? '').trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2 || cleanName.length > 40) throw new Error('Nama metode harus 2–40 karakter');
    const key = compact(cleanName);
    const builtin = builtinFor(cleanName);
    if (builtin || methods.some(method => method.code !== ownCode && (compact(method.name) === key || compact(method.code) === key))) {
      throw new Error('Metode pembayaran sudah ada');
    }
    return cleanName;
  }

  const api = Object.freeze({ catalog, remember, find, label, codeFor, color, toSettings, createCustom, validName, slugify });
  root.NashtyPayments = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
