    /* ════════════════════════
       LOGIN
    ════════════════════════ */
    async function initLogin() {
      if (!window.NashtyCloud?.enabled) {
        window.STAFF_LIST = [];
        renderStaffSelection('Konfigurasi cloud POS tidak tersedia');
        return;
      }
      if (window.NashtyCloud?.enabled && !localStorage.getItem('nashty_token')) {
        window.STAFF_LIST = [];
        renderStaffSelection();
        return;
      }
      // Load staff list for login
      try {
        const res = await API.auth.getStaff();
        if (res.staff && res.staff.length > 0) {
          // Store staff list globally
          window.STAFF_LIST = res.staff;
          renderStaffSelection();
        } else {
          window.STAFF_LIST = [];
          renderStaffSelection('Belum ada staff aktif untuk outlet ini');
        }
      } catch (err) {
        console.error('Failed to load staff:', err);
        window.STAFF_LIST = [];
        renderStaffSelection('Gagal memuat daftar staff');
      }
    }
    
    function renderStaffSelection(emptyMessage = 'Belum ada staff aktif') {
      const container = document.getElementById('step-staff');
      if (!container) return;
      if (!window.STAFF_LIST?.length) {
        container.innerHTML = `
          <h2 style="margin:0 0 12px;font-size:28px;font-weight:700;text-align:center">POS belum siap</h2>
          <p style="margin:0;color:#b91c1c;text-align:center">${emptyMessage}</p>
        `;
        return;
      }
      
      container.innerHTML = `
        <h2 style="margin: 0 0 12px 0; font-size: 28px; font-weight: 700; text-align: center;">Siapa yang bertugas?</h2>
        <p style="margin: 0 0 32px 0; font-size: 14px; color: #666; text-align: center;">Pilih nama kasir untuk memulai sesi</p>
        <div class="staff-grid" style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; max-width: 500px; margin: 0 auto;">
          ${window.STAFF_LIST.map(staff => `
            <button class="staff-btn" id="sbtn-${staff.id}" onclick="selectStaff(window.STAFF_LIST.find(s => s.id === '${staff.id}'))" style="
              background: white;
              border: 3px solid #e5e7eb;
              border-radius: 16px;
              padding: 24px 16px;
              cursor: pointer;
              transition: all 0.2s;
              text-align: center;
              min-height: 140px;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              gap: 8px;
            ">
              <div style="
                width: 64px;
                height: 64px;
                border-radius: 50%;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 28px;
                font-weight: 700;
                color: white;
                margin-bottom: 8px;
              ">${escHtml(staff.name[0])}</div>
              <div style="font-size: 16px; font-weight: 600; color: #1a1a1a;">${escHtml(staff.name)}</div>
              <div style="font-size: 12px; color: #666; text-transform: capitalize;">${staff.role}</div>
            </button>
          `).join('')}
        </div>
      `;
      
      // Add hover effect via CSS
      const style = document.createElement('style');
      style.textContent = `
        .staff-btn:hover {
          border-color: #E4540C !important;
          transform: translateY(-2px);
          box-shadow: 0 8px 16px rgba(228, 84, 12, 0.2);
        }
        .staff-btn.selected {
          border-color: #E4540C !important;
          background: #fff7ed !important;
          box-shadow: 0 4px 12px rgba(228, 84, 12, 0.25);
        }
      `;
      if (!document.getElementById('staff-btn-style')) {
        style.id = 'staff-btn-style';
        document.head.appendChild(style);
      }
    }
    function selectStaff(s) {
      loginSel = s; loginPinArr = [];
      document.querySelectorAll('.staff-btn').forEach(b => b.classList.remove('selected'));
      document.getElementById('sbtn-' + s.id).classList.add('selected');
      // show pin step
      document.getElementById('step-staff').style.display = 'none';
      const pinStep = document.getElementById('step-pin');
      pinStep.classList.add('show');
      pinStep.querySelector('strong').textContent = s.name;
      document.getElementById('login-err').textContent = '';
      for (let i = 0; i < 4; i++) { const d = document.getElementById('ld' + i); if (d) { d.classList.remove('on'); } }
    }
    function backToStaff() {
      loginSel = null; loginPinArr = [];
      document.getElementById('step-staff').style.display = 'block';
      document.getElementById('step-pin').classList.remove('show');
      document.querySelectorAll('.staff-btn').forEach(b => b.classList.remove('selected'));
    }
    async function loginPin(k) {
      if (!loginSel) return;
      if (k === 'DEL') loginPinArr.pop();
      else if (loginPinArr.length < 4) loginPinArr.push(k);
      for (let i = 0; i < 4; i++) { const d = document.getElementById('ld' + i); if (d) d.classList.toggle('on', i < loginPinArr.length); }
      if (loginPinArr.length === 4) {
        try {
          const res = await API.auth.login(loginPinArr.join(''), null, loginSel.id);
          if (res.success && res.user && res.user.id === loginSel.id) {
            doLogin(res.user);
          } else {
            showPinError();
          }
        } catch (err) {
          showPinError();
        }
      }
    }

    function showPinError() {
      document.getElementById('login-err').textContent = 'PIN salah, coba lagi';
      loginPinArr = [];
      setTimeout(() => {
        for (let i = 0; i < 4; i++) { const d = document.getElementById('ld' + i); if (d) d.classList.remove('on'); }
        document.getElementById('login-err').textContent = '';
      }, 900);
    }
    async function doLogin(staff) {
      currentUser = staff;
      if (typeof API !== 'undefined' && API.session) {
        API.session.user = staff;
        API.session.outletId = staff.outletId || API.session.outletId;
        API.session.tenantId = staff.tenantId || API.session.tenantId;
      }
      await loadPosSettings();
      if (typeof refreshHistorySummary === 'function') refreshHistorySummary();
      document.getElementById('login-screen').style.display = 'none';
      const shell = document.getElementById('app-shell');
      shell.style.display = 'flex';
      const color = staff.color || '#E4540C';
      document.getElementById('user-av').textContent = staff.name[0];
      document.getElementById('user-av').style.background = 'rgba(' + hexToRgb(color) + ',.15)';
      document.getElementById('user-av').style.color = color;
      document.getElementById('user-nm').textContent = staff.name;

      // Show petty cash modal before starting shift
      showPettyCashModal(staff);
    }

    async function loadPosSettings() {
      window.POS_SETTINGS_READY = false;
      window.POS_SETTINGS = { taxEnabled: true, taxRate: 11, serviceChargeEnabled: true, serviceCharge: 5, rounding: 'none' };
      try {
        const res = await API.settings.getAll();
        if (res && res.settings) {
          window.POS_SETTINGS = { ...window.POS_SETTINGS, ...res.settings };
          window.POS_SETTINGS_READY = true;
          return true;
        }
      } catch (error) {
        console.warn('Gagal memuat pengaturan POS:', error);
      }
      if (window.NashtyCloud?.enabled) return false;
      window.POS_SETTINGS_READY = true;
      return true;
    }
    
    async function showPettyCashModal(staff) {
      let autoResumed = false;
      let terminalConflict = null;
      window.SHIFT_TAKEOVER = null;
      document.getElementById('petty-cash-modal')?.remove();

      // Check if there's an active shift first
      try {
        const activeShiftRes = await API.shifts.getActive();
        if (activeShiftRes.shift) {
          // Resume existing shift
          console.log('🔄 Resuming existing shift:', activeShiftRes.shift);
          API.session.shiftId = activeShiftRes.shift.id;
          API.session.shift = activeShiftRes.shift;
          if (API.auth && typeof API.auth.persistSession === 'function') {
            API.auth.persistSession();
          } else {
            localStorage.setItem('nashty_session', JSON.stringify({ ...API.session, lastActiveAt: Date.now() }));
          }
          updatePettyCashDisplay();
          autoResumed = true;
        } else if (activeShiftRes.terminalConflict) {
          terminalConflict = activeShiftRes.terminalConflict;
        }
      } catch (err) {
        console.error('Failed to check active shift:', err);
        // If error checking active shift, try to close any stale shifts
        console.warn('⚠️ Will attempt to start new shift anyway');
      }

      if (autoResumed) {
        // Load menu and continue
        await loadMenuAfterShift();
        return;
      }
      
      const modal = document.createElement('div');
      modal.id = 'petty-cash-modal';
      ensureEndShiftModalStyles();
      modal.className = 'shift-modal-overlay';

      if (terminalConflict) {
        const canTakeOver = terminalConflict.shift && ['owner', 'manager'].includes(staff?.role);
        modal.innerHTML = `
          <div class="shift-modal shift-modal-start" role="dialog" aria-modal="true" aria-labelledby="start-shift-title">
            <div class="shift-modal-kicker">POS TERMINAL</div>
            <h2 id="start-shift-title">Terminal Masih Digunakan</h2>
            <p class="shift-modal-sub">Selesaikan shift sebelumnya sebelum memulai shift baru.</p>
            <div class="shift-status error" role="alert" id="active-shift-message"></div>
            <button id="change-shift-cashier-btn" class="shift-btn primary shift-btn-full">Ganti Kasir</button>
            ${canTakeOver ? '<button id="take-over-shift-btn" class="shift-btn secondary shift-btn-full" style="margin-top:8px">Ambil Alih untuk Menutup Shift</button>' : ''}
          </div>
        `;
        modal.querySelector('#active-shift-message').textContent = terminalConflict.message
          || 'Masuk sebagai kasir tersebut, lalu akhiri shift sebelum memulai shift baru.';
        const changeCashierBtn = modal.querySelector('#change-shift-cashier-btn');
        changeCashierBtn.addEventListener('click', () => {
          API.auth.logout();
          window.location.reload();
        });
        modal.querySelector('#take-over-shift-btn')?.addEventListener('click', async () => {
          // The manager works in the cashier's shift: settle or void open bills, then close it.
          API.session.shiftId = terminalConflict.shift.id;
          API.session.shift = terminalConflict.shift;
          API.auth.persistSession?.();
          window.SHIFT_TAKEOVER = terminalConflict.staffName;
          modal.remove();
          updatePettyCashDisplay();
          await loadMenuAfterShift();
          toast('Shift ' + terminalConflict.staffName + ' diambil alih. Selesaikan open bill di Riwayat, lalu tutup shift.', 'info');
        });
        document.body.appendChild(modal);
        changeCashierBtn.focus();
        return;
      }
      
      modal.innerHTML = `
        <div class="shift-modal shift-modal-start" role="dialog" aria-modal="true" aria-labelledby="start-shift-title">
          <div class="shift-modal-kicker">POS TERMINAL</div>
          <h2 id="start-shift-title">Mulai Shift</h2>
          <p class="shift-modal-sub">Masukkan petty cash untuk operasional kasir hari ini.</p>
          
          <div class="shift-field">
            <label for="petty-cash-input">Uang Kembalian (Petty Cash)</label>
            <input type="number" id="petty-cash-input" placeholder="200000" value="200000" 
              class="shift-input">
            <span class="shift-help">Uang modal di laci untuk kembalian. Dihitung kembali saat tutup shift.</span>
          </div>
          
          <button id="start-shift-btn" class="shift-btn primary shift-btn-full">
            Mulai Shift
          </button>
          <div id="start-shift-status" class="shift-status" role="status" aria-live="polite"></div>
        </div>
      `;
      
      document.body.appendChild(modal);
      
      const startBtn = modal.querySelector('#start-shift-btn');
      const pettyCashInput = modal.querySelector('#petty-cash-input');
      const statusEl = modal.querySelector('#start-shift-status');
      const setStatus = (message, type = '') => {
        if (!statusEl) return;
        statusEl.textContent = message || '';
        statusEl.className = `shift-status ${type}`.trim();
      };
      
      if (startBtn) {
        startBtn.addEventListener('click', async (event) => {
          event.preventDefault();
          if (startBtn.disabled) return;

          const startCash = 0; // Modal awal removed, default to 0
          const pettyCash = parseFloat(pettyCashInput?.value) || 0;
          
          // Disable button during processing
          startBtn.disabled = true;
          startBtn.textContent = 'Memulai shift...';
          setStatus('Menghubungkan ke server POS...', 'loading');
          
          try {
            const result = await API.shifts.start(startCash, pettyCash);
            modal.remove();
            
            // If it auto-resumed, show a gentle toast instead of alert
            if (result.autoResumed) {
              console.log('✅ Auto-resumed existing shift:', result.shift.id);
            }
            
            // Update petty cash display in header
            updatePettyCashDisplay();
            
            // Load menu
            await loadMenuAfterShift();
          } catch (shiftErr) {
            console.error('❌ Start shift error:', shiftErr);
            
            // Show error and re-enable button
            const message = shiftErr?.message || 'Server tidak merespons. Coba lagi atau logout lalu login kembali.';
            setStatus(`Gagal memulai shift: ${message}`, 'error');
            startBtn.disabled = false;
            startBtn.textContent = 'Mulai Shift';
            pettyCashInput?.focus();
          }
        });
      } else {
        console.error('❌ Start Shift button not found!');
      }
    }
    
    async function loadMenuAfterShift() {
      try {
        const res = await API.menu.getOutletMenu(API.session.outletId);
        
        if (res.data && res.data.categories && res.data.items) {
          CATS = res.data.categories.map(c => ({
            id: c.id,
            label: c.name,
            svg: c.icon || (c.name.toLowerCase().includes('makan') ? ICO.rice : (c.name.toLowerCase().includes('minum') ? ICO.juice : ICO.nugget))
          }));
          CATS.unshift({ id: 'fav', label: 'Favorit', svg: ICO.cake, isFav: true });
          
          MENU = res.data.items.map(p => {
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

            return {
              id: p.id,
              cat: p.category_id,
              n: p.name,
              p: p.price,
              d: p.description || '',
              ico: p.category_name && p.category_name.toLowerCase().includes('ayam') ? 'chicken' : (p.category_name && p.category_name.toLowerCase().includes('es') ? 'juice' : 'rice'),
              sold: p.status === 'soldout' || p.is_active === 0 || p.status === 'inactive',
              opts: opts,
              addons: addons
            };
          });
        }
      } catch (err) {
        console.error('Failed to load menu data:', err);
      }

      initCats(); renderMenu(); loadHist();
      // The cart of a sign-in that ended (idle or 12 hours) comes back after signing in again.
      if (typeof restoreCartDraft === 'function') restoreCartDraft();
      SyncManager.syncOrders();
    }
    
    function updatePettyCashDisplay() {
      let indicator = document.getElementById('petty-cash-indicator');
      if (!indicator) {
        // Create petty cash indicator in header
        const header = document.querySelector('.pos-header');
        if (!header) {
          // For topbar, add after theme button
          const topbar = document.querySelector('.topbar .tb-right');
          if (topbar) {
            indicator = document.createElement('div');
            indicator.id = 'petty-cash-indicator';
            indicator.style.cssText = `
              display: flex;
              align-items: center;
              gap: 12px;
              padding: 4px 12px;
              border-radius: 8px;
              background: var(--sf2);
              border: 1px solid var(--brd);
              font-size: 11px;
            `;
            // Insert before theme button
            const themeBtn = topbar.querySelector('.theme-btn');
            topbar.insertBefore(indicator, themeBtn);
          }
        } else {
          indicator.style.cssText = `
            position: absolute;
            top: 12px;
            right: 120px;
            font-size: 12px;
            color: #666;
            display: flex;
            align-items: center;
            gap: 10px;
            background: #f0f9ff;
            padding: 6px 12px;
            border-radius: 6px;
            border: 1px solid #bae6fd;
          `;
          header.appendChild(indicator);
        }
      }
      
      if (indicator && API.session && API.session.shift) {
        const pettyCash = API.session.shift.petty_cash || 0;
        const fr = (n) => 'Rp ' + Math.round(n).toLocaleString('id-ID');
        
        // Fetch shift stats asynchronously
        if (API.session.shiftId) {
          API.shifts.getStats(API.session.shiftId).then(res => {
            if (res.success && res.stats) {
              indicator.innerHTML = `
                <div style="display: flex; align-items: center; gap: 4px;">
                  <span style="font-weight: 600; color: var(--gn);">💵</span>
                  <span style="font-weight: 500; color: var(--txt2);">Shift: <strong style="font-family: var(--mo); color: var(--or);">${fr(res.stats.total_revenue)}</strong></span>
                  <span style="color: var(--txt3); margin: 0 2px;">·</span>
                  <span style="font-weight: 500; color: var(--txt2);">${res.stats.paid_orders} order</span>
                </div>
                <div style="width: 1px; height: 18px; background: var(--brd);"></div>
                <div style="display: flex; align-items: center; gap: 4px;">
                  <span style="font-weight: 600; color: var(--bl);">💰</span>
                  <span style="font-weight: 500; color: var(--txt2);">Petty: <strong style="font-family: var(--mo); color: var(--txt);">${fr(pettyCash)}</strong></span>
                </div>
              `;
            }
          }).catch(err => {
            console.error('Failed to fetch shift stats:', err);
            // Fallback display without stats
            indicator.innerHTML = `
              <div style="display: flex; align-items: center; gap: 4px;">
                <span style="font-weight: 600; color: var(--bl);">💰</span>
                <span style="font-weight: 500; color: var(--txt2);">Petty: <strong style="font-family: var(--mo); color: var(--txt);">${fr(pettyCash)}</strong></span>
              </div>
            `;
          });
        }
      }
    }
    
    function ensureEndShiftModalStyles() {
      if (document.getElementById('end-shift-modal-style')) return;
      const style = document.createElement('style');
      style.id = 'end-shift-modal-style';
      style.textContent = `
        .shift-modal-overlay{position:fixed;inset:0;background:rgba(11,15,25,.74);display:flex;align-items:center;justify-content:center;z-index:10000;padding:18px}
        .shift-modal{width:min(430px,100%);background:var(--sf,#fff);color:var(--txt,#1a1714);border:1px solid var(--brd,rgba(0,0,0,.08));border-top:4px solid var(--or,#e4540c);border-radius:10px;box-shadow:0 24px 70px rgba(0,0,0,.42);padding:24px}
        .shift-modal.report{width:min(640px,100%);max-height:90vh;overflow:auto}
        .shift-modal-kicker{margin:0 0 8px;font-size:10px;font-weight:900;letter-spacing:.12em;text-transform:uppercase;color:var(--or,#e4540c)}
        .shift-modal h2{margin:0 0 6px;font-size:22px;font-weight:800;color:var(--txt,#1a1714);letter-spacing:-.01em}
        .shift-modal-sub{margin:0 0 20px;font-size:13px;color:var(--txt3,#9a9590)}
        .shift-cash-box,.shift-panel{background:var(--sf2,#f5f3f0);border:1px solid var(--brd,rgba(0,0,0,.08));border-radius:8px;padding:14px 16px;margin-bottom:18px}
        .shift-cash-box{display:flex;align-items:center;justify-content:space-between;gap:12px}
        .shift-cash-box span,.shift-help{font-size:12px;color:var(--txt3,#9a9590)}
        .shift-cash-box strong{font-family:var(--mo,monospace);font-size:13px;color:var(--txt,#1a1714)}
        .shift-panel-title{margin:0 0 12px;font-size:12px;font-weight:900;color:var(--txt,#1a1714);text-transform:uppercase;letter-spacing:.07em}
        .shift-info-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
        .shift-info-grid .wide{grid-column:1/-1}
        .shift-info-label{font-size:11px;color:var(--txt3,#9a9590);margin-bottom:4px}
        .shift-info-value{font-family:var(--mo,monospace);font-size:13px;font-weight:800;color:var(--txt,#1a1714)}
        .shift-cash-list{display:flex;flex-direction:column;gap:11px}
        .shift-cash-row{display:flex;align-items:center;justify-content:space-between;gap:16px;font-size:13px;color:var(--txt2,#5a5550)}
        .shift-cash-row strong{font-family:var(--mo,monospace);font-size:14px;color:var(--txt,#1a1714)}
        .shift-cash-row.total{border-top:1px solid var(--brd2,rgba(0,0,0,.13));padding-top:12px;margin-top:2px;font-weight:900;color:var(--txt,#1a1714)}
        .shift-cash-row.total strong.ok{color:#16a34a}.shift-cash-row.total strong.bad{color:#dc2626}
        .shift-notes{background:var(--orM,rgba(228,84,12,.05));border:1px solid var(--orL,rgba(228,84,12,.08));border-radius:8px;padding:12px 14px;margin-bottom:18px;color:var(--txt2,#5a5550);font-size:13px;white-space:pre-wrap}
        .shift-field{margin-bottom:16px}
        .shift-field label{display:block;font-size:12.5px;font-weight:700;color:var(--txt,#1a1714);margin-bottom:7px}
        .shift-input,.shift-textarea{width:100%;border:1px solid var(--brd2,rgba(0,0,0,.13));border-radius:8px;background:var(--sf,#fff);color:var(--txt,#1a1714);padding:12px 13px;font-family:var(--fn,inherit);font-size:14px;outline:none;transition:border-color .12s,box-shadow .12s,background .12s}
        .shift-input{font-family:var(--mo,monospace);font-size:16px}
        .shift-textarea{min-height:76px;resize:vertical}
        .shift-input:focus,.shift-textarea:focus{border-color:var(--or,#e4540c);box-shadow:0 0 0 3px rgba(228,84,12,.14)}
        .shift-help{display:block;margin-top:6px}
        .shift-status{min-height:18px;margin-top:10px;font-size:12px;font-weight:700;color:var(--txt3,#9a9590)}
        .shift-status.loading{color:var(--or,#e4540c)}
        .shift-status.error{background:rgba(220,38,38,.08);border:1px solid rgba(220,38,38,.22);border-radius:8px;color:#dc2626;padding:10px 12px}
        .shift-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:20px}
        .shift-btn{border:1px solid var(--brd2,rgba(0,0,0,.13));border-radius:8px;padding:13px 14px;font-family:var(--fn,inherit);font-size:14px;font-weight:800;cursor:pointer;transition:background .12s,border-color .12s,color .12s,transform .12s}
        .shift-btn:disabled{cursor:wait;opacity:.75}
        .shift-btn:active{transform:translateY(1px)}
        .shift-btn.primary{background:var(--or,#e4540c);border-color:var(--or,#e4540c);color:#fff}
        .shift-btn.primary:hover{background:var(--orD,#c4460a)}
        .shift-btn-full{width:100%}
        .shift-btn.secondary{background:var(--sf2,#f5f3f0);color:var(--txt,#1a1714)}
        .shift-btn.secondary:hover{background:var(--sf3,#eae7e2)}
        .shift-btn.danger{background:var(--rd,#ef4444);border-color:var(--rd,#ef4444);color:#fff}
        .shift-btn.danger:hover{filter:brightness(.94)}
        .shift-btn.success{background:#16a34a;border-color:#16a34a;color:#fff}
        .shift-btn.success:hover{filter:brightness(.94)}
        .shift-btn svg{vertical-align:-2px;margin-right:6px}
        @media(max-width:480px){.shift-modal-overlay{align-items:flex-end;padding:0}.shift-modal{border-radius:10px 10px 0 0;padding:22px 18px}.shift-actions{grid-template-columns:1fr}}
      `;
      document.head.appendChild(style);
    }

    async function showEndShiftModal() {
      ensureEndShiftModalStyles();
      const modal = document.createElement('div');
      modal.id = 'end-shift-modal';
      modal.className = 'shift-modal-overlay';
      
      const shift = API.session.shift;
      const fr = (n) => 'Rp ' + Math.round(n).toLocaleString('id-ID');
      let cashPreview = {
        openingCash: Math.max(0, Number(shift.start_cash ?? shift.opening_cash ?? shift.openingCash ?? 0)),
        pettyCash: Math.max(0, Number(shift.petty_cash ?? shift.pettyCash ?? 0)),
        cashCollected: 0,
        expectedCash: Math.max(0, Number(shift.start_cash ?? shift.opening_cash ?? shift.openingCash ?? 0)) + Math.max(0, Number(shift.petty_cash ?? shift.pettyCash ?? 0)),
      };
      try {
        cashPreview = await API.shifts.cashPreview(API.session.shiftId);
      } catch (err) {
        console.warn('Failed to preview expected shift cash:', err);
      }
      const pettyCash = Math.max(0, Number(shift.petty_cash ?? shift.pettyCash ?? 0));
      const expectedCash = cashPreview.expectedCash;
      
      modal.innerHTML = `
        <div class="shift-modal" role="dialog" aria-modal="true" aria-labelledby="end-shift-title">
          <h2 id="end-shift-title">Tutup Shift</h2>
          <p class="shift-modal-sub">Hitung uang di laci kasir untuk menutup shift</p>
          <div class="shift-cash-box">
            <span>Petty Cash</span>
            <strong>${fr(pettyCash)}</strong>
          </div>
          ${Number(cashPreview.cashOut || 0) > 0 ? `<div class="shift-cash-box">
            <span>Kas Keluar (void shift sebelumnya)</span>
            <strong>- ${fr(cashPreview.cashOut)}</strong>
          </div>` : ''}
          <div class="shift-cash-box">
            <span>Cash Yang Diharapkan</span>
            <strong>${fr(expectedCash)}</strong>
          </div>
          <div class="shift-field">
            <label for="end-cash-input">Uang Akhir (End Cash)</label>
            <input class="shift-input" type="number" id="end-cash-input" placeholder="0" inputmode="numeric">
            <span class="shift-help">Total uang cash yang ada di laci saat ini</span>
          </div>
          <div class="shift-field">
            <label for="shift-notes-input">Catatan (Opsional)</label>
            <textarea class="shift-textarea" id="shift-notes-input" placeholder="Catatan khusus untuk shift ini..."></textarea>
          </div>
          <div class="shift-actions">
            <button id="cancel-end-shift-btn" class="shift-btn secondary">Batal</button>
            <button id="confirm-end-shift-btn" class="shift-btn danger">Tutup Shift</button>
          </div>
        </div>
      `;
      
      document.body.appendChild(modal);
      
      document.getElementById('cancel-end-shift-btn').addEventListener('click', () => {
        modal.remove();
      });
      
      document.getElementById('confirm-end-shift-btn').addEventListener('click', async () => {
        const endCash = parseFloat(document.getElementById('end-cash-input').value) || 0;
        let notes = document.getElementById('shift-notes-input').value || '';
        const confirmButton = document.getElementById('confirm-end-shift-btn');
        confirmButton.disabled = true;

        try {
          const unsent = await SyncManager.beforeShiftClose(API.session.shiftId);
          if (unsent.waiting.length) throw new Error(unsent.waiting.length + ' pesanan offline belum terkirim. Pastikan internet tersambung, lalu coba lagi.');
          if (unsent.rejected.length) {
            const summary = unsent.rejected.length + ' pesanan offline ditolak server, total ' + fr(unsent.rejected.reduce((sum, entry) => sum + Number(entry.payload.total || 0), 0));
            if (!confirm(summary + '.\n\nPesanan ini tidak masuk laporan dan akan ditulis di catatan shift. Tetap tutup shift?')) { confirmButton.disabled = false; return; }
            notes = [notes, summary].filter(Boolean).join('\n');
          }
          const result = await API.shifts.end(API.session.shiftId, endCash, notes);
          modal.remove();
          
          // Show shift report
          showShiftReport(result.report || result.shift);
        } catch (err) {
          confirmButton.disabled = false;
          alert('Gagal mengakhiri shift: ' + err.message);
        }
      });
    }
    
    async function prepareShiftReportForPrint(shift) {
      const shiftId = shift?.id || shift?.shift_id || shift?.shiftId;
      if (!shiftId) throw new Error('ID shift tidak tersedia');
      if (typeof renderLaporan !== 'function') throw new Error('Modul laporan belum tersedia');
      const reportDate = shift.ended_at || shift.endedAt || shift.closed_at || shift.closedAt || shift.started_at || shift.startedAt;
      await renderLaporan({ shiftId, settlement: shift, reportDate });
      return true;
    }

    function showShiftReport(shift) {
      shift = shift || {};
      const modal = document.createElement('div');
      modal.id = 'shift-report-modal';
      modal.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0,0,0,0.7);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 10000;
      `;
      ensureEndShiftModalStyles();
      modal.className = 'shift-modal-overlay';
      modal.removeAttribute('style');
      
      const fr = (n) => 'Rp ' + Math.round(n).toLocaleString('id-ID');
      const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
      function shiftCashValue(shift, snakeKey, camelKey) {
        return Math.max(0, Number(shift[snakeKey] ?? shift[camelKey] ?? 0));
      }
      const cashierName = shift.user_name || shift.userName || shift.cashier_name || shift.cashierName || currentUser?.name || API.session?.user?.name || 'Kasir';
      const startTime = new Date(shift.started_at || shift.startedAt || shift.created_at || Date.now());
      const endTime = new Date(shift.ended_at || shift.endedAt || shift.closed_at || shift.closedAt || Date.now());
      const duration = Math.round((endTime - startTime) / 1000 / 60); // minutes
      
      const expectedCash = shiftCashValue(shift, 'expected_cash', 'expectedCash');
      const actualCash = shiftCashValue(shift, 'closing_cash', 'closingCash') || shiftCashValue(shift, 'end_cash', 'endCash');
      const pettyCash = shiftCashValue(shift, 'petty_cash', 'pettyCash');
      const cashOutTotal = shiftCashValue(shift, 'cash_out_total', 'cashOutTotal');
      const variance = shift.variance ?? (actualCash - expectedCash);
      const varianceClass = variance >= 0 ? '#10b981' : '#dc2626';
      const varianceLabel = variance >= 0 ? 'Lebih' : 'Kurang';
      
      const reportContent = `
        <div id="shift-report-content" style="background: white; border-radius: 16px; padding: 32px; max-width: 600px; width: 90%; max-height: 90vh; overflow-y: auto;">
          <div style="text-align: center; margin-bottom: 24px; padding-bottom: 24px; border-bottom: 2px solid #e5e7eb;">
            <h2 style="margin: 0 0 8px 0; font-size: 24px; font-weight: 700; color: #1a1a1a;">📊 Laporan Shift</h2>
            <p style="margin: 0; font-size: 14px; color: #666;">${shift.outlet_name || 'NASHTY POS'}</p>
            <p style="margin: 4px 0 0 0; font-size: 12px; color: #999;">Kasir: ${cashierName}</p>
          </div>
          
          <div style="background: #f9fafb; padding: 20px; border-radius: 12px; margin-bottom: 20px;">
            <h3 style="margin: 0 0 16px 0; font-size: 16px; font-weight: 600; color: #374151;">Informasi Shift</h3>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; font-size: 13px;">
              <div>
                <span style="color: #666;">Mulai:</span>
                <div style="font-weight: 600; font-family: 'JetBrains Mono', monospace; margin-top: 4px;">${startTime.toLocaleString('id-ID')}</div>
              </div>
              <div>
                <span style="color: #666;">Selesai:</span>
                <div style="font-weight: 600; font-family: 'JetBrains Mono', monospace; margin-top: 4px;">${endTime.toLocaleString('id-ID')}</div>
              </div>
              <div style="grid-column: 1 / -1;">
                <span style="color: #666;">Durasi:</span>
                <div style="font-weight: 600; margin-top: 4px;">${Math.floor(duration / 60)} jam ${duration % 60} menit</div>
              </div>
            </div>
          </div>
          
          <div style="background: #ecfdf5; padding: 20px; border-radius: 12px; margin-bottom: 20px; border: 2px solid #10b981;">
            <h3 style="margin: 0 0 16px 0; font-size: 16px; font-weight: 600; color: #065f46;">Ringkasan Cash</h3>
            <div style="display: flex; flex-direction: column; gap: 12px;">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <span style="font-size: 14px; color: #047857;">Petty Cash Sisa:</span>
                <strong style="font-size: 16px; font-family: 'JetBrains Mono', monospace; color: #065f46;">${fr(pettyCash)}</strong>
              </div>
              ${cashOutTotal > 0 ? `<div style="display: flex; justify-content: space-between; align-items: center;">
                <span style="font-size: 14px; color: #047857;">Kas Keluar (void shift sebelumnya):</span>
                <strong style="font-size: 16px; font-family: 'JetBrains Mono', monospace; color: #065f46;">- ${fr(cashOutTotal)}</strong>
              </div>` : ''}
              <div style="height: 1px; background: #10b981; margin: 8px 0;"></div>
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <span style="font-size: 14px; color: #047857;">Cash Yang Diharapkan:</span>
                <strong style="font-size: 16px; font-family: 'JetBrains Mono', monospace; color: #065f46;">${fr(expectedCash)}</strong>
              </div>
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <span style="font-size: 14px; color: #047857;">Cash Aktual:</span>
                <strong style="font-size: 16px; font-family: 'JetBrains Mono', monospace; color: #065f46;">${fr(actualCash)}</strong>
              </div>
              <div style="height: 2px; background: #10b981; margin: 8px 0;"></div>
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <span style="font-size: 15px; font-weight: 600; color: #065f46;">Selisih (${varianceLabel}):</span>
                <strong style="font-size: 18px; font-family: 'JetBrains Mono', monospace; color: ${varianceClass};">${fr(Math.abs(variance))}</strong>
              </div>
            </div>
          </div>
          
          ${shift.notes ? `
          <div style="background: #fef3c7; padding: 16px; border-radius: 12px; margin-bottom: 20px; border: 1px solid #fbbf24;">
            <h3 style="margin: 0 0 8px 0; font-size: 14px; font-weight: 600; color: #92400e;">📝 Catatan:</h3>
            <p style="margin: 0; font-size: 13px; color: #78350f; white-space: pre-wrap;">${shift.notes}</p>
          </div>
          ` : ''}
          
          <div style="display: flex; gap: 12px; margin-top: 24px;">
            <button id="print-shift-report-btn" style="flex: 1; padding: 14px; background: #3b82f6; color: white; border: none; border-radius: 8px; font-size: 15px; font-weight: 600; cursor: pointer;">
              🖨️ Print Laporan
            </button>
            <button id="close-shift-report-btn" style="flex: 1; padding: 14px; background: #10b981; color: white; border: none; border-radius: 8px; font-size: 15px; font-weight: 600; cursor: pointer;">
              Selesai
            </button>
          </div>
        </div>
      `;
      
      modal.innerHTML = reportContent;
      const content = modal.querySelector('#shift-report-content');
      if (content) {
        content.className = 'shift-modal report';
        content.removeAttribute('style');
        content.setAttribute('role', 'dialog');
        content.setAttribute('aria-modal', 'true');
        content.setAttribute('aria-labelledby', 'shift-report-title');
        content.innerHTML = `
          <div class="shift-modal-kicker">${esc(shift.outlet_name || 'NASHTY POS')}</div>
          <h2 id="shift-report-title">Laporan Shift</h2>
          <p class="shift-modal-sub">Kasir: ${esc(cashierName)}</p>

          <div class="shift-panel">
            <div class="shift-panel-title">Informasi Shift</div>
            <div class="shift-info-grid">
              <div>
                <div class="shift-info-label">Mulai</div>
                <div class="shift-info-value">${startTime.toLocaleString('id-ID')}</div>
              </div>
              <div>
                <div class="shift-info-label">Selesai</div>
                <div class="shift-info-value">${endTime.toLocaleString('id-ID')}</div>
              </div>
              <div class="wide">
                <div class="shift-info-label">Durasi</div>
                <div class="shift-info-value">${Math.floor(duration / 60)} jam ${duration % 60} menit</div>
              </div>
            </div>
          </div>

          <div class="shift-panel">
            <div class="shift-panel-title">Ringkasan Cash</div>
            <div class="shift-cash-list">
              <div class="shift-cash-row">
                <span>Petty Cash</span>
                <strong>${fr(pettyCash)}</strong>
              </div>
              <div class="shift-cash-row">
                <span>Cash Yang Diharapkan</span>
                <strong>${fr(expectedCash)}</strong>
              </div>
              <div class="shift-cash-row">
                <span>Cash Aktual</span>
                <strong>${fr(actualCash)}</strong>
              </div>
              <div class="shift-cash-row total">
                <span>Selisih (${varianceLabel})</span>
                <strong class="${variance >= 0 ? 'ok' : 'bad'}">${fr(Math.abs(variance))}</strong>
              </div>
            </div>
          </div>

          ${shift.notes ? `<div class="shift-notes">${esc(shift.notes)}</div>` : ''}

          <div class="shift-actions">
            <button id="print-shift-report-btn" class="shift-btn primary">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
              Print Laporan
            </button>
            <button id="close-shift-report-btn" class="shift-btn success">Selesai</button>
          </div>
        `;
      }
      document.body.appendChild(modal);

      const printButton = modal.querySelector('#print-shift-report-btn');
      let reportReady = false;
      const preparePrint = async () => {
        if (!printButton) return;
        printButton.disabled = true;
        printButton.setAttribute('aria-busy', 'true');
        printButton.textContent = 'Menyiapkan Laporan...';
        try {
          await prepareShiftReportForPrint(shift);
          reportReady = true;
          printButton.textContent = 'Print Laporan';
        } catch (error) {
          console.error('Failed to prepare closed shift report', error);
          reportReady = false;
          printButton.textContent = 'Coba Siapkan Lagi';
          toast('Laporan belum siap dicetak: ' + error.message, 'err');
        } finally {
          printButton.disabled = false;
          printButton.removeAttribute('aria-busy');
        }
      };

      printButton?.addEventListener('click', () => {
        if (!reportReady) return preparePrint();
        printShiftReport();
      });
      preparePrint();
      
      modal.querySelector('#close-shift-report-btn').addEventListener('click', () => {
        modal.remove();
        // Logout and show login screen
        performLogout();
      });
    }
    
    async function printShiftReport() {
      if (typeof printLaporan === 'function') await printLaporan();
      else toast('Laporan belum tersedia.', 'err');
    }
    function doLogout() {
      // Check if there's an active shift
      if (API.session && API.session.shiftId) {
        // Show end shift modal automatically
        showEndShiftModal();
      } else {
        // No active shift, just logout
        performLogout();
      }
    }
    
    function performLogout() {
      currentUser = null; 
      loginSel = null; 
      loginPinArr = []; 
      cart = []; 
      discount = 0; 
      discountApproval = null;
      curMember = null;
      // Signing out by hand ends the order on this device.
      if (typeof clearCartDraft === 'function') clearCartDraft();
      
      // Clear API session
      API.auth.logout();
      
      // Hide app, show login
      document.getElementById('app-shell').style.display = 'none';
      document.getElementById('login-screen').style.display = 'flex';
      
      // Reset to staff selection
      backToStaff();
      
      // Re-render staff selection
      renderStaffSelection();
    }
    function hexToRgb(hex) { const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16); return `${r},${g},${b}`; }

// Expose functions to window for onclick handlers in HTML
window.doLogout = doLogout;
window.selectStaff = selectStaff;
window.loginPin = loginPin;
window.backToStaff = backToStaff;

