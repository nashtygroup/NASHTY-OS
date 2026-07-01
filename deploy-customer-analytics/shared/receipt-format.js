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

  function normalizeSettings(settings = {}) {
    return {
      name: setting(settings, 'receiptName', 'receipt_name', 'NASHTY HOT CHICKEN'),
      city: setting(settings, 'receiptCity', 'receipt_city'),
      address: setting(settings, 'receiptAddress', 'receipt_address', 'Jl. Lotus Tim. RT.004/RW.019, Bekasi'),
      phone: setting(settings, 'receiptPhone', 'receipt_phone', '081211739055'),
      footer: setting(settings, 'receiptFooter', 'receipt_footer', "IT AIN'T TASTY IF IT AIN'T NASHTY"),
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

  function orderType(receipt = {}) {
    if (receipt.type === 'take' || receipt.type === 'takeaway') return '* Take Away *';
    const table = clean(receipt.table || receipt.tableNo || receipt.table_no);
    const guests = receipt.guestCount || receipt.guest_count;
    return `* Dine In${table ? ` - Meja ${table}` : ''}${guests ? ` / ${guests} tamu` : ''} *`;
  }

  function renderLines(receipt = {}, rawSettings = {}) {
    const settings = normalizeSettings(rawSettings);
    const lines = [
      center(settings.name),
      ...(settings.city ? [center(settings.city)] : []),
      center(settings.address),
      center(settings.phone),
      LINE
    ];

    if (receipt.queueNo || receipt.queue_no) lines.push(center(`Queue No: ${receipt.queueNo || receipt.queue_no}`), LINE);
    if (receipt.date) lines.push(receipt.date);
    lines.push(pair('Receipt', receipt.no || receipt.receiptNo || '-'));
    lines.push(pair('Kasir', receipt.cashier || 'System'));
    if (receipt.member) lines.push(pair('Member', receipt.member));
    lines.push(LINE, center(orderType(receipt)), LINE);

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

  function renderHtml(receipt, settings) {
    return `<pre style="margin:0;white-space:pre-wrap;font-family:var(--mo,monospace);font-size:11px;line-height:1.45;color:#000">${escapeHtml(renderLines(receipt, settings).join('\n'))}</pre>`;
  }

  function renderPaper(receipt, settings) {
    return `<div class="rp-paper" style="width:274px;max-width:100%;margin:0 auto;background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:10px;overflow:hidden;font-family:'Courier New',monospace;font-size:12px;line-height:1.35;color:#111;box-shadow:0 1px 3px rgba(0,0,0,.07),0 1px 2px rgba(0,0,0,.05)">
      <div class="perf" style="height:8px;background:#f5f5f5;background-image:radial-gradient(circle at 7px 4px,#ddd 3px,transparent 3px);background-size:14px 8px"></div>
      <div class="rp-b" style="padding:13px 11px">${renderHtml(receipt, settings)}</div>
      <div class="perf" style="height:8px;background:#f5f5f5;background-image:radial-gradient(circle at 7px 4px,#ddd 3px,transparent 3px);background-size:14px 8px"></div>
    </div>`;
  }

  root.NashtyReceipt = { renderLines, renderHtml, renderPaper, normalizeSettings };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.NashtyReceipt;
})(typeof window !== 'undefined' ? window : globalThis);
