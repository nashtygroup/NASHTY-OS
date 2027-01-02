// ═══════════════════════════════════════════════════════
// APP ENTRY POINT
// ═══════════════════════════════════════════════════════

let fetchInterval = null;

async function fetchOrders() {
  if (!window.API) return;
  
  if (!API.session.tenantId || !API.session.outletId) {
    console.warn('KDS requires an authenticated terminal and staff session');
    return;
  }

  // Fetch config every cycle to sync real-time changes
  if (API.session.outletId) {
    try {
      const res = await API.settings.get();
      if (res && res.settings) {
        const s = res.settings;
        if (s.kds_alert_sound !== undefined) CFG.soundEnabled = settingBool(s.kds_alert_sound);
        if (s.kds_alert_flash !== undefined) CFG.flashEnabled = s.kds_alert_flash;
        if (s.kds_alert_escalation !== undefined) CFG.escalationEnabled = s.kds_alert_escalation;
        if (s.kds_alert_interval !== undefined) CFG.escalationInterval = s.kds_alert_interval;
        if (s.kds_workflow !== undefined) CFG.workflow = typeof s.kds_workflow === 'string' ? JSON.parse(s.kds_workflow) : s.kds_workflow;
      }
    } catch(e) {
      console.error('KDS failed to fetch config', e);
    }
  }
  
  try {
    const data = await API.orders.getAll({ status: 'confirmed', kitchenStatus: 'pending' });
    if (data && data.orders) {
      const pendingDoneIds = window.pendingKdsDoneIds || new Set();
      const newOrders = data.orders.filter(o => !pendingDoneIds.has(o.id)).map(o => {
        const oData = {
          id: o.id,
          no: o.order_number || '#0000',
          table: o.table_number || (o.order_type === 'dine' ? 'T??' : o.order_type),
          type: o.order_type,
          cashier: o.cashier_name || 'System',
          startTs: new Date(o.created_at ? o.created_at.replace(' ', 'T') + (o.created_at.includes('Z') ? '' : 'Z') : Date.now()).getTime(),
          status: 'active',
          items: (o.items || []).map(it => {
            let mods = [];
            let addons = [];
            
            try {
              const parsedMods = typeof it.modifiers === 'string' ? JSON.parse(it.modifiers) : (it.modifiers || []);
              parsedMods.forEach(m => {
                if (m.priceAdjustment > 0) addons.push(`+${m.optionName}`);
                else mods.push(m.optionName);
              });
            } catch(e) {}
            
            return {
              n: it.name || it.product_name,
              qty: it.quantity,
              mods: mods,
              addons: addons,
              note: it.notes || '',
              pt: productionMinutes(it)
            };
          })
        };
        // Calculate max production time for the order items
        oData.targetTime = oData.items.reduce((max, it) => Math.max(max, it.pt), 0);
        return oData;
      });
      
      // Merge logic: check if there are new orders to trigger sound
      const oldIds = new Set(ORDERS.map(x => x.id));
      let hasNew = false;
      for (const no of newOrders) {
        if (!oldIds.has(no.id)) {
          hasNew = true;
          // Trigger visual highlight later
          setTimeout(()=>{
            const card = document.getElementById('ocard-'+no.id);
            if(card) card.classList.add('new-highlight');
            setTimeout(()=>{
              if(card) card.classList.remove('new-highlight');
            }, CFG.highlightDuration + 50);
          }, 50);
        }
      }
      
      if (JSON.stringify(ORDERS) !== JSON.stringify(newOrders)) {
        ORDERS = newOrders;
        render();
      }
      
      if (hasNew) {
        playSound('new');
      } else if (CFG.escalationEnabled) {
        let hasEscalation = false;
        const now = Date.now();
        if (!window._lastEscalation || (now - window._lastEscalation > 60000)) {
          for (const no of newOrders) {
            if (no.status !== 'active') continue;
            const sec = Math.floor((now - no.startTs) / 1000);
            const targetSec = (no.targetTime || CFG.urgentMin) * 60;
            if (sec >= targetSec) {
              const minsOverdue = Math.floor((sec - targetSec) / 60);
              if (minsOverdue > 0 && minsOverdue % (CFG.escalationInterval || 1) === 0) {
                hasEscalation = true;
                break;
              }
            }
          }
        }
        if (hasEscalation) {
          playSound('escalation');
          window._lastEscalation = now;
        }
      }
    }
  } catch (err) {
    console.error('Failed to fetch KDS orders:', err);
  }
}

function startKdsRuntime() {
  fetchOrders();
  if (window.NashtyCloud?.enabled && API.session.outletId) {
    window.NashtyCloud.subscribeOutlet('orders', API.session.outletId, fetchOrders);
  } else {
    fetchInterval = setInterval(fetchOrders, 5000);
  }
  render();
}

async function showKdsStaffLogin() {
  const staff = await window.NashtyCloud.getStaff();
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const overlay = document.createElement('div');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:10000;background:#0b0f14;display:grid;place-items:center;padding:24px';
  overlay.innerHTML = `<form id="kds-staff-login" style="width:min(420px,100%);background:#151b23;border:1px solid #303946;padding:24px;border-radius:12px;color:#fff">
    <h1 style="font-size:22px;margin:0 0 8px">Login staf KDS</h1>
    <p style="color:#aab4c2;margin:0 0 20px">Pilih staf dapur lalu masukkan PIN.</p>
    <label for="kds-staff" style="display:block;margin-bottom:6px">Staf</label>
    <select id="kds-staff" required style="width:100%;padding:12px;margin-bottom:16px;background:#0b0f14;color:#fff;border:1px solid #465264;border-radius:6px">
      <option value="">Pilih staf</option>${staff.map((entry) => `<option value="${escapeHtml(entry.id)}">${escapeHtml(entry.name)} — ${escapeHtml(entry.role)}</option>`).join('')}
    </select>
    <label for="kds-pin" style="display:block;margin-bottom:6px">PIN</label>
    <input id="kds-pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" required autocomplete="current-password" style="width:100%;box-sizing:border-box;padding:12px;margin-bottom:10px;background:#0b0f14;color:#fff;border:1px solid #465264;border-radius:6px">
    <p id="kds-login-error" role="alert" style="min-height:20px;color:#fb7185"></p>
    <button type="submit" style="width:100%;padding:12px;border:0;border-radius:6px;background:#e4540c;color:#fff;font-weight:700">Masuk KDS</button>
  </form>`;
  document.body.appendChild(overlay);
  const form = overlay.querySelector('#kds-staff-login');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button'); button.disabled = true;
    try {
      const result = await window.NashtyCloud.staffLogin(form.querySelector('#kds-staff').value, form.querySelector('#kds-pin').value);
      API.session.user = { id: result.staffId, name: result.staffName, role: result.staffRole };
      API.session.tenantId = result.tenantId; API.session.outletId = result.outletId;
      overlay.remove(); startKdsRuntime();
    } catch (error) {
      form.querySelector('#kds-login-error').textContent = error.message || 'Login staf gagal';
      button.disabled = false;
    }
  });
  form.querySelector('#kds-staff').focus();
}

if (window.NashtyCloud?.enabled && !localStorage.getItem('nashty_token')) {
  render();
} else if (window.NashtyCloud?.enabled && !window.NashtyCloud.hasStaffSession()) {
  showKdsStaffLogin().catch((error) => console.error('Unable to initialize KDS staff login', error));
} else {
  startKdsRuntime();
}
