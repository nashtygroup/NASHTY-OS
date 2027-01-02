// TRANSACTION HISTORY
let currentTransactionHistoryFilter = 'Hari Ini';
let currentTransactionHistoryStatus = 'all';
let transactionHistoryRows = [];

function txText(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function txMoney(value) {
  return fr(Math.round(Number(value) || 0));
}

function txDate(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function txOrderNumber(order) {
  return order.order_number || order.orderNumber || order.id || '-';
}

function txStatusBadge(status) {
  const value = status || 'unknown';
  const cls = value === 'paid' || value === 'completed' || value === 'confirmed' ? 'badge-green'
    : value === 'voided' || value === 'cancelled' ? 'badge-red'
      : value === 'refunded' ? 'badge-yellow' : 'badge-gray';
  return `<span class="badge ${cls}">${txText(value)}</span>`;
}

function txOrderType(order) {
  return (order.order_type || order.orderType || 'lainnya').replace(/-/g, ' ');
}

function txPayment(order) {
  return order.payment_method || order.paymentMethod || order.payments?.[0]?.method || 'Belum dibayar';
}

function txItems(order) {
  return order.items || order.order_items || [];
}

function txItemName(item) {
  return item.name || item.product_name || item.productName || 'Item';
}

function txItemSubtotal(item) {
  return Number(item.subtotal ?? item.total ?? 0) || (Number(item.quantity || 0) * Number(item.unit_price ?? item.price ?? 0));
}

function txBuildFilters() {
  const range = getDateRange(currentTransactionHistoryFilter);
  const filters = { ...range, limit: 100 };
  if (currentTransactionHistoryStatus !== 'all') filters.status = currentTransactionHistoryStatus;
  return filters;
}

async function loadTransactionHistory() {
  if (!API.session.tenantId) API.session.tenantId = 'demo-tenant';
  try {
    const res = await API.orders.getAll(txBuildFilters());
    transactionHistoryRows = res.orders || res.data || [];
  } catch (e) {
    console.error('Error loading transaction history:', e);
    transactionHistoryRows = [];
    toast('Gagal memuat riwayat transaksi: ' + e.message, 'err');
  }
}

window.changeTransactionHistoryFilter = async function(filter, btn) {
  currentTransactionHistoryFilter = filter;
  document.querySelectorAll('.transaction-history-filters button').forEach(b => {
    b.style.background = 'transparent';
    b.style.color = 'var(--txt3)';
  });
  if (btn) {
    btn.style.background = 'var(--or)';
    btn.style.color = '#fff';
  }
  await loadTransactionHistory();
  renderTransactionHistoryBody();
};

window.changeTransactionHistoryStatus = async function(value) {
  currentTransactionHistoryStatus = value;
  await loadTransactionHistory();
  renderTransactionHistoryBody();
};

window.filterTransactionHistorySearch = function() {
  renderTransactionHistoryBody();
};

PAGES['transaction-history'] = async () => {
  await loadTransactionHistory();
  setTimeout(() => renderTransactionHistoryBody(), 0);
  const filterBtns = analyticsFilterButtons(currentTransactionHistoryFilter, 'changeTransactionHistoryFilter');

  return `
<div class="ph">
  <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
    <div><div class="ph-title">Riwayat Transaksi</div><div class="ph-sub">Lihat seluruh transaksi POS dan buka detail item, pembayaran, serta ringkasan tagihan.</div></div>
    <div class="transaction-history-filters" style="display:flex;overflow:hidden;border-radius:8px;border:1px solid var(--brd2)">${filterBtns}</div>
  </div>
</div>
<div class="sf-bar" style="align-items:stretch;flex-wrap:wrap">
  <div class="search-wrap" style="min-width:240px"><input class="search-inp" id="transaction-history-search" type="search" placeholder="Cari nomor, kasir, pelanggan, atau metode bayar" oninput="filterTransactionHistorySearch()"></div>
  <select class="filter-select" style="min-width:160px" onchange="changeTransactionHistoryStatus(this.value)">
    <option value="all" ${currentTransactionHistoryStatus === 'all' ? 'selected' : ''}>Semua Status</option>
    <option value="paid" ${currentTransactionHistoryStatus === 'paid' ? 'selected' : ''}>Paid</option>
    <option value="completed" ${currentTransactionHistoryStatus === 'completed' ? 'selected' : ''}>Completed</option>
    <option value="confirmed" ${currentTransactionHistoryStatus === 'confirmed' ? 'selected' : ''}>Confirmed</option>
    <option value="voided" ${currentTransactionHistoryStatus === 'voided' ? 'selected' : ''}>Voided</option>
    <option value="cancelled" ${currentTransactionHistoryStatus === 'cancelled' ? 'selected' : ''}>Cancelled</option>
  </select>
  <button class="btn" onclick="PAGES['transaction-history']().then(h=>document.getElementById('page-area').innerHTML=h)">${ico('exp')} Refresh</button>
</div>
<div id="transaction-history-body"></div>`;
};

function renderTransactionHistoryBody() {
  const el = document.getElementById('transaction-history-body');
  if (!el) return;
  const q = (document.getElementById('transaction-history-search')?.value || '').trim().toLowerCase();
  const rows = transactionHistoryRows.filter(order => {
    if (!q) return true;
    return [
      txOrderNumber(order),
      order.cashier_name,
      order.customer_name,
      order.customer_phone,
      txPayment(order),
      txOrderType(order)
    ].some(value => String(value || '').toLowerCase().includes(q));
  });
  const totalSales = rows.reduce((sum, order) => sum + (Number(order.total) || 0), 0);
  const totalItems = rows.reduce((sum, order) => sum + txItems(order).reduce((itemSum, item) => itemSum + (Number(item.quantity) || 0), 0), 0);
  const avgOrder = rows.length ? Math.round(totalSales / rows.length) : 0;
  const tableRows = rows.length ? rows.map(order => `
    <tr onclick="openTransactionDetail('${txText(order.id)}')" style="cursor:pointer">
      <td class="bold">${txText(txOrderNumber(order))}</td>
      <td>${txDate(order.created_at)}</td>
      <td>${txText(txOrderType(order))}</td>
      <td>${txText(order.cashier_name || 'System')}</td>
      <td>${txText(txPayment(order))}</td>
      <td>${txStatusBadge(order.order_status || order.status)}</td>
      <td class="mono bold">${txMoney(order.total)}</td>
    </tr>`).join('') : '<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--txt3)">Belum ada transaksi untuk filter ini</td></tr>';

  el.innerHTML = `
<div class="kpi-grid">
  <div class="kpi" style="--kc:var(--or)"><div class="kpi-lbl">Total Penjualan</div><div class="kpi-val">${txMoney(totalSales)}</div><div class="kpi-sub">${currentTransactionHistoryFilter}</div></div>
  <div class="kpi" style="--kc:var(--bl)"><div class="kpi-lbl">Transaksi</div><div class="kpi-val">${rows.length}</div><div class="kpi-sub">Hasil filter aktif</div></div>
  <div class="kpi" style="--kc:var(--gn)"><div class="kpi-lbl">Rata-rata Order</div><div class="kpi-val">${txMoney(avgOrder)}</div><div class="kpi-sub">Per transaksi</div></div>
  <div class="kpi" style="--kc:var(--pu)"><div class="kpi-lbl">Item Terjual</div><div class="kpi-val">${totalItems}</div><div class="kpi-sub">Dari detail item</div></div>
</div>
<div class="card">
  <div class="card-h"><div><div class="card-t">Daftar Transaksi</div><div class="card-sub">Klik salah satu transaksi untuk melihat detailnya.</div></div><span class="badge badge-blue">${rows.length} transaksi</span></div>
  <div class="tbl-wrap"><table><thead><tr><th>No. Transaksi</th><th>Waktu</th><th>Tipe</th><th>Kasir</th><th>Pembayaran</th><th>Status</th><th>Total</th></tr></thead><tbody>${tableRows}</tbody></table></div>
</div>`;
}

window.openTransactionDetail = async function(id) {
  if (!id) return;
  try {
    const cached = transactionHistoryRows.find(order => order.id === id) || {};
    const res = await API.orders.getById(id);
    const order = { ...cached, ...(res.order || res.data || {}) };
    document.body.insertAdjacentHTML('beforeend', renderTransactionDetail(order));
  } catch (e) {
    toast('Gagal membuka detail transaksi: ' + e.message, 'err');
  }
};

function renderTransactionDetail(order) {
  const items = txItems(order);
  const payments = order.payments || [];
  const itemRows = items.length ? items.map(item => {
    const modifiers = Array.isArray(item.modifiers) && item.modifiers.length
      ? item.modifiers.map(m => m.optionName || m.modifier_option_name || m.name).filter(Boolean).join(', ')
      : (item.modifier_names || '');
    return `<tr>
      <td><div class="bold">${txText(txItemName(item))}</div>${modifiers ? `<div style="font-size:11px;color:var(--txt3);margin-top:3px">${txText(modifiers)}</div>` : ''}</td>
      <td>${Number(item.quantity) || 0}</td>
      <td class="mono">${txMoney(item.unit_price ?? item.price)}</td>
      <td class="mono bold">${txMoney(txItemSubtotal(item))}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="4" style="text-align:center;padding:18px;color:var(--txt3)">Detail item belum tersedia</td></tr>';
  const paymentRows = payments.length ? payments.map(payment => `
    <div style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid var(--brd)">
      <span>${txText(payment.method || payment.payment_method || txPayment(order))}</span>
      <span class="mono bold">${txMoney(payment.amount || order.total)}</span>
    </div>`).join('') : `
    <div style="display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid var(--brd)">
      <span>${txText(txPayment(order))}</span>
      <span class="mono bold">${txMoney(order.total)}</span>
    </div>`;

  return `
<div class="modal-overlay" id="transaction-detail-modal" onclick="if(event.target===this)this.remove()">
  <div class="modal" style="width:760px;max-width:calc(100vw - 28px)">
    <div class="modal-h">
      <div><div class="modal-t">Detail Transaksi ${txText(txOrderNumber(order))}</div><div class="card-sub">${txDate(order.created_at)}</div></div>
      <button class="btn-icon" onclick="document.getElementById('transaction-detail-modal').remove()">${ico('close')}</button>
    </div>
    <div class="modal-b">
      <div class="two-equal">
        <div class="card" style="box-shadow:none">
          <div class="card-h"><div class="card-t">Informasi</div>${txStatusBadge(order.order_status || order.status)}</div>
          <div class="card-b" style="display:flex;flex-direction:column;gap:9px">
            <div style="display:flex;justify-content:space-between"><span style="color:var(--txt3)">Kasir</span><b>${txText(order.cashier_name || 'System')}</b></div>
            <div style="display:flex;justify-content:space-between"><span style="color:var(--txt3)">Tipe Order</span><b>${txText(txOrderType(order))}</b></div>
            <div style="display:flex;justify-content:space-between"><span style="color:var(--txt3)">Meja</span><b>${txText(order.table_number || '-')}</b></div>
            <div style="display:flex;justify-content:space-between"><span style="color:var(--txt3)">Pelanggan</span><b>${txText(order.customer_name || order.customer_phone || '-')}</b></div>
            <div style="display:flex;justify-content:space-between"><span style="color:var(--txt3)">Jumlah Tamu</span><b>${Number(order.guest_count || order.guestCount || 0)}</b></div>
          </div>
        </div>
        <div class="card" style="box-shadow:none">
          <div class="card-h"><div class="card-t">Pembayaran</div></div>
          <div class="card-b">
            ${paymentRows}
            <div style="display:flex;justify-content:space-between;padding-top:12px"><span class="bold">Total</span><span class="mono bold" style="color:var(--or)">${txMoney(order.total)}</span></div>
          </div>
        </div>
      </div>
      <div class="card" style="box-shadow:none">
        <div class="card-h"><div class="card-t">Item Transaksi</div></div>
        <div class="tbl-wrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Harga</th><th>Subtotal</th></tr></thead><tbody>${itemRows}</tbody></table></div>
      </div>
      <div class="card" style="box-shadow:none">
        <div class="card-h"><div class="card-t">Ringkasan Tagihan</div></div>
        <div class="card-b" style="display:flex;flex-direction:column;gap:8px">
          <div style="display:flex;justify-content:space-between"><span>Subtotal</span><span class="mono">${txMoney(order.subtotal)}</span></div>
          <div style="display:flex;justify-content:space-between"><span>Diskon</span><span class="mono">-${txMoney(order.discount)}</span></div>
          <div style="display:flex;justify-content:space-between"><span>Pajak</span><span class="mono">${txMoney(order.tax)}</span></div>
          <div style="display:flex;justify-content:space-between"><span>Service Charge</span><span class="mono">${txMoney(order.service_charge || order.serviceCharge)}</span></div>
          <div style="display:flex;justify-content:space-between;border-top:1px solid var(--brd);padding-top:10px"><b>Total</b><b class="mono">${txMoney(order.total)}</b></div>
        </div>
      </div>
    </div>
  </div>
</div>`;
}
