    /* ════════════════════════
       TABS
    ════════════════════════ */
    function showTab(name, el) {
      document.querySelectorAll('.mod').forEach(m => m.classList.remove('act'));
      document.querySelectorAll('.ttab').forEach(t => t.classList.remove('act'));
      document.getElementById('mod-' + name).classList.add('act');
      el.classList.add('act');
      if (name === 'hist') loadHist();
      if (name === 'laporan') renderLaporan();
    }

    /* ════════════════════════
       LAPORAN
    ════════════════════════ */
    function posRateLabel(name, value, fallback) {
      const rate = Number(value ?? fallback ?? 0);
      return name + ' (' + rate + '%)';
    }
    function posTaxLabel() {
      const settings = window.POS_SETTINGS || {};
      const enabled = settings.taxEnabled === undefined || settings.taxEnabled === null ? true : settings.taxEnabled !== false && settings.taxEnabled !== 'false' && settings.taxEnabled !== 0 && settings.taxEnabled !== '0';
      return posRateLabel('Pajak', enabled ? settings.taxRate : 0, 11);
    }
    function posServiceLabel() {
      const settings = window.POS_SETTINGS || {};
      const enabled = settings.serviceChargeEnabled === undefined || settings.serviceChargeEnabled === null
        ? (settings.service_charge_enabled === undefined || settings.service_charge_enabled === null ? Number(settings.serviceCharge ?? 5) > 0 : settings.service_charge_enabled !== false && settings.service_charge_enabled !== 'false' && settings.service_charge_enabled !== 0 && settings.service_charge_enabled !== '0')
        : settings.serviceChargeEnabled !== false && settings.serviceChargeEnabled !== 'false' && settings.serviceChargeEnabled !== 0 && settings.serviceChargeEnabled !== '0';
      return posRateLabel('Service', enabled ? settings.serviceCharge : 0, 5);
    }
    const POS_PAYMENT_DEDUCTION_RULES = {
      gofood: { label: 'GoFood', commissionRate: 20, fixedFee: 1000 },
      grabfood: { label: 'GrabFood', commissionRate: 20, fixedFee: 0 },
      shopeefood: { label: 'ShopeeFood', commissionRate: 20, fixedFee: 0 },
      qris: { label: 'QRIS', commissionRate: 0.7, fixedFee: 0 },
      debitbca: { label: 'Debit BCA', commissionRate: 0.15, fixedFee: 0 },
      debitnonbca: { label: 'Debit Non-BCA', commissionRate: 1, fixedFee: 0 }
    };
    function paymentDeductionKey(label) {
      const key = String(label || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (key === 'shopee' || key === 'shopeefood') return 'shopeefood';
      if (key === 'grab' || key === 'grabfood') return 'grabfood';
      if (key === 'gofood') return 'gofood';
      if (key === 'qris') return 'qris';
      if (key === 'bca' || key === 'debitbca') return 'debitbca';
      if (key === 'debit' || key === 'debitnonbca') return 'debitnonbca';
      return key;
    }
    function paymentDeductionFormula(row, rule) {
      const parts = [];
      if (rule.commissionRate) parts.push(rule.commissionRate + '%');
      if (rule.fixedFee) parts.push(fr(rule.fixedFee) + ' × ' + Number(row.count || 0).toLocaleString('id-ID') + ' txn');
      return parts.join(' + ');
    }
    function calculatePaymentDeductions(paymentRows) {
      return (paymentRows || []).map(function (row) {
        const rule = POS_PAYMENT_DEDUCTION_RULES[paymentDeductionKey(row.label)];
        if (!rule) return null;
        const transactionCount = Math.max(0, Number(row.count) || 0);
        const fixedFeeAmount = rule.fixedFee * transactionCount;
        const commissionAmount = Math.round(row.total * rule.commissionRate / 100);
        const totalDeduction = fixedFeeAmount + commissionAmount;
        return {
          label: rule.label,
          count: transactionCount,
          total: row.total,
          formula: paymentDeductionFormula(row, rule),
          fixedFeeAmount,
          commissionAmount,
          totalDeduction,
          netReceived: row.total - totalDeduction
        };
      }).filter(function (row) { return row && row.totalDeduction > 0; });
    }
    function mergeSettlementPaymentRows(paymentRows, breakdown) {
      var rows = paymentRows || [];
      var entries = Object.entries(breakdown || {});
      if (!entries.length) return rows;
      return entries.map(function (entry) {
        var key = paymentDeductionKey(entry[0]);
        var matchedRow = rows.find(function (row) { return paymentDeductionKey(row.label) === key; });
        return {
          label: matchedRow ? matchedRow.label : entry[0],
          count: matchedRow ? matchedRow.count : 0,
          total: Number(entry[1] || 0)
        };
      }).filter(function (row) { return row.total !== 0; });
    }
    const laporanState = { mode: 'today', settlement: null };
    function laporanIsoDate(value) {
      const d = value instanceof Date ? value : new Date(value || Date.now());
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function laporanDateLabel(date, longMonth) {
      const dN = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
      const shortMonth = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      const fullMonth = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
      const months = longMonth ? fullMonth : shortMonth;
      return dN[date.getDay()] + ', ' + date.getDate() + ' ' + months[date.getMonth()] + ' ' + date.getFullYear();
    }
    function laporanTimeLabel(value) {
      if (!value) return '-';
      const d = new Date(String(value).replace(' ', 'T'));
      if (Number.isNaN(d.getTime())) return '-';
      return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    }
    function normalizeLaporanOrder(o) {
      const rawDate = o.created_at || o.createdAt || o.date || Date.now();
      const rawDateText = String(rawDate).replace(' ', 'T');
      const d = new Date(rawDateText.length === 10 ? rawDateText + 'T00:00:00' : rawDateText + (rawDateText.includes('Z') || rawDateText.includes('+') ? '' : 'Z'));
      return {
        id: o.id,
        no: o.order_number || o.orderNumber || o.no,
        shiftId: o.shift_id || o.shiftId || null,
        table: o.table_number || o.tableNumber || (o.order_type === 'dine' || o.order_type === 'dine-in' ? 'T??' : 'TAKE'),
        type: o.order_type || o.orderType || o.type,
        cashier: o.cashier_name || o.cashierName || 'System',
        date: laporanIsoDate(Number.isNaN(d.getTime()) ? Date.now() : d),
        method: o.payment_method || o.paymentMethod || (o.payments && o.payments[0] && o.payments[0].method),
        status: o.status || (o.payment_status === 'pending' ? 'open_bill' : (o.order_status === 'paid' || o.order_status === 'confirmed' || o.order_status === 'completed' || o.payment_status === 'completed' || o.payment_status === 'paid' ? 'done' : o.order_status)),
        sub: Number(o.subtotal || o.sub || 0),
        disc: Number(o.discount || o.disc || 0),
        tax: Number(o.tax || 0),
        svc: Number(o.service_charge ?? o.serviceCharge ?? o.svc ?? 0),
        total: Number(o.total || 0),
        items: (o.items || o.order_items || []).map(it => ({ n: it.name || it.n || it.product_name || it.productName, qty: Number(it.quantity || it.qty || 0), p: Number(it.unit_price || it.unitPrice || it.p || 0) }))
      };
    }
    async function fetchOrdersForLaporan(options) {
      if (options && Array.isArray(options.orders)) return options.orders.map(normalizeLaporanOrder);
      const filters = { limit: 1000 };
      if (options && options.dateFrom) filters.dateFrom = options.dateFrom;
      if (options && options.dateTo) filters.dateTo = options.dateTo;
      const res = options && options.shiftId
        ? await API.orders.getByShift(options.shiftId)
        : await API.orders.getAll(filters);
      let orders = (res && res.orders ? res.orders : []).map(normalizeLaporanOrder);
      if (options && options.shiftId) orders = orders.filter(o => o.shiftId === options.shiftId);
      if (options && options.date) orders = orders.filter(o => o.date === options.date);
      return orders;
    }
    async function renderLaporan(options) {
      options = options || {};
      var el = document.getElementById('lap-body'); if (!el) return;
      el.innerHTML = '<div style="text-align:center;padding:32px;color:var(--txt3);font-size:12px">Memuat laporan...</div>';
      
      let allTodayOrders = HISTORY;
      let dashboardKpi = null;
      try {
        const activeShiftId = API.session && API.session.shiftId;
        const reportOptions = options.date || options.shiftId || Array.isArray(options.orders)
          ? options
          : (activeShiftId ? { shiftId: activeShiftId } : { orders: [] });
        allTodayOrders = await fetchOrdersForLaporan(reportOptions);
      } catch (e) { console.error('Failed to fetch full history for laporan', e); }

      var PMC = { 'Tunai': '#22C55E', 'QRIS': '#3B82F6', 'BCA': '#1E40AF', 'Debit': '#A855F7', 'GoFood': '#E3175B', 'GrabFood': '#00B14F', 'ShopeeFood': '#EE4D2D', 'Transfer': '#06B6D4' };
      var TYC = { 'dine': '#E4540C', 'take': '#3B82F6', 'gofood': '#E3175B', 'grabfood': '#00B14F', 'shopee': '#EE4D2D', 'GoFood': '#E3175B', 'GrabFood': '#00B14F', 'ShopeeFood': '#EE4D2D', 'dine-in': '#E4540C', 'takeaway': '#3B82F6', 'shopeefood': '#EE4D2D' };
      var done = allTodayOrders.filter(function (h) { return h.status === 'done'; });
      var voided = allTodayOrders.filter(function (h) { return h.status === 'voided' || h.status === 'cancelled'; });
      var refundsForReport = options.settlement ? [] : REFUNDS;
      var gSales = dashboardKpi ? dashboardKpi.grossRevenue : done.reduce(function (s, h) { return s + (h.sub || 0); }, 0);
      var tDisc = done.reduce(function (s, h) { return s + (h.disc || 0); }, 0);
      var tRefund = refundsForReport.reduce(function (s, r) { return s + r.amt; }, 0);
      var netSales = dashboardKpi ? dashboardKpi.netRevenue : gSales - tDisc - tRefund;
      var totalCogs = dashboardKpi ? dashboardKpi.totalCogs : 0;
      var tTax = done.reduce(function (s, h) { return s + (h.tax || 0); }, 0);
      var tSvc = done.reduce(function (s, h) { return s + (h.svc || 0); }, 0);
      var tColl = dashboardKpi && dashboardKpi.totalCollected !== undefined
        ? dashboardKpi.totalCollected
        : done.reduce(function (s, h) { return s + h.total; }, 0);
      var pM = {}; done.forEach(function (h) { (h.items || []).forEach(function (it) { if (!pM[it.n]) pM[it.n] = { name: it.n, qty: 0, rev: 0 }; pM[it.n].qty += it.qty; pM[it.n].rev += it.p * it.qty; }); });
      var prods = Object.values(pM).sort(function (a, b) { return b.qty - a.qty; });
      var tItems = prods.reduce(function (s, p) { return s + p.qty; }, 0);
      var tPRev = prods.reduce(function (s, p) { return s + p.rev; }, 0);
      var pmM = {}; done.forEach(function (h) { if (!pmM[h.method]) pmM[h.method] = { label: h.method, count: 0, total: 0 }; pmM[h.method].count++; pmM[h.method].total += h.total; });
      var pms = Object.values(pmM).sort(function (a, b) { return b.total - a.total; });
      var pmT = pms.reduce(function (s, p) { return s + p.count; }, 0);
      if (options.settlement) {
        var report = options.settlement || {};
        var breakdown = report.payment_breakdown || report.paymentBreakdown || {};
        gSales = Number(report.gross_sales ?? report.grossSales ?? 0);
        tDisc = Number(report.total_discount ?? report.totalDiscount ?? 0);
        tRefund = Number(report.refund_total ?? report.refundTotal ?? 0);
        netSales = gSales - tDisc - tRefund;
        tTax = Number(report.total_tax ?? report.totalTax ?? 0);
        tSvc = Number(report.total_service_charge ?? report.totalServiceCharge ?? 0);
        tColl = Number(report.net_collected ?? report.netCollected ?? report.booked_sales ?? report.bookedSales ?? 0);
        pms = mergeSettlementPaymentRows(pms, breakdown);
        pmT = pms.reduce(function (sum, row) { return sum + row.count; }, 0)
          || Number(report.order_count ?? report.orderCount ?? 0);
      }
      var doneCount = options.settlement ? Number(options.settlement.order_count ?? options.settlement.orderCount ?? 0) : done.length;
      var voidedCount = options.settlement ? Number(options.settlement.void_count ?? options.settlement.voidCount ?? 0) : voided.length;
      var paymentDeductions = calculatePaymentDeductions(pms);
      var totalPaymentDeductions = paymentDeductions.reduce(function (s, p) { return s + p.totalDeduction; }, 0);
      var netAfterPaymentDeductions = tColl - totalPaymentDeductions;
      var tyM = {}; done.forEach(function (h) { var t = h.type || 'dine'; if (!tyM[t]) tyM[t] = { type: t, count: 0, total: 0 }; tyM[t].count++; tyM[t].total += h.total; });
      var types = Object.values(tyM).sort(function (a, b) { return b.total - a.total; });
      var tyT = types.reduce(function (s, t) { return s + t.count; }, 0);
      var now = new Date();
      var reportBaseDate = options.reportDate ? new Date(options.reportDate) : now;
      var ds = laporanDateLabel(reportBaseDate, false);
      var reportDate = laporanDateLabel(reportBaseDate, true);
      var periodNote = options.settlement
        ? 'Laporan Shift ' + laporanTimeLabel(options.settlement.started_at || options.settlement.startedAt) + ' - ' + laporanTimeLabel(options.settlement.ended_at || options.settlement.endedAt || options.settlement.closed_at || options.settlement.closedAt)
        : 'Laporan hari ini';
      var taxLabel = posTaxLabel();
      var serviceLabel = posServiceLabel();
      lastLaporanSummary = { ds, reportDate, generatedAt: now.toLocaleString('id-ID'), gSales, tDisc, tRefund, netSales, tTax, tSvc, taxLabel, serviceLabel, totalCogs, tColl, paymentDeductions, totalPaymentDeductions, netAfterPaymentDeductions, done: doneCount, voided: voidedCount, refundCount: refundsForReport.length, pms, types, prods, tItems, tPRev, refunds: refundsForReport.slice() };
      var h = '<div class="lap-scroll">';
      h += '<div class="lap-topbar"><div class="lap-bo-note" style="margin-bottom:0"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>' + ds + ' - ' + periodNote + '.</div><div class="lap-top-actions"><button class="lap-btn" onclick="showPreviousSettlements()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v5h5"/><path d="M3.05 13a9 9 0 1 0 2.59-7.36L3 8"/><path d="M12 7v5l4 2"/></svg>7 Laporan Shift Terakhir</button><button class="lap-btn" onclick="renderLaporan()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>Refresh</button></div></div>';
      h += '<div class="lap-kpi-strip">' + lapKpi('Gross Sales', frS(gSales), doneCount + ' transaksi selesai', '#E4540C') + lapKpi('Net Sales', frS(netSales), 'Setelah diskon & refund', '#16A34A') + lapKpi('Total Transaksi', String(doneCount + voidedCount), doneCount + ' selesai · ' + voidedCount + ' void', '#1D4ED8') + lapKpi('Total Refund', frS(tRefund), refundsForReport.length + ' refund diproses', '#DC2626') + '</div>';
      h += '<div><div class="lap-section-lbl">Ringkasan Penjualan</div><div class="lap-sum-table">';
      h += lR('Gross Sales', fr(gSales), 0, 0, 0, ''); h += lR('Diskon', fr(tDisc), 0, 0, 1, ''); h += lR('Refund', fr(tRefund), 0, 0, 1, ''); h += lR('Net Sales', fr(netSales), 1, 1, 0, ''); h += lR(taxLabel, fr(tTax), 0, 0, 0, ''); h += lR(serviceLabel, fr(tSvc), 0, 0, 0, ''); h += lR('COGS', fr(totalCogs), 0, 0, 0, totalCogs > 0 ? '' : 'dim'); h += lR('Total Collected', fr(tColl), 1, 1, 0, 'or'); h += lR('Total Potongan Pembayaran', fr(totalPaymentDeductions), 0, 0, totalPaymentDeductions > 0, totalPaymentDeductions > 0 ? 'neg' : 'dim'); h += lR('Net Setelah Potongan', fr(netAfterPaymentDeductions), 1, 1, 0, 'or');
      h += '</div></div>';
      h += '<div><div class="lap-section-lbl">Penjualan per Tipe Order</div><div class="lap-data-table"><div class="ldt-head ldt-3"><span>Sales Type</span><span>Count</span><span>Total Collected</span></div>';
      if (types.length) { types.forEach(function (t) { var c = TYC[t.type] || '#E4540C'; var l = POS_ORDER_TYPE_LABELS[t.type] || t.type; h += '<div class="ldt-row ldt-3"><div class="ldt-cell" style="display:flex;align-items:center"><span class="type-dot" style="background:' + c + '"></span>' + l + '</div><div class="ldt-cell">' + t.count.toLocaleString('id-ID') + '</div><div class="ldt-cell b">' + fr(t.total) + '</div></div>'; }); }
      else { h += '<div class="ldt-row ldt-3"><div class="ldt-cell dim" style="grid-column:1/-1;text-align:left;padding:16px 0">Belum ada transaksi hari ini</div></div>'; }
      h += '<div class="ldt-row ldt-3 total-row"><div class="ldt-cell b">Total</div><div class="ldt-cell b">' + tyT.toLocaleString('id-ID') + '</div><div class="ldt-cell or">' + fr(tColl) + '</div></div></div></div>';
      h += '<div><div class="lap-section-lbl">Penjualan per Metode Pembayaran</div><div class="lap-data-table"><div class="ldt-head ldt-3"><span>Metode</span><span>Transaksi</span><span>Total</span></div>';
      if (pms.length) { pms.forEach(function (pm) { var c = PMC[pm.label] || '#E4540C'; h += '<div class="ldt-row ldt-3"><div class="ldt-cell" style="display:flex;align-items:center"><span class="type-dot" style="background:' + c + '"></span>' + pm.label + '</div><div class="ldt-cell">' + pm.count.toLocaleString('id-ID') + '</div><div class="ldt-cell b">' + fr(pm.total) + '</div></div>'; }); }
      else { h += '<div class="ldt-row ldt-3"><div class="ldt-cell dim" style="grid-column:1/-1;text-align:left;padding:16px 0">Belum ada data</div></div>'; }
      h += '<div class="ldt-row ldt-3 total-row"><div class="ldt-cell b">Total</div><div class="ldt-cell b">' + pmT.toLocaleString('id-ID') + '</div><div class="ldt-cell or">' + fr(tColl) + '</div></div></div></div>';
      h += '<div><div class="lap-section-lbl">Potongan per Metode Pembayaran</div><div class="lap-data-table"><div class="ldt-head ldt-5"><span>Metode</span><span>Transaksi</span><span>Gross</span><span>Rumus</span><span>Net Diterima</span></div>';
      if (paymentDeductions.length) { paymentDeductions.forEach(function (pm) { var c = PMC[pm.label] || '#E4540C'; h += '<div class="ldt-row ldt-5"><div class="ldt-cell" style="display:flex;align-items:center"><span class="type-dot" style="background:' + c + '"></span>' + pm.label + '</div><div class="ldt-cell">' + pm.count.toLocaleString('id-ID') + '</div><div class="ldt-cell b">' + fr(pm.total) + '</div><div class="ldt-cell">' + pm.formula + ' = ' + fr(pm.totalDeduction) + '</div><div class="ldt-cell b">' + fr(pm.netReceived) + '</div></div>'; }); }
      else { h += '<div class="ldt-row ldt-5"><div class="ldt-cell dim" style="grid-column:1/-1;text-align:left;padding:16px 0">Belum ada potongan pembayaran hari ini</div></div>'; }
      h += '<div class="ldt-row ldt-5 total-row"><div class="ldt-cell b">Total</div><div class="ldt-cell b">' + pmT.toLocaleString('id-ID') + '</div><div class="ldt-cell b">' + fr(tColl) + '</div><div class="ldt-cell neg">-' + fr(totalPaymentDeductions) + '</div><div class="ldt-cell or">' + fr(netAfterPaymentDeductions) + '</div></div></div></div>';
      h += '<div><div class="lap-section-lbl">Produk Terjual</div><div class="lap-data-table"><div class="ldt-head ldt-3"><span>Nama Menu</span><span>Qty Terjual</span><span>Revenue</span></div>';
      if (prods.length) { prods.forEach(function (p, i) { var bg = i === 0 ? '#F59E0B' : i === 1 ? '#9CA3AF' : i === 2 ? '#CD7C3F' : 'rgba(0,0,0,.1)'; var tc = i < 3 ? '#fff' : '#6B6560'; h += '<div class="ldt-row ldt-3"><div class="ldt-cell" style="display:flex;align-items:center"><span class="rank-badge" style="background:' + bg + ';color:' + tc + '">' + (i + 1) + '</span>' + p.name + '</div><div class="ldt-cell">' + p.qty.toLocaleString('id-ID') + '</div><div class="ldt-cell b">' + fr(p.rev) + '</div></div>'; }); }
      else { h += '<div class="ldt-row ldt-3"><div class="ldt-cell dim" style="grid-column:1/-1;text-align:left;padding:16px 0">Belum ada transaksi</div></div>'; }
      h += '<div class="ldt-row ldt-3 total-row"><div class="ldt-cell b">Total Semua Menu</div><div class="ldt-cell b">' + tItems.toLocaleString('id-ID') + '</div><div class="ldt-cell or">' + fr(tPRev) + '</div></div></div></div>';
      h += '<div><div class="lap-section-lbl">Refund</div><div class="lap-sum-table">';
      if (refundsForReport.length) { refundsForReport.forEach(function (r) { h += lR('Refund — ' + r.no + ' (' + r.reason + ')', fr(r.amt), 0, 0, 0, 'rd'); }); }
      else { h += lR('Belum ada refund hari ini', 'Rp 0', 0, 0, 0, 'dim'); }
      h += lR('Total Refund Hari Ini', fr(tRefund), 0, 0, tRefund > 0, tRefund > 0 ? 'rd' : '');
      h += '</div></div>';
      if (options.settlement) {
        var cashValue = function (value) { return value === null || value === undefined ? 'Tidak tersedia' : fr(Number(value || 0)); };
        var actualCash = options.settlement.actual_closing_cash ?? options.settlement.actualClosingCash ?? options.settlement.closing_cash ?? options.settlement.closingCash;
        var expectedCash = options.settlement.expected_cash ?? options.settlement.expectedCash;
        var variance = actualCash === null || actualCash === undefined || expectedCash === null || expectedCash === undefined
          ? null
          : (options.settlement.variance ?? (Number(actualCash || 0) - Number(expectedCash || 0)));
        if ((options.settlement.report_status || options.settlement.reportStatus) !== 'snapshot') {
          h += '<div class="lap-bo-note" style="margin-bottom:0">Laporan direkonstruksi dari data transaksi karena snapshot penutupan lama tidak tersedia.</div>';
        }
        h += '<div><div class="lap-section-lbl">Kas Shift</div><div class="lap-sum-table">';
        h += lR('Opening Cash', cashValue(options.settlement.opening_cash ?? options.settlement.openingCash), 0, 0, 0, '');
        h += lR('Cash Collected', cashValue(options.settlement.cash_collected ?? options.settlement.cashCollected), 0, 0, 0, '');
        h += lR('Remaining Petty Cash', cashValue(options.settlement.remaining_petty_cash ?? options.settlement.remainingPettyCash ?? options.settlement.petty_cash ?? options.settlement.pettyCash), 0, 0, 0, '');
        h += lR('Expected Cash', cashValue(expectedCash), 1, 1, 0, 'or');
        h += lR('Actual Closing Cash', cashValue(actualCash), 0, 0, 0, actualCash === null || actualCash === undefined ? 'dim' : '');
        h += lR('Variance', variance === null ? 'Tidak tersedia' : fr(Number(variance || 0)), 0, 0, variance !== null && Number(variance || 0) !== 0, variance === null ? 'dim' : (Number(variance || 0) < 0 ? 'rd' : ''));
        h += '</div></div>';
      }      h += '<div class="lap-actions bottom"><button class="lap-btn primary" onclick="printLaporan()">Print Laporan</button><button class="lap-btn" onclick="shareLaporan(\'wa\')">Kirim WA</button><button class="lap-btn" onclick="shareLaporan(\'email\')">Email Export</button><button class="lap-btn danger" onclick="showEndShiftModal()">Tutup Shift</button></div>';
      h += '</div>';
      el.innerHTML = h;
    }
    async function showPreviousSettlements() {
      var el = document.getElementById('lap-body'); if (!el) return;
      el.innerHTML = '<div style="text-align:center;padding:32px;color:var(--txt3);font-size:12px">Memuat laporan shift terakhir...</div>';
      try {
        var shifts = await fetchRecentSettlements();
        var h = '<div class="lap-scroll">';
        h += '<div class="lap-topbar"><div class="lap-bo-note" style="margin-bottom:0"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v5h5"/><path d="M3.05 13a9 9 0 1 0 2.59-7.36L3 8"/><path d="M12 7v5l4 2"/></svg>Pilih salah satu dari 7 laporan shift terakhir.</div><button class="lap-btn" onclick="renderLaporan()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>Kembali</button></div>';
        h += '<div class="lap-settlement-list">';
        if (shifts.length) {
          shifts.forEach(function (shift) {
            h += '<button type="button" class="lap-settlement-row" onclick="openSettlementReport(\'' + String(shift.id).replace(/'/g, "\\'") + '\')">';
            h += '<span><b>' + escapeLaporanHtml(laporanTimeLabel(shift.started_at || shift.startedAt)) + '</b><small>' + escapeLaporanHtml((shift.user_name || shift.userName || shift.staff_name || 'Kasir') + ' - ' + (shift.outlet_name || shift.outletName || 'Outlet')) + '</small></span>';
            h += '<span><b>' + fr(Number(shift.total_sales || shift.totalSales || shift.total_collected || 0)) + '</b><small>' + Number(shift.order_count || shift.orderCount || 0).toLocaleString('id-ID') + ' transaksi</small></span>';
            h += '</button>';
          });
        } else {
          h += '<div class="lap-empty-state">Belum ada laporan shift.</div>';
        }
        h += '</div></div>';
        el.innerHTML = h;
      } catch (e) {
        console.error('Failed to load previous shift reports', e);
        el.innerHTML = '<div class="lap-scroll"><div class="lap-empty-state">Gagal memuat laporan shift. Coba muat ulang.</div><div class="lap-actions"><button class="lap-btn" onclick="renderLaporan()">Kembali</button><button class="lap-btn primary" onclick="showPreviousSettlements()">Coba Lagi</button></div></div>';
      }
    }
    async function fetchRecentSettlements() {
      var res = await API.shifts.getHistory({ limit: 7 });
      var shifts = (res && res.shifts ? res.shifts : [])
        .filter(function (shift) { return (shift.status || '').toLowerCase() === 'closed'; })
        .sort(function (a, b) { return new Date(b.ended_at || b.endedAt || 0) - new Date(a.ended_at || a.endedAt || 0); })
        .slice(0, 7);
      laporanState.settlements = shifts;
      return shifts;
    }
    async function openSettlementReport(shiftId) {
      var shift = (laporanState.settlements || []).find(function (row) { return String(row.id) === String(shiftId); });
      if (!shift) return showPreviousSettlements();
      laporanState.mode = 'settlement';
      laporanState.settlement = shift;
      await renderLaporan({ shiftId: shift.id, settlement: shift, reportDate: shift.ended_at || shift.endedAt || shift.started_at || shift.startedAt });
    }
    function escapeLaporanHtml(value) {
      return String(value ?? '').replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; });
    }
    const THERMAL_REPORT_WIDTH = 32;
    const POS_ORDER_TYPE_LABELS = { 'dine': 'Dine In', 'take': 'Take Away', 'gofood': 'GoFood', 'grabfood': 'GrabFood', 'shopee': 'ShopeeFood', 'GoFood': 'GoFood', 'GrabFood': 'GrabFood', 'ShopeeFood': 'ShopeeFood', 'dine-in': 'Dine In', 'takeaway': 'Take Away', 'shopeefood': 'ShopeeFood' };
    function laporanThermalRow(label, value) {
      return window.NashtyReceipt.reportRow(label, value, THERMAL_REPORT_WIDTH);
    }
    function laporanThermalWrap(text) {
      return window.NashtyReceipt.wrapText(text, THERMAL_REPORT_WIDTH);
    }
    function laporanText() {
      const s = lastLaporanSummary;
      if (!s) return 'Laporan belum dimuat';
      const lines = [];
      const section = title => lines.push('', ...laporanThermalWrap(title), '-'.repeat(THERMAL_REPORT_WIDTH));
      const money = value => fr(Math.round(Number(value) || 0));
      const count = value => (Number(value) || 0).toLocaleString('id-ID');
      const row = (label, value) => lines.push(...laporanThermalRow(label, value));

      lines.push('NASHTY', 'LAPORAN POS HARIAN', s.reportDate || s.ds, 'Dibuat: ' + (s.generatedAt || '-'));

      section('Ringkasan Penjualan');
      row('Gross Sales', money(s.gSales));
      row('Diskon', money(s.tDisc));
      row('Refund', money(s.tRefund));
      row('Net Sales', money(s.netSales));
      row(s.taxLabel || posTaxLabel(), money(s.tTax));
      row(s.serviceLabel || posServiceLabel(), money(s.tSvc));
      row('COGS', money(s.totalCogs));
      row('Total Collected', money(s.tColl));
      row('Total Potongan Pembayaran', money(s.totalPaymentDeductions));
      row('Net Setelah Potongan', money(s.netAfterPaymentDeductions ?? s.tColl));

      section('Kontrol Transaksi');
      row('Transaksi Selesai', count(s.done));
      row('Void / Cancelled', count(s.voided));
      row('Refund Diproses', count(s.refundCount));
      row('Item Terjual', count(s.tItems));
      row('Revenue Produk', money(s.tPRev));

      section('Tipe Order');
      if ((s.types || []).length) (s.types || []).forEach(t => {
        lines.push(...laporanThermalWrap(POS_ORDER_TYPE_LABELS[t.type] || t.type || '-'));
        row(count(t.count) + ' trx', money(t.total));
      });
      else row('Belum ada transaksi', money(0));
      row('TOTAL', money(s.tColl));

      section('Metode Pembayaran');
      if ((s.pms || []).length) (s.pms || []).forEach(p => {
        lines.push(...laporanThermalWrap(p.label || '-'));
        row(count(p.count) + ' trx', money(p.total));
      });
      else row('Belum ada data', money(0));
      row('TOTAL', money(s.tColl));

      section('Potongan Pembayaran');
      if ((s.paymentDeductions || []).length) {
        (s.paymentDeductions || []).forEach((p, index) => {
          const rule = POS_PAYMENT_DEDUCTION_RULES[paymentDeductionKey(p.label)] || {};
          lines.push(...laporanThermalWrap((p.label || '-') + ' (' + count(p.count) + ' trx)'));
          row('Gross', money(p.total));
          if (Number(p.commissionAmount || 0) > 0) row('Komisi ' + rule.commissionRate + '%', '-' + money(p.commissionAmount));
          if (Number(p.fixedFeeAmount || 0) > 0) row('Biaya tetap ' + count(p.count) + ' trx', '-' + money(p.fixedFeeAmount));
          row('Total Potongan', '-' + money(p.totalDeduction));
          row('Net Diterima', money(p.netReceived));
          if (index < s.paymentDeductions.length - 1) lines.push('-'.repeat(THERMAL_REPORT_WIDTH));
        });
        row('TOTAL POTONGAN', '-' + money(s.totalPaymentDeductions));
        row('TOTAL NET', money(s.netAfterPaymentDeductions ?? s.tColl));
      } else {
        row('Belum ada potongan pembayaran hari ini', money(0));
      }

      section('Produk Terjual');
      if ((s.prods || []).length) (s.prods || []).forEach((p, i) => {
        lines.push(...laporanThermalWrap((i + 1) + '. ' + (p.name || '-')));
        row(count(p.qty) + ' item', money(p.rev));
      });
      else row('Belum ada transaksi', money(0));
      row('TOTAL ITEM', count(s.tItems));
      row('TOTAL REVENUE', money(s.tPRev));

      section('Refund');
      if ((s.refunds || []).length) (s.refunds || []).forEach(r => {
        lines.push(...laporanThermalWrap((r.no || '-') + ' (' + (r.reason || '-') + ')'));
        row('Nominal', money(r.amt));
      });
      else row('Belum ada refund hari ini', money(0));
      row('Total Refund Hari Ini', money(s.tRefund));

      lines.push('', 'NASHTY OS POS');
      return lines.join('\n');
    }
    function laporanPaymentKey(label) {
      const key = String(label || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (key === 'tunai' || key === 'cash') return 'cash';
      if (key === 'grab' || key === 'grabfood') return 'grabfood';
      if (key === 'gofood' || key === 'gopay' || key === 'gopaygofood') return 'gofood';
      if (key === 'shopee' || key === 'shopeefood' || key === 'shoppefood') return 'shopeefood';
      if (key === 'qris') return 'qris';
      if (key === 'transfer') return 'transfer';
      if (key === 'bca') return 'bca';
      if (key === 'debit' || key === 'debitbca' || key === 'debitnonbca') return 'debit';
      return key;
    }
    function laporanPaymentNet(key) {
      const s = lastLaporanSummary;
      if (!s) return 0;
      return (s.pms || []).filter(p => laporanPaymentKey(p.label) === key).reduce((sum, row) => {
        const deduction = calculatePaymentDeductions([row])[0];
        return sum + (deduction ? deduction.netReceived : row.total);
      }, 0);
    }
    function laporanShareText() {
      const s = lastLaporanSummary;
      if (!s) return 'Laporan belum dimuat';
      const money = value => 'Rp. ' + Math.round(Number(value) || 0).toLocaleString('id-ID');
      return [
        'Nashty Report : ',
        '',
        s.reportDate || s.ds,
        '',
        'GROSS SALES : ' + money(s.gSales),
        'NET SALES : ' + money(s.netSales),
        'Cash : ' + money(laporanPaymentNet('cash')),
        'Grabfood : ' + money(laporanPaymentNet('grabfood')),
        'Gopay/ Gofood : ' + money(laporanPaymentNet('gofood')),
        'Shoppefood : ' + money(laporanPaymentNet('shopeefood')),
        'Qris : ' + money(laporanPaymentNet('qris')),
        'Transfer : ' + money(laporanPaymentNet('transfer')),
        'BCA : ' + money(laporanPaymentNet('bca')),
        'Debit  : ' + money(laporanPaymentNet('debit'))
      ].join('\n');
    }
    async function printLaporan() {
      if (!lastLaporanSummary && typeof renderLaporan === 'function') await renderLaporan();
      if (typeof requestReportPrint !== 'function') return toast('Modul printer belum tersedia', 'err');
      return requestReportPrint(laporanText());
    }
    function laporanPrintHtml() {
      const s = lastLaporanSummary;
      const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
      const money = value => esc(fr(value || 0));
      const row = (label, value, cls) => '<tr class="' + (cls || '') + '"><td>' + esc(label) + '</td><td>' + value + '</td></tr>';
      const tableRows = (rows, empty, map) => rows.length ? rows.map(map).join('') : '<tr><td colspan="3" class="empty">' + esc(empty) + '</td></tr>';
      if (!s) return '<!doctype html><title>Laporan POS NASHTY</title><p>Laporan belum dimuat.</p>';
      return '<!doctype html><html><head><meta charset="utf-8"><title>Laporan POS NASHTY - ' + esc(s.ds) + '</title><style>'
        + '@page{size:A4;margin:14mm}*{box-sizing:border-box}body{margin:0;color:#1a1714;font:12px/1.45 Arial,Helvetica,sans-serif;background:#fff}.sheet{max-width:780px;margin:0 auto}.head{display:flex;justify-content:space-between;gap:24px;border-bottom:3px solid #e4540c;padding-bottom:14px;margin-bottom:18px}.brand{font-size:22px;font-weight:800;letter-spacing:.02em}.title{font-size:13px;font-weight:700;color:#e4540c;text-transform:uppercase;margin-top:2px}.meta{text-align:right;color:#5a5550}.meta b{color:#1a1714}.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:18px}.kpi{border:1px solid #ddd7d0;border-top:3px solid var(--c,#e4540c);border-radius:8px;padding:10px}.kpi span{display:block;color:#77706a;font-size:10px;text-transform:uppercase;font-weight:700;letter-spacing:.05em}.kpi b{display:block;font-size:17px;margin-top:4px;font-family:Consolas,monospace;color:var(--c,#e4540c)}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}.section{break-inside:avoid;margin-bottom:14px}.full{grid-column:1/-1}h2{font-size:11px;margin:0 0 7px;color:#5a5550;text-transform:uppercase;letter-spacing:.08em;border-bottom:1px solid #ddd7d0;padding-bottom:5px}table{width:100%;border-collapse:collapse;border:1px solid #ddd7d0;border-radius:8px;overflow:hidden}th,td{padding:8px 10px;border-bottom:1px solid #ece7e1;text-align:left}th{background:#f5f3f0;color:#77706a;text-transform:uppercase;font-size:10px;letter-spacing:.05em}td:last-child,th:last-child{text-align:right;font-family:Consolas,monospace}tr:last-child td{border-bottom:0}.total td{font-weight:700;background:#fbfaf8}.accent td:last-child{color:#e4540c;font-weight:700}.negative td:last-child{color:#dc2626}.empty{text-align:center!important;color:#9a9590;font-family:Arial,Helvetica,sans-serif!important}.foot{margin-top:18px;border-top:1px solid #ddd7d0;padding-top:10px;color:#77706a;font-size:10px;display:flex;justify-content:space-between}@media print{.sheet{max-width:none}.section{page-break-inside:avoid}}'
        + '</style></head><body><div class="sheet"><div class="head"><div><div class="brand">NASHTY</div><div class="title">Laporan POS Harian</div></div><div class="meta"><div><b>Periode</b>: ' + esc(s.ds) + '</div><div><b>Dibuat</b>: ' + esc(s.generatedAt) + '</div><div><b>Status</b>: ' + esc(s.done) + ' selesai / ' + esc(s.voided) + ' void</div></div></div>'
        + '<div class="kpis"><div class="kpi" style="--c:#e4540c"><span>Gross Sales</span><b>' + money(s.gSales) + '</b></div><div class="kpi" style="--c:#16a34a"><span>Net Sales</span><b>' + money(s.netSales) + '</b></div><div class="kpi" style="--c:#1d4ed8"><span>Total Collected</span><b>' + money(s.tColl) + '</b></div><div class="kpi" style="--c:#dc2626"><span>Total Refund</span><b>' + money(s.tRefund) + '</b></div></div>'
        + '<div class="grid"><div class="section"><h2>Ringkasan Penjualan</h2><table><tbody>'
        + row('Gross Sales', money(s.gSales)) + row('Diskon', money(s.tDisc), 'negative') + row('Refund', money(s.tRefund), 'negative') + row('Net Sales', money(s.netSales), 'total') + row(s.taxLabel || posTaxLabel(), money(s.tTax)) + row(s.serviceLabel || posServiceLabel(), money(s.tSvc)) + row('COGS', money(s.totalCogs)) + row('Total Collected', money(s.tColl), 'total accent') + row('Total Potongan Pembayaran', money(s.totalPaymentDeductions || 0), 'negative') + row('Net Setelah Potongan', money(s.netAfterPaymentDeductions ?? s.tColl), 'total accent')
        + '</tbody></table></div><div class="section"><h2>Kontrol Transaksi</h2><table><tbody>'
        + row('Transaksi Selesai', esc(s.done.toLocaleString('id-ID'))) + row('Void / Cancelled', esc(s.voided.toLocaleString('id-ID'))) + row('Refund Diproses', esc(s.refundCount.toLocaleString('id-ID'))) + row('Item Terjual', esc(s.tItems.toLocaleString('id-ID'))) + row('Revenue Produk', money(s.tPRev), 'total accent')
        + '</tbody></table></div><div class="section"><h2>Metode Pembayaran</h2><table><thead><tr><th>Metode</th><th>Transaksi</th><th>Total</th></tr></thead><tbody>'
        + tableRows(s.pms, 'Belum ada data', p => '<tr><td>' + esc(p.label || '-') + '</td><td>' + esc((p.count || 0).toLocaleString('id-ID')) + '</td><td>' + money(p.total) + '</td></tr>')
        + '<tr class="total accent"><td>Total</td><td>' + esc(s.pms.reduce((n, p) => n + (p.count || 0), 0).toLocaleString('id-ID')) + '</td><td>' + money(s.tColl) + '</td></tr></tbody></table></div><div class="section"><h2>Tipe Order</h2><table><thead><tr><th>Tipe</th><th>Transaksi</th><th>Total</th></tr></thead><tbody>'
        + tableRows(s.types, 'Belum ada transaksi', t => '<tr><td>' + esc(t.type || '-') + '</td><td>' + esc((t.count || 0).toLocaleString('id-ID')) + '</td><td>' + money(t.total) + '</td></tr>')
        + '<tr class="total accent"><td>Total</td><td>' + esc(s.types.reduce((n, t) => n + (t.count || 0), 0).toLocaleString('id-ID')) + '</td><td>' + money(s.tColl) + '</td></tr></tbody></table></div><div class="section full"><h2>Potongan Pembayaran</h2><table><thead><tr><th>Metode</th><th>Transaksi</th><th>Gross</th><th>Rumus</th><th>Net Diterima</th></tr></thead><tbody>'
        + ((s.paymentDeductions || []).length ? s.paymentDeductions.map(p => '<tr><td>' + esc(p.label || '-') + '</td><td>' + esc((p.count || 0).toLocaleString('id-ID')) + '</td><td>' + money(p.total) + '</td><td>' + esc(p.formula) + ' = ' + money(p.totalDeduction) + '</td><td>' + money(p.netReceived) + '</td></tr>').join('') : '<tr><td colspan="5" class="empty">Belum ada potongan pembayaran hari ini</td></tr>')
        + '<tr class="total accent"><td>Total</td><td>' + esc(s.pms.reduce((n, p) => n + (p.count || 0), 0).toLocaleString('id-ID')) + '</td><td>' + money(s.tColl) + '</td><td class="negative">-' + money(s.totalPaymentDeductions || 0) + '</td><td>' + money(s.netAfterPaymentDeductions ?? s.tColl) + '</td></tr></tbody></table></div><div class="section full"><h2>Produk Terjual</h2><table><thead><tr><th>Menu</th><th>Qty</th><th>Revenue</th></tr></thead><tbody>'
        + tableRows(s.prods, 'Belum ada transaksi', p => '<tr><td>' + esc(p.name) + '</td><td>' + esc((p.qty || 0).toLocaleString('id-ID')) + '</td><td>' + money(p.rev) + '</td></tr>')
        + '<tr class="total accent"><td>Total Semua Menu</td><td>' + esc(s.tItems.toLocaleString('id-ID')) + '</td><td>' + money(s.tPRev) + '</td></tr></tbody></table></div><div class="section full"><h2>Refund</h2><table><thead><tr><th>Invoice</th><th>Alasan</th><th>Nominal</th></tr></thead><tbody>'
        + tableRows(s.refunds, 'Belum ada refund hari ini', r => '<tr><td>' + esc(r.no || '-') + '</td><td>' + esc(r.reason || '-') + '</td><td>' + money(r.amt) + '</td></tr>')
        + '<tr class="total negative"><td colspan="2">Total Refund Hari Ini</td><td>' + money(s.tRefund) + '</td></tr></tbody></table></div></div><div class="foot"><span>NASHTY OS POS</span><span>Dokumen internal operasional</span></div></div></body></html>';
    }
    function shareLaporan(type) {
      const text = laporanShareText();
      if (type === 'wa') window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
      else { const gmailUrl = 'https://mail.google.com/mail/?view=cm&su=' + encodeURIComponent('Laporan POS NASHTY') + '&body=' + encodeURIComponent(text); window.open(gmailUrl, '_blank'); }
    }
    function lapKpi(lbl, val, sub, color) {
      return '<div class="lap-kpi" style="--kc:' + color + '"><div class="lap-kpi-lbl">' + lbl + '</div><div class="lap-kpi-val">' + val + '</div><div class="lap-kpi-sub">' + sub + '</div></div>';
    }
    function lR(lbl, val, isSub, bold, isNeg, vc) {
      if (isNeg) vc = 'neg';
      return '<div class="lst-row' + (isSub ? ' subtotal' : '') + '"><span class="lst-lbl' + (bold ? ' b' : '') + '">' + lbl + '</span><span class="lst-val' + (bold ? ' b' : '') + ' ' + (vc || '') + '">' + val + '</span></div>';
    }


    /* ── MENU CACHE MANAGEMENT ── */
    const MENU_CACHE_KEY = 'nashty_menu_cache';
    const MENU_CACHE_TTL = 30 * 1000; // 30 seconds (FIXED: was 5 minutes - too slow for realtime)

    function getMenuFromCache() {
      try {
        const cached = localStorage.getItem(MENU_CACHE_KEY);
        if (!cached) return null;

        const { data, timestamp } = JSON.parse(cached);
        const age = Date.now() - timestamp;

        if (age > MENU_CACHE_TTL) {
          console.log('Menu cache expired, age:', age, 'ms');
          localStorage.removeItem(MENU_CACHE_KEY);
          return null;
        }

        console.log('Menu loaded from cache, age:', age, 'ms');
        return data;
      } catch (err) {
        console.error('Failed to read menu cache:', err);
        return null;
      }
    }

    function saveMenuToCache(menuData) {
      try {
        const cacheEntry = {
          data: menuData,
          timestamp: Date.now()
        };
        localStorage.setItem(MENU_CACHE_KEY, JSON.stringify(cacheEntry));
        console.log('Menu saved to cache');
      } catch (err) {
        console.error('Failed to save menu cache:', err);
      }
    }

    function invalidateMenuCache() {
      localStorage.removeItem(MENU_CACHE_KEY);
      console.log('Menu cache invalidated');
    }

    /* ── INIT ── */
    async function fetchMenuData(forceRefresh = false) {
      if (!API.session.tenantId) {
        return;
      }

      try {
        let menuData = null;

        // Try to load from cache first (unless forced refresh)
        if (!forceRefresh) {
          menuData = getMenuFromCache();
        }

        // If no cache or forced refresh, fetch from API
        if (!menuData) {
          console.log('Fetching menu from API for outlet:', API.session.outletId);
          const res = await API.menu.getOutletMenu(API.session.outletId);
          
          if (res.success && res.data) {
            menuData = res.data;
            saveMenuToCache(menuData);
          } else {
            console.error('Invalid menu response:', res);
            return;
          }
        }

        // Process categories
        if (menuData.categories && menuData.categories.length > 0) {
          const freshCats = menuData.categories.map(c => ({
            id: c.id,
            label: c.name,
            svg: c.icon || '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/></svg>',
            isFav: false
          }));
          const favCat = CATS.find(c => c.id === 'fav');
          if (favCat) {
            CATS = [favCat, ...freshCats];
          } else {
            CATS = freshCats;
          }
          
          if (!CATS.find(c => c.id === curCat) && CATS.length > 0) {
            curCat = CATS.length > 1 && CATS[0].id === 'fav' ? CATS[1].id : CATS[0].id;
          }
          
          initCats();
        }

        // Process menu items
        if (menuData.items && menuData.items.length > 0) {
          MENU = menuData.items.map(p => {
            const opts = [];
            const addons = [];
            
            if (p.modifier_groups) {
              p.modifier_groups.forEach(g => {
                if (g.type === 'addon' || g.name.toLowerCase().includes('addon') || g.name.toLowerCase().includes('tambahan')) {
                  (g.options || []).forEach(o => addons.push({ id: o.id, n: o.name, p: o.price_adjustment }));
                } else {
                  opts.push({
                    name: g.name,
                    req: g.required === 1,
                    multi: g.max_select > 1,
                    items: (g.options || []).map(o => ({ id: o.id, n: o.name, p: o.price_adjustment }))
                  });
                }
              });
            }

            // Handle sold-out status: check for 'sold_out' or 'soldout' or inactive
            const isSoldOut = p.status === 'sold_out' || 
                            p.status === 'soldout' || 
                            p.status === 'inactive' || 
                            p.is_active === 0;

            return {
              id: p.id,
              cat: p.category_id,
              n: p.name,
              p: p.price,
              ico: p.category_name && p.category_name.toLowerCase().includes('minum') ? 'tea' : 'rice',
              d: p.description || '',
              sold: isSoldOut,
              opts: opts,
              addons: addons
            };
          });
          initCats();
          renderMenu(document.getElementById('msearch')?.value || '');
        }
      } catch (err) {
        console.error('Failed to fetch menu:', err);
        toast('Gagal memuat menu', 'err');
      }
    }

    document.addEventListener('DOMContentLoaded', () => {
      initLogin();
      fetchMenuData();
    });
    
    // Initialize Offline Sync Manager
    if (typeof SyncManager !== 'undefined') {
      SyncManager.init();
      window.addEventListener('online', () => {
        SyncManager.updateUI();
        SyncManager.syncOrders();
      });
      window.addEventListener('offline', SyncManager.updateUI);
    }
    // Auto-refresh menu every 30 seconds (FIXED: was 5 minutes)
    setInterval(() => {
      console.log('Auto-refreshing menu (30-second interval)');
      fetchMenuData(true);
    }, MENU_CACHE_TTL);
  
    /* ── GLOBAL TOAST NOTIFICATION ── */
    window.toast = function(msg, type = 'info') {
      let tc = document.getElementById('toast-container');
      if (!tc) {
        tc = document.createElement('div');
        tc.id = 'toast-container';
        tc.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:13000;display:flex;flex-direction:column;gap:10px;pointer-events:none;';
        document.body.appendChild(tc);
      }
      const t = document.createElement('div');
      const bg = type === 'err' ? '#EF4444' : type === 'success' ? '#22C55E' : '#1F2937';
      t.style.cssText = `background:${bg};color:#fff;padding:12px 24px;border-radius:8px;font-family:var(--fn);font-size:14px;font-weight:600;box-shadow:0 10px 25px rgba(0,0,0,0.2);opacity:0;transform:translateY(20px);transition:all 0.3s cubic-bezier(0.4, 0, 0.2, 1);`;
      t.textContent = msg;
      tc.appendChild(t);
      
      // Animate in
      requestAnimationFrame(() => {
        t.style.opacity = '1';
        t.style.transform = 'translateY(0)';
      });
      
      // Animate out
      setTimeout(() => {
        t.style.opacity = '0';
        t.style.transform = 'translateY(-20px)';
        setTimeout(() => t.remove(), 300);
      }, 3000);
    };
