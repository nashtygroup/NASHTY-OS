(function crmApp() {
  'use strict';

  const R = window.NashtyModuleRuntime;
  const state = {
    tab: 'dashboard',
    customers: [],
    transactions: [],
    rewards: [],
    points: [],
    summary: {},
    selectedCustomerId: '',
    segment: 'all',
    admin: false,
    amount: '',
  };

  const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
  const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 });
  const number = new Intl.NumberFormat('id-ID');
  const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
  const app = document.getElementById('app');
  const dialog = document.getElementById('editor');
  const fields = document.getElementById('fields');
  const form = document.getElementById('editor-form');
  let submitAction = null;

  const screens = [
    ['dashboard', 'Dashboard', 'ti-layout-dashboard'],
    ['customers', 'Pelanggan', 'ti-users'],
    ['profile', 'Profil Pelanggan', 'ti-user-circle'],
    ['add-transaction', 'Tambah Transaksi', 'ti-receipt-2'],
    ['transactions', 'Transaksi', 'ti-list-details'],
    ['analytics', 'Analitik', 'ti-chart-line'],
    ['rewards', 'Rewards', 'ti-gift'],
    ['settings', 'Pengaturan', 'ti-settings'],
    ['segments', 'Konfigurasi Segmen', 'ti-adjustments'],
    ['member', 'Halaman /member', 'ti-device-mobile'],
  ];

  function finite(value, fallback = 0) {
    const next = Number(value);
    return Number.isFinite(next) ? next : fallback;
  }

  function money(value) {
    return rupiah.format(finite(value));
  }

  function shortMoney(value) {
    return `Rp ${compact.format(finite(value))}`;
  }

  function when(value) {
    const parsed = value ? new Date(value) : null;
    if (!parsed || Number.isNaN(parsed.getTime())) return '-';
    return dateTime.format(parsed);
  }

  function el(tag, options = {}, children = []) {
    return R.element(tag, options, children);
  }

  function icon(name, fallback = '') {
    const children = fallback ? [el('span', { className: 'icon-fallback', text: fallback })] : [];
    return el('i', { className: `ti ${name}`, 'aria-hidden': fallback ? 'false' : 'true' }, children);
  }

  function initials(name) {
    return String(name || 'N').trim().slice(0, 1).toUpperCase() || 'N';
  }

  function customerName(customer) {
    return customer?.name || customer?.full_name || 'NashtyPeople';
  }

  function customerCity(customer) {
    return customer?.city || customer?.region || customer?.phone || 'Nashty';
  }

  function customerSpend(customer) {
    return finite(customer?.total_spent ?? customer?.total_spending);
  }

  function customerVisits(customer) {
    return finite(customer?.visit_count ?? customer?.total_transactions);
  }

  function segmentFor(customer) {
    const spend = customerSpend(customer);
    const visits = customerVisits(customer);
    if (spend >= 1000000 || visits >= 8) return 'VIP';
    if (spend >= 300000 || visits >= 3) return 'Medium';
    return 'Casual';
  }

  function pointsForTransaction(tx) {
    return finite(tx.points_delta ?? tx.points ?? Math.floor(finite(tx.amount ?? tx.total_bill) / 20000) * 2);
  }

  function txAmount(tx) {
    return finite(tx.amount ?? tx.total_bill ?? tx.total);
  }

  function txDate(tx) {
    return tx.transaction_at || tx.transaction_date || tx.created_at;
  }

  function selectedCustomer() {
    return state.customers.find((item) => item.id === state.selectedCustomerId) || state.customers[0] || null;
  }

  function topCustomers(limit = 5) {
    return [...state.customers].sort((a, b) => customerSpend(b) - customerSpend(a)).slice(0, limit);
  }

  function recentCustomers() {
    return [...state.customers].sort((a, b) => {
      const ad = new Date(a.created_at || 0).getTime();
      const bd = new Date(b.created_at || 0).getTime();
      return bd - ad;
    }).slice(0, 4);
  }

  function repeatCustomers() {
    return state.customers.filter((customer) => customerVisits(customer) > 1).length;
  }

  function averageSpend() {
    const visits = state.customers.reduce((sum, customer) => sum + customerVisits(customer), 0);
    return visits ? finite(state.summary.totalSpent) / visits : 0;
  }

  function setTab(tab) {
    state.tab = tab;
    if (tab === 'profile' && !state.selectedCustomerId) {
      state.selectedCustomerId = state.customers[0]?.id || '';
    }
    render();
  }

  function rowButton(label, iconName, action, className = '') {
    return el('button', { type: 'button', className: `icon-btn ${className}`.trim(), title: label, 'aria-label': label, onclick: action }, [icon(iconName)]);
  }

  function stat(label, value, delta = '') {
    return el('article', { className: 'kpi' }, [
      el('div', { className: 'kpi-value', text: value }),
      el('div', { className: 'kpi-label', text: label }),
      delta ? el('div', { className: 'kpi-delta', text: delta }) : el('div'),
    ]);
  }

  function sectionHead(title, label, action) {
    return el('div', { className: 'section-head' }, [
      el('div', { className: 'section-title', text: title }),
      label ? el('button', { className: 'text-btn', type: 'button', text: label, onclick: action }) : el('span'),
    ]);
  }

  function customerCard(customer, options = {}) {
    const segment = segmentFor(customer);
    return el('button', { type: 'button', className: 'customer-card', onclick: () => { state.selectedCustomerId = customer.id; setTab(options.open || 'profile'); } }, [
      el('div', { className: 'avatar', text: initials(customerName(customer)) }),
      el('div', { className: 'customer-info' }, [
        el('div', { className: 'customer-name', text: customerName(customer) }),
        el('div', { className: 'muted', text: `${customerCity(customer)} - ${customerVisits(customer)} tx - ${shortMoney(customerSpend(customer))}` }),
      ]),
      el('span', { className: `badge ${segment === 'Casual' ? '' : segment === 'VIP' ? 'gold' : 'green'}`, text: segment }),
    ]);
  }

  function transactionItem(tx) {
    const name = tx.customer_name || tx.customerName || 'Walk-in';
    const pts = pointsForTransaction(tx);
    return el('div', { className: 'tx-item' }, [
      el('div', { className: 'avatar', text: initials(name) }),
      el('div', { className: 'customer-info' }, [
        el('div', { className: 'customer-name', text: name }),
        el('div', { className: 'muted', text: `${tx.receipt_number || tx.receiptNumber || '-'} - ${when(txDate(tx))}` }),
      ]),
      el('span', { className: 'amount', text: shortMoney(txAmount(tx)) }),
      el('span', { className: pts > 0 ? 'badge gold' : 'badge', text: pts > 0 ? `+${pts} pts` : '0 pts' }),
    ]);
  }

  function rewardCard(reward) {
    const active = reward.is_active !== false && reward.isActive !== false;
    const unlimited = reward.is_unlimited === true || reward.is_unlimited === 1 || reward.isUnlimited === true;
    return el('div', { className: 'reward-card', style: active ? '' : 'opacity:0.55' }, [
      el('div', { className: 'points-pill' }, [
        el('div', { className: 'points-value', text: finite(reward.points_required ?? reward.pointsRequired) }),
        el('div', { className: 'points-label', text: 'poin' }),
      ]),
      el('div', { className: 'reward-info' }, [
        el('div', { className: 'reward-name', text: reward.title || reward.name || 'Reward' }),
        el('div', { className: 'reward-desc', text: reward.description || 'Reward NashtyPeople' }),
        el('div', { className: 'chip-row' }, [
          el('span', { className: active ? 'badge orange' : 'badge', text: active ? 'Aktif' : 'Nonaktif' }),
          el('span', { className: 'badge green', text: unlimited ? 'Unlimited' : `${finite(reward.stock)} stok` }),
        ]),
      ]),
      el('div', { className: 'row-actions' }, state.admin ? [
        rowButton('Edit reward', 'ti-edit', () => rewardForm(reward)),
        rowButton('Hapus reward', 'ti-trash', () => remove('crm.deleteReward', reward.id, reward.title || reward.name), 'danger'),
      ] : []),
    ]);
  }

  function empty(message) {
    return el('div', { className: 'empty', text: message });
  }

  function dashboardScreen() {
    const customers = finite(state.summary.customers ?? state.customers.length);
    const total = finite(state.summary.totalSpent);
    const repeat = repeatCustomers();
    return el('section', { className: 'screen is-active' }, [
      el('div', { className: 'grid-4' }, [
        stat('Total NashtyPeople', number.format(customers), `${recentCustomers().length} terbaru`),
        stat('Total Revenue', shortMoney(total), 'POS + CRM'),
        stat('Repeat NashtyPeople', number.format(repeat), customers ? `${Math.round((repeat / customers) * 100)}%` : '0%'),
        stat('Avg. Spending', shortMoney(averageSpend())),
      ]),
      el('div', { className: 'new-card' }, [
        el('div', { className: 'new-icon' }, [icon('ti-user-plus', '+')]),
        el('div', {}, [
          el('div', { className: 'new-label', text: 'NashtyPeople baru' }),
          el('div', { className: 'new-num', text: recentCustomers().length }),
          el('div', { className: 'new-sub', text: 'Terhubung ke POS, KDS, dan backoffice' }),
        ]),
      ]),
      sectionHead('Top NashtyPeople', 'Lihat semua', () => setTab('customers')),
      ...(topCustomers(5).length ? topCustomers(5).map((customer) => customerCard(customer)) : [empty('Belum ada pelanggan.')]),
      sectionHead('Transaksi Terbaru', 'Tambah transaksi', () => setTab('add-transaction')),
      ...(state.transactions.slice(0, 4).length ? state.transactions.slice(0, 4).map(transactionItem) : [empty('Belum ada transaksi.')]),
    ]);
  }

  function customersScreen() {
    const query = document.getElementById('customer-search')?.value?.trim().toLowerCase() || '';
    const filtered = state.customers.filter((customer) => {
      const matchesSegment = state.segment === 'all' || segmentFor(customer).toLowerCase() === state.segment;
      const haystack = `${customerName(customer)} ${customer.phone || ''} ${customerCity(customer)}`.toLowerCase();
      return matchesSegment && haystack.includes(query);
    });
    return el('section', { className: 'screen is-active' }, [
      el('button', { className: 'add-btn', type: 'button', onclick: () => customerForm() }, [icon('ti-user-plus'), document.createTextNode('Tambah NashtyPeople')]),
      el('div', { className: 'search' }, [icon('ti-search'), el('input', { id: 'customer-search', type: 'search', placeholder: 'Cari nama atau WhatsApp', value: query, oninput: render })]),
      el('div', { className: 'chip-row' }, [
        chip('all', 'Semua'),
        chip('vip', 'VIP'),
        chip('medium', 'Medium'),
        chip('casual', 'Casual'),
      ]),
      ...(filtered.length ? filtered.map((customer) => customerCard(customer)) : [empty('Tidak ada pelanggan yang cocok.')]),
    ]);
  }

  function chip(value, label) {
    return el('button', {
      type: 'button',
      className: state.segment === value ? 'chip is-active' : 'chip',
      text: label,
      onclick: () => { state.segment = value; render(); },
    });
  }

  function profileScreen() {
    const customer = selectedCustomer();
    if (!customer) return el('section', { className: 'screen is-active' }, [empty('Belum ada pelanggan.')]);
    const customerTransactions = state.transactions.filter((tx) => tx.customer_id === customer.id || tx.customerId === customer.id);
    return el('section', { className: 'screen is-active' }, [
      el('div', { className: 'gold-card' }, [
        el('div', { className: 'gold-label', text: customerName(customer) }),
        el('div', { className: 'gold-value', text: `${finite(customer.points)} pts` }),
        el('div', { className: 'gold-sub', text: `${segmentFor(customer)} - ${customerCity(customer)}` }),
      ]),
      el('div', { className: 'grid-2' }, [
        stat('Total Spending', shortMoney(customerSpend(customer))),
        stat('Kunjungan', number.format(customerVisits(customer))),
      ]),
      el('div', { className: 'info-card' }, [
        infoRow('WhatsApp', customer.phone || customer.whatsapp_number || '-'),
        infoRow('Email', customer.email || '-'),
        infoRow('Catatan', customer.notes || '-'),
      ]),
      el('div', { className: 'grid-2' }, [
        el('button', { className: 'add-btn', type: 'button', onclick: () => transactionForm(customer.id) }, [icon('ti-receipt-2'), document.createTextNode('Tambah Transaksi')]),
        el('button', { className: 'add-btn', type: 'button', onclick: () => customerForm(customer) }, [icon('ti-edit'), document.createTextNode('Edit Profil')]),
      ]),
      sectionHead('Riwayat Transaksi', '', null),
      ...(customerTransactions.length ? customerTransactions.map(transactionItem) : [empty('Belum ada transaksi untuk pelanggan ini.')]),
    ]);
  }

  function infoRow(label, value) {
    return el('div', { className: 'setting-item' }, [
      el('div', { className: 'customer-info' }, [
        el('div', { className: 'muted', text: label }),
        el('div', { className: 'customer-name', text: value }),
      ]),
    ]);
  }

  function addTransactionScreen() {
    const amount = finite(state.amount);
    const points = Math.floor(amount / 20000) * 2;
    return el('section', { className: 'screen is-active' }, [
      el('div', { className: points > 0 ? 'amount-box earned' : 'amount-box' }, [
        el('div', { className: 'amount-num', text: money(amount) }),
        el('span', { className: points > 0 ? 'badge gold' : 'badge orange', text: points > 0 ? `+${points} poin` : '0 poin' }),
      ]),
      el('div', { className: 'keypad' }, ['1','2','3','4','5','6','7','8','9','00','0','C'].map((key) => el('button', { className: key === 'C' ? 'key' : 'key', type: 'button', text: key, onclick: () => pressAmount(key) }))),
      el('button', { className: 'add-btn', type: 'button', onclick: () => transactionForm(state.selectedCustomerId, amount) }, [icon('ti-circle-plus'), document.createTextNode('Catat Transaksi')]),
      sectionHead('Pelanggan Terpilih', 'Pilih pelanggan', () => setTab('customers')),
      selectedCustomer() ? customerCard(selectedCustomer(), { open: 'profile' }) : empty('Pilih pelanggan terlebih dahulu.'),
    ]);
  }

  function pressAmount(key) {
    state.amount = key === 'C' ? '' : `${state.amount}${key}`;
    render();
  }

  function transactionsScreen() {
    return el('section', { className: 'screen is-active' }, [
      el('div', { className: 'sum-strip' }, [
        el('div', { className: 'sum-card' }, [el('div', { className: 'sum-value', text: state.transactions.length }), el('div', { className: 'sum-label', text: 'Transaksi' })]),
        el('div', { className: 'sum-card' }, [el('div', { className: 'sum-value', text: shortMoney(state.transactions.reduce((sum, tx) => sum + txAmount(tx), 0)) }), el('div', { className: 'sum-label', text: 'Total' })]),
      ]),
      ...(state.transactions.length ? state.transactions.map(transactionItem) : [empty('Belum ada transaksi.')]),
    ]);
  }

  function analyticsScreen() {
    const buckets = monthlyBuckets();
    return el('section', { className: 'screen is-active' }, [
      el('div', { className: 'grid-4' }, [
        stat('Total NashtyPeople', number.format(state.customers.length)),
        stat('Total Revenue', shortMoney(finite(state.summary.totalSpent))),
        stat('Repeat Rate', state.customers.length ? `${Math.round((repeatCustomers() / state.customers.length) * 100)}%` : '0%'),
        stat('Avg. Spending', shortMoney(averageSpend())),
      ]),
      el('div', { className: 'chart-card' }, [
        chartHead('Revenue Bulanan'),
        el('div', { className: 'bar-chart' }, buckets.map((bucket) => el('div', { className: 'bar-wrap' }, [
          el('div', { className: 'bar', style: `height:${Math.max(8, bucket.ratio * 100)}%` }),
          el('div', { className: 'bar-label', text: bucket.label }),
        ]))),
      ]),
      el('div', { className: 'chart-card' }, [
        chartHead('Customer Growth'),
        lineChart(buckets),
      ]),
      sectionHead('Big Spender', '', null),
      ...(topCustomers(3).length ? topCustomers(3).map((customer) => customerCard(customer)) : [empty('Belum ada data analytics.')]),
    ]);
  }

  function monthlyBuckets() {
    const labels = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun'];
    const totals = labels.map((label, index) => {
      const value = state.transactions.filter((tx) => {
        const parsed = new Date(txDate(tx) || Date.now());
        return Number.isNaN(parsed.getTime()) ? false : parsed.getMonth() === index;
      }).reduce((sum, tx) => sum + txAmount(tx), 0);
      return { label, value };
    });
    const max = Math.max(1, ...totals.map((item) => item.value));
    return totals.map((item) => ({ ...item, ratio: item.value / max }));
  }

  function chartHead(title) {
    return el('div', { className: 'chart-head' }, [
      el('div', { className: 'section-title', text: title }),
      el('div', { className: 'period-tabs' }, [el('span', { text: '6B' }), el('span', { text: '1T' })]),
    ]);
  }

  function lineChart(buckets) {
    const points = buckets.map((bucket, index) => `${10 + index * 56},${96 - bucket.ratio * 72}`);
    const path = points.join(' ');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'line-chart');
    svg.setAttribute('viewBox', '0 0 300 110');
    const fill = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    fill.setAttribute('class', 'fill');
    fill.setAttribute('d', `M${path} L290 104 L10 104 Z`);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    line.setAttribute('class', 'line');
    line.setAttribute('d', `M${path}`);
    svg.append(fill, line);
    return svg;
  }

  function rewardsScreen() {
    return el('section', { className: 'screen is-active' }, [
      state.admin ? el('button', { className: 'add-btn', type: 'button', onclick: () => rewardForm() }, [icon('ti-gift'), document.createTextNode('Tambah Reward')]) : el('div'),
      ...(state.rewards.length ? state.rewards.map(rewardCard) : [empty('Belum ada reward.')]),
    ]);
  }

  function settingsScreen() {
    return el('section', { className: 'screen is-active' }, [
      el('div', { className: 'settings-section', text: 'Operasional' }),
      settingsCard([
        ['ti-cash-register', 'POS', `${state.transactions.filter((tx) => tx.source === 'pos').length} transaksi POS masuk CRM`],
        ['ti-tools-kitchen-2', 'KDS', 'Order selesai tetap dibaca dari transaksi paid POS'],
        ['ti-building-store', 'Backoffice', 'Catalog, outlet, staff, dan role memakai sesi yang sama'],
      ]),
      el('div', { className: 'settings-section', text: 'CRM' }),
      settingsCard([
        ['ti-users', 'NashtyPeople', `${state.customers.length} pelanggan aktif`],
        ['ti-gift', 'Rewards', `${state.rewards.length} reward tersedia`],
        ['ti-coins', 'Point Ledger', `${state.points.length} mutasi poin`],
      ]),
    ]);
  }

  function settingsCard(items) {
    return el('div', { className: 'settings-card' }, items.map(([iconName, title, sub]) => el('div', { className: 'setting-item' }, [
      el('div', { className: 'setting-icon' }, [icon(iconName)]),
      el('div', { className: 'customer-info' }, [el('div', { className: 'setting-title', text: title }), el('div', { className: 'muted', text: sub })]),
    ])));
  }

  function segmentsScreen() {
    const tiers = [
      ['VIP', 'var(--go)', 1000000],
      ['Medium', 'var(--gr)', 300000],
      ['Casual', 'var(--or)', 0],
    ];
    return el('section', { className: 'screen is-active' }, [
      el('div', { className: 'settings-card' }, tiers.map(([label, color, min]) => el('div', { className: 'seg-row' }, [
        el('span', { className: 'seg-dot', style: `background:${color}` }),
        el('input', { className: 'seg-input', value: label, readonly: 'readonly', 'aria-label': label }),
        el('input', { className: 'seg-input seg-num', value: min, readonly: 'readonly', 'aria-label': `Minimum ${label}` }),
      ]))),
      empty('Segmentasi dihitung otomatis dari spending dan frekuensi transaksi.'),
    ]);
  }

  function memberScreen() {
    const customer = selectedCustomer();
    return el('section', { className: 'screen is-active' }, [
      el('div', { className: 'gold-card' }, [
        el('div', { className: 'gold-label', text: 'NASHTY MEMBER' }),
        el('div', { className: 'gold-value', text: customer ? `${finite(customer.points)} pts` : '0 pts' }),
        el('div', { className: 'gold-sub', text: customer ? customerName(customer) : 'NashtyPeople' }),
      ]),
      el('button', { className: 'add-btn', type: 'button', onclick: () => window.location.assign('/member/') }, [icon('ti-device-mobile'), document.createTextNode('Buka Halaman Member')]),
      ...(state.rewards.slice(0, 3).length ? state.rewards.slice(0, 3).map(rewardCard) : [empty('Reward akan tampil di member page.')]),
    ]);
  }

  function currentScreen() {
    const map = {
      dashboard: dashboardScreen,
      customers: customersScreen,
      profile: profileScreen,
      'add-transaction': addTransactionScreen,
      transactions: transactionsScreen,
      analytics: analyticsScreen,
      rewards: rewardsScreen,
      settings: settingsScreen,
      segments: segmentsScreen,
      member: memberScreen,
    };
    return (map[state.tab] || dashboardScreen)();
  }

  function render() {
    const active = screens.find(([id]) => id === state.tab) || screens[0];
    app.replaceChildren(
      el('aside', { className: 'sidebar' }, [
        el('div', { className: 'brand' }, [
          el('div', { className: 'brand-mark', 'aria-label': 'NASHTY CRM' }, [icon('ti-users-group'), el('span', { className: 'brand-fallback', text: 'N' })]),
          el('div', { className: 'brand-name', text: 'NASHTY CRM' }),
        ]),
        el('nav', { className: 'nav', 'aria-label': 'CRM screens' }, screens.map(([id, label, iconName]) => el('button', {
          type: 'button',
          className: id === state.tab ? 'nav-btn is-active' : 'nav-btn',
          onclick: () => setTab(id),
        }, [icon(iconName), document.createTextNode(label)]))),
        el('div', { className: 'staff' }, [el('div', { className: 'avatar', text: 'N' }), el('div', {}, [el('div', { className: 'staff-name', text: 'NASHTY Staff' }), el('div', { className: 'staff-role', text: state.admin ? 'Manager' : 'Cashier' })])]),
      ]),
      el('main', { className: 'main' }, [
        el('header', { className: 'topbar' }, [
          el('div', { className: 'title', text: active[1] }),
          el('a', { className: 'top-btn', href: '/pos/', title: 'POS', 'aria-label': 'POS' }, [icon('ti-cash-register', 'POS')]),
          el('a', { className: 'top-btn', href: '/kds/', title: 'KDS', 'aria-label': 'KDS' }, [icon('ti-tools-kitchen-2', 'KDS')]),
          el('a', { className: 'top-btn', href: '/backoffice/', title: 'Backoffice', 'aria-label': 'Backoffice' }, [icon('ti-building-store', 'BO')]),
          el('button', { className: 'top-btn primary', type: 'button', title: 'Refresh', 'aria-label': 'Refresh', onclick: load }, [icon('ti-refresh', 'R')]),
        ]),
        currentScreen(),
      ]),
    );
  }

  function field(name, label, options = {}) {
    const tag = options.tag || 'input';
    const control = el(tag, { name, id: `field-${name}`, ...options.attributes });
    return el('label', { className: options.wide ? 'field wide' : 'field' }, [el('span', { text: label }), control]);
  }

  function openEditor(title, controls, action, values = {}) {
    document.getElementById('dialog-title').textContent = title;
    fields.replaceChildren(...controls);
    for (const [key, value] of Object.entries(values)) {
      if (form.elements[key]) form.elements[key].value = value ?? '';
    }
    document.getElementById('form-error').textContent = '';
    submitAction = action;
    dialog.showModal();
  }

  async function saveEditor(event) {
    event.preventDefault();
    if (!submitAction) return;
    const save = document.getElementById('save');
    save.disabled = true;
    try {
      await submitAction(Object.fromEntries(new FormData(form)));
      dialog.close();
      await load();
      R.notify('Berhasil disimpan', 'success');
    } catch (error) {
      document.getElementById('form-error').textContent = error.message || 'Gagal menyimpan';
    } finally {
      save.disabled = false;
    }
  }

  function customerForm(customer = {}) {
    openEditor(customer.id ? 'Edit NashtyPeople' : 'Tambah NashtyPeople', [
      field('name', 'Nama', { attributes: { required: 'required', maxlength: '160' } }),
      field('phone', 'WhatsApp', { attributes: { maxlength: '32' } }),
      field('email', 'Email', { attributes: { type: 'email', maxlength: '254' } }),
      field('region', 'Region'),
      field('city', 'Kota'),
      field('tags', 'Tags', { wide: true }),
      field('notes', 'Catatan', { tag: 'textarea', wide: true, attributes: { maxlength: '1000' } }),
    ], (data) => R.action('crm.saveCustomer', {
      ...data,
      id: customer.id,
      tags: String(data.tags || '').split(',').map((value) => value.trim()).filter(Boolean),
    }), { ...customer, name: customerName(customer), tags: Array.isArray(customer.tags) ? customer.tags.join(', ') : '' });
  }

  function transactionForm(customerId = '', amount = '') {
    const select = el('select', { name: 'customerId', required: 'required' }, [el('option', { value: '', text: 'Pilih pelanggan' })]);
    for (const customer of state.customers) select.append(el('option', { value: customer.id, text: customerName(customer) }));
    openEditor('Catat Transaksi', [
      el('label', { className: 'field wide' }, [el('span', { text: 'Pelanggan' }), select]),
      field('receiptNumber', 'Nomor receipt', { attributes: { required: 'required', maxlength: '100', value: `CRM-${Date.now()}` } }),
      field('amount', 'Nominal', { attributes: { required: 'required', type: 'number', min: '0', step: '1' } }),
      field('notes', 'Catatan', { tag: 'textarea', wide: true }),
    ], (data) => R.action('crm.recordTransaction', { ...data, amount: Number(data.amount) }), { customerId, amount });
  }

  function rewardForm(reward = {}) {
    openEditor(reward.id ? 'Edit Reward' : 'Tambah Reward', [
      field('title', 'Nama reward', { attributes: { required: 'required', maxlength: '160' } }),
      field('pointsRequired', 'Poin', { attributes: { required: 'required', type: 'number', min: '0', step: '1' } }),
      field('stock', 'Stok', { attributes: { type: 'number', min: '0', step: '1' } }),
      field('hppCost', 'HPP', { attributes: { type: 'number', min: '0', step: '1' } }),
      field('description', 'Deskripsi', { tag: 'textarea', wide: true, attributes: { maxlength: '500' } }),
    ], (data) => R.action('crm.saveReward', {
      ...data,
      id: reward.id,
      pointsRequired: Number(data.pointsRequired),
      stock: Number(data.stock || 0),
      hppCost: Number(data.hppCost || 0),
      isActive: true,
      isUnlimited: Number(data.stock || 0) === 0,
    }), {
      title: reward.title || reward.name,
      pointsRequired: reward.points_required ?? reward.pointsRequired,
      stock: reward.stock,
      hppCost: reward.hpp_cost ?? reward.hppCost,
      description: reward.description,
    });
  }

  async function remove(action, id, label) {
    if (!confirm(`Hapus ${label}?`)) return;
    await R.action(action, { id });
    await load();
    R.notify('Berhasil dihapus', 'success');
  }

  async function load() {
    app.classList.add('loading');
    try {
      const actions = ['crm.dashboard', 'crm.listCustomers', 'crm.listTransactions', 'crm.listRewards', 'crm.listPointTransactions'];
      const [summary, customers, transactions, rewards, points] = await Promise.all(actions.map((action) => R.action(action)));
      state.summary = summary || {};
      state.customers = customers.items || customers.list || [];
      state.transactions = transactions.items || transactions.list || [];
      state.rewards = rewards.items || rewards.list || [];
      state.points = points.items || points.list || [];
      if (!state.selectedCustomerId && state.customers[0]) state.selectedCustomerId = state.customers[0].id;
      render();
    } catch (error) {
      R.notify(error.message || 'Gagal memuat CRM', 'error');
      render();
    } finally {
      app.classList.remove('loading');
      app.setAttribute('aria-busy', 'false');
    }
  }

  form.addEventListener('submit', saveEditor);
  document.getElementById('close-dialog').addEventListener('click', () => dialog.close());
  document.getElementById('cancel-dialog').addEventListener('click', () => dialog.close());

  (async () => {
    const role = await R.requireStaff();
    state.admin = role === 'manager' || role === 'owner';
    await load();
  })().catch((error) => {
    R.notify(error.message || 'CRM membutuhkan staff login', 'error');
    render();
  });
})();
