// OUTLETS 
let businessOutlets = [];
PAGES.outlets = async () => {
  try {
    const res = await API.outlets.getAll();
    businessOutlets = res.outlets || [];
  } catch (e) {
    console.error(e);
    businessOutlets = [];
  }
  syncActiveOutletDisplay(businessOutlets);

  return `
<div class="ph">
 <div style="display:flex;align-items:center;justify-content:space-between">
 <div><div class="ph-title">Outlets</div><div class="ph-sub">Manajemen lokasi dan staf</div></div>
 <button class="btn btn-primary" onclick="openOutletModal()">${ico('plus')} Tambah Outlet</button>
 </div>
</div>
<div class="three-col">
 ${businessOutlets.length === 0 ? '<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--txt3)">Belum ada outlet</div>' : businessOutlets.map(o=>`
 <div class="card">
 <div class="card-h">
 <div>
 <div class="card-t">${o.name}</div>
 <div class="card-sub">${o.address || '—'}</div>
 </div>
 <span class="badge ${o.status==='active'?'badge-green':o.status==='maintenance'?'badge-yellow':'badge-red'}">${o.status}</span>
 </div>
 <div class="card-b" style="display:flex;flex-direction:column;gap:8px">
 <div style="font-size:12px;color:var(--txt3)">Telepon: ${o.phone || '—'}</div>
 <div style="display:flex;gap:12px;margin-top:8px;padding-top:8px;border-top:1px solid var(--brd)">
  <div style="flex:1;text-align:center">
    <div style="font-size:16px;font-weight:700;font-family:var(--mo)">${o.today_orders || 0}</div>
    <div style="font-size:11px;color:var(--txt3)">Order Hari Ini</div>
  </div>
  <div style="flex:1;text-align:center;border-left:1px solid var(--brd)">
    <div style="font-size:16px;font-weight:700;color:var(--gn);font-family:var(--mo)">${fr(o.today_revenue || 0)}</div>
    <div style="font-size:11px;color:var(--txt3)">Revenue Hari Ini</div>
  </div>
  <div style="flex:1;text-align:center;border-left:1px solid var(--brd)">
    <div style="font-size:16px;font-weight:700;font-family:var(--mo)">${o.staff_count || 0}</div>
    <div style="font-size:11px;color:var(--txt3)">Staf Aktif</div>
  </div>
 </div>
 <div style="display:flex;gap:6px;margin-top:12px">
 <button class="btn btn-sm" style="flex:1;justify-content:center" onclick="openOutletModal('${o.id}')">${ico('edit')} Edit</button>
 <select class="filter-select" style="flex:1;font-size:11.5px;padding:5px 8px" onchange="updateOutletStatus('${o.id}', this.value)">
 <option value="active" ${o.status==='active'?'selected':''}>Active</option>
 <option value="inactive" ${o.status==='inactive'?'selected':''}>Inactive</option>
 <option value="maintenance" ${o.status==='maintenance'?'selected':''}>Maintenance</option>
 </select>
 </div>
 </div>
 </div>`).join('')}
</div>`;
};

window.openOutletModal = function(id = null) {
  const o = id ? businessOutlets.find(x => x.id === id) : null;
  document.body.insertAdjacentHTML('beforeend', `
  <div class="modal-overlay" id="mod-outlet" onclick="if(event.target===this)this.remove()">
    <div class="modal" style="max-width:400px">
      <div class="modal-h">
        <div class="modal-t">${id ? 'Edit' : 'Tambah'} Outlet</div>
        <button class="btn-icon" onclick="document.getElementById('mod-outlet').remove()">${ico('close')}</button>
      </div>
      <div class="modal-b" style="display:flex;flex-direction:column;gap:12px">
        <div class="fld"><label>Nama Outlet</label><input type="text" id="o-name" value="${o?.name || ''}"></div>
        <div class="fld"><label>Alamat</label><input type="text" id="o-address" value="${o?.address || ''}"></div>
        <div class="fld"><label>Telepon</label><input type="text" id="o-phone" value="${o?.phone || ''}"></div>
      </div>
      <div class="modal-foot">
        <button class="btn" onclick="document.getElementById('mod-outlet').remove()">Batal</button>
        <button class="btn btn-primary" onclick="saveOutlet('${id || ''}')">Simpan</button>
      </div>
    </div>
  </div>`);
};

window.saveOutlet = async function(id) {
  const name = document.getElementById('o-name').value.trim();
  const address = document.getElementById('o-address').value.trim();
  const phone = document.getElementById('o-phone').value.trim();
  
  if (!name) return toast('Nama outlet wajib diisi', 'err');

  try {
    if (id) {
      await API.outlets.update(id, { name, address, phone });
      toast('Outlet berhasil diupdate', 'ok');
    } else {
      await API.outlets.create({ name, address, phone });
      toast('Outlet berhasil ditambahkan', 'ok');
    }
    document.getElementById('mod-outlet').remove();
    nav(curPage, document.querySelector('.sb-item.act'));
  } catch (e) {
    toast('Error: ' + e.message, 'err');
  }
};

window.updateOutletStatus = async function(id, status) {
  try {
    await API.outlets.update(id, { status });
    toast('Status outlet diupdate', 'ok');
    nav(curPage, document.querySelector('.sb-item.act'));
  } catch (e) {
    toast('Error: ' + e.message, 'err');
  }
};


// REPORTS 
let reportData = { sales: null, products: null, cashiers: null };
let currentReportFilter = 'Hari Ini';
let currentReportTab = 'sales';

function reportPaymentMethodLabel(value) {
  const labels = {
    tunai: 'Tunai',
    cash: 'Tunai',
    qris: 'QRIS',
    transfer: 'Transfer',
    bca: 'BCA',
    debit: 'Debit',
    gofood: 'GoFood',
    grabfood: 'GrabFood',
    shopee: 'ShopeeFood',
    shopeefood: 'ShopeeFood'
  };
  const key = String(value || '').trim().toLowerCase();
  return labels[key] || (key ? key.toUpperCase() : 'Lainnya');
}

async function loadReportData(filter) {
  currentReportFilter = filter;
  const range = getDateRange(filter);
  
  try {
    const [salesRes, productsRes, cashiersRes] = await Promise.all([
      API.reports.getSales(range),
      API.reports.getProducts(range),
      API.reports.getCashiers(range)
    ]);
    
    reportData.sales = salesRes.data || { summary: {}, dailySales: [], byOrderType: [], byPaymentMethod: [] };
    reportData.products = productsRes.data.products || [];
    reportData.cashiers = cashiersRes.data.cashiers || [];
  } catch (e) {
    console.error('Error loading reports:', e);
  }
  
  // Re-render current tab
  renderReportTab(currentReportTab);
}

window.changeReportFilter = function(filter, btn) {
  document.querySelectorAll('.rep-filters button').forEach(b => {
    b.style.background = 'transparent';
    b.style.color = 'var(--txt3)';
  });
  if (btn) {
    btn.style.background = 'var(--or)';
    btn.style.color = '#fff';
  }
  toast('Memuat data ' + filter + '...');
  loadReportData(filter);
};

function csvEscape(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function downloadCsv(filename, rows) {
  const csv = rows.map(row => row.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

window.exportReports = function() {
  const stamp = new Date().toISOString().slice(0, 10);
  const suffix = currentReportFilter.toLowerCase().replace(/\s+/g, '-');
  if (currentReportTab === 'items') {
    const rows = [['Rank', 'Nama Item', 'Kategori', 'Harga Rata-rata', 'Qty Terjual', 'Gross Revenue']];
    (reportData.products || []).forEach((it, i) => rows.push([
      i + 1,
      it.product_name || '',
      it.category_name || '',
      Math.round(Number(it.avg_price || 0)),
      Number(it.total_qty || 0),
      Number(it.total_revenue || 0)
    ]));
    downloadCsv(`laporan-item-sales-${suffix}-${stamp}.csv`, rows);
  } else if (currentReportTab === 'cashiers') {
    const rows = [['Staf', 'Total Order', 'Net Revenue', 'Avg Order Value', 'Void/Cancelled']];
    (reportData.cashiers || []).forEach(k => rows.push([
      k.name || '',
      Number(k.total_orders || 0),
      Number(k.total_sales || 0),
      Math.round(Number(k.avg_order_value || 0)),
      Number(k.void_count || 0)
    ]));
    downloadCsv(`laporan-kasir-${suffix}-${stamp}.csv`, rows);
  } else {
    const sum = reportData.sales?.summary || {};
    const orderTypes = reportData.sales?.byOrderType || [];
    const paymentMethods = reportData.sales?.byPaymentMethod || [];
    const rows = [
      ['Metric', 'Value'],
      ['Gross Sales', Number(sum.gross_sales || 0)],
      ['Discount', Number(sum.total_discount || 0)],
      ['Refund', Number(sum.total_refund || sum.refund_total || 0)],
      ['Net Sales', Number(sum.net_sales || 0)],
      ['Tax', Number(sum.total_tax || 0)],
      ['Service Charge', Number(sum.total_sc || 0)],
      ['Total Collected', Number(sum.total_collected || sum.net_sales || 0)],
      ['Total Orders', Number(sum.total_orders || 0)],
      [],
      ['Order Type', 'Transactions', 'Total Revenue'],
      ...orderTypes.map(p => [p.order_type || 'Lainnya', Number(p.order_count || 0), Number(p.total_sales || 0)]),
      [],
      ['Payment Method', 'Transactions', 'Total Collected'],
      ...paymentMethods.map(p => [reportPaymentMethodLabel(p.payment_method), Number(p.transaction_count || 0), Number(p.total_sales || 0)])
    ];
    downloadCsv(`laporan-penjualan-${suffix}-${stamp}.csv`, rows);
  }
  toast('Export CSV berhasil dibuat', 'ok');
};

PAGES.reports = async () => {
  // initial load
  await loadReportData(currentReportFilter);
  setTimeout(() => renderReportTab(currentReportTab), 0);

  const filterBtns = analyticsFilterButtons(currentReportFilter, 'changeReportFilter');

  return `
<div class="ph">
  <div style="display:flex;align-items:center;justify-content:space-between">
    <div><div class="ph-title">Laporan</div><div class="ph-sub">Analisis penjualan, produk, dan performa kasir</div></div>
    <div style="display:flex;gap:8px">
      <div class="rep-filters" style="display:flex;overflow:hidden;border-radius:8px;border:1px solid var(--brd2)">
        ${filterBtns}
      </div>
      <button class="btn" onclick="exportReports()">${ico('exp')} Export CSV</button>
    </div>
  </div>
</div>
<div class="stabs" id="report-stabs">
  <div class="stab act" onclick="switchReportTab('sales',this)">Ringkasan Penjualan</div>
  <div class="stab" onclick="switchReportTab('items',this)">Item Sales</div>
  <div class="stab" onclick="switchReportTab('cashiers',this)">Performa Kasir</div>
</div>
<div id="report-body"></div>`;
};

window.switchReportTab = function(tab,el){
  currentReportTab = tab;
  document.querySelectorAll('#report-stabs .stab').forEach(t=>t.classList.remove('act'));
  if(el)el.classList.add('act');
  renderReportTab(tab);
}

function renderReportTab(tab){
  var el=document.getElementById('report-body');
  if(!el)return;
  var tabs={sales:renderSalesTab,items:renderItemSalesTab,cashiers:renderCashierTab};
  el.innerHTML=(tabs[tab]||renderSalesTab)();
}

function renderSalesTab(){
  if (!reportData.sales) return '<div>Memuat data...</div>';
  const sum = reportData.sales.summary || {};
  const gSales = sum.gross_sales || 0;
  const nSales = sum.net_sales || 0;
  const tOrders = sum.total_orders || 0;
  const tDiscount = sum.total_discount || 0;
  const tRefund = sum.total_refund || sum.refund_total || 0;
  const tax = sum.total_tax || 0;
  const sc = sum.total_sc || 0;

  var kpiHtml='<div class="kpi-grid" style="margin-bottom:22px">'
    +'<div class="kpi" style="--kc:var(--or)"><div class="kpi-lbl">Gross Sales</div><div class="kpi-val">'+fr(gSales).replace('Rp ','')+'</div><div class="kpi-sub">'+currentReportFilter+'</div></div>'
    +'<div class="kpi" style="--kc:var(--gn)"><div class="kpi-lbl">Net Sales</div><div class="kpi-val">'+fr(nSales).replace('Rp ','')+'</div><div class="kpi-sub">Setelah diskon</div></div>'
    +'<div class="kpi" style="--kc:var(--bl)"><div class="kpi-lbl">Total Transaksi</div><div class="kpi-val">'+tOrders+'</div><div class="kpi-sub">Total order lunas</div></div>'
    +'<div class="kpi" style="--kc:var(--rd)"><div class="kpi-lbl">Total Refund</div><div class="kpi-val">'+fr(tRefund).replace('Rp ','')+'</div><div class="kpi-sub">Refund diproses</div></div>'
    +'</div>';

  var rows=[
    ['Gross Sales', fr(gSales).replace('Rp ',''),false,false],
    ['Diskon', fr(tDiscount).replace('Rp ',''),false,true],
    ['Refund', fr(tRefund).replace('Rp ',''),false,true],
    ['Net Sales', fr(nSales).replace('Rp ',''),true,false],
    ['Pajak', fr(tax).replace('Rp ',''),false,false],
    ['Service Charge', fr(sc).replace('Rp ',''),false,false],
    ['Total Collected', fr(nSales).replace('Rp ',''),true,false],
  ];
  
  var rowsHtml='';
  rows.forEach(function(r){
    var l=r[0],v=r[1],sub=r[2],neg=r[3];
    var valDisplay=neg?'(-'+v+')':v;
    var bold=sub;
    var orStyle=(l==='Total Collected')?'color:var(--or);font-weight:700':'';
    rowsHtml+='<div style="display:flex;justify-content:space-between;padding:11px 16px;border-bottom:1px solid var(--brd);'+(sub?'border-top:2px solid var(--brd2);background:var(--sf2)':'')+'">'
      +'<span style="font-size:13.5px;'+(bold?'font-weight:700;color:var(--txt)':'color:var(--txt2)')+'">'+l+'</span>'
      +'<span style="font-size:13.5px;font-family:var(--mo);'+(orStyle||neg?'color:var(--txt3)':bold?'font-weight:700':'')+'">'+valDisplay+'</span>'
      +'</div>';
  });

  const orderTypes = reportData.sales.byOrderType || [];
  var pmHtml = orderTypes.length === 0 ? '<tr><td colspan="3" style="text-align:center">Belum ada data</td></tr>' : '';
  orderTypes.forEach(function(p, i){
    const colors = ['#22C55E', '#3B82F6', '#F59E0B', '#A855F7'];
    const c = colors[i % colors.length];
    pmHtml+='<tr><td style="display:flex;align-items:center;gap:7px"><span style="width:7px;height:7px;border-radius:50%;background:'+c+';display:inline-block"></span>'+(p.order_type||'Lainnya').toUpperCase()+'</td><td>'+p.order_count+'</td><td class="mono bold">'+fr(p.total_sales)+'</td></tr>';
  });

  const paymentMethods = reportData.sales.byPaymentMethod || [];
  var paymentHtml = paymentMethods.length === 0 ? '<tr><td colspan="3" style="text-align:center">Belum ada data</td></tr>' : '';
  paymentMethods.forEach(function(p, i){
    const colors = ['#22C55E', '#3B82F6', '#F59E0B', '#A855F7', '#14B8A6'];
    const c = colors[i % colors.length];
    paymentHtml+='<tr><td style="display:flex;align-items:center;gap:7px"><span style="width:7px;height:7px;border-radius:50%;background:'+c+';display:inline-block"></span>'+reportPaymentMethodLabel(p.payment_method)+'</td><td>'+p.transaction_count+'</td><td class="mono bold">'+fr(p.total_sales)+'</td></tr>';
  });

  return kpiHtml
    +'<div class="two-col">'
    +'<div class="card"><div class="card-h"><div class="card-t">Ringkasan Penjualan</div></div><div>'+rowsHtml+'</div></div>'
    +'<div style="display:flex;flex-direction:column;gap:18px">'
    +'<div class="card"><div class="card-h"><div class="card-t">Per Tipe Pesanan</div></div><div class="tbl-wrap"><table><thead><tr><th>Tipe Order</th><th>Txn</th><th>Total Revenue</th></tr></thead><tbody>'+pmHtml+'</tbody></table></div></div>'
    +'<div class="card"><div class="card-h"><div class="card-t">Per Metode Pembayaran</div></div><div class="tbl-wrap"><table><thead><tr><th>Metode</th><th>Txn</th><th>Total Collected</th></tr></thead><tbody>'+paymentHtml+'</tbody></table></div></div>'
    +'</div></div>';
}

function renderItemSalesTab(){
  var items = reportData.products || [];
  var rows= items.length === 0 ? '<tr><td colspan="7" style="text-align:center">Belum ada data</td></tr>' : '';
  var rankColors=['#F59E0B','#9CA3AF','#CD7C3F'];
  
  const totalRev = items.reduce((s, i) => s + (i.total_revenue || 0), 0);

  items.forEach(function(it,i){
    var n=it.product_name, cat=it.category_name, p=it.avg_price, qty=it.total_qty, rev=it.total_revenue;
    var pct = totalRev > 0 ? (rev / totalRev * 100).toFixed(1) : 0;
    var rankBg=i<3?rankColors[i]:'var(--sf3)';
    var rankTxt=i<3?'#fff':'var(--txt3)';
    rows+='<tr>'
      +'<td><span style="width:22px;height:22px;border-radius:50%;background:'+rankBg+';color:'+rankTxt+';font-size:10px;font-weight:800;display:inline-flex;align-items:center;justify-content:center">'+(i+1)+'</span></td>'
      +'<td class="bold">'+n+'</td>'
      +'<td><span class="badge badge-gray">'+(cat||'Uncategorized')+'</span></td>'
      +'<td class="mono">'+fr(Math.round(p))+'</td>'
      +'<td><span class="bold">'+qty.toLocaleString('id-ID')+'</span></td>'
      +'<td class="mono bold">'+fr(rev)+'</td>'
      +'<td><div style="display:flex;align-items:center;gap:8px"><div style="flex:1;height:5px;background:var(--sf3);border-radius:3px;overflow:hidden;min-width:60px"><div style="height:100%;width:'+pct+'%;background:var(--or);border-radius:3px"></div></div><span style="font-size:11px;font-weight:700;color:var(--txt3);min-width:32px">'+pct+'%</span></div></td>'
      +'</tr>';
  });
  return '<div class="card">'
    +'<div class="card-h"><div><div class="card-t">Item Sales</div><div class="card-sub">Penjualan per item menu — Terurut dari revenue terbesar</div></div></div>'
    +'<div class="tbl-wrap"><table><thead><tr><th>#</th><th>Nama Item</th><th>Kategori</th><th>Harga Rata2</th><th>Qty Terjual</th><th>Gross Revenue</th><th>% Kontribusi</th></tr></thead><tbody>'+rows+'</tbody></table></div>'
    +'</div>';
}

function renderCashierTab() {
  const cashiers = reportData.cashiers || [];
  var kasirHtml= cashiers.length === 0 ? '<tr><td colspan="5" style="text-align:center">Belum ada data</td></tr>' : '';
  
  cashiers.forEach(function(k){
    var n=k.name, t=k.total_orders, r=k.total_sales, v=k.void_count, avg=k.avg_order_value;
    kasirHtml+='<tr><td class="bold">'+n+'</td><td>'+t+'</td><td class="mono">'+fr(r)+'</td><td class="mono">'+fr(Math.round(avg))+'</td><td>'+(v>0?'<span class="badge badge-yellow">'+v+'</span>':'—')+'</td></tr>';
  });

  return '<div class="card">'
    +'<div class="card-h"><div class="card-t">Performa Kasir / Staff</div></div>'
    +'<div class="tbl-wrap"><table><thead><tr><th>Staf</th><th>Total Order</th><th>Net Revenue</th><th>Avg Order Value</th><th>Void / Cancelled</th></tr></thead><tbody>'+kasirHtml+'</tbody></table></div>'
    +'</div>';
}

// CUSTOMER ANALYTICS
let currentCustomerAnalyticsFilter = 'Hari Ini';
let customerAnalyticsData = null;

window.changeCustomerAnalyticsFilter = async function(filter, btn) {
  currentCustomerAnalyticsFilter = filter;
  document.querySelectorAll('.customer-analytics-filters button').forEach(b => {
    b.style.background = 'transparent';
    b.style.color = 'var(--txt3)';
  });
  if (btn) {
    btn.style.background = 'var(--or)';
    btn.style.color = '#fff';
  }
  toast('Memuat analitik pelanggan ' + filter + '...');
  await loadCustomerAnalytics();
  renderCustomerAnalyticsBody();
};

async function loadCustomerAnalytics() {
  try {
    const res = await API.customerAnalytics.get(getDateRange(currentCustomerAnalyticsFilter));
    customerAnalyticsData = res.data || {};
  } catch (e) {
    console.error('Error loading customer analytics:', e);
    customerAnalyticsData = { totalCustomers: 0, totalOrders: 0, totalSales: 0, daily: [], byOrderType: [] };
  }
}

PAGES['customer-analytics'] = async () => {
  await loadCustomerAnalytics();
  setTimeout(() => renderCustomerAnalyticsBody(), 0);
  const filterBtns = analyticsFilterButtons(currentCustomerAnalyticsFilter, 'changeCustomerAnalyticsFilter');
  return `
<div class="ph">
  <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
    <div><div class="ph-title">Analitik Pelanggan</div><div class="ph-sub">Semua pelanggan dari transaksi POS, termasuk non-member</div></div>
    <div class="customer-analytics-filters" style="display:flex;overflow:hidden;border-radius:8px;border:1px solid var(--brd2)">${filterBtns}</div>
  </div>
</div>
<div id="customer-analytics-body"></div>`;
};

function renderCustomerAnalyticsBody() {
  const el = document.getElementById('customer-analytics-body');
  if (!el) return;
  const data = customerAnalyticsData || {};
  const daily = data.daily || [];
  const byOrderType = data.byOrderType || [];
  const maxCustomers = Math.max(...daily.map(d => Number(d.customers) || 0), 1);
  const memberOrders = Number(data.memberOrders || 0);
  const nonMemberOrders = Number(data.nonMemberOrders || 0);
  const totalOrders = Number(data.totalOrders || 0) || 1;
  const memberPct = Math.round((memberOrders / totalOrders) * 100);
  const nonMemberPct = Math.max(0, 100 - memberPct);
  const typeRows = byOrderType.length ? byOrderType.map(row => `
    <tr>
      <td class="bold">${row.order_type || 'lainnya'}</td>
      <td>${row.customers || 0}</td>
      <td>${row.order_count || 0}</td>
      <td class="mono">${fr(Number(row.revenue || 0))}</td>
    </tr>`).join('') : '<tr><td colspan="4" style="text-align:center;padding:18px;color:var(--txt3)">Belum ada data</td></tr>';

  el.innerHTML = `
<div class="kpi-grid">
  <div class="kpi" style="--kc:var(--bl)"><div class="kpi-lbl">Jumlah Pelanggan</div><div class="kpi-val">${data.totalCustomers || 0}</div><div class="kpi-sub">${currentCustomerAnalyticsFilter}</div></div>
  <div class="kpi" style="--kc:var(--or)"><div class="kpi-lbl">Rata-rata Beli</div><div class="kpi-val">${fr(data.averageSpendPerCustomer || 0)}</div><div class="kpi-sub">Per pelanggan</div></div>
  <div class="kpi" style="--kc:var(--gn)"><div class="kpi-lbl">Pelanggan / Order</div><div class="kpi-val">${data.averageCustomersPerOrder || 0}</div><div class="kpi-sub">${data.totalOrders || 0} transaksi</div></div>
  <div class="kpi" style="--kc:var(--pu)"><div class="kpi-lbl">Member Linked</div><div class="kpi-val">${memberPct}%</div><div class="kpi-sub">${memberOrders} order member</div></div>
</div>

<div class="two-col">
  <div class="card">
    <div class="card-h"><div><div class="card-t">Tren Pelanggan</div><div class="card-sub">${currentCustomerAnalyticsFilter}</div></div></div>
    <div class="card-b">
      <div class="chart-bar">
        ${daily.length ? daily.map(d => {
          const customers = Number(d.customers) || 0;
          const barHeight = Math.max(22, Math.round((customers / maxCustomers) * 140));
          return `<div class="bar-col"><div class="bar-val">${customers}</div><div class="bar" style="height:${barHeight}px !important;background:linear-gradient(180deg,var(--bl),var(--gn))" title="${customers} pelanggan"></div><div class="bar-lbl">${(d.dayName || '').substring(0, 3)}</div></div>`;
        }).join('') : '<div style="padding:40px 0;text-align:center;width:100%;color:#999">Data pelanggan belum tersedia</div>'}
      </div>
    </div>
  </div>
  <div class="card">
    <div class="card-h"><div><div class="card-t">Member vs Non-member</div><div class="card-sub">Berdasarkan order yang punya nomor pelanggan</div></div></div>
    <div class="card-b" style="display:flex;flex-direction:column;gap:12px">
      <div>
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px"><span>Member</span><b>${memberOrders}</b></div>
        <div style="height:7px;background:var(--sf3);border-radius:4px;overflow:hidden"><div style="height:100%;width:${memberPct}%;background:var(--gn)"></div></div>
      </div>
      <div>
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px"><span>Non-member / walk-in</span><b>${nonMemberOrders}</b></div>
        <div style="height:7px;background:var(--sf3);border-radius:4px;overflow:hidden"><div style="height:100%;width:${nonMemberPct}%;background:var(--bl)"></div></div>
      </div>
      <div style="font-size:12px;color:var(--txt3)">Jumlah pelanggan tetap memakai input POS, jadi order non-member ikut masuk.</div>
    </div>
  </div>
</div>

<div style="height:18px"></div>
<div class="card">
  <div class="card-h"><div><div class="card-t">Pelanggan Berdasarkan Tipe Order</div><div class="card-sub">Dine-in, takeaway, dan channel lain</div></div></div>
  <div class="tbl-wrap"><table><thead><tr><th>Tipe Order</th><th>Pelanggan</th><th>Transaksi</th><th>Revenue</th></tr></thead><tbody>${typeRows}</tbody></table></div>
</div>`;
}
