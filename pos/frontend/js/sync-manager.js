/**
 * Nashty POS - Offline Sync Manager
 * Menyimpan penjualan di IndexedDB saat server tidak terjangkau, lalu mengirimnya kembali.
 *
 * Penjualan hanya dihapus dari antrean setelah server mengonfirmasinya. Penjualan yang ditolak
 * server tetap disimpan dan ditampilkan supaya bisa dicek. Setiap penjualan membawa satu kunci
 * yang sama di setiap pengiriman, jadi server tidak mencatatnya dua kali.
 */

const SyncManager = (function () {
  const DB_NAME = 'nashty-pos-db';
  const STORE_NAME = 'offline_orders';
  const DB_VERSION = 1;
  const RETRY_MS = 30000;
  const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;
  let db = null;
  let syncing = null;

  function request(mode, run) {
    return new Promise((resolve, reject) => {
      if (!db) return reject(new Error('Penyimpanan offline belum siap'));
      const transaction = db.transaction([STORE_NAME], mode);
      const result = run(transaction.objectStore(STORE_NAME));
      transaction.oncomplete = () => resolve(result.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error || new Error('Penyimpanan offline gagal'));
    });
  }

  function init() {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(DB_NAME, DB_VERSION);
      open.onupgradeneeded = (event) => {
        const database = event.target.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME, { keyPath: 'id' });
      };
      open.onsuccess = (event) => {
        db = event.target.result;
        resolve(db);
        updateUI();
        syncOrders();
        setInterval(syncOrders, RETRY_MS);
      };
      open.onerror = (event) => {
        console.error('[SyncManager] Gagal membuka IndexedDB', event.target.error);
        reject(event.target.error);
      };
    });
  }

  // `key` is the sale's request key; the same key is reused on every send.
  async function saveOrder(orderPayload, key = crypto.randomUUID()) {
    const entry = { id: 'off-' + key, payload: orderPayload, timestamp: new Date().toISOString(), status: 'pending' };
    await request('readwrite', (store) => store.put(entry));
    updateUI();
    return entry.id;
  }

  async function getOrders() {
    if (!db) return [];
    const orders = (await request('readonly', (store) => store.getAll())) || [];
    return orders.sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
  }

  const removeOrder = (id) => request('readwrite', (store) => store.delete(id));
  const requestKey = (entry) => entry.id.match(UUID)?.[0];

  // True when the server may not have received or judged the sale: keep it and try again.
  function isTemporary(error) {
    if (!navigator.onLine || !error?.status) return true;
    if (error.code === '42501') return false;
    if ([401, 403, 408, 429].includes(error.status) || error.status >= 500) return true;
    return /^(08|40|53|55|57)/.test(error.code || '');
  }

  const REASONS = {
    'payment total must equal order total': 'harga berubah setelah pesanan dibuat',
    'active product was not found': 'produk habis atau tidak aktif',
    'modifier is not available for product': 'opsi produk tidak tersedia lagi',
    'open staff shift is required': 'shift sudah ditutup',
    'payment method is invalid': 'metode pembayaran tidak dikenal',
  };

  const canSend = () => navigator.onLine && db && API?.session?.user
    && (!window.NashtyCloud?.enabled || window.NashtyCloud.hasStaffSession());

  async function sendAll(includeRejected) {
    let sent = 0;
    for (const entry of await getOrders()) {
      if (entry.status === 'rejected' && !includeRejected) continue;
      try {
        const result = await API.orders.create(entry.payload, { idempotencyKey: requestKey(entry) });
        if (!result?.success) throw Object.assign(new Error(result?.error || 'Ditolak server'), { status: 422 });
        await removeOrder(entry.id);
        sent++;
      } catch (error) {
        console.error(`[SyncManager] Pesanan ${entry.id} belum terkirim:`, error);
        if (isTemporary(error)) break;
        await request('readwrite', (store) => store.put({ ...entry, status: 'rejected', reason: error.message }));
      }
    }
    if (sent > 0) toast(`${sent} pesanan offline berhasil dikirim ke server.`, 'ok');
  }

  async function syncOrders(includeRejected = false) {
    if (syncing) return syncing;
    if (!canSend()) return updateUI();
    syncing = sendAll(includeRejected === true)
      .catch((error) => console.error('[SyncManager] Sinkronisasi gagal:', error))
      .finally(() => { syncing = null; updateUI(); });
    return syncing;
  }

  // Sends what it can, then reports what is still missing from this shift.
  async function beforeShiftClose(shiftId) {
    await syncOrders();
    await syncOrders();
    const orders = (await getOrders()).filter((entry) => !entry.payload.shiftId || entry.payload.shiftId === shiftId);
    return {
      waiting: orders.filter((entry) => entry.status !== 'rejected'),
      rejected: orders.filter((entry) => entry.status === 'rejected'),
    };
  }

  async function updateUI() {
    const indicator = document.getElementById('offline-indicator');
    const onlineIndicator = document.getElementById('online-indicator');
    if (onlineIndicator) onlineIndicator.style.display = navigator.onLine ? 'flex' : 'none';
    if (!indicator) return;
    const orders = await getOrders();
    const rejected = orders.filter((entry) => entry.status === 'rejected').length;
    indicator.style.display = !navigator.onLine || orders.length ? 'flex' : 'none';
    indicator.className = 'status-indicator ' + (navigator.onLine && !rejected ? 'sync' : 'offline');
    indicator.textContent = !navigator.onLine ? `OFFLINE (${orders.length} antrean)`
      : rejected ? `${rejected} pesanan perlu dicek` : `Mengirim ${orders.length} pesanan...`;
    indicator.style.whiteSpace = 'nowrap';
    indicator.style.cursor = orders.length ? 'pointer' : '';
    indicator.onclick = orders.length ? showQueue : null;
  }

  async function showQueue() {
    document.getElementById('mo-queue')?.remove();
    const orders = await getOrders();
    if (!orders.length) return;
    const overlay = document.createElement('div');
    overlay.className = 'ov';
    overlay.id = 'mo-queue';
    overlay.innerHTML = `<div class="mo" style="width:420px"><div class="mo-h"><div class="mo-t">Pesanan belum terkirim</div><div class="mo-x" data-close>×</div></div>
      <div class="mo-b" style="display:flex;flex-direction:column;gap:10px;max-height:60vh;overflow-y:auto">
      ${orders.map((entry) => `<div style="border:1px solid var(--brd2);border-radius:10px;padding:10px 12px;background:var(--sf2)">
        <div style="display:flex;justify-content:space-between;font-weight:700;color:var(--txt)"><span>${escHtml(new Date(entry.timestamp).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }))}</span><span>${fr(entry.payload.total)}</span></div>
        <div style="font-size:12px;color:var(--txt3);margin-top:3px">${escHtml((entry.payload.items || []).map((item) => item.quantity + '× ' + item.productName).join(', '))}</div>
        <div style="font-size:12px;margin-top:4px;color:${entry.status === 'rejected' ? 'var(--rd)' : 'var(--txt3)'}">${entry.status === 'rejected' ? 'Ditolak server: ' + escHtml(REASONS[entry.reason] || entry.reason) : 'Menunggu dikirim'}</div>
        ${entry.status === 'rejected' ? `<button class="lap-btn" style="margin-top:8px" data-done="${escHtml(entry.id)}">Sudah dicatat manual</button>` : ''}
      </div>`).join('')}
      <button class="lap-btn primary" data-retry>Coba kirim lagi</button></div></div>`;
    overlay.addEventListener('click', async (event) => {
      if (event.target === overlay || event.target.closest('[data-close]')) return overlay.remove();
      const done = event.target.closest('[data-done]');
      if (done) {
        if (!confirm('Hapus pesanan ini dari daftar? Lakukan hanya jika penjualannya sudah dicatat manual.')) return;
        await removeOrder(done.dataset.done);
      } else if (event.target.closest('[data-retry]')) {
        event.target.disabled = true;
        await syncOrders(true);
      } else return;
      overlay.remove();
      await updateUI();
      showQueue();
    });
    document.body.appendChild(overlay);
  }

  return { init, saveOrder, getOrders, syncOrders, beforeShiftClose, isTemporary, updateUI };
})();
