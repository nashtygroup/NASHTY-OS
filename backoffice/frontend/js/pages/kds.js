
// KDS PRODUCTION TIME 
let currentKdsAnalyticsFilter = 'Hari Ini';

window.changeKdsAnalyticsFilter = function(filter) {
  currentKdsAnalyticsFilter = filter;
  toast('Memuat KDS analytics ' + filter + '...');
  nav('kds-analytics', document.querySelector('.sb-item[onclick*="kds-analytics"]'));
};

PAGES['kds-time'] = async () => {
  let categories = [];
  try {
    const res = await API.kds.getProductionTimeCategories();
    categories = res.data || [];
  } catch(e) { console.error(e); }

  categories = categories.map(c => ({
    ...c,
    avgTime: Number(c.target_minutes || c.avgTime || 10),
    productCount: Number(c.product_count || 0),
    avgPrepToday: Number(c.avg_prep_minutes || 0),
    totalItemsToday: Number(c.total_items_today || 0),
    onTimeItemsToday: Number(c.on_time_items_today || 0),
    onTimeRate: Number(c.on_time_rate || 0),
    overdueItemsToday: Number(c.overdue_items_today || 0),
    overdueRate: Number(c.overdue_rate || 0)
  }));

  const statsHtml = categories.length === 0 ? '' : `
<div class="card" style="margin-top:18px">
  <div class="card-h"><div><div class="card-t">Stats Production Time Hari Ini</div><div class="card-sub">Data real dari order KDS hari ini per kategori</div></div></div>
  <div class="tbl-wrap">
    <table>
      <thead><tr><th>Kategori</th><th>Produk</th><th>Avg Prep</th><th>Item</th><th>On Time</th><th>Overdue</th></tr></thead>
      <tbody>
        ${categories.map(c => `
        <tr>
          <td class="bold">${escHtml(c.name)}</td>
          <td>${c.productCount.toLocaleString('id-ID')}</td>
          <td class="mono">${c.avgPrepToday ? c.avgPrepToday.toFixed(1) + ' mnt' : '—'}</td>
          <td>${c.totalItemsToday.toLocaleString('id-ID')}</td>
          <td><span class="badge badge-green">${c.onTimeItemsToday} (${c.onTimeRate}%)</span></td>
          <td><span class="badge ${c.overdueItemsToday ? 'badge-red' : 'badge-gray'}">${c.overdueItemsToday} (${c.overdueRate}%)</span></td>
        </tr>`).join('')}
      </tbody>
    </table>
  </div>
</div>`;

  window.openProductionTimeModal = function(catId, encodedCatName, currentAvg) {
    const catName = decodeURIComponent(encodedCatName);
    const old = document.getElementById('mod-production-time');
    if (old) old.remove();
    document.body.insertAdjacentHTML('beforeend', `
  <div class="modal-overlay" id="mod-production-time" onclick="if(event.target===this)this.remove()">
    <div class="modal" onclick="event.stopPropagation()">
      <div class="modal-h">
        <div>
          <div class="modal-t">Ubah Target Production Time</div>
          <div class="card-sub">${catName}</div>
        </div>
        <button type="button" class="modal-x" aria-label="Tutup" onclick="document.getElementById('mod-production-time').remove()">x</button>
      </div>
      <form class="modal-b" onsubmit="saveProductionTime(event, '${catId}')">
        <div class="fld">
          <label>Target waktu rata-rata</label>
          <div class="production-time-field">
            <input id="inp-production-time" type="number" min="1" max="240" step="1" value="${currentAvg}" required>
            <span>menit</span>
          </div>
          <div class="fld-hint">Diterapkan ke semua produk aktif di kategori ini.</div>
        </div>
        <div class="production-preview">
          <div><span>On Time</span><strong id="pt-on-time">0 - ${Math.round(currentAvg * 0.8)} mnt</strong></div>
          <div><span>Warning</span><strong id="pt-warning">${Math.round(currentAvg * 0.8)} - ${currentAvg} mnt</strong></div>
          <div><span>Overdue</span><strong id="pt-overdue">&gt; ${currentAvg} mnt</strong></div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn" onclick="document.getElementById('mod-production-time').remove()">Batal</button>
          <button type="submit" class="btn btn-primary" id="btn-save-production-time">Simpan Target</button>
        </div>
      </form>
    </div>
  </div>`);
    const input = document.getElementById('inp-production-time');
    input.addEventListener('input', () => {
      const minutes = Math.max(1, Math.min(240, parseInt(input.value || currentAvg, 10) || currentAvg));
      const warnFrom = Math.round(minutes * 0.8);
      document.getElementById('pt-on-time').textContent = `0 - ${warnFrom} mnt`;
      document.getElementById('pt-warning').textContent = `${warnFrom} - ${minutes} mnt`;
      document.getElementById('pt-overdue').textContent = `> ${minutes} mnt`;
    });
    input.focus();
    input.select();
  };

  window.saveProductionTime = async function(event, catId) {
    event.preventDefault();
    const input = document.getElementById('inp-production-time');
    const btn = document.getElementById('btn-save-production-time');
    const timeMinutes = parseInt(input.value, 10);
    if (timeMinutes < 1 || timeMinutes > 240) {
      toast('Target waktu harus 1-240 menit', 'err');
      return;
    }
    try {
      btn.disabled = true;
      btn.textContent = 'Menyimpan...';
      const res = await API.kds.updateCategoryProductionTime(catId, timeMinutes);
      document.getElementById('mod-production-time')?.remove();
      toast(`Target waktu diperbarui (${res.updatedProducts || 0} produk)`, 'ok');
      nav('kds-time', document.querySelector('.sb-item[onclick*="kds-time"]'));
    } catch(e) {
      toast('Gagal: ' + e.message, 'err');
      btn.disabled = false;
      btn.textContent = 'Simpan Target';
    }
  };

  return `
<div class="ph"><div class="ph-title">Production Time Rules</div><div class="ph-sub">Target waktu persiapan per kategori menu</div></div>
<div class="card">
  <div class="card-h">
    <div><div class="card-t">Target Waktu per Kategori</div><div class="card-sub">Digunakan untuk kalkulasi status On Time / Warning / Overdue</div></div>
  </div>
  <div class="tbl-wrap">
    <table>
      <thead><tr><th>Kategori</th><th>Target Waktu Rata-rata</th><th>On Time (0–80%)</th><th>Warning (80–100%)</th><th>Overdue (>100%)</th><th>Aksi</th></tr></thead>
      <tbody>
      ${categories.length === 0 ? '<tr><td colspan="6" style="text-align:center">Belum ada kategori</td></tr>' : categories.map(c => `
      <tr>
        <td class="bold">${escHtml(c.name)}</td>
        <td><span class="badge badge-blue">${c.avgTime} menit</span></td>
        <td><span class="badge badge-green">0 – ${Math.round(c.avgTime * 0.8)} mnt</span></td>
        <td><span class="badge badge-yellow">${Math.round(c.avgTime * 0.8)} – ${c.avgTime} mnt</span></td>
        <td><span class="badge badge-red">> ${c.avgTime} mnt</span></td>
        <td>
          <button class="btn btn-sm" onclick="openProductionTimeModal('${c.id}','${encArg(c.name)}',${c.avgTime})">${ico('edit')} Ubah Target</button>
        </td>
      </tr>`).join('')}
      </tbody>
    </table>
  </div>
</div>${statsHtml}`;
};

// KDS ALERTS 
PAGES['kds-alerts'] = async () => {
  let settings = {};
  try {
    const res = await API.settings.get();
    settings = res.settings || {};
  } catch(e) { console.error(e); }

  const alertSound = settings.kds_alert_sound !== false;
  const alertFlash = settings.kds_alert_flash !== false;
  const alertEscalation = settings.kds_alert_escalation !== false;
  const alertInterval = settings.kds_alert_interval || 1;
  const kdsEnabled = settings.kdsEnabled !== false;

  window.saveKdsAlerts = async function() {
    const btn = document.getElementById('btn-save-alerts');
    btn.disabled = true; btn.textContent = 'Menyimpan...';
    try {
      await API.settings.update({
        kdsEnabled: document.getElementById('cb-kds-enabled').checked,
        kds_alert_sound: document.getElementById('cb-sound').checked,
        kds_alert_flash: document.getElementById('cb-flash').checked,
        kds_alert_escalation: document.getElementById('cb-escalation').checked,
        kds_alert_interval: parseInt(document.getElementById('inp-interval').value || 1)
      });
      toast('Alert settings disimpan!', 'ok');
    } catch(e) {
      toast('Gagal: ' + e.message, 'err');
    }
    btn.disabled = false; btn.textContent = 'Simpan';
  };

  return `
<div class="ph"><div class="ph-title">KDS Settings</div><div class="ph-sub">Konfigurasi notifikasi dan peringatan keterlambatan di KDS</div></div>
<div class="two-equal">
  <div class="card">
    <div class="card-h"><div class="card-t">Pengaturan Visual & Suara</div></div>
    <div class="card-b" style="display:flex;flex-direction:column;gap:10px">
      <div class="toggle-row">
        <div class="toggle-info"><div class="tl">KDS Aktif</div><div class="ts">Order POS masuk ke antrean dapur. Order POS langsung selesai saat KDS dimatikan.</div></div>
        <label class="toggle"><input type="checkbox" id="cb-kds-enabled" ${kdsEnabled?'checked':''}><div class="toggle-track"></div><div class="toggle-thumb"></div></label>
      </div>
      <div class="toggle-row">
        <div class="toggle-info"><div class="tl">Suara Order Baru</div><div class="ts">Bunyi notifikasi saat pesanan masuk ke KDS</div></div>
        <label class="toggle"><input type="checkbox" id="cb-sound" ${alertSound?'checked':''}><div class="toggle-track"></div><div class="toggle-thumb"></div></label>
      </div>
      <div class="toggle-row">
        <div class="toggle-info"><div class="tl">Flash Alert</div><div class="ts">Kartu berkedip perlahan saat status Overdue</div></div>
        <label class="toggle"><input type="checkbox" id="cb-flash" ${alertFlash?'checked':''}><div class="toggle-track"></div><div class="toggle-thumb"></div></label>
      </div>
      <div class="toggle-row">
        <div class="toggle-info"><div class="tl">Notifikasi Eskalasi</div><div class="ts">Notifikasi suara berulang jika pesanan sangat terlambat</div></div>
        <label class="toggle"><input type="checkbox" id="cb-escalation" ${alertEscalation?'checked':''}><div class="toggle-track"></div><div class="toggle-thumb"></div></label>
      </div>
    </div>
  </div>
  <div class="card">
    <div class="card-h"><div class="card-t">Interval Eskalasi</div></div>
    <div class="card-b" style="display:flex;flex-direction:column;gap:14px">
      <div class="fld"><label>Ulangi alert suara setiap (menit)</label><input type="number" id="inp-interval" value="${alertInterval}" min="1" max="10"><div class="fld-hint">Setelah order melewati batas waktu target</div></div>
      <button class="btn btn-primary" id="btn-save-alerts" onclick="saveKdsAlerts()">Simpan</button>
    </div>
  </div>
</div>`;
};

// KDS ANALYTICS 
PAGES['kds-analytics'] = async () => {
  let a = { avgPrepTimeSeconds: 0, completedOrders: 0, totalOrders: 0, overSlaItemsCount: 0, totalItemsCount: 0, fastestProducts: [], slowestProducts: [] };
  try {
    const res = await API.kds.getAnalytics(getDateRange(currentKdsAnalyticsFilter));
    if (res.data) a = res.data;
  } catch(e) { console.error(e); }

  const formatTime = (secs) => {
    if (!secs) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const completionRate = a.totalOrders > 0 ? Math.round((a.completedOrders / a.totalOrders) * 100) : 0;
  const slaRate = a.totalItemsCount > 0 ? Math.round((a.overSlaItemsCount / a.totalItemsCount) * 100) : 0;
  const filterBtns = analyticsFilterButtons(currentKdsAnalyticsFilter, 'changeKdsAnalyticsFilter');

  return `
<div class="ph"><div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap"><div><div class="ph-title">KDS Analytics</div><div class="ph-sub">Performa dapur ${currentKdsAnalyticsFilter}</div></div><div class="kds-analytics-filters" style="display:flex;overflow:hidden;border-radius:8px;border:1px solid var(--brd2)">${filterBtns}</div></div></div>
<div class="kpi-grid">
  <div class="kpi" style="--kc:var(--gn)">
    <div class="kpi-lbl">Rata-rata Prep Time</div>
    <div class="kpi-val">${formatTime(a.avgPrepTimeSeconds)}</div>
    <div class="kpi-sub">menit:detik</div>
  </div>
  <div class="kpi" style="--kc:var(--bl)">
    <div class="kpi-lbl">Order Selesai</div>
    <div class="kpi-val">${a.completedOrders}</div>
    <div class="kpi-sub">dari ${a.totalOrders} total</div>
    <div class="kpi-delta ${completionRate >= 80 ? 'delta-up' : 'delta-dn'}">${completionRate}% completion</div>
  </div>
  <div class="kpi" style="--kc:var(--rd)">
    <div class="kpi-lbl">Over SLA</div>
    <div class="kpi-val">${a.overSlaItemsCount}</div>
    <div class="kpi-sub">item terlambat</div>
    <div class="kpi-delta ${slaRate <= 20 ? 'delta-up' : 'delta-dn'}">${slaRate}% dari total item</div>
  </div>
</div>
<div class="two-equal">
  <div class="card">
    <div class="card-h"><div class="card-t">Produk Tercepat</div><div class="card-sub">Berdasarkan waktu rata-rata ${currentKdsAnalyticsFilter}</div></div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>#</th><th>Produk</th><th>Avg Prep</th><th>Target</th><th>Orders</th></tr></thead>
      <tbody>
      ${a.fastestProducts.length === 0 ? '<tr><td colspan="5" style="text-align:center">Belum ada data</td></tr>' : a.fastestProducts.map((p, i) => `
      <tr>
        <td><span class="badge badge-green">${i+1}</span></td>
        <td class="bold">${escHtml(p.name)}</td>
        <td class="mono">${formatTime(p.avg_prep_minutes * 60)}</td>
        <td class="mono">${p.production_time || 0} mnt</td>
        <td>${p.orders_count}</td>
      </tr>`).join('')}
      </tbody>
    </table></div>
  </div>
  <div class="card">
    <div class="card-h"><div class="card-t">Produk Terlambat / Terlama</div><div class="card-sub">Memerlukan evaluasi kecepatan</div></div>
    <div class="tbl-wrap"><table>
      <thead><tr><th>#</th><th>Produk</th><th>Avg Prep</th><th>Target</th><th>Orders</th></tr></thead>
      <tbody>
      ${a.slowestProducts.length === 0 ? '<tr><td colspan="5" style="text-align:center">Belum ada data</td></tr>' : a.slowestProducts.map((p, i) => `
      <tr>
        <td><span class="badge badge-red">${i+1}</span></td>
        <td class="bold">${escHtml(p.name)}</td>
        <td class="mono">${formatTime(p.avg_prep_minutes * 60)}</td>
        <td class="mono">${p.production_time || 0} mnt</td>
        <td>${p.orders_count}</td>
      </tr>`).join('')}
      </tbody>
    </table></div>
  </div>
</div>`;
};
