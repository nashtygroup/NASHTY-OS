    /* ════════════════════════
       CART
    ════════════════════════ */
    function toggleFav(id) {
      if (favorites.has(id)) favorites.delete(id);
      else favorites.add(id);
      localStorage.setItem('nashty_favorites', JSON.stringify([...favorites]));
      renderMenu(document.getElementById('msearch').value);
      // update fav cat count
      const favBtn = document.querySelector('.cbt[data-cat="fav"] .cat-ct');
      if (favBtn) favBtn.textContent = favorites.size;
    }

    /* ── VARIASI ADD-ON ── */


    function addCart(id) {
      const m = MENU.find(x => x.id === id); if (!m || m.sold) return;
      // Non-opts items: merge (increase qty of existing line)
      const ex = cart.find(i => i.id === id && !i.cartKey.includes('_'));
      if (ex) ex.qty++;
      else cart.push({ ...m, qty: 1, selectedOpts: {}, note: '', cartKey: String(id) });
      renderCart(); renderMenu(document.getElementById('msearch').value);
    }
    function chgQty(cartKey, d) {
      const i = cart.findIndex(x => x.cartKey === cartKey); if (i < 0) return;
      cart[i].qty += d; if (cart[i].qty <= 0) cart.splice(i, 1);
      renderCart(); renderMenu(document.getElementById('msearch').value);
    }
    function clearCart() {
      cart = []; discount = 0; discountApproval = null; curMember = null; curMemberPhone = null; curMemberId = null; guestCount = 1; document.getElementById('mem-lbl').textContent = 'Member';
      document.getElementById('mem-pill').classList.remove('on');
      resetOrderType();
      renderCart(); renderMenu(document.getElementById('msearch').value);
    }
    function chgGuest(delta) {
      guestCount = Math.max(1, Math.min(99, guestCount + delta));
      const el = document.getElementById('guest-count');
      if (el) el.textContent = guestCount;
    }
    function setType(t, el) {
      orderType = t;
      document.querySelectorAll('.obt').forEach(b => b.classList.remove('act'));
      el.classList.add('act');
      const m = { 'dine': '', 'take': 'Take Away', 'gofood': 'GoFood', 'grabfood': 'GrabFood', 'shopee': 'ShopeeFood' };
      document.getElementById('tbl-no').value = m[t] || '';
    }
    function resetOrderType() {
      orderType = 'dine';
      document.querySelectorAll('.obt').forEach(b => b.classList.remove('act'));
      document.querySelector('[data-order-type="dine"]')?.classList.add('act');
      document.getElementById('tbl-no').value = '';
    }
    function calcT() {
      const sub = cart.reduce((s, i) => s + i.p * i.qty, 0);
      const disc = Math.min(discount, sub); const base = sub - disc;
      const settings = window.POS_SETTINGS || { taxRate: 11, serviceCharge: 5, rounding: 'none' };
      const settingOn = (value, fallback = true) => value === undefined || value === null ? fallback : value !== false && value !== 'false' && value !== 0 && value !== '0';
      const taxRate = settingOn(settings.taxEnabled, true) ? Number(settings.taxRate ?? 11) : 0;
      const serviceRate = settingOn(settings.serviceChargeEnabled, settingOn(settings.service_charge_enabled, Number(settings.serviceCharge ?? 5) > 0)) ? Number(settings.serviceCharge ?? 5) : 0;
      const tax = Math.round(base * taxRate / 100);
      const svc = Math.round(base * serviceRate / 100);
      const rawGrand = base + tax + svc;
      const grand = settings.rounding === 'up' ? Math.ceil(rawGrand / 100) * 100 : Math.round(rawGrand);
      return { sub, disc, base, tax, svc, grand, taxRate, serviceRate };
    }
    /* ── Cart kept on this device, so a sign-in that ends does not lose the order ── */
    const CART_DRAFT_KEY = 'nashty_pos_cart_draft_v1';
    const CART_DRAFT_MAX_AGE_MS = 12 * 60 * 60 * 1000;
    let cartDraftReady = false;
    function saveCartDraft() {
      if (!cartDraftReady) return;
      try {
        if (!cart.length) { localStorage.removeItem(CART_DRAFT_KEY); return; }
        localStorage.setItem(CART_DRAFT_KEY, JSON.stringify({
          savedAt: Date.now(),
          outletId: (typeof API !== 'undefined' && API.session?.outletId) || null,
          cart, discount, discountApproval, curMember, curMemberPhone, curMemberId, orderType, guestCount,
          table: document.getElementById('tbl-no')?.value || '',
        }));
      } catch (e) {}
    }
    function clearCartDraft() {
      try { localStorage.removeItem(CART_DRAFT_KEY); } catch (e) {}
    }
    function restoreCartDraft() {
      cartDraftReady = true;
      if (cart.length) { saveCartDraft(); return false; }
      let draft = null;
      try { draft = JSON.parse(localStorage.getItem(CART_DRAFT_KEY) || 'null'); } catch (e) {}
      if (!draft || !Array.isArray(draft.cart) || !draft.cart.length) return false;
      const outletId = (typeof API !== 'undefined' && API.session?.outletId) || null;
      if (Date.now() - Number(draft.savedAt || 0) > CART_DRAFT_MAX_AGE_MS || (draft.outletId && outletId && draft.outletId !== outletId)) {
        clearCartDraft();
        return false;
      }
      // Items removed from the menu or sold out since then are left out.
      cart = draft.cart.filter(item => item && MENU.some(m => m.id === item.id && !m.sold) && Number(item.qty) > 0);
      if (!cart.length) { clearCartDraft(); return false; }
      discount = Number(draft.discount) || 0;
      discountApproval = draft.discountApproval || null;
      curMember = draft.curMember || null; curMemberPhone = draft.curMemberPhone || null; curMemberId = draft.curMemberId || null;
      guestCount = Math.max(1, Math.min(99, Number(draft.guestCount) || 1));
      if (curMember) {
        const lbl = document.getElementById('mem-lbl'); if (lbl) lbl.textContent = curMember;
        document.getElementById('mem-pill')?.classList.add('on');
      }
      const typeBtn = document.querySelector('[data-order-type="' + (draft.orderType || 'dine') + '"]');
      if (typeBtn) setType(draft.orderType, typeBtn);
      const tbl = document.getElementById('tbl-no'); if (tbl && typeof draft.table === 'string') tbl.value = draft.table;
      renderCart(); renderMenu(document.getElementById('msearch')?.value || '');
      if (typeof toast === 'function') toast('Keranjang sebelumnya dikembalikan', 'info');
      return true;
    }

    function renderCart() {
      saveCartDraft();
      const el = document.getElementById('cart-items');
      const totEl = document.getElementById('cart-tots');
      const subRow = document.getElementById('sub-row');
      const payBtn = document.getElementById('btn-pay');
      const guestEl = document.getElementById('guest-count');
      if (guestEl) guestEl.textContent = guestCount;
      document.getElementById('cart-n').textContent = cart.reduce((s, i) => s + i.qty, 0);
      if (!cart.length) {
        el.innerHTML = '<div class="cart-empty"><svg class="ce-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg><span class="ce-txt">Tekan kartu menu<br>untuk menambahkan</span></div>';
        totEl.style.display = 'none'; subRow.style.display = 'none';
        payBtn.disabled = true; payBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg> Pilih menu terlebih dahulu';
        return;
      }
      el.innerHTML = '';
      cart.forEach(item => {
        const d = document.createElement('div'); d.className = 'ci';
        const opts = item.selectedOpts ? Object.values(item.selectedOpts).flat().join(', ') : '';
        const addonStr = item.addonNames || '';
        const noted = item.note && item.note.length > 0;
        d.innerHTML = `
      <div class="ci-info">
        <div class="ci-name">${escHtml(item.n)}</div>
        ${opts ? `<div class="ci-opts">${escHtml(opts)}</div>` : ''}
        ${addonStr ? `<div class="ci-opts" style="color:var(--gn)">+${escHtml(addonStr)}</div>` : ''}
        ${noted ? `<div class="ci-note-tag">${escHtml(item.note)}</div>` : ''}
        <div class="ci-unitp">${fr(item.p)}</div>
        <div class="ci-totalp">${fr(item.p * item.qty)}</div>
      </div>
      <div class="ci-right">
        <div class="ci-qty">
          <div class="qb mi" onclick="chgQty(decodeURIComponent('${encArg(item.cartKey)}'),-1)">
            ${item.qty === 1
            ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>'
            : '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>'}
          </div>
          <span class="qnum">${item.qty}</span>
          <div class="qb pl" onclick="chgQty(decodeURIComponent('${encArg(item.cartKey)}'),1)">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </div>
        </div>
        <div class="ci-pencil${noted ? ' noted' : ''}" onclick="showItemNote(decodeURIComponent('${encArg(item.cartKey)}'))">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </div>
      </div>`;
        el.appendChild(d);
      });
      const { sub, disc, tax, svc, grand, taxRate, serviceRate } = calcT();
      document.getElementById('t-sub').textContent = fr(sub);
      const dr = document.getElementById('t-disc-row');
      if (disc > 0) { dr.style.display = 'flex'; document.getElementById('t-disc').textContent = '- ' + fr(disc); } else dr.style.display = 'none';
      document.getElementById('t-tax').textContent = fr(tax);
      document.getElementById('t-svc').textContent = fr(svc);
      const taxLabel = document.getElementById('t-tax-label');
      const serviceLabel = document.getElementById('t-svc-label');
      if (taxLabel) taxLabel.textContent = `Pajak (${taxRate}%)`;
      if (serviceLabel) serviceLabel.textContent = `Service (${serviceRate}%)`;
      if (taxLabel?.parentElement) taxLabel.parentElement.style.display = tax > 0 ? 'flex' : 'none';
      if (serviceLabel?.parentElement) serviceLabel.parentElement.style.display = svc > 0 ? 'flex' : 'none';
      document.getElementById('t-tot').textContent = fr(grand);
      totEl.style.display = 'block'; subRow.style.display = 'flex';
      payBtn.disabled = false;
      payBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg> Bayar ${fr(grand)}`;
    }

    /* ── Item note modal ── */
    function showItemNote(cartKey) {
      const item = cart.find(i => i.cartKey === cartKey); if (!item) return;
      const ov = document.createElement('div'); ov.className = 'ov'; ov.id = 'mo-inote';
      ov.innerHTML = `<div class="mo" style="width:340px"><div class="mo-h"><div class="mo-t">Catatan: ${escHtml(item.n)}</div><div class="mo-x" onclick="document.getElementById('mo-inote').remove()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></div></div><div class="mo-b"><textarea id="inote-v" style="width:100%;background:var(--sf2);border:1px solid var(--brd);border-radius:9px;padding:10px 12px;font-size:14px;color:var(--txt);outline:none;font-family:var(--fn);resize:none;min-height:80px;transition:border .15s" placeholder="Contoh: tanpa bawang, extra sambal..." onfocus="this.style.borderColor='var(--or)'" onblur="this.style.borderColor='var(--brd)'">${escHtml(item.note || '')}</textarea><button onclick="saveItemNote(decodeURIComponent('${encArg(cartKey)}'))" style="width:100%;margin-top:10px;padding:12px;border-radius:10px;border:none;background:var(--or);color:#fff;font-size:14px;font-weight:700;cursor:pointer">Simpan Catatan</button></div></div>`;
      ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
      document.body.appendChild(ov);
      setTimeout(() => document.getElementById('inote-v')?.focus(), 100);
    }
    function saveItemNote(cartKey) {
      const item = cart.find(i => i.cartKey === cartKey);
      if (item) item.note = document.getElementById('inote-v')?.value || '';
      document.getElementById('mo-inote')?.remove(); renderCart();
    }

