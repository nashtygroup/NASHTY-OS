(function (root) {
  const LINE = '-'.repeat(32);

  function money(value) {
    if (typeof value === 'number') return value.toLocaleString('id-ID');
    return String(value || '0').replace(/^Rp\s*/i, '');
  }

  function truthy(value) {
    return value === true || value === 'true' || value === 1 || value === '1';
  }

  function number(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  function clean(value) {
    return String(value || '').trim();
  }

  function setting(settings, camel, snake, fallback = '') {
    return clean(settings?.[camel] ?? settings?.[snake] ?? fallback);
  }

  function textSetting(settings, camel, snake, fallback) {
    return setting(settings, camel, snake, fallback);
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
      loyaltyText: textSetting(settings, 'receiptLoyaltyText', 'receipt_loyalty_text', 'Scan QR Loyalty kami'),
      reviewText: textSetting(settings, 'receiptReviewText', 'receipt_review_text', 'Review kami di Google'),
      waText: textSetting(settings, 'receiptWaText', 'receipt_wa_text', 'WhatsApp kami untuk order berikutnya'),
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

  function rateLabel(name, rate) {
    const n = number(rate);
    return `${name} ${Number.isInteger(n) ? n : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`;
  }

  function taxRate(receipt, settings) {
    if (receipt.taxRate !== undefined || receipt.tax_rate !== undefined) return receipt.taxRate ?? receipt.tax_rate;
    if (receipt.taxRateBps !== undefined || receipt.tax_rate_bps !== undefined) return number(receipt.taxRateBps ?? receipt.tax_rate_bps) / 100;
    return settings.taxRate ?? settings.tax_rate ?? 11;
  }

  function serviceRate(receipt, settings) {
    if (receipt.serviceRate !== undefined || receipt.service_rate !== undefined) return receipt.serviceRate ?? receipt.service_rate;
    if (receipt.serviceChargeRateBps !== undefined || receipt.service_charge_rate_bps !== undefined) return number(receipt.serviceChargeRateBps ?? receipt.service_charge_rate_bps) / 100;
    return settings.serviceCharge ?? settings.service_charge ?? 5;
  }

  function queueNo(receipt = {}) {
    const explicit = clean(receipt.queueNo ?? receipt.queue_no);
    if (explicit) return explicit;
    const orderNumber = clean(receipt.orderNumber ?? receipt.order_number ?? receipt.no ?? receipt.receiptNo ?? receipt.receipt_no);
    const match = orderNumber.match(/-(\d+)$/);
    return match ? String(Number(match[1]) || 1) : '';
  }

  function center(text) {
    text = clean(text);
    if (text.length >= 32) return text;
    return `${' '.repeat(Math.floor((32 - text.length) / 2))}${text}`;
  }

  function wrapText(text, width = 32) {
    const words = clean(text).split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const word of words) {
      if (!line) line = word;
      else if ((line + ' ' + word).length <= width) line += ' ' + word;
      else {
        lines.push(line);
        line = word;
      }
      while (line.length > width) {
        lines.push(line.slice(0, width));
        line = line.slice(width);
      }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  }

  function reportRow(label, value, width = 32) {
    width = Math.max(8, Math.floor(number(width, 32)));
    const labelLines = wrapText(label, width);
    const valueLines = wrapText(value, width);
    const output = labelLines.slice(0, -1);
    const lastLabel = labelLines.at(-1) || '';

    if (valueLines.length === 1 && lastLabel.length + valueLines[0].length < width) {
      output.push(lastLabel + ' '.repeat(width - lastLabel.length - valueLines[0].length) + valueLines[0]);
      return output;
    }

    if (lastLabel) output.push(lastLabel);
    valueLines.forEach(line => output.push(line.padStart(width)));
    return output;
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
    const qrSections = kitchenReceipt ? [] : promoSections(settings);
    const headerLines = kitchenReceipt
      ? wrapText(settings.name).map(center)
      : [
          ...wrapText(settings.name).map(center),
          ...(settings.city ? wrapText(settings.city).map(center) : []),
          ...wrapText(settings.address).map(center),
          ...wrapText(settings.phone).map(center)
        ];
    const lines = [...headerLines, LINE];

    const isCopy = truthy(receipt.isCopy ?? receipt.is_copy ?? receipt.copy);
    if (isCopy) lines.push(center('THIS IS A COPY'), LINE);

    const queue = queueNo(receipt);
    if (queue) lines.push(...wrapText(`Queue No: ${queue}`).map(center), LINE);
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
      lines.push(clean(name), kitchenReceipt ? `${qty}x` : pair(`${qty}x @${price}`, total));
      const modifiers = item.modifiers || item.modifier_names || (Array.isArray(item.mods) ? item.mods.join(', ') : '');
      const notes = clean(item.notes || item.note);
      const detail = [modifiers, notes && !String(modifiers).includes(notes) ? notes : ''].filter(Boolean).join(', ');
      if (detail) lines.push(...wrapText(`+ ${detail}`, 30).map(line => `  ${line}`));
    }

    const orderNote = clean(receipt.deliveryNote || receipt.delivery_note || receipt.delivNote || receipt.orderNote);
    if (orderNote) lines.push(LINE, ...wrapText(`Catatan: ${orderNote}`));
    if (kitchenReceipt) return lines;
    lines.push(LINE);
    lines.push(pair('Subtotal', money(receipt.subtotal ?? receipt.sub)));
    if (Number(receipt.discount ?? receipt.disc ?? 0) > 0) lines.push(pair('Diskon', `-${money(receipt.discount ?? receipt.disc)}`));
    const taxAmount = number(receipt.tax);
    const serviceAmount = number(receipt.service ?? receipt.svc);
    if (taxAmount > 0) lines.push(pair(receipt.taxLabel || rateLabel('Pajak', taxRate(receipt, rawSettings)), money(taxAmount)));
    if (serviceAmount > 0) lines.push(pair(receipt.serviceLabel || rateLabel('Service', serviceRate(receipt, rawSettings)), money(serviceAmount)));
    lines.push(LINE);
    lines.push(pair('TOTAL', money(receipt.total)));
    if (receipt.method) lines.push(pair(receipt.method, money(receipt.paid ?? receipt.total)));
    lines.push(LINE);
    for (const section of qrSections) lines.push(...wrapText(section.text).map(center));
    if (settings.footer) lines.push(...settings.footer.split(/\r?\n/).flatMap(line => wrapText(line).map(center)));
    return lines;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
  }

  function imageHtml(src, alt, kind) {
    src = clean(src);
    if (!src) return '';
    const style = kind === 'qr'
      ? 'display:block;width:86px;height:86px;object-fit:contain;margin:8px auto 5px'
      : 'display:block;max-width:116px;max-height:64px;object-fit:contain;margin:0 auto 8px';
    return `<img alt="${escapeHtml(alt)}" src="${escapeHtml(src)}" style="${style}">`;
  }

  function promoSections(settings) {
    return [
      settings.loyalty ? { text: settings.loyaltyText, image: settings.qr, alt: 'QR Loyalty' } : null,
      settings.review ? { text: settings.reviewText, image: settings.reviewQr, alt: 'QR Google Review' } : null,
      settings.wa ? { text: settings.waText, image: settings.waQr, alt: 'QR WhatsApp' } : null
    ].filter(section => section && section.text);
  }

  function renderPromoHtml(settings) {
    return promoSections(settings).map(section => (
      `<div style="text-align:center;margin:8px 0 5px">`
      + `<div style="font-size:11px;line-height:1.35;color:#111;white-space:pre-wrap">${escapeHtml(section.text)}</div>`
      + imageHtml(section.image, section.alt, 'qr')
      + `</div>`
    )).join('');
  }

  function renderPaperLines(receipt, settings) {
    const copy = { ...settings, receiptLoyalty: false, receiptReview: false, receiptWa: false };
    return renderLines(receipt, copy);
  }

  function renderHtml(receipt, settings) {
    return `<pre style="margin:0;white-space:pre-wrap;font-family:var(--mo,monospace);font-size:11px;line-height:1.45;color:#000">${escapeHtml(renderLines(receipt, settings).join('\n'))}</pre>`;
  }

  function renderPaper(receipt, settings) {
    const normalized = normalizeSettings(settings);
    const kitchenReceipt = truthy(settings?.kitchenReceipt ?? settings?.receiptKitchen ?? settings?.kitchen_receipt);
    return `<div class="rp-paper" style="width:274px;max-width:100%;margin:0 auto;background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:10px;overflow:hidden;font-family:'Courier New',monospace;font-size:12px;line-height:1.35;color:#111;box-shadow:0 1px 3px rgba(0,0,0,.07),0 1px 2px rgba(0,0,0,.05)">
      <div class="perf" style="height:8px;background:#f5f5f5;background-image:radial-gradient(circle at 7px 4px,#ddd 3px,transparent 3px);background-size:14px 8px"></div>
      <div class="rp-b" style="padding:13px 11px">${kitchenReceipt ? '' : imageHtml(normalized.logo, 'Logo Struk', 'logo')}<pre style="margin:0;white-space:pre-wrap;font-family:var(--mo,monospace);font-size:11px;line-height:1.45;color:#000">${escapeHtml(renderPaperLines(receipt, settings).join('\n'))}</pre>${kitchenReceipt ? '' : renderPromoHtml(normalized)}</div>
      <div class="perf" style="height:8px;background:#f5f5f5;background-image:radial-gradient(circle at 7px 4px,#ddd 3px,transparent 3px);background-size:14px 8px"></div>
    </div>`;
  }

  root.NashtyReceipt = { renderLines, renderHtml, renderPaper, normalizeSettings, reportRow, wrapText };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.NashtyReceipt;
})(typeof window !== 'undefined' ? window : globalThis);
