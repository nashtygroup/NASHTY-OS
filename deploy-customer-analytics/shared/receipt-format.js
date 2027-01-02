(function (root) {
  const LINE = '-'.repeat(32);

  function money(value) {
    if (typeof value === 'number') return value.toLocaleString('id-ID');
    return String(value || '0').replace(/^Rp\s*/i, '');
  }

  function truthy(value) {
    return value === true || value === 'true' || value === 1 || value === '1';
  }

  function clean(value) {
    return String(value || '').trim();
  }

  function setting(settings, camel, snake, fallback = '') {
    return clean(settings?.[camel] ?? settings?.[snake] ?? fallback);
  }

  function imageSetting(settings, camel, snake) {
    const value = clean(settings?.[camel] ?? settings?.[snake]);
    return /^data:image\/(png|jpe?g|webp|svg\+xml);base64,/i.test(value) || /^https?:\/\//i.test(value) || value.startsWith('/') ? value : '';
  }

  function normalizeSettings(settings = {}) {
    return {
      name: setting(settings, 'receiptName', 'receipt_name', 'NASHTY HOT CHICKEN'),
      city: setting(settings, 'receiptCity', 'receipt_city'),
      address: setting(settings, 'receiptAddress', 'receipt_address', 'Jl. Lotus Tim. RT.004/RW.019, Bekasi'),
      phone: setting(settings, 'receiptPhone', 'receipt_phone', '081211739055'),
      footer: setting(settings, 'receiptFooter', 'receipt_footer', "IT AIN'T TASTY IF IT AIN'T NASHTY"),
      logo: imageSetting(settings, 'receiptLogo', 'receipt_logo'),
      qr: imageSetting(settings, 'receiptQr', 'receipt_qr'),
      reviewQr: imageSetting(settings, 'receiptReviewQr', 'receipt_review_qr'),
      waQr: imageSetting(settings, 'receiptWaQr', 'receipt_wa_qr'),
      loyalty: truthy(settings.receiptLoyalty ?? settings.receipt_loyalty),
      review: truthy(settings.receiptReview ?? settings.receipt_review),
      wa: truthy(settings.receiptWa ?? settings.receipt_wa)
    };
  }

  function pair(left, right) {
    left = clean(left);
    right = clean(right);
    const gap = Math.max(1, 32 - left.length - right.length);
    return `${left}${' '.repeat(gap)}${right}`;
  }

  function center(text) {
    text = clean(text);
    if (text.length >= 32) return text;
    return `${' '.repeat(Math.floor((32 - text.length) / 2))}${text}`;
  }

  function queueNo(receipt = {}) {
    const explicit = clean(receipt.queueNo ?? receipt.queue_no);
    if (explicit) return explicit;
    const orderNumber = clean(receipt.orderNumber ?? receipt.order_number ?? receipt.no ?? receipt.receiptNo ?? receipt.receipt_no);
    const match = orderNumber.match(/-(\d+)$/);
    return match ? String(Number(match[1]) || 1) : '';
  }

  function orderType(receipt = {}, kitchenReceipt = false) {
    const type = clean(receipt.type || receipt.orderType || receipt.order_type).toLowerCase();
    if (type === 'take' || type === 'takeaway') return '* Take Away *';
    if (type === 'gofood') return '* GoFood *';
    if (type === 'grabfood') return '* GrabFood *';
    if (type === 'shopee' || type === 'shopeefood') return '* ShopeeFood *';
    if (kitchenReceipt) return '* Dine In *';
    const table = clean(receipt.table || receipt.tableNo || receipt.table_no || receipt.tableNumber || receipt.table_number);
    const guests = receipt.guestCount || receipt.guest_count;
    return `* Dine In${table ? ` - Meja ${table}` : ''}${guests ? ` / ${guests} tamu` : ''} *`;
  }

  function renderLines(receipt = {}, rawSettings = {}) {
    const settings = normalizeSettings(rawSettings);
    const kitchenReceipt = truthy(rawSettings.kitchenReceipt ?? rawSettings.receiptKitchen ?? rawSettings.kitchen_receipt);
    const lines = [
      center(settings.name),
      ...(settings.city ? [center(settings.city)] : []),
      center(settings.address),
      center(settings.phone),
      LINE
    ];

    const isCopy = truthy(receipt.isCopy ?? receipt.is_copy ?? receipt.copy);
    if (isCopy) lines.push(center('THIS IS A COPY'), LINE);

    const queue = queueNo(receipt);
    if (queue) lines.push(center(`Queue No: ${queue}`), LINE);
    if (receipt.date) lines.push(receipt.date);
    lines.push(pair('Receipt', receipt.no || receipt.receiptNo || '-'));
    lines.push(pair('Kasir', receipt.cashier || 'System'));
    if (receipt.member) lines.push(pair('Member', receipt.member));
    lines.push(LINE, center(orderType(receipt, kitchenReceipt)), LINE);

    for (const item of receipt.items || []) {
      const name = item.name || item.product_name || item.n || 'Item';
      const qty = item.qty ?? item.quantity ?? 1;
      const price = money(item.price ?? item.unit_price ?? item.p);
      const total = money(item.total ?? ((Number(item.p || item.unit_price || 0) || 0) * qty));
      lines.push(clean(name), pair(`${qty}x @${price}`, total));
      const modifiers = item.modifiers || item.modifier_names || (Array.isArray(item.mods) ? item.mods.join(', ') : '');
      if (modifiers) lines.push(`  + ${modifiers}`);
    }

    lines.push(LINE);
    lines.push(pair('Subtotal', money(receipt.subtotal ?? receipt.sub)));
    if (Number(receipt.discount ?? receipt.disc ?? 0) > 0) lines.push(pair('Diskon', `-${money(receipt.discount ?? receipt.disc)}`));
    if (receipt.tax !== undefined) lines.push(pair(receipt.taxLabel || 'Pajak 11%', money(receipt.tax)));
    if (receipt.service !== undefined || receipt.svc !== undefined) lines.push(pair(receipt.serviceLabel || 'Service 5%', money(receipt.service ?? receipt.svc)));
    lines.push(LINE);
    lines.push(pair('TOTAL', money(receipt.total)));
    if (receipt.method) lines.push(pair(receipt.method, money(receipt.paid ?? receipt.total)));
    lines.push(LINE);
    if (settings.loyalty) lines.push(center('Loyalty: scan QR di kasir'));
    if (settings.review) lines.push(center('Review kami di Google'));
    if (settings.wa) lines.push(center('WhatsApp kami untuk order berikutnya'));
    if (settings.footer) lines.push(...settings.footer.split(/\r?\n/).map(center));
    return lines;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
  }

  function imageHtml(src, kind) {
    src = clean(src);
    if (!src) return '';
    const style = kind === 'qr'
      ? 'display:block;width:86px;height:86px;object-fit:contain;margin:8px auto 5px'
      : 'display:block;max-width:116px;max-height:64px;object-fit:contain;margin:0 auto 8px';
    return `<img alt="${kind === 'qr' ? 'QR Struk' : 'Logo Struk'}" src="${escapeHtml(src)}" style="${style}">`;
  }

  function renderHtml(receipt, settings) {
    return `<pre style="margin:0;white-space:pre-wrap;font-family:var(--mo,monospace);font-size:11px;line-height:1.45;color:#000">${escapeHtml(renderLines(receipt, settings).join('\n'))}</pre>`;
  }

  function renderPaper(receipt, settings) {
    const normalized = normalizeSettings(settings);
    return `<div class="rp-paper" style="width:274px;max-width:100%;margin:0 auto;background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:10px;overflow:hidden;font-family:'Courier New',monospace;font-size:12px;line-height:1.35;color:#111;box-shadow:0 1px 3px rgba(0,0,0,.07),0 1px 2px rgba(0,0,0,.05)">
      <div class="perf" style="height:8px;background:#f5f5f5;background-image:radial-gradient(circle at 7px 4px,#ddd 3px,transparent 3px);background-size:14px 8px"></div>
      <div class="rp-b" style="padding:13px 11px">${imageHtml(normalized.logo, 'logo')}${renderHtml(receipt, settings)}${normalized.loyalty ? imageHtml(normalized.qr, 'qr') : ''}${normalized.review ? imageHtml(normalized.reviewQr, 'qr') : ''}${normalized.wa ? imageHtml(normalized.waQr, 'qr') : ''}</div>
      <div class="perf" style="height:8px;background:#f5f5f5;background-image:radial-gradient(circle at 7px 4px,#ddd 3px,transparent 3px);background-size:14px 8px"></div>
    </div>`;
  }

  root.NashtyReceipt = { renderLines, renderHtml, renderPaper, normalizeSettings };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.NashtyReceipt;
})(typeof window !== 'undefined' ? window : globalThis);
