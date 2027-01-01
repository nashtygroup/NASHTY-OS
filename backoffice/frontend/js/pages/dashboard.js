// DASHBOARD
const frS = n => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
let currentDashboardFilter = 'Hari Ini';

window.changeDashboardFilter = function(filter) {
  currentDashboardFilter = filter;
  toast('Memuat dashboard ' + filter + '...');
  nav('dashboard', document.querySelector('.sb-item[onclick*="dashboard"]'));
};

PAGES.dashboard = async () => {
  let kpi = { totalOrders: 0, netRevenue: 0, averageOrderValue: 0, growth: 0, topProducts: [], salesByType: [] };
  let chartData = [];
  let customerAnalytics = { totalCustomers: 0, averageSpendPerCustomer: 0, averageCustomersPerOrder: 0, daily: [] };

  if (window.API) {
    if (!API.session.tenantId) API.session.tenantId = 'demo-tenant';
    try {
      const kpiParams = new URLSearchParams({
        tenantId: API.session.tenantId,
        ...(API.session.outletId ? { outletId: API.session.outletId } : {}),
        ...getDateRange(currentDashboardFilter)
      });
      const kpiRes = await API.request('/dashboard/kpi?' + kpiParams);
      if (kpiRes.success && kpiRes.data) kpi = kpiRes.data;

      const chartRes = await API.request('/dashboard/weekly-chart?' + kpiParams);
      if (chartRes.success && chartRes.data) chartData = chartRes.data;

      const customerRes = await API.request('/dashboard/customers?' + kpiParams);
      if (customerRes.success && customerRes.data) customerAnalytics = customerRes.data;
    } catch (e) {
      console.error('Failed fetching dashboard data', e);
    }
  }

  const topProds = kpi.topProducts || [];
  const byType = kpi.salesByType || [];

  const types = {
    'dine-in': { lbl: 'Dine In', col: '#22C55E' },
    'takeaway': { lbl: 'Take Away', col: '#F59E0B' },
    'gofood': { lbl: 'GoFood', col: '#E3175B' },
    'grabfood': { lbl: 'GrabFood', col: '#00B14F' },
    'shopeefood': { lbl: 'ShopeeFood', col: '#EE4D2D' }
  };

  const totalTypeSales = byType.reduce((sum, t) => sum + (Number(t.total_sales) || 0), 0) || 1;
  const growthVal = kpi.growth || 0;
  const sessionUser = API.session.user || {};
  const welcomeName = sessionUser.name || 'Pengguna';
  const roleLabels = { owner: 'Owner', manager: 'Manager', cashier: 'Kasir', kitchen: 'Kitchen' };
  const welcomeRole = roleLabels[sessionUser.role] || sessionUser.role || 'Staff';
  const filterBtns = analyticsFilterButtons(currentDashboardFilter, 'changeDashboardFilter');
  const customerDaily = customerAnalytics.daily || [];
  const maxCustomers = Math.max(...customerDaily.map(c => Number(c.customers) || 0), 1);

  return `
<div class="ph" style="display:flex; justify-content:space-between; align-items:center;">
  <div><div class="ph-title">Selamat datang, ${welcomeName}</div><div class="ph-sub">${welcomeRole} · ${new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · Outlet Aktif</div></div>
  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end"><div class="dash-filters" style="display:flex;overflow:hidden;border-radius:8px;border:1px solid var(--brd2)">${filterBtns}</div><button class="btn" style="padding:6px 12px;font-size:12px" onclick="nav('dashboard')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:6px"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>Refresh</button></div>
</div>

<div class="kpi-grid">
 <div class="kpi" style="--kc:var(--or)">
 <div class="kpi-lbl">Pendapatan</div>
 <div class="kpi-val">${frS(kpi.netRevenue || 0)}</div>
 <div class="kpi-sub">${kpi.totalOrders || 0} transaksi</div>
 <div class="kpi-delta ${growthVal >= 0 ? 'delta-up' : 'delta-dn'}">${currentDashboardFilter}</div>
 </div>
 <div class="kpi" style="--kc:var(--gn)">
 <div class="kpi-lbl">Rata-rata Order</div>
 <div class="kpi-val">${frS(kpi.averageOrderValue || 0)}</div>
 <div class="kpi-sub">Per transaksi</div>
 <div class="kpi-delta delta-up"></div>
 </div>
 <div class="kpi" style="--kc:var(--bl)">
 <div class="kpi-lbl">Transaksi</div>
 <div class="kpi-val">${kpi.totalOrders || 0}</div>
 <div class="kpi-sub">${currentDashboardFilter}</div>
 <div class="kpi-delta delta-up"></div>
 </div>
 <div class="kpi" style="--kc:var(--pu)">
 <div class="kpi-lbl">Jumlah Pelanggan</div>
 <div class="kpi-val">${customerAnalytics.totalCustomers || 0}</div>
 <div class="kpi-sub">${customerAnalytics.averageCustomersPerOrder || 0} pelanggan/order</div>
 <div class="kpi-delta delta-up">${frS(customerAnalytics.averageSpendPerCustomer || 0)} / pelanggan</div>
 </div>
</div>

<div class="two-col">
 <div class="card">
 <div class="card-h">
 <div>
 <div class="card-t">Pendapatan Harian</div>
 <div class="card-sub">${currentDashboardFilter}</div>
 </div>
 <div class="badge badge-orange">${currentDashboardFilter}</div>
 </div>
 <div class="card-b">
 <div class="chart-bar dashboard-revenue-chart">
 ${chartData.length ? (() => {
   // === PROPORTIONAL CHART CALCULATION V3.0 - Adaptive Scale (2026-06-21) ===
   window.CHART_DEBUG = { timestamp: Date.now(), version: 'v3.0' };
   
   const revenues = chartData.map(c => c.revenue || 0);
   const maxRevenue = Math.max(...revenues, 1);
   const minRevenue = Math.min(...revenues.filter(r => r > 0), 0);
   
   // Tinggi maksimal yang diizinkan dalam kontainer (dalam piksel)
   // Total container: 160px, dikurangi padding-top 10px = 150px
   const MAX_CONTAINER_HEIGHT = 150;
   const MIN_BAR_HEIGHT = 25;
   
   console.log('📊 CHART V3.0 - Adaptive Scale', { 
     revenues, 
     maxRevenue, 
     minRevenue,
     maxContainerHeight: MAX_CONTAINER_HEIGHT 
   });
   
   return chartData.map((c, idx) => {
     const revenue = c.revenue || 0;
     let barHeight;
     
     if (revenue === 0) {
       // Bar kosong tetap tampil minimal
       barHeight = MIN_BAR_HEIGHT;
     } else if (maxRevenue === minRevenue) {
       // Jika semua nilai sama, gunakan 70% dari tinggi maksimal
       barHeight = Math.round(MAX_CONTAINER_HEIGHT * 0.7);
     } else {
       // Hitung persentase relatif terhadap range data
       const percentage = (revenue - minRevenue) / (maxRevenue - minRevenue);
       // Skala dari MIN ke MAX_CONTAINER_HEIGHT
       const range = MAX_CONTAINER_HEIGHT - MIN_BAR_HEIGHT;
       barHeight = Math.round(MIN_BAR_HEIGHT + (percentage * range));
     }
     
     console.log(`Bar ${idx}: ${c.dayName} = Rp ${revenue.toLocaleString()} → ${barHeight}px (${Math.round((barHeight/MAX_CONTAINER_HEIGHT)*100)}%)`);
     
     return `
   <div class="bar-col">
   <div class="bar-val">${frS(revenue).replace('Rp ', '')}</div>
   <div class="bar" style="height:${barHeight}px !important;background:linear-gradient(180deg,var(--or),var(--orD))" title="${frS(revenue)}"></div>
   <div class="bar-lbl">${(c.dayName || '').substring(0, 3)}</div>
   </div>`;
   }).join('');
 })() : '<div style="padding:40px 0;text-align:center;width:100%;color:#999">Data belum tersedia</div>'}
 </div>
 </div>
 </div>

 <div class="card">
 <div class="card-h">
 <div>
 <div class="card-t">Chart Pelanggan</div>
 <div class="card-sub">${currentDashboardFilter}</div>
 </div>
 <button class="btn" style="padding:6px 12px;font-size:12px" onclick="nav('customer-analytics',null)">Detail</button>
 </div>
 <div class="card-b">
 <div class="chart-bar dashboard-customer-chart">
 ${customerDaily.length ? customerDaily.map(c => {
   const customers = Number(c.customers) || 0;
   const barHeight = Math.max(22, Math.round((customers / maxCustomers) * 140));
   return `
   <div class="bar-col">
   <div class="bar-val">${customers}</div>
   <div class="bar" style="height:${barHeight}px !important;background:linear-gradient(180deg,var(--bl),var(--gn))" title="${customers} pelanggan"></div>
   <div class="bar-lbl">${(c.dayName || '').substring(0, 3)}</div>
   </div>`;
 }).join('') : '<div style="padding:40px 0;text-align:center;width:100%;color:#999">Data pelanggan belum tersedia</div>'}
 </div>
 <div style="margin-top:12px;font-size:12px;color:var(--txt3)">Rata-rata beli ${frS(customerAnalytics.averageSpendPerCustomer || 0)} per pelanggan.</div>
 </div>
 </div>
</div>

<div style="height:18px"></div>

<div class="two-col">
 <div class="card">
 <div class="card-h">
 <div class="card-t">Top Produk Terlaris</div>
 <span class="card-sub">${currentDashboardFilter}</span>
 </div>
 <div class="tbl-wrap">
 <table>
 <thead><tr><th>#</th><th>Produk</th><th>Qty</th><th>Revenue</th></tr></thead>
 <tbody>
 ${topProds.length ? topProds.map((p, i) => `
 <tr>
 <td><span style="width:22px;height:22px;border-radius:50%;background:${i < 3 ? ['#F59E0B', '#9CA3AF', '#CD7C3F'][i] : 'var(--sf3)'};color:${i < 3 ? '#fff' : 'var(--txt3)'};font-size:10px;font-weight:800;display:inline-flex;align-items:center;justify-content:center">${i + 1}</span></td>
 <td class="bold">${escHtml(p.product_name || p.name || 'Unknown Product')}</td>
 <td>${p.total_qty || 0}</td>
 <td class="mono">${frS(p.total_sales || 0)}</td>
 </tr>`).join('') : '<tr><td colspan="4" style="text-align:center;padding:20px;color:#999">Belum ada penjualan</td></tr>'}
 </tbody>
 </table>
 </div>
 </div>

 <div style="display:flex;flex-direction:column;gap:18px">
 <div class="card">
 <div class="card-h">
 <div class="card-t">Penjualan Berdasarkan Tipe</div>
 <span class="card-sub">${currentDashboardFilter}</span>
 </div>
 <div class="card-b" data-sales-by-type style="display:flex;flex-direction:column;gap:9px">
 ${byType.length ? byType.map(t => {
   const ty = types[t.order_type] || { lbl: t.order_type || 'Lainnya', col: '#888' };
   const pct = Math.round(((Number(t.total_sales) || 0) / totalTypeSales) * 100);
   return `
 <div>
 <div style="display:flex;justify-content:space-between;margin-bottom:3px">
 <span style="font-size:12px;font-weight:600;display:flex;align-items:center;gap:6px">
 <span style="width:8px;height:8px;border-radius:50%;background:${ty.col};display:inline-block"></span>${ty.lbl}
 </span>
 <span style="font-size:12px;font-family:var(--mo)">${frS(t.total_sales)}</span>
 </div>
 <div style="height:5px;background:var(--sf3);border-radius:3px;overflow:hidden">
 <div style="height:100%;width:${pct}%;background:${ty.col};border-radius:3px"></div>
 </div>
 </div>`;
 }).join('') : '<div style="text-align:center;padding:15px;color:#999;font-size:13px">Belum ada data</div>'}
 </div>
 </div>

 </div>
</div>`;
};
