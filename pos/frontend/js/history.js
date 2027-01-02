    /* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â
       DISCOUNT
    Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
    function showDiscModal() {
      const { sub } = calcT();
      const ov = document.createElement('div'); ov.className = 'ov'; ov.id = 'mo-disc';
      ov.innerHTML = `<div class="mo dmo"><div class="mo-h"><div class="mo-t">Beri Diskon</div><div class="mo-x" onclick="document.getElementById('mo-disc').remove()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></div></div><div class="mo-b"><p style="font-size:12px;color:var(--txt2);margin-bottom:12px">Subtotal: <strong style="color:var(--txt)">${fr(sub)}</strong></p><div class="disc-presets">${[5, 10, 15, 20, 25].map(p => `<button class="dp" onclick="setDiscPct(${p},${sub})">${p}%</button>`).join('')}</div><p style="font-size:11px;color:var(--txt3);margin:-4px 0 10px">Diskon di atas 20% perlu PIN manager.</p><input class="disc-inp" id="disc-inp" type="number" value="${discount}" min="0" max="${sub}"><button class="btn-apl" onclick="applyDisc()">Terapkan Diskon</button></div></div>`;
      ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
      document.body.appendChild(ov);
    }
    function setDiscPct(p, sub) { const i = document.getElementById('disc-inp'); if (i) i.value = Math.round(sub * p / 100); }
    // A discount above 20% of the subtotal needs a manager's own PIN (checked again by the server).
    function discountNeedsManager(value, sub) { return Number(value) > 0 && Number(value) * 5 > Number(sub); }
    function discountApproved(value) { return !!(discountApproval && discountApproval.approvalId && Number(discountApproval.maxAmount) >= Number(value)); }
    async function applyDisc() {
      const { sub } = calcT();
      const value = Math.max(0, parseInt(document.getElementById('disc-inp')?.value || '0') || 0);
      const effective = Math.min(value, sub);
      if (discountNeedsManager(effective, sub) && !discountApproved(effective)) {
        const pct = Math.round(effective * 100 / Math.max(1, sub));
        const approval = await askManagerPin({
          title: 'Diskon ' + pct + '%',
          subtitle: 'Diskon ' + fr(effective) + ' lebih dari 20% subtotal. Minta manager memasukkan PIN-nya.',
          purpose: 'discount', maxAmount: effective,
          reason: 'Diskon ' + pct + '% dari subtotal ' + fr(sub),
        });
        if (!approval) return;
        discountApproval = approval;
      } else if (!discountNeedsManager(effective, sub)) {
        discountApproval = null;
      }
      discount = value; document.getElementById('mo-disc')?.remove(); renderCart();
      if (discountApproval && discountNeedsManager(effective, sub)) toast('Diskon disetujui ' + (discountApproval.managerName || 'manager'), 'success');
    }

    /* ── Manager PIN: a manager's own PIN, verified by the server ── */
    function askManagerPin({ title, subtitle, purpose, maxAmount, reason, orderId = null }) {
      return new Promise(async (resolve) => {
        const cloud = window.NashtyCloud;
        if (!cloud?.enabled || typeof cloud.managerApproval !== 'function') { toast('PIN manager butuh koneksi ke server.', 'err'); resolve(null); return; }
        let managers = [];
        try { managers = (await cloud.getStaff()).filter(person => ['owner', 'manager'].includes(person.role)); }
        catch (e) { toast('Butuh koneksi internet untuk PIN manager.', 'err'); resolve(null); return; }
        if (!managers.length) { toast('Belum ada staff dengan peran manager di outlet ini.', 'err'); resolve(null); return; }
        let digits = [];
        let busy = false;
        const ov = document.createElement('div'); ov.className = 'ov'; ov.id = 'mo-mgr';
        const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'DEL'];
        ov.innerHTML = '<div class="mo vmo" style="width:380px">'
          + '<div class="mo-h"><div class="mo-t">PIN Manager</div><div class="mo-x" data-mgr-close><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></div></div>'
          + '<div class="mo-b">'
          + '<div class="vtitl">' + escHtml(title) + '</div>'
          + '<div class="vsub">' + escHtml(subtitle) + '</div>'
          + '<div style="margin-bottom:12px"><div style="font-size:10px;font-weight:700;color:var(--txt3);text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">Manager</div>'
          + '<select id="mgr-sel" style="width:100%;background:var(--sf2);border:1px solid var(--brd2);border-radius:9px;padding:9px 12px;font-size:14px;font-weight:600;color:var(--txt);outline:none;font-family:var(--fn);cursor:pointer;appearance:none;-webkit-appearance:none">'
          + managers.map(m => '<option value="' + escHtml(m.id) + '">' + escHtml(m.name) + '</option>').join('')
          + '</select></div>'
          + '<div class="pin-dots"><div class="pdot" id="md0"></div><div class="pdot" id="md1"></div><div class="pdot" id="md2"></div><div class="pdot" id="md3"></div></div>'
          + '<div class="pin-err" id="mgr-err"></div>'
          + '<div class="pin-pad">' + keys.map(k => !k ? '<div></div>' : '<button class="ppk' + (k === 'DEL' ? ' dl' : '') + '" data-mgr-key="' + k + '">' + (k === 'DEL' ? '&#x232B;' : k) + '</button>').join('') + '</div>'
          + '<button class="btn-cv" data-mgr-close>Batalkan</button>'
          + '</div></div>';
        const finish = (value) => { ov.remove(); resolve(value); };
        const dots = () => { for (let i = 0; i < 4; i++) document.getElementById('md' + i)?.classList.toggle('on', i < digits.length); };
        const showErr = (text) => { const e = document.getElementById('mgr-err'); if (e) { e.textContent = text; e.style.color = 'var(--rd)'; } };
        ov.addEventListener('click', async (event) => {
          if (event.target === ov || event.target.closest('[data-mgr-close]')) { if (!busy) finish(null); return; }
          const key = event.target.closest('[data-mgr-key]')?.dataset.mgrKey;
          if (!key || busy) return;
          if (key === 'DEL') digits.pop(); else if (digits.length < 4) digits.push(key);
          dots();
          if (digits.length < 4) return;
          busy = true;
          const managerStaffId = document.getElementById('mgr-sel')?.value;
          try {
            const result = await cloud.managerApproval({ purpose, managerStaffId, pin: digits.join(''), maxAmount, reason, orderId });
            const manager = managers.find(m => m.id === managerStaffId);
            finish({ approvalId: result.approvalId, maxAmount: Number(result.maxAmount ?? maxAmount), managerStaffId, managerName: manager?.name || 'Manager' });
          } catch (err) {
            busy = false; digits = []; dots();
            if (err.code === 'STAFF_LOCKED') showErr('PIN manager ini terkunci sementara karena salah berkali-kali. Coba lagi nanti.');
            else if (err.code === 'PIN_INVALID') showErr('PIN manager salah.');
            else if (err.code === 'MANAGER_REQUIRED') showErr('Staff ini bukan manager.');
            else if (!err.status) showErr('Butuh koneksi internet untuk PIN manager.');
            else showErr(err.message || 'Persetujuan manager gagal.');
          }
        });
        document.body.appendChild(ov);
      });
    }

    /* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â
       HISTORY
    Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
    let histOffset = 0;
    let isHistEnd = false;
    let posReceiptSettings = null;

    async function loadReceiptSettings(force = false) {
      if (posReceiptSettings && !force) return posReceiptSettings;
      try {
        posReceiptSettings = await API.settings.getReceiptSettings();
      } catch (error) {
        console.warn('Failed to load receipt settings', error);
        posReceiptSettings = {};
      }
      return posReceiptSettings;
    }

    function receiptCfg() {
      const s = posReceiptSettings || {};
      const yes = value => value === true || value === 'true' || value === 1 || value === '1';
      return {
        name: s.receiptName || s.receipt_name || 'NASHTY HOT CHICKEN',
        city: s.receiptCity || s.receipt_city || '',
        address: s.receiptAddress || s.receipt_address || '',
        phone: s.receiptPhone || s.receipt_phone || '',
        footer: s.receiptFooter || s.receipt_footer || "IT AIN'T TASTY IF IT AIN'T NASHTY",
        loyalty: yes(s.receiptLoyalty ?? s.receipt_loyalty),
        review: yes(s.receiptReview ?? s.receipt_review),
        wa: yes(s.receiptWa ?? s.receipt_wa)
      };
    }

    function historyRateLabel(name, value, fallback) {
      const rate = Number(value ?? fallback ?? 0);
      return name + ' (' + rate + '%)';
    }
    function historyTaxLabel(h) {
      const settings = window.POS_SETTINGS || {};
      const taxOn = settings.taxEnabled === undefined || settings.taxEnabled === null ? true : settings.taxEnabled !== false && settings.taxEnabled !== 'false' && settings.taxEnabled !== 0 && settings.taxEnabled !== '0';
      const rate = h.taxRate ?? h.tax_rate ?? (h.taxRateBps !== undefined ? h.taxRateBps / 100 : undefined) ?? (h.tax_rate_bps !== undefined ? h.tax_rate_bps / 100 : undefined) ?? (taxOn ? settings.taxRate : 0);
      return historyRateLabel('Pajak', rate, 11);
    }
    function historyServiceLabel(h) {
      const settings = window.POS_SETTINGS || {};
      const serviceOn = settings.serviceChargeEnabled === undefined || settings.serviceChargeEnabled === null
        ? (settings.service_charge_enabled === undefined || settings.service_charge_enabled === null ? Number(settings.serviceCharge ?? 5) > 0 : settings.service_charge_enabled !== false && settings.service_charge_enabled !== 'false' && settings.service_charge_enabled !== 0 && settings.service_charge_enabled !== '0')
        : settings.serviceChargeEnabled !== false && settings.serviceChargeEnabled !== 'false' && settings.serviceChargeEnabled !== 0 && settings.serviceChargeEnabled !== '0';
      const rate = h.serviceRate ?? h.service_rate ?? (h.serviceChargeRateBps !== undefined ? h.serviceChargeRateBps / 100 : undefined) ?? (h.service_charge_rate_bps !== undefined ? h.service_charge_rate_bps / 100 : undefined) ?? (serviceOn ? settings.serviceCharge : 0);
      return historyRateLabel('Service', rate, 5);
    }
    const HISTORY_PAYMENT_DEDUCTION_RULES = {
      gofood: { label: 'GoFood', commissionRate: 20, fixedFee: 1000 },
      grabfood: { label: 'GrabFood', commissionRate: 20, fixedFee: 0 },
      shopeefood: { label: 'ShopeeFood', commissionRate: 20, fixedFee: 0 },
      qris: { label: 'QRIS', commissionRate: 0.7, fixedFee: 0 },
      debitbca: { label: 'Debit BCA', commissionRate: 0.15, fixedFee: 0 },
      debitnonbca: { label: 'Debit Non-BCA', commissionRate: 1, fixedFee: 0 }
    };
    function historyPaymentDeduction(h) {
      const fallbackKey = String(h.method || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const key = typeof paymentDeductionKey === 'function' ? paymentDeductionKey(h.method) : ({ shopee: 'shopeefood', shopeefood: 'shopeefood', grab: 'grabfood', grabfood: 'grabfood', gofood: 'gofood', qris: 'qris', bca: 'debitbca', debitbca: 'debitbca', debit: 'debitnonbca', debitnonbca: 'debitnonbca' })[fallbackKey];
      const rule = (typeof POS_PAYMENT_DEDUCTION_RULES !== 'undefined' ? POS_PAYMENT_DEDUCTION_RULES : HISTORY_PAYMENT_DEDUCTION_RULES)[key];
      if (!rule) return null;
      const gross = Number(h.total || 0);
      const fixedFeeAmount = Number(rule.fixedFee || 0);
      const commissionAmount = Math.round(gross * Number(rule.commissionRate || 0) / 100);
      const totalDeduction = fixedFeeAmount + commissionAmount;
      if (totalDeduction <= 0) return null;
      return {
        label: rule.label,
        totalDeduction,
        netReceived: gross - totalDeduction
      };
    }
    function historyOrderTypeLabel(h) {
      const labels = { dine: 'Dine In', 'dine-in': 'Dine In', take: 'Take Away', takeaway: 'Take Away', gofood: 'GoFood', grabfood: 'GrabFood', shopee: 'ShopeeFood', shopeefood: 'ShopeeFood' };
      return labels[h.type] || h.table || 'Take Away';
    }
    function isOpenBillTxn(h) {
      return h && h.status !== 'voided' && h.status !== 'cancelled' && (h.status === 'open_bill' || h.paymentStatus === 'pending' || h.payment_status === 'pending' || String(h.method || '').toLowerCase() === 'open bill');
    }
    function openBillsFirst(a, b) {
      const ao = isOpenBillTxn(a) ? 1 : 0;
      const bo = isOpenBillTxn(b) ? 1 : 0;
      if (ao !== bo) return bo - ao;
      return String(b.date || '').localeCompare(String(a.date || '')) || String(b.time || '').localeCompare(String(a.time || ''));
    }
    function historyStatus(o) {
      if (o.payment_status === 'pending') return 'open_bill';
      if (o.order_status === 'voided' || o.order_status === 'cancelled') return o.order_status;
      if (o.order_status === 'paid' || o.order_status === 'confirmed' || o.order_status === 'completed' || o.payment_status === 'completed' || o.payment_status === 'paid') return 'done';
      return o.order_status;
    }

    async function refreshHistorySummary() {
      try {
        const res = await API.orders.getAll({ limit: 1000, offset: 0 });
        const orders = res && Array.isArray(res.orders) ? res.orders : [];
        const total = orders.reduce((sum, order) => sum + Number(order.total || 0), 0);
        const badge = document.getElementById('history-count-badge');
        const summary = document.getElementById('history-summary');
        if (badge) badge.textContent = orders.length.toLocaleString('id-ID') + ' Txn';
        if (summary) summary.textContent = orders.length.toLocaleString('id-ID') + ' txn - ' + frS(total);
      } catch (error) {
        console.error('Failed to refresh history summary', error);
      }
    }

    function setFilter(f, el) {
      histFilter = f; document.querySelectorAll('.fbt').forEach(b => b.classList.remove('act')); el.classList.add('act');
      histOffset = 0; isHistEnd = false;
      loadHist();
    }
    function histSearch(q) { histQ = q; renderHistUI(); }

    async function loadHist() {
      if (histOffset === 0 && histFilter === 'all') refreshHistorySummary();
      loadReceiptSettings();
      const el = document.getElementById('hist-items');
      if(histOffset === 0) el.innerHTML = '<div style="text-align:center;padding:32px;color:var(--txt3);font-size:12px">Memuat data...</div>';
      
      try {
        const filters = { limit: 20, offset: histOffset };
        if (histFilter === 'last7' || histFilter === 'last30') {
          const to = new Date();
          const from = new Date();
          from.setDate(to.getDate() - (histFilter === 'last7' ? 6 : 29));
          filters.dateFrom = from.toLocaleDateString('en-CA');
          filters.dateTo = to.toLocaleDateString('en-CA');
        } else if (histFilter !== 'all') filters.status = histFilter;
        
        const res = await API.orders.getAll(filters);
        if (res && res.orders) {
          const mapped = res.orders.map(o => {
            const d = new Date(o.created_at ? o.created_at.replace(' ', 'T') + (o.created_at.includes('Z') ? '' : 'Z') : Date.now());
            return {
              id: o.id,
              no: o.order_number,
              queueNo: queueNoFromOrderNumber(o.order_number),
              table: o.table_number || (o.order_type === 'dine' ? 'T??' : 'TAKE'),
              type: o.order_type,
              cashier: o.cashier_name || 'System',
              date: d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'),
              time: String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'),
              method: o.payment_method || (o.payment_status === 'pending' ? 'Open Bill' : 'Belum dibayar'),
              paymentStatus: o.payment_status,
              status: historyStatus(o),
              voidBy: o.void_by_name || '',
              voidReason: o.void_reason || '',
              sub: o.subtotal, disc: o.discount, tax: o.tax, svc: o.service_charge, total: o.total,
              taxRateBps: o.tax_rate_bps,
              serviceChargeRateBps: o.service_charge_rate_bps,
              guestCount: Number(o.guest_count ?? o.guestCount ?? 0),
              notes: o.notes || '',
              orderNote: o.notes || '',
              deliveryNote: o.delivery_note || o.deliveryNote || '',
              memberId: o.member_id || o.memberId || null,
              member: o.member || o.member_name || ((o.member_id || o.memberId) ? (o.customer_name || o.customerName || 'Member') : null),
              customerPhone: o.customer_phone || o.customerPhone || '',
              customerEmail: o.customer_email || o.customerEmail || '',
              items: (o.items || []).map(it => {
                let modsList = it.modifier_names ? it.modifier_names.split(', ') : [];
                if (it.notes) modsList.push(it.notes);
                return {
                  id: it.product_id, n: it.name, qty: it.quantity, p: it.unit_price,
                  mods: modsList
                };
              })
            };
          });
          
          if (histOffset === 0) {
            HISTORY = mapped.sort(openBillsFirst);
          } else {
            HISTORY = HISTORY.concat(mapped).sort(openBillsFirst);
          }
          if (mapped.length < 20) isHistEnd = true;
          renderHistUI();
        }
      } catch (e) {
        console.error(e);
        toast('Gagal memuat riwayat', 'err');
      }
    }

    function renderHistUI() {
      const el = document.getElementById('hist-items');
      const items = HISTORY.slice().sort(openBillsFirst).filter(h => {
        if (histQ) { const q = histQ.toLowerCase(); return h.no.toLowerCase().includes(q) || String(h.table).toLowerCase().includes(q) || h.cashier.toLowerCase().includes(q) || (h.member || '').toLowerCase().includes(q); }
        return true;
      });
      el.innerHTML = '';
      if (!items.length) { el.innerHTML = '<div style="text-align:center;padding:32px;color:var(--txt3);font-size:12px">Tidak ada transaksi</div>'; return; }
      items.forEach(h => {
        const d = document.createElement('div');
        d.className = 'hcard' + (selTxn && selTxn.id === h.id ? ' active' : '') + (h.status === 'voided' || h.status === 'cancelled' ? ' voided' : '');
        d.innerHTML = `<div class="hc-top"><div class="hc-no">${h.no}</div><div class="hc-st ${isOpenBillTxn(h) ? 'open_bill' : h.status}">${isOpenBillTxn(h) ? 'OPEN BILL' : h.status === 'done' ? 'SELESAI' : h.status === 'voided' || h.status === 'cancelled' ? 'VOID' : 'TERBUKA'}</div></div><div class="hc-meta"><span>${h.date} ${h.time} WIB</span><span>${historyOrderTypeLabel(h)}</span>${h.guestCount ? `<span>${h.guestCount} tamu</span>` : ''}<span>${escHtml(h.cashier)}</span><span>${escHtml(h.method)}</span></div><div class="hc-total">${fr(h.total)}</div>`;
        d.onclick = () => selHist(h); el.appendChild(d);
      });

      if (!isHistEnd && !histQ) {
         const btn = document.createElement('button');
         btn.className = 'btn';
         btn.style.width = '100%';
         btn.style.marginTop = '10px';
         btn.style.justifyContent = 'center';
         btn.textContent = 'Muat Lebih Banyak';
         btn.onclick = () => { histOffset += 20; loadHist(); };
         el.appendChild(btn);
      }
    }
    function historyReceiptPayload(h) {
      return {
        no: h.no,
        queueNo: h.queueNo || queueNoFromOrderNumber(h.no),
        date: `${h.date} ${h.time} WIB`,
        cashier: h.cashier,
        member: h.member,
        type: h.type,
        table: h.table,
        guestCount: h.guestCount,
        method: h.method,
        deliveryNote: h.deliveryNote || h.delivNote,
        orderNote: h.orderNote || h.notes,
        subtotal: h.sub,
        discount: h.disc,
        tax: h.tax,
        taxLabel: historyTaxLabel(h),
        taxRateBps: h.taxRateBps,
        service: h.svc,
        serviceLabel: historyServiceLabel(h),
        serviceChargeRateBps: h.serviceChargeRateBps,
        total: h.total,
        paymentDeduction: historyPaymentDeduction(h),
        items: h.items.map(it => ({
          name: it.n,
          qty: it.qty,
          price: it.p,
          total: it.qty * it.p,
          modifiers: it.mods && it.mods.length ? it.mods.join(', ') : ''
        }))
      };
    }

    async function selHist(h) {
      await loadReceiptSettings(true);
      const rcfg = receiptCfg();
      selTxn = h; renderHistUI();
      document.getElementById('hd-no').textContent = h.no;
      document.getElementById('hd-meta').innerHTML = `<span>${h.date} ${h.time} WIB</span><span>${historyOrderTypeLabel(h)}</span>${h.guestCount ? `<span>${h.guestCount} tamu</span>` : ''}<span>Kasir: ${escHtml(h.cashier)}</span>${h.member ? `<span>Member: ${escHtml(h.member)}</span>` : ''}`;
      document.getElementById('hd-acts').style.display = 'flex';
      document.getElementById('btn-void-o').classList.toggle('off', h.status === 'voided');
      const settleBtn = document.getElementById('btn-settle-open-bill');
      if (settleBtn) settleBtn.style.display = isOpenBillTxn(h) ? 'flex' : 'none';
      const receiptPaper = window.NashtyReceipt ? window.NashtyReceipt.renderPaper(historyReceiptPayload(h), posReceiptSettings || {}) : '';
      const taxLabel = historyTaxLabel(h);
      const serviceLabel = historyServiceLabel(h);
      const paymentDeduction = historyPaymentDeduction(h);
      document.getElementById('hd-body').innerHTML = `
    ${isOpenBillTxn(h) ? `<div style="background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.24);border-radius:10px;padding:10px 13px;margin-bottom:12px;display:flex;align-items:center;gap:10px"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#F59E0B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2h8l4 4v16H4V2h4z"/><path d="M16 2v5h5"/></svg><div><div style="font-size:13px;font-weight:800;color:#F59E0B">Open Bill belum lunas</div><div style="font-size:11px;color:var(--txt3);margin-top:1px">Shift tidak bisa ditutup sampai tagihan ini dibayar.</div></div></div>` : ''}
    ${h.status === 'voided' ? `<div style="background:var(--rdL);border:1px solid rgba(239,68,68,.2);border-radius:10px;padding:10px 13px;margin-bottom:12px;display:flex;align-items:center;gap:10px"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--rd)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg><div><div style="font-size:13px;font-weight:700;color:var(--rd)">Order di-VOID</div><div style="font-size:11px;color:var(--txt3);margin-top:1px">Oleh: ${escHtml(h.voidBy)} - ${escHtml(h.voidReason)}</div></div></div>` : ''}
    <div class="hd-sec"><div class="hd-sec-h"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg> Detail Pesanan</div>
    ${h.member ? `<div class="hd-row"><div class="hd-rl">Member</div><div class="hd-rv">${escHtml(h.member)}${h.customerPhone ? ` - ${escHtml(h.customerPhone)}` : ''}</div></div>` : ''}
    ${h.items.map(it => { const m = MENU.find(x => x.id === it.id) || { ico: 'rice', cat: 'main' }; const clr = icoColor(m.cat); return `<div class="hd-item"><div style="width:34px;height:34px;border-radius:8px;background:var(--sf2);display:flex;align-items:center;justify-content:center;flex-shrink:0"><div style="width:18px;height:18px">${ico(m.ico, clr)}</div></div><div style="flex:1;min-width:0"><div class="hd-iname">${escHtml(it.n)}</div>${it.mods && it.mods.length ? `<div class="hd-imod">${escHtml(it.mods.join(', '))}</div>` : ''}<div class="hd-iqty">${it.qty}x ${fr(it.p)}</div></div><div class="hd-iprice">${fr(it.qty * it.p)}</div></div>`; }).join('')}
    </div>
    <div class="hd-sec"><div class="hd-sec-h"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg> Rincian Tagihan</div>
    <div class="hd-row"><div class="hd-rl">Subtotal</div><div class="hd-rv">${fr(h.sub)}</div></div>
    ${h.disc > 0 ? `<div class="hd-row"><div class="hd-rl">Diskon</div><div class="hd-rv gn">- ${fr(h.disc)}</div></div>` : ''}
    ${Number(h.tax || 0) > 0 ? `<div class="hd-row"><div class="hd-rl">${taxLabel}</div><div class="hd-rv">${fr(h.tax)}</div></div>` : ''}
    ${Number(h.svc || 0) > 0 ? `<div class="hd-row"><div class="hd-rl">${serviceLabel}</div><div class="hd-rv">${fr(h.svc)}</div></div>` : ''}
    <div class="hd-row" style="background:var(--orM)"><div class="hd-rl" style="font-size:13.5px;font-weight:800;color:var(--txt)">Total</div><div class="hd-rv or" style="font-size:15px">${fr(h.total)}</div></div>
    ${paymentDeduction ? `<div class="hd-row"><div class="hd-rl">Potongan Platform (${paymentDeduction.label})</div><div class="hd-rv gn">- ${fr(paymentDeduction.totalDeduction)}</div></div><div class="hd-row"><div class="hd-rl">Net Diterima</div><div class="hd-rv">${fr(paymentDeduction.netReceived)}</div></div>` : ''}
    <div class="hd-row"><div class="hd-rl">Metode</div><div class="hd-rv">${escHtml(h.method)}</div></div></div>
    ${receiptPaper}`;
    }
    async function doPrint() {
      if (!selTxn) return;
      await loadReceiptSettings();
      const receipt = historyReceiptPayload(selTxn);
      if (typeof showReceiptPrinterModal !== 'function') return toast('Printer belum tersedia', 'err');
      showReceiptPrinterModal(receipt);
    }
    let settlePmSel = 'cash';
    let settleCashIn = '';

    async function settlePaymentMethods() {
      const baseMethods = [
        {
          id: 'cash', label: 'Tunai', color: '#22C55E',
          svg: '<svg viewBox="0 0 24 24" fill="none" stroke="#22C55E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>'
        },
        {
          id: 'transfer', label: 'Transfer', color: '#06B6D4',
          svg: '<svg viewBox="0 0 24 24" fill="none" stroke="#06B6D4" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>'
        },
        {
          id: 'qris', label: 'QRIS', color: '#3B82F6',
          svg: '<svg viewBox="0 0 24 24" fill="none" stroke="#3B82F6" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="18" y="18" width="2" height="2"/><rect x="20" y="20" width="2" height="2"/></svg>'
        },
        {
          id: 'bca', label: 'Debit BCA', color: '#1E40AF',
          svg: '<svg viewBox="0 0 24 24" fill="none" stroke="#1E40AF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/><text x="5" y="19" font-size="5" fill="#1E40AF" stroke="none">BCA</text></svg>'
        },
        {
          id: 'debit', label: 'Debit', color: '#A855F7',
          svg: '<svg viewBox="0 0 24 24" fill="none" stroke="#A855F7" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/><circle cx="6" cy="15.5" r="1.5" fill="#A855F7"/></svg>'
        }
      ];

      try {
        const configuredMethods = await API.settings.getPaymentMethods();
        return activePaymentMethods(baseMethods, configuredMethods);
      } catch (error) {
        console.warn('Gagal memuat metode pembayaran Open Bill, menggunakan default:', error);
        return baseMethods;
      }
    }

    async function showSettleOpenBillModal() {
      if (!selTxn || !isOpenBillTxn(selTxn)) return toast('Pilih Open Bill terlebih dahulu', 'err');
      if (document.getElementById('mo-settle-open-bill')) return;
      const total = Math.round(Number(selTxn.total || 0));
      const methods = await settlePaymentMethods();
      if (!methods.length) return toast('Tidak ada metode pembayaran aktif. Aktifkan dari Backoffice.', 'err');

      var pmHtml = '';
      methods.forEach(function (pm, index) {
        pmHtml += '<div class="pmb' + (index === 0 ? ' act' : '') + '" id="settle-pmb-' + pm.id + '" onclick="selSettlePm(\'' + pm.id + '\',' + total + ')">'
          + '<div class="pmb-ico">' + pm.svg + '</div>'
          + '<div class="pmb-lbl">' + pm.label + '</div>'
          + '</div>';
      });

      var nkHtml = '';
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'UANG PAS', '0', 'BACKSPACE'].forEach(function (k) {
        var cls = k === 'UANG PAS' ? ' sp' : k === 'BACKSPACE' ? ' dl' : '';
        var label = k === 'BACKSPACE'
          ? '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><line x1="18" y1="9" x2="12" y2="15"/><line x1="12" y1="9" x2="18" y2="15"/></svg>'
          : k;
        nkHtml += '<div class="nk' + cls + '" onclick="settleCashKey(\'' + k + '\',' + total + ')">' + label + '</div>';
      });

      var sumItemsHtml = '';
      (selTxn.items || []).forEach(function (it) {
        var modsStr = it.mods && it.mods.length ? '<div style="font-size:11px;color:var(--or);margin-top:2px">' + escHtml(it.mods.join(' · ')) + '</div>' : '';
        sumItemsHtml += '<div class="sum-item">'
          + '<div><div class="sum-item-n">' + escHtml(it.n) + '</div>'
          + modsStr
          + '<div class="sum-item-q">' + it.qty + '&times; ' + fr(it.p) + '</div></div>'
          + '<div class="sum-item-p">' + fr(it.p * it.qty) + '</div></div>';
      });
      var sumTotsHtml = '<div class="sum-tots">'
        + '<div class="sum-row"><span>Subtotal</span><span>' + fr(selTxn.sub || 0) + '</span></div>'
        + (Number(selTxn.disc || 0) > 0 ? '<div class="sum-row disc"><span>Diskon</span><span>- ' + fr(selTxn.disc) + '</span></div>' : '')
        + (Number(selTxn.tax || 0) > 0 ? '<div class="sum-row"><span>' + historyTaxLabel(selTxn) + '</span><span>' + fr(selTxn.tax) + '</span></div>' : '')
        + (Number(selTxn.svc || 0) > 0 ? '<div class="sum-row"><span>' + historyServiceLabel(selTxn) + '</span><span>' + fr(selTxn.svc) + '</span></div>' : '')
        + '<div class="sum-row grand"><span>Total</span><span>' + fr(total) + '</span></div>'
        + '</div>';

      const ov = document.createElement('div');
      ov.className = 'pay-ov';
      ov.id = 'mo-settle-open-bill';
      ov.innerHTML = '<div class="pay-modal">'
        + '<div class="pay-head">'
        + '<div class="pay-head-t"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg> Bayar Open Bill</div>'
        + '<div class="pay-x" onclick="document.getElementById(\'mo-settle-open-bill\')?.remove()">'
        + '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>'
        + '</div>'
        + '</div>'
        + '<div class="pay-body">'
        + '<div class="pay-left">'
        + '<div style="font-size:12px;color:var(--txt3);text-align:center">Order <strong style="color:var(--txt)">' + selTxn.no + '</strong></div>'
        + '<div class="pay-total-box"><div class="pay-total-lbl">Total Tagihan</div><div class="pay-total-amt">' + fr(total) + '</div></div>'
        + '<div class="pm-lbl">Metode Pembayaran</div>'
        + '<div class="pm-grid" style="grid-template-columns:repeat(2,1fr)">' + pmHtml + '</div>'
        + '</div>'
        + '<div class="pay-mid">'
        + '<div style="flex:1;position:relative;display:flex;flex-direction:column;min-height:0">'
        + '<div class="npd" id="settle-npd" style="flex:1;min-height:0">' + nkHtml + '</div>'
        + '<div id="settle-npd-lock" style="display:none;position:absolute;inset:0;background:rgba(0,0,0,.6);border-radius:12px;flex-direction:column;align-items:center;justify-content:center;gap:8px;pointer-events:none;">'
        + '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>'
        + '<span style="font-size:11px;color:rgba(255,255,255,.5);font-weight:600">Konfirmasi otomatis</span>'
        + '</div>'
        + '</div>'
        + '<button class="btn-cfm" id="settle-btn-cfm" onclick="settleOpenBill()" disabled>'
        + '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
        + ' Lunasi Tagihan'
        + '</button>'
        + '</div>'
        + '<div class="pay-right">'
        + '<div id="settle-cash-area" class="cash-area">'
        + '<div class="cash-lbl">Uang Diterima</div>'
        + '<div class="cash-val" id="settle-cash-val">—</div>'
        + '<div class="cash-chg" id="settle-cash-chg" style="display:none">'
        + '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#22C55E" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
        + '<span id="settle-chg-t"></span>'
        + '</div>'
        + '</div>'
        + '<div class="sum-lbl">Rincian Pesanan</div>'
        + '<div class="pay-sum">' + sumItemsHtml + sumTotsHtml + '</div>'
        + '</div>'
        + '</div>'
        + '</div>';
      ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
      document.body.appendChild(ov);
      settlePmSel = methods[0].id;
      settleCashIn = '';
      selSettlePm(settlePmSel, total);
    }

    function selSettlePm(id, total) {
      settlePmSel = id;
      document.querySelectorAll('#mo-settle-open-bill .pmb').forEach(function (b) { b.classList.remove('act'); });
      document.getElementById('settle-pmb-' + id)?.classList.add('act');

      const isCash = id === 'cash';
      const npd = document.getElementById('settle-npd');
      const npdLock = document.getElementById('settle-npd-lock');
      const ca = document.getElementById('settle-cash-area');
      const cv = document.getElementById('settle-cash-val');
      const cc = document.getElementById('settle-cash-chg');
      const btn = document.getElementById('settle-btn-cfm');

      if (npdLock) npdLock.style.display = isCash ? 'none' : 'flex';
      if (npd) {
        npd.style.opacity = isCash ? '1' : '0.15';
        npd.style.pointerEvents = isCash ? 'auto' : 'none';
      }
      if (ca) {
        ca.style.opacity = isCash ? '1' : '0.3';
        ca.classList.remove('ok');
      }
      if (!isCash) {
        if (cv) cv.textContent = '—';
        if (cc) cc.style.display = 'none';
        if (btn) btn.disabled = false;
        return;
      }
      settleCashKey('', total);
    }

    function settleCashKey(k, total) {
      if (settlePmSel !== 'cash' && k) return;
      if (k === 'BACKSPACE') settleCashIn = settleCashIn.slice(0, -1);
      else if (k === 'UANG PAS') settleCashIn = String(total);
      else if (k) settleCashIn += k;

      const paid = parseInt(settleCashIn || '0');
      const cv = document.getElementById('settle-cash-val');
      const ca = document.getElementById('settle-cash-area');
      const cc = document.getElementById('settle-cash-chg');
      const btn = document.getElementById('settle-btn-cfm');
      if (cv) cv.textContent = paid > 0 ? fr(paid) : '—';
      if (paid >= total) {
        if (ca) ca.classList.add('ok');
        if (cc) {
          cc.style.display = 'flex';
          const ct = document.getElementById('settle-chg-t');
          if (ct) ct.textContent = 'Kembalian: ' + fr(paid - total);
        }
        if (btn) btn.disabled = false;
      } else {
        if (ca) ca.classList.remove('ok');
        if (cc) cc.style.display = 'none';
        if (btn) btn.disabled = true;
      }
    }
    async function settleOpenBill() {
      if (!selTxn) return;
      const method = settlePmSel || 'cash';
      const total = Number(selTxn.total || 0);
      const paid = method === 'cash' ? Number(settleCashIn || 0) : total;
      if (paid < total) return toast('Uang diterima kurang dari total tagihan', 'err');
      const btn = document.getElementById('settle-btn-cfm');
      if (btn) { btn.innerHTML = 'Memproses...'; btn.disabled = true; }
      try {
        const res = await API.orders.settle(selTxn.id, {
          method,
          amount: paid,
          change: Math.max(0, paid - total)
        });
        if (!res.success) throw new Error(res.error || 'Gagal melunasi tagihan');
        document.getElementById('mo-settle-open-bill')?.remove();
        toast('Open Bill sudah lunas', 'success');
        if (typeof updatePettyCashDisplay === 'function') updatePettyCashDisplay();
        histOffset = 0;
        await loadHist();
      } catch (err) {
        if (btn) {
          btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg> Lunasi Tagihan';
          btn.disabled = false;
        }
        toast('Gagal melunasi Open Bill: ' + (err.message || err), 'err');
      }
    }

    /* Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â
       VOID PIN
    Ã¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢ÂÃ¢â€¢Â */
    function closeVoidModal() { document.getElementById("mo-void")?.remove(); }
    function showVoidModal() {
      if (!selTxn || selTxn.status === 'voided') return;
      voidArr = [];
      var html = '<div class="mo vmo" style="width:380px">'
        + '<div class="mo-h"><div class="mo-t">Void Order</div>'
        + '<div class="mo-x" onclick="closeVoidModal()">'
        + '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></div></div>'
        + '<div class="mo-b">'
        + '<div class="vico"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="var(--rd)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></div>'
        + '<div class="vtitl">Konfirmasi Void</div>'
        + '<div class="vsub">Order <strong>' + selTxn.no + '</strong> - ' + fr(selTxn.total) + '</div>'
        // Reason dropdown
        + '<div style="margin-bottom:12px">'
        + '<div style="font-size:10px;font-weight:700;color:var(--txt3);text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">Alasan Void</div>'
        + '<select id="void-reason-sel" style="width:100%;background:var(--sf2);border:1px solid var(--brd2);border-radius:9px;padding:9px 12px;font-size:14px;font-weight:600;color:var(--txt);outline:none;font-family:var(--fn);cursor:pointer;appearance:none;-webkit-appearance:none">'
        + '<option value="">-- Pilih alasan --</option>'
        + '<option value="Salah input">Salah input</option>'
        + '<option value="Pembatalan pesanan online">Pembatalan pesanan online</option>'
        + '<option value="Lainnya">Lainnya</option>'
        + '</select>'
        + '</div>'
        // PIN
        + '<div class="pin-dots" id="pin-dots-wrap">'
        + '<div class="pdot" id="vd0"></div><div class="pdot" id="vd1"></div>'
        + '<div class="pdot" id="vd2"></div><div class="pdot" id="vd3"></div>'
        + '</div>'
        + '<div class="pin-err" id="verr"></div>'
        + '<div class="pin-pad">'
        + (function () {
          var pinKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'DEL'];
          var pinHtml = '';
          pinKeys.forEach(function (k) {
            if (!k) { pinHtml += '<div></div>'; }
            else if (k === 'DEL') { pinHtml += '<button class="ppk dl" onclick="voidPin(0)">&#x232B;</button>'; }
            else { pinHtml += '<button class="ppk" onclick="voidPin(this)">' + k + '</button>'; }
          });
          return pinHtml;
        })()
        + '</div>'
        + '<button class="btn-cv" onclick="closeVoidModal()">Batalkan</button>'
        + '</div></div>';
      var ov = document.createElement('div'); ov.className = 'ov'; ov.id = 'mo-void';
      ov.innerHTML = html;
      ov.addEventListener('click', function (e) { if (e.target === ov) closeVoidModal(); });
      document.body.appendChild(ov);
    }
    async function voidPin(k) {
      if (typeof k === 'object') k = k.innerText;
      if (k === 0 || k === 'DEL') voidArr.pop(); else if (voidArr.length < 4) voidArr.push(k);
      for (let i = 0; i < 4; i++) { const d = document.getElementById('vd' + i); if (d) d.classList.toggle('on', i < voidArr.length); }
      if (voidArr.length === 4) {
        doVoid(voidArr.join(''));
      }
    }

    async function doVoid(pin, approvalId = null) {
      if (!selTxn) return;
      var reasonSel = document.getElementById('void-reason-sel');
      var reason = reasonSel ? reasonSel.value : '';
      var resetDots = function () { voidArr = []; for (var i = 0; i < 4; i++) { var d = document.getElementById('vd' + i); if (d) d.classList.remove('on'); } };
      var showErr = function (text, keep) {
        var e = document.getElementById('verr'); if (e) { e.textContent = text; e.style.color = 'var(--rd)'; }
        resetDots();
        if (!keep) setTimeout(function () { var er = document.getElementById('verr'); if (er && er.textContent === text) er.textContent = ''; }, 2500);
      };
      if (!reason) { showErr('Pilih alasan void terlebih dahulu.', true); return; }

      const voidBy = API.session.user ? API.session.user.id : null;
      try {
        const res = await API.orders.void(selTxn.id, reason, voidBy, pin, approvalId);
        if (res.success) {
           document.getElementById('mo-void')?.remove();
           const cashOut = Number(res.refund?.cashOut || 0);
           toast('Order ' + selTxn.no + ' berhasil di-void' + (cashOut > 0 ? ', kas keluar ' + fr(cashOut) + ' dicatat di shift berjalan' : ''), 'success');
           histOffset = 0; // reset
           loadHist();
           selHist({ ...selTxn, status: 'voided', voidBy: API.session.user?.name || '', voidReason: reason }); // update local view
        } else {
           throw new Error(res.error || 'Terjadi kesalahan');
        }
      } catch(err) {
        if (err.code === 'CLOSED_SHIFT_MANAGER_REQUIRED' && !approvalId) {
          resetDots();
          const approval = await askManagerPin({
            title: 'Void order shift sebelumnya',
            subtitle: 'Order ' + selTxn.no + ' dari shift yang sudah ditutup. Uang tunai yang dikembalikan dicatat sebagai kas keluar shift berjalan.',
            purpose: 'closed_shift_void', maxAmount: Number(selTxn.total) || 0, reason: 'Void order shift sebelumnya: ' + reason, orderId: selTxn.id,
          });
          if (approval) return doVoid(pin, approval.approvalId);
          showErr('Void dibatalkan. Order dari shift yang sudah ditutup butuh persetujuan manager.', true);
          return;
        }
        if (err.code === 'VOID_PIN_LOCKED') {
          const until = err.details?.lockedUntil ? new Date(err.details.lockedUntil) : null;
          showErr('PIN void terkunci karena 5 kali salah' + (until && !isNaN(until) ? ', coba lagi pukul ' + until.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : ' selama 5 menit') + '.', true);
          return;
        }
        showErr(err.message || 'Gagal koneksi ke server', err.code === 'OPEN_SHIFT_REQUIRED');
      }
    }
