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
    async function renderLaporan() {
      var el = document.getElementById('lap-body'); if (!el) return;
      el.innerHTML = '<div style="text-align:center;padding:32px;color:var(--txt3);font-size:12px">Memuat laporan...</div>';
      
      let allTodayOrders = HISTORY;
      let dashboardKpi = null;
      try {
        const today = new Date().toLocaleDateString('en-CA');
        const res = await API.orders.getAll({ limit: 1000 });
        if (res && res.orders) {
          allTodayOrders = res.orders.map(o => {
            const d = new Date(o.created_at ? o.created_at.replace(' ', 'T') + (o.created_at.includes('Z') ? '' : 'Z') : Date.now());
            return {
              id: o.id,
              no: o.order_number,
              table: o.table_number || (o.order_type === 'dine' ? 'T??' : 'TAKE'),
              type: o.order_type,
              cashier: o.cashier_name || 'System',
              date: d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'),
              method: o.payment_method,
              status: o.order_status === 'paid' || o.order_status === 'confirmed' || o.order_status === 'completed' || o.payment_status === 'completed' ? 'done' : o.order_status,
              sub: o.subtotal, disc: o.discount, tax: o.tax, svc: o.service_charge, total: o.total,
              items: (o.items || []).map(it => ({ n: it.name, qty: it.quantity, p: it.unit_price }))
            };
          }).filter(h => h.date === today);
        }
      } catch (e) { console.error('Failed to fetch full history for laporan', e); }

      var PMC = { 'Tunai': '#22C55E', 'QRIS': '#3B82F6', 'BCA': '#1E40AF', 'Debit': '#A855F7', 'GoFood': '#E3175B', 'GrabFood': '#00B14F', 'ShopeeFood': '#EE4D2D', 'Transfer': '#06B6D4' };
      var TYC = { 'dine': '#E4540C', 'take': '#3B82F6', 'gofood': '#E3175B', 'grabfood': '#00B14F', 'shopee': '#EE4D2D', 'GoFood': '#E3175B', 'GrabFood': '#00B14F', 'ShopeeFood': '#EE4D2D', 'dine-in': '#E4540C', 'takeaway': '#3B82F6', 'shopeefood': '#EE4D2D' };
      var TYL = { 'dine': 'Dine In', 'take': 'Take Away', 'gofood': 'GoFood', 'grabfood': 'GrabFood', 'shopee': 'ShopeeFood', 'GoFood': 'GoFood', 'GrabFood': 'GrabFood', 'ShopeeFood': 'ShopeeFood', 'dine-in': 'Dine In', 'takeaway': 'Take Away', 'shopeefood': 'ShopeeFood' };
      var done = allTodayOrders.filter(function (h) { return h.status === 'done'; });
      var voided = allTodayOrders.filter(function (h) { return h.status === 'voided' || h.status === 'cancelled'; });
      var gSales = dashboardKpi ? dashboardKpi.grossRevenue : done.reduce(function (s, h) { return s + (h.sub || 0); }, 0);
      var tDisc = done.reduce(function (s, h) { return s + (h.disc || 0); }, 0);
      var tRefund = REFUNDS.reduce(function (s, r) { return s + r.amt; }, 0);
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
      var tyM = {}; done.forEach(function (h) { var t = h.type || 'dine'; if (!tyM[t]) tyM[t] = { type: t, count: 0, total: 0 }; tyM[t].count++; tyM[t].total += h.total; });
      var types = Object.values(tyM).sort(function (a, b) { return b.total - a.total; });
      var tyT = types.reduce(function (s, t) { return s + t.count; }, 0);
      var now = new Date();
      var dN = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
      var mN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      var ds = dN[now.getDay()] + ', ' + now.getDate() + ' ' + mN[now.getMonth()] + ' ' + now.getFullYear();
      lastLaporanSummary = { ds, generatedAt: now.toLocaleString('id-ID'), gSales, tDisc, tRefund, netSales, tTax, tSvc, totalCogs, tColl, done: done.length, voided: voided.length, refundCount: REFUNDS.length, pms, types, prods: prods.slice(0, 10), tItems, tPRev, refunds: REFUNDS.slice() };
      var h = '<div class="lap-scroll">';
      h += '<div class="lap-topbar"><div class="lap-bo-note" style="margin-bottom:0"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>' + ds + ' - Laporan hari ini. Riwayat lengkap tersedia di Backoffice.</div><button class="lap-btn" onclick="renderLaporan()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>Refresh</button></div>';
      h += '<div class="lap-kpi-strip">' + lapKpi('Gross Sales', frS(gSales), done.length + ' transaksi selesai', '#E4540C') + lapKpi('Net Sales', frS(netSales), 'Setelah diskon & refund', '#16A34A') + lapKpi('Total Transaksi', String(done.length + voided.length), done.length + ' selesai · ' + voided.length + ' void', '#1D4ED8') + lapKpi('Total Refund', frS(tRefund), REFUNDS.length + ' refund diproses', '#DC2626') + '</div>';
      h += '<div><div class="lap-section-lbl">Ringkasan Penjualan</div><div class="lap-sum-table">';
      h += lR('Gross Sales', fr(gSales), 0, 0, 0, ''); h += lR('Diskon', fr(tDisc), 0, 0, 1, ''); h += lR('Refund', fr(tRefund), 0, 0, 1, ''); h += lR('Net Sales', fr(netSales), 1, 1, 0, ''); h += lR('Pajak (11%)', fr(tTax), 0, 0, 0, ''); h += lR('Service (5%)', fr(tSvc), 0, 0, 0, ''); h += lR('COGS', fr(totalCogs), 0, 0, 0, totalCogs > 0 ? '' : 'dim'); h += lR('Total Collected', fr(tColl), 1, 1, 0, 'or');
      h += '</div></div>';
      h += '<div><div class="lap-section-lbl">Penjualan per Tipe Order</div><div class="lap-data-table"><div class="ldt-head ldt-3"><span>Sales Type</span><span>Count</span><span>Total Collected</span></div>';
      if (types.length) { types.forEach(function (t) { var c = TYC[t.type] || '#E4540C'; var l = TYL[t.type] || t.type; h += '<div class="ldt-row ldt-3"><div class="ldt-cell" style="display:flex;align-items:center"><span class="type-dot" style="background:' + c + '"></span>' + l + '</div><div class="ldt-cell">' + t.count.toLocaleString('id-ID') + '</div><div class="ldt-cell b">' + fr(t.total) + '</div></div>'; }); }
      else { h += '<div class="ldt-row ldt-3"><div class="ldt-cell dim" style="grid-column:1/-1;text-align:left;padding:16px 0">Belum ada transaksi hari ini</div></div>'; }
      h += '<div class="ldt-row ldt-3 total-row"><div class="ldt-cell b">Total</div><div class="ldt-cell b">' + tyT.toLocaleString('id-ID') + '</div><div class="ldt-cell or">' + fr(tColl) + '</div></div></div></div>';
      h += '<div><div class="lap-section-lbl">Penjualan per Metode Pembayaran</div><div class="lap-data-table"><div class="ldt-head ldt-3"><span>Metode</span><span>Transaksi</span><span>Total</span></div>';
      if (pms.length) { pms.forEach(function (pm) { var c = PMC[pm.label] || '#E4540C'; h += '<div class="ldt-row ldt-3"><div class="ldt-cell" style="display:flex;align-items:center"><span class="type-dot" style="background:' + c + '"></span>' + pm.label + '</div><div class="ldt-cell">' + pm.count.toLocaleString('id-ID') + '</div><div class="ldt-cell b">' + fr(pm.total) + '</div></div>'; }); }
      else { h += '<div class="ldt-row ldt-3"><div class="ldt-cell dim" style="grid-column:1/-1;text-align:left;padding:16px 0">Belum ada data</div></div>'; }
      h += '<div class="ldt-row ldt-3 total-row"><div class="ldt-cell b">Total</div><div class="ldt-cell b">' + pmT.toLocaleString('id-ID') + '</div><div class="ldt-cell or">' + fr(tColl) + '</div></div></div></div>';
      h += '<div><div class="lap-section-lbl">Produk Terjual</div><div class="lap-data-table"><div class="ldt-head ldt-3"><span>Nama Menu</span><span>Qty Terjual</span><span>Revenue</span></div>';
      if (prods.length) { prods.forEach(function (p, i) { var bg = i === 0 ? '#F59E0B' : i === 1 ? '#9CA3AF' : i === 2 ? '#CD7C3F' : 'rgba(0,0,0,.1)'; var tc = i < 3 ? '#fff' : '#6B6560'; h += '<div class="ldt-row ldt-3"><div class="ldt-cell" style="display:flex;align-items:center"><span class="rank-badge" style="background:' + bg + ';color:' + tc + '">' + (i + 1) + '</span>' + p.name + '</div><div class="ldt-cell">' + p.qty.toLocaleString('id-ID') + '</div><div class="ldt-cell b">' + fr(p.rev) + '</div></div>'; }); }
      else { h += '<div class="ldt-row ldt-3"><div class="ldt-cell dim" style="grid-column:1/-1;text-align:left;padding:16px 0">Belum ada transaksi</div></div>'; }
      h += '<div class="ldt-row ldt-3 total-row"><div class="ldt-cell b">Total Semua Menu</div><div class="ldt-cell b">' + tItems.toLocaleString('id-ID') + '</div><div class="ldt-cell or">' + fr(tPRev) + '</div></div></div></div>';
      h += '<div><div class="lap-section-lbl">Refund</div><div class="lap-sum-table">';
      if (REFUNDS.length) { REFUNDS.forEach(function (r) { h += lR('Refund — ' + r.no + ' (' + r.reason + ')', fr(r.amt), 0, 0, 0, 'rd'); }); }
      else { h += lR('Belum ada refund hari ini', 'Rp 0', 0, 0, 0, 'dim'); }
      h += lR('Total Refund Hari Ini', fr(tRefund), 0, 0, tRefund > 0, tRefund > 0 ? 'rd' : '');
      h += '</div></div>';
      h += '<div class="lap-actions bottom"><button class="lap-btn primary" onclick="printLaporan()">Print Laporan</button><button class="lap-btn" onclick="shareLaporan(\'wa\')">Kirim WA</button><button class="lap-btn" onclick="shareLaporan(\'email\')">Email Export</button><button class="lap-btn danger" onclick="showEndShiftModal()">Settlement</button></div>';
      h += '</div>';
      el.innerHTML = h;
    }
    function laporanText() {
      const s = lastLaporanSummary;
      if (!s) return 'Laporan belum dimuat';
      return [
        'Laporan POS NASHTY',
        s.ds,
        'Gross Sales: ' + fr(s.gSales),
        'Net Sales: ' + fr(s.netSales),
        'Total Collected: ' + fr(s.tColl),
        'Transaksi: ' + s.done + ' selesai / ' + s.voided + ' void',
        '',
        'Metode Pembayaran:',
        ...(s.pms.length ? s.pms.map(p => '- ' + p.label + ': ' + p.count + ' txn / ' + fr(p.total)) : ['- Belum ada data']),
        '',
        'Top Produk:',
        ...(s.prods.length ? s.prods.map(p => '- ' + p.name + ': ' + p.qty + ' / ' + fr(p.rev)) : ['- Belum ada data'])
      ].join('\n');
    }
    function printLaporan() {
      const w = window.open('', '_blank');
      if (!w) return toast('Popup diblokir browser', 'err');
      w.document.write(laporanPrintHtml());
      w.document.close();
      w.focus();
      w.print();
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
        + row('Gross Sales', money(s.gSales)) + row('Diskon', money(s.tDisc), 'negative') + row('Refund', money(s.tRefund), 'negative') + row('Net Sales', money(s.netSales), 'total') + row('Pajak (11%)', money(s.tTax)) + row('Service (5%)', money(s.tSvc)) + row('COGS', money(s.totalCogs)) + row('Total Collected', money(s.tColl), 'total accent')
        + '</tbody></table></div><div class="section"><h2>Kontrol Transaksi</h2><table><tbody>'
        + row('Transaksi Selesai', esc(s.done.toLocaleString('id-ID'))) + row('Void / Cancelled', esc(s.voided.toLocaleString('id-ID'))) + row('Refund Diproses', esc(s.refundCount.toLocaleString('id-ID'))) + row('Item Terjual', esc(s.tItems.toLocaleString('id-ID'))) + row('Revenue Produk', money(s.tPRev), 'total accent')
        + '</tbody></table></div><div class="section"><h2>Metode Pembayaran</h2><table><thead><tr><th>Metode</th><th>Transaksi</th><th>Total</th></tr></thead><tbody>'
        + tableRows(s.pms, 'Belum ada data', p => '<tr><td>' + esc(p.label || '-') + '</td><td>' + esc((p.count || 0).toLocaleString('id-ID')) + '</td><td>' + money(p.total) + '</td></tr>')
        + '<tr class="total accent"><td>Total</td><td>' + esc(s.pms.reduce((n, p) => n + (p.count || 0), 0).toLocaleString('id-ID')) + '</td><td>' + money(s.tColl) + '</td></tr></tbody></table></div><div class="section"><h2>Tipe Order</h2><table><thead><tr><th>Tipe</th><th>Transaksi</th><th>Total</th></tr></thead><tbody>'
        + tableRows(s.types, 'Belum ada transaksi', t => '<tr><td>' + esc(t.type || '-') + '</td><td>' + esc((t.count || 0).toLocaleString('id-ID')) + '</td><td>' + money(t.total) + '</td></tr>')
        + '<tr class="total accent"><td>Total</td><td>' + esc(s.types.reduce((n, t) => n + (t.count || 0), 0).toLocaleString('id-ID')) + '</td><td>' + money(s.tColl) + '</td></tr></tbody></table></div><div class="section full"><h2>Produk Terjual</h2><table><thead><tr><th>Menu</th><th>Qty</th><th>Revenue</th></tr></thead><tbody>'
        + tableRows(s.prods, 'Belum ada transaksi', p => '<tr><td>' + esc(p.name) + '</td><td>' + esc((p.qty || 0).toLocaleString('id-ID')) + '</td><td>' + money(p.rev) + '</td></tr>')
        + '<tr class="total accent"><td>Total Semua Menu</td><td>' + esc(s.tItems.toLocaleString('id-ID')) + '</td><td>' + money(s.tPRev) + '</td></tr></tbody></table></div><div class="section full"><h2>Refund</h2><table><thead><tr><th>Invoice</th><th>Alasan</th><th>Nominal</th></tr></thead><tbody>'
        + tableRows(s.refunds, 'Belum ada refund hari ini', r => '<tr><td>' + esc(r.no || '-') + '</td><td>' + esc(r.reason || '-') + '</td><td>' + money(r.amt) + '</td></tr>')
        + '<tr class="total negative"><td colspan="2">Total Refund Hari Ini</td><td>' + money(s.tRefund) + '</td></tr></tbody></table></div></div><div class="foot"><span>NASHTY OS POS</span><span>Dokumen internal operasional</span></div></div></body></html>';
    }
    function shareLaporan(type) {
      const text = laporanText();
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
        tc.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:9999;display:flex;flex-direction:column;gap:10px;pointer-events:none;';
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
