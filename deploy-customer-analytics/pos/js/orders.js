    /* ════════════════════════
       PAYMENT
    ════════════════════════ */
    async function showPayModal() {
      if (document.getElementById('pay-ov')) return;
      const { sub, disc, tax, svc, grand, taxRate, serviceRate } = calcT();

      // Payment methods per spec
      const PMS_ALL = [
        {
          id: 'cash', label: 'Tunai', color: '#22C55E',
          svg: '<svg viewBox="0 0 24 24" fill="none" stroke="#22C55E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>'
        },
        {
          id: 'transfer', label: 'Transfer', color: '#06B6D4',
          svg: '<svg viewBox="0 0 24 24" fill="none" stroke="#06B6D4" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>'
        },
        {
          id: 'qris', label: 'QRIS', color: '#3B82F6',
          svg: '<svg viewBox="0 0 24 24" fill="none" stroke="#3B82F6" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="18" y="18" width="2" height="2"/><rect x="20" y="20" width="2" height="2"/></svg>'
        },
        {
          id: 'bca', label: 'BCA', color: '#1E40AF',
          svg: '<svg viewBox="0 0 24 24" fill="none" stroke="#1E40AF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/><text x="5" y="19" font-size="5" fill="#1E40AF" stroke="none">BCA</text></svg>'
        },
        {
          id: 'debit', label: 'Debit', color: '#A855F7',
          svg: '<svg viewBox="0 0 24 24" fill="none" stroke="#A855F7" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/><circle cx="6" cy="15.5" r="1.5" fill="#A855F7"/></svg>'
        },
        {
          id: 'gofood', label: 'GoFood', color: '#E3175B', delivery: true,
          svg: '<svg viewBox="0 0 24 24" fill="none" stroke="#E3175B" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C8 2 5 5 5 9c0 5 7 13 7 13s7-8 7-13c0-4-3-7-7-7z"/><circle cx="12" cy="9" r="2.5"/></svg>'
        },
        {
          id: 'grabfood', label: 'GrabFood', color: '#00B14F', delivery: true,
          svg: '<svg viewBox="0 0 24 24" fill="none" stroke="#00B14F" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C8 2 5 5 5 9c0 5 7 13 7 13s7-8 7-13c0-4-3-7-7-7z"/><circle cx="12" cy="9" r="2.5"/></svg>'
        },
        {
          id: 'shopee', label: 'ShopeeFood', color: '#EE4D2D', delivery: true,
          svg: '<svg viewBox="0 0 24 24" fill="none" stroke="#EE4D2D" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C8 2 5 5 5 9c0 5 7 13 7 13s7-8 7-13c0-4-3-7-7-7z"/><circle cx="12" cy="9" r="2.5"/></svg>'
        },
      ];

      let PMS = PMS_ALL;
      try {
        const configuredMethods = await API.settings.getPaymentMethods();
        if (configuredMethods.length > 0) {
          const activeNames = new Set(
            configuredMethods
              .filter(pm => pm.status === 'active')
              .map(pm => String(pm.name || '').toLowerCase())
          );
          PMS = PMS_ALL.filter(pm => activeNames.has(pm.label.toLowerCase()));
        }
      } catch (error) {
        console.warn('Gagal memuat metode pembayaran, menggunakan default:', error);
      }

      if (PMS.length === 0) {
        toast('Tidak ada metode pembayaran aktif. Aktifkan dari Backoffice.', 'err');
        return;
      }

      // Build order summary without nested template literals
      var sumItemsHtml = '';
      cart.forEach(function (it) {
        var mods = it.selectedOpts ? Object.values(it.selectedOpts).flat() : [];
        if (it.addonNames) mods = mods.concat(it.addonNames.split(', ').map(function (a) { return '+' + a; }));
        if (it.note) mods.push(it.note);
        var modsStr = mods.length ? '<div style="font-size:11px;color:var(--or);margin-top:2px">' + mods.join(' · ') + '</div>' : '';
        sumItemsHtml += '<div class="sum-item">'
          + '<div><div class="sum-item-n">' + it.n + '</div>'
          + modsStr
          + '<div class="sum-item-q">' + it.qty + '&times; ' + fr(it.p) + '</div></div>'
          + '<div class="sum-item-p">' + fr(it.p * it.qty) + '</div></div>';
      });
      var sumTotsHtml = '<div class="sum-tots">'
        + '<div class="sum-row"><span>Subtotal</span><span>' + fr(sub) + '</span></div>'
        + (disc > 0 ? '<div class="sum-row disc"><span>Diskon</span><span>- ' + fr(disc) + '</span></div>' : '')
        + '<div class="sum-row"><span>Pajak ' + taxRate + '%</span><span>' + fr(tax) + '</span></div>'
        + '<div class="sum-row"><span>Service ' + serviceRate + '%</span><span>' + fr(svc) + '</span></div>'
        + '<div class="sum-row grand"><span>Total</span><span>' + fr(grand) + '</span></div>'
        + '</div>';

      // Build pm buttons
      var pmHtml = '';
      PMS.forEach(function (pm) {
        var act = (pm.id === PMS[0].id) ? ' act' : '';
        var style = '';
        var isLocked = pm.delivery && orderType === 'dine';
        var lstyle = isLocked ? style + 'opacity:.3;cursor:not-allowed;pointer-events:none;' : style;
        pmHtml += '<div class="pmb' + act + '" id="pmb-' + pm.id + '" onclick="selPm(\'' + pm.id + '\',' + grand + ')" style="' + lstyle + '">'
          + '<div class="pmb-ico">' + pm.svg + '</div>'
          + '<div class="pmb-lbl">' + pm.label + '</div>'
          + (isLocked ? '<div style="font-size:9px;color:rgba(255,255,255,.4);margin-top:2px;font-weight:600">Khusus Delivery</div>' : '')
          + '</div>';
      });

      // Build numpad
      var nkHtml = '';
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'UANG PAS', '0', '⌫'].forEach(function (k) {
        var cls = k === 'UANG PAS' ? ' sp' : k === '⌫' ? ' dl' : '';
        nkHtml += '<div class="nk' + cls + '" onclick="cashKey(\'' + k + '\',' + grand + ')">' + k + '</div>';
      });

      var html = '<div class="pay-modal">'
        + '<div class="pay-head">'
        + '<div class="pay-head-t"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg> Pembayaran</div>'
        + '<div class="pay-x" onclick="document.getElementById(\'pay-ov\').remove()">'
        + '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>'
        + '</div>'
        + '</div>'
        + '<div class="pay-body">'
        + '<div class="pay-left">'
        + '<div class="pay-total-box"><div class="pay-total-lbl">Total Tagihan</div><div class="pay-total-amt">' + fr(grand) + '</div></div>'
        + '<div class="pm-lbl">Metode Pembayaran</div>'
        + '<div class="pm-grid" style="grid-template-columns:repeat(2,1fr)">' + pmHtml + '</div>'
        + '<div id="delivery-note-wrap" style="display:none;margin-top:10px">'
        + '<div style="font-size:10px;font-weight:700;color:var(--txt3);text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">Catatan Driver / PIN</div>'
        + '<input id="delivery-note-inp" type="text" placeholder="Contoh: nama driver, PIN loker..." style="width:100%;background:var(--sf2);border:1px solid var(--brd2);border-radius:9px;padding:9px 12px;font-size:13px;color:var(--txt);outline:none;font-family:var(--fn);transition:border .15s" onfocus="this.style.borderColor=\'var(--or)\'" onblur="this.style.borderColor=\'var(--brd2)\'">'
        + '</div>'
        + '</div>'
        + '<div class="pay-mid">'
        + '<div style="flex:1;position:relative;display:flex;flex-direction:column;min-height:0">'
        + '<div class="npd" id="pay-npd" style="flex:1;min-height:0">' + nkHtml + '</div>'
        + '<div id="npd-lock" style="display:none;position:absolute;inset:0;background:rgba(0,0,0,.6);border-radius:12px;flex-direction:column;align-items:center;justify-content:center;gap:8px;pointer-events:none;">'
        + '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>'
        + '<span style="font-size:11px;color:rgba(255,255,255,.5);font-weight:600">Konfirmasi otomatis</span>'
        + '</div>'
        + '</div>'

        + '<button class="btn-cfm" id="btn-cfm" onclick="doPay(' + grand + ')" disabled>'
        + '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
        + ' Konfirmasi'
        + '</button>'
        + '</div>'
        + '<div class="pay-right">'
        + '<div id="cash-area" class="cash-area">'
        + '<div class="cash-lbl">Uang Diterima</div>'
        + '<div class="cash-val" id="cash-val">\u2014</div>'
        + '<div class="cash-chg" id="cash-chg" style="display:none">'
        + '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#22C55E" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
        + '<span id="chg-t"></span>'
        + '</div>'
        + '</div>'
        + '<div class="sum-lbl">Rincian Pesanan</div>'
        + '<div class="pay-sum">' + sumItemsHtml + sumTotsHtml + '</div>'
        + '</div>'
        + '</div>'
        + '</div>';

      var ov = document.createElement('div');
      ov.className = 'pay-ov';
      ov.id = 'pay-ov';
      ov.innerHTML = html;
      document.body.appendChild(ov);
      cashIn = '';
      pmSel = PMS[0].id;
      selPm(pmSel, grand);
    }

    function selPm(id, tot) {
      pmSel = id;
      var btn_el = document.getElementById('pmb-' + id);
      document.querySelectorAll('.pmb').forEach(function (b) { b.classList.remove('act'); });
      if (btn_el) btn_el.classList.add('act');

      var isDelivery = (id === 'gofood' || id === 'grabfood' || id === 'shopee');
      var isCash = (id === 'cash');

      var dnw = document.getElementById('delivery-note-wrap');
      var npd = document.getElementById('pay-npd');
      var npdLock = document.getElementById('npd-lock');
      var ca = document.getElementById('cash-area');
      var btn = document.getElementById('btn-cfm');

      // Delivery note field
      if (dnw) dnw.style.display = isDelivery ? 'block' : 'none';

      // Numpad lock for non-cash methods
      if (npdLock) {
        npdLock.style.display = !isCash ? 'flex' : 'none';
      }
      if (npd) {
        npd.style.opacity = !isCash ? '0.15' : '1';
        npd.style.pointerEvents = !isCash ? 'none' : 'auto';
      }

      // Confirm button state
      if (id === 'cash') {
        if (ca) { ca.style.opacity = '1'; ca.style.display = 'block'; }
        var p = parseInt(cashIn || '0');
        if (btn) btn.disabled = p < tot;
      } else {
        if (ca) { ca.style.opacity = '0.3'; }
        if (btn) btn.disabled = false;
      }
    }
    function cashKey(k, tot) {
      if (k === '⌫') cashIn = cashIn.slice(0, -1);
      else if (k === 'UANG PAS') cashIn = String(tot);
      else cashIn += k;
      var paid = parseInt(cashIn || '0');
      var cv = document.getElementById('cash-val');
      var ca = document.getElementById('cash-area');
      var cc = document.getElementById('cash-chg');
      var btn = document.getElementById('btn-cfm');
      if (cv) cv.textContent = paid > 0 ? fr(paid) : '—';
      if (pmSel === 'cash') {
        if (paid >= tot) {
          if (ca) ca.classList.add('ok');
          if (cc) { cc.style.display = 'flex'; var ct = document.getElementById('chg-t'); if (ct) ct.textContent = 'Kembalian: ' + fr(paid - tot); }
          if (btn) btn.disabled = false;
        } else {
          if (ca) ca.classList.remove('ok');
          if (cc) cc.style.display = 'none';
          if (btn) btn.disabled = true;
        }
      }
    }
    async function doPay(tot) {
      var btn = document.getElementById('btn-cfm');
      if (btn) { btn.innerHTML = 'Memproses...'; btn.disabled = true; }
      
      var paid = pmSel === 'cash' ? parseInt(cashIn || '0') : tot;
      var chg = Math.max(0, paid - tot);
      var delivNote = '';
      var dni = document.getElementById('delivery-note-inp');
      if (dni) delivNote = dni.value || '';

      var { sub, disc, tax, svc, grand, taxRate, serviceRate } = calcT();

      const orderData = {
        orderType: orderType,
        tableNumber: String(document.getElementById('tbl-no')?.value || '').trim() || (orderType === 'dine' ? '' : 'TAKE'),
        customerName: curMember || 'Guest',
        customerPhone: (typeof curMemberPhone !== 'undefined' ? curMemberPhone : null),
        paymentMethod: pmSel,
        subtotal: sub,
        discount: disc,
        tax: tax,
        serviceCharge: svc,
        total: grand,
        notes: orderType === 'dine' ? 'Jumlah tamu: ' + guestCount : null,
        guestCount: orderType === 'dine' ? guestCount : 0,
        payments: [{
           method: pmSel,
           amount: paid,
           change: chg
        }],
        items: cart.map(function(i) {
           var mods = [];
           var apiModifiers = [];
           
           if (i.selectedOpts) {
             Object.entries(i.selectedOpts).forEach(function([groupName, opts]) {
               var optArr = Array.isArray(opts) ? opts : [opts];
               optArr.forEach(function(optName) {
                 mods.push(optName);
                 apiModifiers.push({
                   groupId: 'opt-' + groupName,
                   groupName: groupName,
                   optionId: 'opt-' + optName,
                   optionName: optName,
                   priceAdjustment: 0
                 });
               });
             });
           }
           (i.selectedOptionIds || []).forEach(function(optionId) {
             apiModifiers.push({ optionId: optionId, quantity: 1 });
           });
           
           if (i.addonNames) {
             var addonList = i.addonNames.split(', ');
             mods = mods.concat(addonList.map(function(a) { return '+' + a; }));
             addonList.forEach(function(addonName) {
               apiModifiers.push({
                 groupId: 'addon',
                 groupName: 'Add-on',
                 optionId: 'addon-' + addonName,
                 optionName: addonName,
                 priceAdjustment: 0 // The price is already merged in i.p
               });
             });
           }
           
           return {
              productId: String(i.id),
              productName: i.n,
              quantity: i.qty,
              unitPrice: i.p,
              subtotal: i.qty * i.p,
              notes: i.note || null,
              modifiers: apiModifiers
           };
        })
      };

      async function handleSuccess(orderNo, isOffline) {
        var newId = HISTORY.length ? HISTORY[0].id + 1 : 1;
        var now = new Date();
        var hh = String(now.getHours()).padStart(2, '0');
        var mm = String(now.getMinutes()).padStart(2, '0');
        var PM_LABELS = { cash: 'Tunai', qris: 'QRIS', bca: 'BCA', debit: 'Debit', gofood: 'GoFood', grabfood: 'GrabFood', shopee: 'ShopeeFood', transfer: 'Transfer' };
        var queueNo = queueNoFromOrderNumber(orderNo) || nextLocalQueueNo(now);
        HISTORY.unshift({
          id: newId,
          no: orderNo || ('SNY-' + String(newId + 186).padStart(4, '0')),
          queueNo: queueNo,
          table: orderData.table_number || orderData.tableNumber,
          type: orderType,
          cashier: (typeof currentUser !== 'undefined' && currentUser) ? currentUser.name : 'Kasir',
          date: now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0') + '-' + String(now.getDate()).padStart(2,'0'),
          time: hh + ':' + mm,
          method: PM_LABELS[pmSel] || pmSel,
          status: 'done',
          sub: sub, disc: disc, tax: tax, svc: svc, tips: 0, total: grand,
          member: orderData.customerName && orderData.customerName !== 'Guest' ? orderData.customerName : null,
          customerPhone: orderData.customerPhone || '',
          customerEmail: orderData.customerEmail || '',
          delivNote: delivNote,
          guestCount: orderData.guestCount,
          items: cart.map(function(i) {
             var mods = i.selectedOpts ? Object.values(i.selectedOpts).flat() : [];
             if (i.addonNames) mods = mods.concat(i.addonNames.split(', ').map(a => '+' + a));
             if (i.note) mods.push(i.note);
             return { id: i.id, n: i.n, qty: i.qty, p: i.p, mods: mods };
          }),
          isOffline: isOffline
        });
        lastPaidTxn = HISTORY[0];

        // Deduct petty cash if payment is cash and there's change
        if (pmSel === 'cash' && chg > 0 && API.session && API.session.shiftId && !isOffline) {
          try {
            const pettyCashResult = await API.shifts.updatePettyCash(API.session.shiftId, chg);
            
            // Update petty cash display in header
            if (typeof updatePettyCashDisplay === 'function') {
              updatePettyCashDisplay();
            }
            
            // Warn if petty cash is running low (below 50,000)
            if (pettyCashResult.shift && pettyCashResult.shift.petty_cash < 50000) {
              toast('⚠️ Petty cash tinggal Rp ' + Math.round(pettyCashResult.shift.petty_cash).toLocaleString('id-ID'), 'warn');
            }
          } catch (pettyCashErr) {
            console.error('Failed to update petty cash:', pettyCashErr);
            
            // Check if it's insufficient petty cash error
            if (pettyCashErr.message && pettyCashErr.message.toLowerCase().includes('insufficient')) {
              toast('⚠️ Petty cash tidak cukup! Tolong isi ulang.', 'err');
            } else {
              toast('Peringatan: Petty cash tidak terupdate', 'warn');
            }
          }
        }

        document.getElementById('pay-ov')?.remove();
        showSuccess(grand, chg, delivNote, isOffline);
      }

      if (!navigator.onLine) {
         if (typeof SyncManager !== 'undefined') {
            const offlineId = await SyncManager.saveOrder(orderData);
            await handleSuccess(offlineId, true);
         } else {
            toast('Aplikasi dalam mode offline', 'err');
            if (btn) { btn.innerHTML = 'Konfirmasi'; btn.disabled = false; }
         }
         return;
      }

      try {
        const res = await API.orders.create(orderData);
        if (res.success) {
          await handleSuccess(res.order ? res.order.order_number : null, false);
        } else {
          toast('Gagal: ' + res.error, 'err');
          if (btn) { btn.innerHTML = 'Konfirmasi'; btn.disabled = false; }
        }
      } catch (err) {
        console.error(err);
        if (err.message.toLowerCase().includes('fetch') || err.message.toLowerCase().includes('network')) {
           if (typeof SyncManager !== 'undefined') {
              const offlineId = await SyncManager.saveOrder(orderData);
              await handleSuccess(offlineId, true);
           } else {
              toast('Gagal memproses pesanan (Jaringan Terputus)', 'err');
              if (btn) { btn.innerHTML = 'Konfirmasi'; btn.disabled = false; }
           }
        } else {
           toast('Gagal memproses pesanan: ' + err.message, 'err');
           if (btn) { btn.innerHTML = 'Konfirmasi'; btn.disabled = false; }
        }
      }
    }


    function showSuccess(total, change, delivNote, isOffline = false) {
      const ov = document.createElement('div'); ov.className = 'ov'; ov.id = 'mo-ok';
      const title = isOffline ? 'Tersimpan Lokal (Offline)' : 'Pembayaran Berhasil!';
      const subtitle = isOffline ? 'Akan dikirim otomatis saat online' : 'Pesanan dikirim ke dapur';
      const iconColor = isOffline ? '#F59E0B' : '#22C55E';
      ov.innerHTML = `<div class="mo smo"><div class="mo-b" style="padding:24px"><div class="sico"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="${iconColor}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${isOffline ? '<path d="M10.58 10.58a2 2 0 0 0 2.83 2.83"/><path d="M15.54 15.54a5 5 0 0 0-7.07-7.07"/><path d="M20.49 20.49a9 9 0 0 0-12.73-12.73"/><line x1="2" y1="2" x2="22" y2="22"/>' : '<polyline points="20 6 9 17 4 12"/>'}</svg></div><div class="stitl" style="color:${iconColor}">${title}</div><div class="ssub">${subtitle}</div>${change > 0 ? `<div class="chg-box"><div class="chg-lbl">Kembalian</div><div class="chg-amt">${fr(change)}</div></div>` : `<div style="background:var(--orM);border:1px solid rgba(228,84,12,.18);border-radius:12px;padding:13px;margin-bottom:14px;text-align:center"><div style="font-size:9.5px;font-weight:700;color:var(--or);text-transform:uppercase;letter-spacing:.07em;margin-bottom:2px">Total Dibayar</div><div style="font-size:24px;font-weight:900;color:var(--or);font-family:var(--mo)">${fr(total)}</div></div>`}<button class="btn-new" onclick="printLastPaidReceipt()">Cetak Struk</button><div id="paid-share-actions" style="display:flex;gap:8px;margin-top:8px"><button class="sbtn" style="flex:1" onclick="shareLastPaidReceipt('wa')">Kirim WA</button><button class="sbtn" style="flex:1" onclick="shareLastPaidReceipt('email')">Email</button></div><button class="btn-new" style="margin-top:8px;background:var(--sf3);color:var(--txt)" onclick="newOrder()">+ Order Baru</button></div></div>`;
      ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
      document.body.appendChild(ov);
    }
    function txnReceipt(txn) {
      return {
        no: txn.no,
        queueNo: txn.queueNo || queueNoFromOrderNumber(txn.no),
        date: `${txn.date || new Date().toLocaleDateString('en-CA')} ${txn.time} WIB`,
        cashier: txn.cashier,
        member: txn.member || (txn.memberId ? (txn.customerName || 'Member') : null),
        type: txn.type,
        table: txn.table,
        guestCount: txn.guestCount,
        method: txn.method,
        subtotal: txn.sub,
        discount: txn.disc,
        tax: txn.tax,
        service: txn.svc,
        total: txn.total,
        items: txn.items.map(it => ({ name: it.n, qty: it.qty, price: it.p, total: it.qty * it.p, modifiers: it.mods && it.mods.length ? it.mods.join(', ') : '' }))
      };
    }
    function txnReceiptText(txn) {
      return ['NASHTY HOT CHICKEN', 'Struk: ' + txn.no, 'Tanggal: ' + (txn.date || '') + ' ' + (txn.time || '') + ' WIB', 'Kasir: ' + txn.cashier, '']
        .concat(txn.items.map(it => `${it.qty}x ${it.n} - ${fr(it.qty * it.p)}`))
        .concat(['', 'Subtotal: ' + fr(txn.sub || 0), txn.disc > 0 ? 'Diskon: -' + fr(txn.disc) : null, 'Pajak: ' + fr(txn.tax || 0), 'Service: ' + fr(txn.svc || 0), 'Total: ' + fr(txn.total), 'Metode: ' + txn.method, '', 'Terima kasih.'])
        .filter(Boolean)
        .join('\n');
    }
    function receiptShareTarget(txn, type) {
      const fallback = type === 'wa' ? (txn.customerPhone || txn.phone || '') : (txn.customerEmail || txn.email || '');
      const label = type === 'wa' ? 'Nomor WhatsApp pelanggan' : 'Email pelanggan';
      return prompt(label + ':', fallback || '') || '';
    }
    function normalizeWaPhone(phone) {
      const digits = String(phone || '').replace(/\D/g, '');
      if (!digits) return '';
      if (digits.startsWith('0')) return '62' + digits.slice(1);
      return digits;
    }
    function shareReceipt(txn, type) {
      if (!txn) return toast('Pilih transaksi dulu', 'err');
      const text = txnReceiptText(txn);
      if (type === 'wa') {
        const phone = normalizeWaPhone(receiptShareTarget(txn, type));
        window.open('https://wa.me/' + phone + '?text=' + encodeURIComponent(text), '_blank');
      } else {
        const email = receiptShareTarget(txn, type);
        location.href = 'mailto:' + encodeURIComponent(email) + '?subject=' + encodeURIComponent('Struk ' + txn.no) + '&body=' + encodeURIComponent(text);
      }
    }
    async function printLastPaidReceipt() {
      if (!lastPaidTxn) return toast('Belum ada transaksi yang baru dibayar', 'err');
      if (typeof showReceiptPrinterModal !== 'function') return toast('Printer belum tersedia', 'err');
      showReceiptPrinterModal(txnReceipt(lastPaidTxn));
    }
    function shareLastPaidReceipt(type) {
      shareReceipt(lastPaidTxn, type);
    }
    function shareSelectedReceipt(type) {
      shareReceipt(selTxn, type);
    }
    function newOrder() {
      document.getElementById('mo-ok')?.remove(); cart = []; discount = 0; curMember = null; curMemberPhone = null; guestCount = 1;
      document.getElementById('mem-lbl').textContent = 'Member';
      document.getElementById('mem-pill').classList.remove('on');
      document.getElementById('tbl-no').value = '';
      renderCart(); renderMenu(document.getElementById('msearch').value);
    }

    /* ════════════════════════
       MEMBER MODAL
    ════════════════════════ */
    function showMemModal() {
      memInput = '';
      const ov = document.createElement('div'); ov.className = 'ov'; ov.id = 'mo-mem';
      ov.innerHTML = `<div class="mo memmo">
    <div class="mo-h"><div class="mo-t">Cari Member</div><div class="mo-x" onclick="document.getElementById('mo-mem').remove()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></div></div>
    <div class="mo-b">
      <input id="mem-text-inp" type="tel" inputmode="numeric"
        placeholder="Ketuk untuk input nomor HP..."
        autocomplete="off"
        style="width:100%;background:var(--sf2);border:1px solid var(--brd2);border-radius:10px;padding:11px 14px;font-size:18px;font-weight:700;color:var(--txt);outline:none;font-family:var(--mo);margin-bottom:10px;transition:border .15s;display:block;"
        oninput="memTextInput(this.value)"
        onfocus="this.style.borderColor='var(--or)'"
        onblur="this.style.borderColor='var(--brd2)'"
      >
      <input id="mem-name-inp" type="text"
        placeholder="Nama pelanggan baru (opsional)"
        autocomplete="name"
        style="width:100%;background:var(--sf2);border:1px solid var(--brd2);border-radius:10px;padding:10px 14px;font-size:13px;font-weight:700;color:var(--txt);outline:none;margin-bottom:10px;display:block;"
      >
      <div class="mem-npd">
        ${['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map(k => k ? `<button class="mnk${k === '⌫' ? ' dl' : ''}" onclick="memNpd('${k}')">${k}</button>` : '<div></div>').join('')}
      </div>
      <button class="btn-mem-srch" onclick="doMemSearch()">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="display:inline;vertical-align:middle;margin-right:5px"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
        Cari Member
      </button>
      <div class="mem-res-area" id="mem-res"></div>
      <div class="mem-footer">
        <button class="btn-add-new" onclick="pickMem(null,'new')">+ Daftarkan Pelanggan Baru</button>
        <button class="btn-skip-mem" onclick="pickMem(null,'skip')">Lewati — Lanjut tanpa Member</button>
      </div>
    </div>
  </div>`;
      ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
      document.body.appendChild(ov);
    }

    /* Built-in keyboard */
    function memTextInput(val) {
      memInput = val.replace(/[^0-9]/g, '');
      if (memInput.length >= 8) doMemSearch();
    }
    function memNpd(k) {
      if (k === '⌫') memInput = memInput.slice(0, -1);
      else if (memInput.length < 13) memInput += k;
      updateMemDisp();
      if (memInput.replace(/\D/g, '').length >= 8) doMemSearch();
    }
    function updateMemDisp() {
      const inp = document.getElementById('mem-text-inp');
      if (inp && document.activeElement !== inp) inp.value = memInput;
    }
    function doMemSearch() {
      const clean = memInput.replace(/\D/g, '');
      const res = document.getElementById('mem-res'); if (!res) return;
      if (clean.length < 5) { res.innerHTML = ''; return; }
      const c = MEMBERS[clean] || MEMBERS[clean.slice(0, 11)];
      if (c) {
        const [sc, sl] = SEG[c.seg] || SEG.new;
        res.innerHTML = `<div class="mem-result-card"><div class="mem-res-h"><div class="mem-av">${c.name[0]}</div><div><div class="mem-nm">${c.name}</div><div class="mem-ph">${c.phone}</div><span class="segb ${sc}">${sl}</span></div></div><div class="mem-stats"><div class="mem-stat"><div class="mem-stat-lbl">Kunjungan</div><div class="mem-stat-val">${c.v}×</div></div><div class="mem-stat"><div class="mem-stat-lbl">Total Belanja</div><div class="mem-stat-val">${frS(c.sp)}</div></div></div><button class="btn-pick" onclick="pickMem('${c.name}','found','${c.phone}')">✓ Pilih Member Ini</button></div>`;
      } else if (clean.length >= 7) {
        res.innerHTML = `<div style="text-align:center;padding:12px;color:var(--txt3);font-size:12px">Tidak ditemukan untuk nomor <strong style="color:var(--txt)">${clean}</strong></div>`;
      }
    }
    function pickMem(name, type, phone) {
      const typedName = (document.getElementById('mem-name-inp')?.value || '').trim();
      curMemberPhone = phone || (type === 'new' ? memInput : null);
      if (type === 'new' && !curMemberPhone) curMemberPhone = document.getElementById('mem-text-inp')?.value || '';
      curMemberPhone = (curMemberPhone || '').replace(/\D/g, '');
      curMember = name || (type === 'new' && curMemberPhone ? (typedName || ('Pelanggan ' + curMemberPhone)) : null);
      const lbl = document.getElementById('mem-lbl'), pill = document.getElementById('mem-pill');
      if (name && type === 'found') { lbl.textContent = name.split(' ')[0]; pill.classList.add('on'); }
      else if (type === 'new' && curMemberPhone) { lbl.textContent = (typedName || 'Baru').split(' ')[0]; pill.classList.add('on'); toast('Pelanggan akan didaftarkan saat checkout', 'info'); }
      else { lbl.textContent = 'Member'; pill.classList.remove('on'); curMember = null; curMemberPhone = null; }
      document.getElementById('mo-mem')?.remove();
    }

