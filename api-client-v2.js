/**
 * NASHTY OS API Client v2.0
 * With Main Admin Authentication and Supabase Support
 * 
 * USAGE:
 * <script src="api-client-v2.js"></script>
 * 
 * Features:
 * - Main admin authentication (admin/admin)
 * - 1-hour idle session timeout
 * - Supabase cloud ready
 * - Auto-session restore
 * - Fallback to SQLite if Supabase unavailable
 */

const API_BASE = window.NashtyCloud?.enabled ? '' : window.NashtyConfig.getApiBaseUrl();
const CLOUD = window.NashtyCloud?.enabled ? window.NashtyCloud : null;
const newIdempotencyKey = () => crypto.randomUUID();
const PAYMENT_LABELS = { tunai: 'Tunai', cash: 'Tunai', qris: 'QRIS', bca: 'Debit BCA', debit: 'Debit', transfer: 'Transfer', gofood: 'GoFood', grabfood: 'GrabFood', shopee: 'ShopeeFood', shopeefood: 'ShopeeFood' };
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SESSION_IDLE_MS = 60 * 60 * 1000;
let sessionIdleTimer = null;

function readStoredJson(key, fallback) {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') || fallback;
  } catch (_) {
    return fallback;
  }
}

const storedNashtyUser = readStoredJson('nashty_user', null);
const storedNashtyOutlet = readStoredJson('nashty_outlet', null);
const storedNashtyToken = typeof localStorage !== 'undefined'
  ? localStorage.getItem('nashty_token')
  : null;

function normalizeOrderType(value) {
  return ({ 'dine-in': 'dine', takeaway: 'take', take_away: 'take' })[value] || value || 'dine';
}

function normalizeOrderTypeForWrite(value) {
  return ({ dine: 'dine-in', take: 'takeaway', shopee: 'shopeefood' })[value] || value || 'dine-in';
}

function normalizePaymentLabel(value) {
  return PAYMENT_LABELS[String(value || '').trim().toLowerCase()] || (value && window.NashtyPayments?.label(value)) || value;
}

function normalizePaymentMethodForWrite(value) {
  return ({ cash: 'tunai', shopee: 'shopee' })[String(value || '').trim().toLowerCase()] || value;
}

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function isoOrNow(value) {
  const date = new Date(value || Date.now());
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function normalizeShiftMoney(value) {
  return Math.max(0, numberOrZero(value));
}

function terminalShiftActiveError(conflict = {}) {
  const staffName = conflict.staffName || 'kasir sebelumnya';
  const error = new Error(
    conflict.message || `Terminal masih memiliki shift aktif atas nama ${staffName}. Ganti ke kasir tersebut untuk mengakhiri shift, atau minta manager mengambil alih.`
  );
  error.code = 'TERMINAL_SHIFT_ACTIVE';
  error.terminalConflict = conflict;
  return error;
}

function normalizeShiftReportForUi(report, shiftSnapshot = {}) {
  return {
    ...shiftSnapshot,
    ...report,
    id: report.shiftId ?? report.shift_id ?? shiftSnapshot.id ?? shiftSnapshot.shiftId,
    shiftId: report.shiftId ?? report.shift_id ?? shiftSnapshot.shiftId ?? shiftSnapshot.id,
    user_name: report.user_name ?? report.userName ?? report.cashier_name ?? report.cashierName ?? shiftSnapshot.user_name ?? shiftSnapshot.userName ?? API.session.user?.name,
    userName: report.userName ?? report.user_name ?? report.cashierName ?? report.cashier_name ?? shiftSnapshot.userName ?? shiftSnapshot.user_name ?? API.session.user?.name,
    cashier_name: report.cashier_name ?? report.cashierName ?? shiftSnapshot.cashier_name ?? shiftSnapshot.cashierName ?? API.session.user?.name,
    cashierName: API.session.user?.name ?? report.cashierName ?? report.cashier_name ?? shiftSnapshot.cashierName ?? shiftSnapshot.cashier_name,
    outlet_name: report.outlet_name ?? report.outletName ?? shiftSnapshot.outlet_name ?? shiftSnapshot.outletName ?? storedNashtyOutlet?.name,
    outletName: report.outletName ?? report.outlet_name ?? shiftSnapshot.outletName ?? shiftSnapshot.outlet_name ?? storedNashtyOutlet?.name,
    started_at: report.started_at ?? report.startedAt ?? shiftSnapshot.started_at ?? shiftSnapshot.startedAt,
    startedAt: report.startedAt ?? report.started_at ?? shiftSnapshot.startedAt ?? shiftSnapshot.started_at,
    ended_at: report.ended_at ?? report.endedAt ?? new Date().toISOString(),
    endedAt: report.endedAt ?? report.ended_at ?? new Date().toISOString(),
    opening_cash: normalizeShiftMoney(report.opening_cash ?? report.openingCash ?? shiftSnapshot.opening_cash ?? shiftSnapshot.openingCash),
    openingCash: normalizeShiftMoney(report.openingCash ?? report.opening_cash ?? shiftSnapshot.openingCash ?? shiftSnapshot.opening_cash),
    petty_cash: normalizeShiftMoney(report.petty_cash ?? report.pettyCash ?? shiftSnapshot.petty_cash ?? shiftSnapshot.pettyCash),
    pettyCash: normalizeShiftMoney(report.pettyCash ?? report.petty_cash ?? shiftSnapshot.pettyCash ?? shiftSnapshot.petty_cash),
    closing_cash: normalizeShiftMoney(report.closing_cash ?? report.closingCash ?? report.closingCash ?? shiftSnapshot.closing_cash ?? shiftSnapshot.closingCash),
    closingCash: normalizeShiftMoney(report.closingCash ?? report.closing_cash ?? report.closingCash ?? shiftSnapshot.closingCash ?? shiftSnapshot.closing_cash),
    expected_cash: normalizeShiftMoney(report.expected_cash ?? report.expectedCash ?? shiftSnapshot.expected_cash ?? shiftSnapshot.expectedCash),
    expectedCash: normalizeShiftMoney(report.expectedCash ?? report.expected_cash ?? shiftSnapshot.expectedCash ?? shiftSnapshot.expected_cash),
  };
}

function normalizeNullableShiftMoney(value) {
  return value === null || value === undefined ? null : normalizeShiftMoney(value);
}

function normalizeShiftHistoryForUi(row = {}) {
  const openedBy = row.opened_by || row.openedBy || {};
  const closedBy = row.closed_by || row.closedBy || {};
  const shiftId = row.shift_id ?? row.shiftId ?? row.id;
  const openingCash = normalizeShiftMoney(row.opening_cash ?? row.openingCash);
  const pettyCash = normalizeShiftMoney(row.remaining_petty_cash ?? row.remainingPettyCash ?? row.petty_cash ?? row.pettyCash);
  const paymentBreakdown = row.payment_breakdown || row.paymentBreakdown || {};
  const cashCollected = normalizeShiftMoney(row.cash_collected ?? row.cashCollected ?? paymentBreakdown.tunai);
  const expectedCash = normalizeNullableShiftMoney(row.expected_cash ?? row.expectedCash);
  const actualClosingCash = normalizeNullableShiftMoney(row.actual_closing_cash ?? row.actualClosingCash ?? row.closing_cash ?? row.closingCash);
  const variance = actualClosingCash === null || expectedCash === null
    ? null
    : normalizeNullableShiftMoney(row.variance);
  return {
    ...row,
    id: shiftId,
    shift_id: shiftId,
    shiftId,
    status: row.status || 'closed',
    report_status: row.report_status || row.reportStatus || 'snapshot',
    reportStatus: row.reportStatus || row.report_status || 'snapshot',
    outlet_id: row.outlet_id ?? row.outletId,
    outletId: row.outletId ?? row.outlet_id,
    outlet_name: row.outlet_name ?? row.outletName ?? storedNashtyOutlet?.name ?? 'Outlet',
    outletName: row.outletName ?? row.outlet_name ?? storedNashtyOutlet?.name ?? 'Outlet',
    terminal_device_id: row.terminal_device_id ?? row.terminalDeviceId ?? null,
    terminalDeviceId: row.terminalDeviceId ?? row.terminal_device_id ?? null,
    staff_id: row.staff_id ?? row.staffId ?? openedBy.id ?? closedBy.id ?? null,
    staffId: row.staffId ?? row.staff_id ?? openedBy.id ?? closedBy.id ?? null,
    user_name: row.user_name ?? row.userName ?? row.staff_name ?? row.staffName ?? closedBy.name ?? openedBy.name ?? 'Kasir',
    userName: row.userName ?? row.user_name ?? row.staffName ?? row.staff_name ?? closedBy.name ?? openedBy.name ?? 'Kasir',
    staff_name: row.staff_name ?? row.staffName ?? closedBy.name ?? openedBy.name ?? 'Kasir',
    staffName: row.staffName ?? row.staff_name ?? closedBy.name ?? openedBy.name ?? 'Kasir',
    opened_by: { id: openedBy.id ?? row.staff_id ?? row.staffId ?? null, name: openedBy.name || row.opened_by_name || row.openedByName || row.user_name || row.userName || 'Kasir' },
    openedBy: { id: openedBy.id ?? row.staff_id ?? row.staffId ?? null, name: openedBy.name || row.openedByName || row.opened_by_name || row.userName || row.user_name || 'Kasir' },
    closed_by: closedBy.id || closedBy.name ? { id: closedBy.id ?? null, name: closedBy.name || 'Kasir' } : null,
    closedBy: closedBy.id || closedBy.name ? { id: closedBy.id ?? null, name: closedBy.name || 'Kasir' } : null,
    started_at: row.started_at ?? row.startedAt ?? row.opened_at ?? row.openedAt ?? null,
    startedAt: row.startedAt ?? row.started_at ?? row.openedAt ?? row.opened_at ?? null,
    ended_at: row.ended_at ?? row.endedAt ?? row.closed_at ?? row.closedAt ?? null,
    endedAt: row.endedAt ?? row.ended_at ?? row.closedAt ?? row.closed_at ?? null,
    order_count: normalizeShiftMoney(row.order_count ?? row.orderCount),
    orderCount: normalizeShiftMoney(row.orderCount ?? row.order_count),
    paid_order_count: normalizeShiftMoney(row.paid_order_count ?? row.paidOrderCount ?? row.order_count ?? row.orderCount),
    paidOrderCount: normalizeShiftMoney(row.paidOrderCount ?? row.paid_order_count ?? row.orderCount ?? row.order_count),
    open_bill_count: normalizeShiftMoney(row.open_bill_count ?? row.openBillCount),
    openBillCount: normalizeShiftMoney(row.openBillCount ?? row.open_bill_count),
    void_count: normalizeShiftMoney(row.void_count ?? row.voidCount),
    voidCount: normalizeShiftMoney(row.voidCount ?? row.void_count),
    gross_sales: normalizeShiftMoney(row.gross_sales ?? row.grossSales),
    grossSales: normalizeShiftMoney(row.grossSales ?? row.gross_sales),
    total_discount: normalizeShiftMoney(row.total_discount ?? row.totalDiscount),
    totalDiscount: normalizeShiftMoney(row.totalDiscount ?? row.total_discount),
    total_tax: normalizeShiftMoney(row.total_tax ?? row.totalTax),
    totalTax: normalizeShiftMoney(row.totalTax ?? row.total_tax),
    total_service_charge: normalizeShiftMoney(row.total_service_charge ?? row.totalServiceCharge),
    totalServiceCharge: normalizeShiftMoney(row.totalServiceCharge ?? row.total_service_charge),
    refund_total: normalizeShiftMoney(row.refund_total ?? row.refundTotal),
    refundTotal: normalizeShiftMoney(row.refundTotal ?? row.refund_total),
    net_collected: normalizeShiftMoney(row.net_collected ?? row.netCollected ?? row.total_sales ?? row.totalSales),
    netCollected: normalizeShiftMoney(row.netCollected ?? row.net_collected ?? row.totalSales ?? row.total_sales),
    booked_sales: normalizeShiftMoney(row.booked_sales ?? row.bookedSales),
    bookedSales: normalizeShiftMoney(row.bookedSales ?? row.booked_sales),
    total_sales: normalizeShiftMoney(row.total_sales ?? row.totalSales ?? row.net_collected ?? row.netCollected ?? row.booked_sales ?? row.bookedSales),
    totalSales: normalizeShiftMoney(row.totalSales ?? row.total_sales ?? row.netCollected ?? row.net_collected ?? row.bookedSales ?? row.booked_sales),
    payment_breakdown: paymentBreakdown,
    paymentBreakdown,
    opening_cash: openingCash,
    openingCash,
    remaining_petty_cash: pettyCash,
    remainingPettyCash: pettyCash,
    petty_cash: pettyCash,
    pettyCash,
    cash_collected: cashCollected,
    cashCollected,
    expected_cash: expectedCash,
    expectedCash,
    actual_closing_cash: actualClosingCash,
    actualClosingCash,
    closing_cash: actualClosingCash,
    closingCash: actualClosingCash,
    variance,
  };
}

function localDateKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

// Business days follow WIB, whatever time zone the database or browser uses.
const wibDay = (value = Date.now()) => new Date(new Date(value).getTime() + 7 * 3600000).toISOString().slice(0, 10);
const wibDayStart = (day) => new Date(`${day}T00:00:00.000+07:00`).toISOString();
const wibDayEnd = (day) => new Date(`${day}T23:59:59.999+07:00`).toISOString();

// The API returns at most 1,000 rows per request, so longer results are read page by page.
async function allRows(buildQuery) {
  const rows = [];
  for (;;) {
    const { data, error } = await buildQuery().order('created_at').order('id').range(rows.length, rows.length + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if ((data || []).length < 1000) return rows;
  }
}

function dashboardChartDays(range) {
  return range === 'today' ? 2 : range === 'all' ? 30 : range === '30d' ? 30 : 7;
}

function dashboardCustomChartDays(dateFrom, dateTo) {
  const from = new Date(`${dateFrom || dateTo || localDateKey(new Date())}T00:00:00`);
  const to = new Date(`${dateTo || dateFrom || localDateKey(new Date())}T00:00:00`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return 7;
  const diff = Math.floor((to - from) / 86400000) + 1;
  return Math.min(Math.max(diff, 1), 60);
}

function dashboardChartDates(range, dateTo, dateFrom) {
  const end = new Date(`${dateTo || localDateKey(new Date())}T00:00:00`);
  const safeEnd = Number.isNaN(end.getTime()) ? new Date() : end;
  const dates = [];
  const days = range === 'custom' ? dashboardCustomChartDays(dateFrom, dateTo) : dashboardChartDays(range);
  for (let i = days - 1; i >= 0; i -= 1) {
    const day = new Date(safeEnd);
    day.setDate(safeEnd.getDate() - i);
    dates.push(localDateKey(day));
  }
  return dates;
}

function dashboardChartRange(url) {
  const dates = dashboardChartDates(url.searchParams.get('range'), url.searchParams.get('dateTo'), url.searchParams.get('dateFrom'));
  return {
    dates,
    from: wibDayStart(dates[0]),
    to: wibDayEnd(dates[dates.length - 1])
  };
}

function cloudOrderCashierName(order, staffNames = new Map()) {
  const staffId = order.staff_id || order.staffId || order.user_id || order.userId;
  const activeUser = API.session?.user;
  return order.cashier_name
    || order.cashierName
    || order.staff_name
    || order.staffName
    || staffNames.get(staffId)
    || (staffId && activeUser?.id === staffId ? activeUser.name : '')
    || 'Kasir';
}

function normalizeCloudOrder(order, staffNames = new Map()) {
  const payments = Array.isArray(order.payments) ? order.payments : [];
  const payment = payments[0] || {};
  return {
    ...order,
    order_number: order.order_number || '#0000',
    order_type: normalizeOrderType(order.order_type),
    created_at: isoOrNow(order.created_at),
    cashier_name: cloudOrderCashierName(order, staffNames),
    payment_method: normalizePaymentLabel(order.payment_method) || normalizePaymentLabel(payment.method) || 'Belum dibayar',
    subtotal: numberOrZero(order.subtotal),
    discount: numberOrZero(order.discount),
    tax: numberOrZero(order.tax),
    taxRateBps: order.tax_rate_bps,
    service_charge: numberOrZero(order.service_charge),
    serviceChargeRateBps: order.service_charge_rate_bps,
    total: numberOrZero(order.total),
    guest_count: numberOrZero(order.guest_count),
    guestCount: numberOrZero(order.guest_count ?? order.guestCount),
    items: (order.order_items || order.items || []).map((item) => ({
      ...item,
      id: item.id,
      product_id: item.product_id,
      name: item.name || item.product_name || 'Item',
      product_name: item.product_name || item.name || 'Item',
      quantity: numberOrZero(item.quantity) || 1,
      unit_price: numberOrZero(item.unit_price ?? item.price),
      modifier_names: item.modifier_names || ''
    }))
  };
}

async function cloudSettings() {
  const [settingsResult, outletResult] = await Promise.all([
    CLOUD.client.from('settings').select('key,value,outlet_id').or(`outlet_id.is.null,outlet_id.eq.${API.session.outletId}`),
    API.session.outletId
      ? CLOUD.client.from('outlets').select('tax_enabled,tax_rate_bps,service_charge_enabled,service_charge_rate_bps').eq('id', API.session.outletId).maybeSingle()
      : { data: null, error: null },
  ]);
  if (settingsResult.error) throw settingsResult.error;
  if (outletResult.error) throw outletResult.error;
  const settings = applyCloudOutletFeeSettings(mergeCloudSettings(settingsResult.data || []), outletResult.data);
  // The void PIN itself is never sent to the browser; only whether one is set.
  delete settings.voidPin;
  try {
    const { data: voidPinSet, error: voidPinError } = await CLOUD.client.rpc('void_pin_configured');
    if (!voidPinError) settings.voidPinSet = Boolean(voidPinSet);
  } catch (_) {}
  window.NashtyPayments?.remember(settings.paymentMethods);
  return { success: true, settings, paymentMethods: Array.isArray(settings.paymentMethods) ? settings.paymentMethods : [] };
}

function mergeCloudSettings(rows) {
  const settings = {};
  for (const entry of rows || []) {
    if (entry.outlet_id === null || entry.outlet_id === undefined) settings[entry.key] = entry.value;
  }
  for (const entry of rows || []) {
    if (entry.outlet_id === API.session.outletId) settings[entry.key] = entry.value;
  }
  return settings;
}

function applyCloudOutletFeeSettings(settings, outlet) {
  if (!outlet) return settings;
  return {
    ...settings,
    taxEnabled: Boolean(outlet.tax_enabled),
    taxRate: numberOrZero(outlet.tax_rate_bps) / 100,
    serviceChargeEnabled: Boolean(outlet.service_charge_enabled),
    serviceCharge: numberOrZero(outlet.service_charge_rate_bps) / 100,
  };
}

async function normalizeCloudOrders(orders) {
  const rows = Array.isArray(orders) ? orders : [];
  const staffIds = [...new Set(rows.map((order) => order.staff_id || order.staffId || order.user_id || order.userId).filter(Boolean))];
  let staffNames = new Map();

  if (staffIds.length) {
    const { data, error } = await CLOUD.client.from('staff_profiles').select('id,name').in('id', staffIds);
    if (error) console.warn('Gagal memuat nama kasir untuk riwayat POS:', error);
    else staffNames = new Map((data || []).map((staff) => [staff.id, staff.name]));
  }

  const voids = await cloudVoidRecords(rows);
  if (voids.size) {
    const missing = [...new Set([...voids.values()].map((entry) => entry.requested_by_staff_id).filter((id) => id && !staffNames.has(id)))];
    if (missing.length) {
      const { data, error } = await CLOUD.client.from('staff_profiles').select('id,name').in('id', missing);
      if (!error) for (const staff of data || []) staffNames.set(staff.id, staff.name);
    }
  }
  return rows.map((order) => {
    const normalized = normalizeCloudOrder(order, staffNames);
    const entry = voids.get(order.id);
    if (entry) {
      normalized.void_by_name = staffNames.get(entry.requested_by_staff_id) || '';
      normalized.void_reason = entry.reason || '';
    }
    return normalized;
  });
}

// Who voided each voided order, from the refunds table. A failed read only hides the names.
async function cloudVoidRecords(rows) {
  const voidedIds = rows.filter((order) => order.order_status === 'voided').map((order) => order.id).filter(Boolean);
  const records = new Map();
  if (!voidedIds.length || !CLOUD?.client) return records;
  const { data, error } = await CLOUD.client.from('refunds')
    .select('order_id,kind,reason,requested_by_staff_id,created_at')
    .in('order_id', voidedIds).eq('kind', 'void');
  if (error) { console.warn('Gagal memuat pelaku void:', error); return records; }
  for (const entry of data || []) records.set(entry.order_id, entry);
  return records;
}

async function cloudDashboard(url) {
  const range = cloudDateRange(url);
  const data = await allRows(() => {
    let query = CLOUD.client.from('orders').select('id,total,subtotal,discount,order_type,order_status,created_at,order_items(product_id,product_name,quantity,unit_price,unit_cost)');
    if (range?.from) query = query.gte('created_at', range.from);
    if (range?.to) query = query.lte('created_at', range.to);
    if (API.session.outletId) query = query.eq('outlet_id', API.session.outletId);
    return query;
  });
  const orders = (data || []).filter((order) => !['voided', 'cancelled'].includes(order.order_status));
  const productIds = [...new Set(orders.flatMap((order) => (order.order_items || []).map((item) => item.product_id).filter(Boolean)))];
  const costByProduct = await cloudProductCostMap(productIds);
  const netRevenue = orders.reduce((sum, order) => sum + numberOrZero(order.total), 0);
  const totalOrders = orders.length;
  const top = new Map();
  const byType = new Map();
  let totalCogs = 0;
  for (const order of orders) {
    const type = order.order_type || 'dine-in';
    const typeRow = byType.get(type) || { order_type: type, count: 0, total_sales: 0 };
    typeRow.count += 1; typeRow.total_sales += numberOrZero(order.total); byType.set(type, typeRow);
    for (const item of order.order_items || []) {
      const key = item.product_name || 'Item';
      const qty = numberOrZero(item.quantity);
      const unitPrice = numberOrZero(item.unit_price);
      const unitCost = numberOrZero(item.unit_cost) || costByProduct.get(item.product_id) || Math.round(unitPrice * 0.45);
      totalCogs += unitCost * qty;
      const row = top.get(key) || { product_name: key, name: key, total_qty: 0, total_sales: 0 };
      row.total_qty += qty;
      row.total_sales += qty * unitPrice;
      top.set(key, row);
    }
  }
  return {
    success: true,
    data: {
      totalOrders,
      netRevenue,
      grossRevenue: orders.reduce((sum, order) => sum + numberOrZero(order.subtotal), 0),
      averageOrderValue: totalOrders ? Math.round(netRevenue / totalOrders) : 0,
      growth: 0,
      totalCollected: netRevenue,
      totalCogs: Math.round(totalCogs),
      topProducts: [...top.values()].sort((a, b) => b.total_qty - a.total_qty).slice(0, 10),
      salesByType: [...byType.values()].sort((a, b) => b.total_sales - a.total_sales),
    }
  };
}

async function cloudWeeklyChart(url) {
  const chartRange = dashboardChartRange(url);
  const data = await allRows(() => {
    const query = CLOUD.client.from('orders').select('total,order_status,created_at').gte('created_at', chartRange.from).lte('created_at', chartRange.to);
    return API.session.outletId ? query.eq('outlet_id', API.session.outletId) : query;
  });
  const revenueByDay = new Map();
  for (const order of data || []) {
    if (['voided', 'cancelled'].includes(order.order_status)) continue;
    const day = wibDay(order.created_at);
    revenueByDay.set(day, (revenueByDay.get(day) || 0) + numberOrZero(order.total));
  }
  return {
    success: true,
    data: chartRange.dates.map((date) => ({
      date,
      dayName: new Date(`${date}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'short' }),
      revenue: revenueByDay.get(date) || 0
    }))
  };
}

function nowMs() {
  return Date.now();
}

function stampSession(session) {
  return { ...session, lastActiveAt: nowMs() };
}

function sessionIdleExpired(saved) {
  const lastActiveAt = Number(saved?.lastActiveAt || Date.parse(saved?.timestamp || ''));
  return !Number.isFinite(lastActiveAt) || nowMs() - lastActiveAt > SESSION_IDLE_MS;
}

function hasSessionTimestamp(saved) {
  const lastActiveAt = Number(saved?.lastActiveAt || Date.parse(saved?.timestamp || ''));
  return Number.isFinite(lastActiveAt);
}

function writeSession(key, session) {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(key, JSON.stringify(stampSession(session)));
  scheduleSessionIdleCheck();
}

function touchStoredSessions() {
  if (typeof localStorage === 'undefined') return;
  for (const key of ['nashty_main_session', 'nashty_session']) {
    const saved = readStoredJson(key, null);
    if (saved) localStorage.setItem(key, JSON.stringify(stampSession(saved)));
  }
  scheduleSessionIdleCheck();
}

function clearExpiredStoredSessions() {
  const main = readStoredJson('nashty_main_session', null);
  const staff = readStoredJson('nashty_session', null);
  if (main && !hasSessionTimestamp(main)) writeSession('nashty_main_session', main);
  else if (main && sessionIdleExpired(main)) API.mainAuth.logout();
  if (staff && !hasSessionTimestamp(staff)) writeSession('nashty_session', staff);
  else if (staff && sessionIdleExpired(staff)) API.auth.logout();
}

function scheduleSessionIdleCheck() {
  if (sessionIdleTimer) clearTimeout(sessionIdleTimer);
  const sessions = ['nashty_main_session', 'nashty_session'].map((key) => readStoredJson(key, null)).filter(Boolean);
  if (!sessions.length) return;
  const dueAt = Math.min(...sessions.map((session) => Number(session.lastActiveAt || Date.parse(session.timestamp || '')) + SESSION_IDLE_MS));
  sessionIdleTimer = setTimeout(() => {
    clearExpiredStoredSessions();
    scheduleSessionIdleCheck();
  }, Math.max(1000, dueAt - nowMs()));
}

function initSessionIdleTracking() {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  for (const eventName of ['click', 'keydown', 'pointerdown', 'touchstart']) {
    window.addEventListener(eventName, touchStoredSessions, { passive: true });
  }
  scheduleSessionIdleCheck();
}

async function cloudCustomerAnalytics(url) {
  const range = cloudDateRange(url);
  const chartRange = dashboardChartRange(url);
  const rangeName = url.searchParams.get('range');
  const data = await allRows(() => {
    let query = CLOUD.client.from('orders')
      .select('id,total,guest_count,order_type,order_status,payment_status,created_at,customer_phone')
      .is('deleted_at', null);
    if (rangeName !== 'all') query = query.gte('created_at', chartRange.from).lte('created_at', chartRange.to);
    if (API.session.tenantId) query = query.eq('tenant_id', API.session.tenantId);
    if (API.session.outletId) query = query.eq('outlet_id', API.session.outletId);
    return query;
  });
  const orders = data.filter(isRevenueOrder);
  const daily = new Map();
  const byOrderType = new Map();
  let totalCustomers = 0;
  let totalSales = 0;
  let memberOrders = 0;
  for (const order of orders) {
    const inSummaryRange = (!range?.from || order.created_at >= range.from) && (!range?.to || order.created_at <= range.to);
    const customers = numberOrZero(order.guest_count);
    const revenue = numberOrZero(order.total);
    const date = wibDay(order.created_at);
    const type = order.order_type || 'lainnya';
    if (inSummaryRange) {
      totalCustomers += customers;
      totalSales += revenue;
      if (order.customer_phone) memberOrders += 1;
    }
    const day = daily.get(date) || { date, dayName: new Date(`${date}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'short' }), order_count: 0, customers: 0, revenue: 0 };
    day.order_count += 1; day.customers += customers; day.revenue += revenue; daily.set(date, day);
    const typeRow = byOrderType.get(type) || { order_type: type, order_count: 0, customers: 0, revenue: 0 };
    if (inSummaryRange) {
      typeRow.order_count += 1; typeRow.customers += customers; typeRow.revenue += revenue; byOrderType.set(type, typeRow);
    }
  }
  const totalOrders = orders.filter((order) => (!range?.from || order.created_at >= range.from) && (!range?.to || order.created_at <= range.to)).length;
  return {
    success: true,
    data: {
      totalCustomers,
      totalOrders,
      totalSales,
      averageOrderValue: totalOrders ? Math.round(totalSales / totalOrders) : 0,
      averageSpendPerCustomer: totalCustomers ? Math.round(totalSales / totalCustomers) : 0,
      averageCustomersPerOrder: totalOrders ? Number((totalCustomers / totalOrders).toFixed(1)) : 0,
      memberOrders,
      nonMemberOrders: Math.max(0, totalOrders - memberOrders),
      daily: chartRange.dates.map((date) => daily.get(date) || { date, dayName: new Date(`${date}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'short' }), order_count: 0, customers: 0, revenue: 0 }),
      byOrderType: [...byOrderType.values()].sort((a, b) => b.customers - a.customers),
    }
  };
}

async function cloudRecentOrders(url) {
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 10, 1), 100);
  let query = CLOUD.client.from('orders')
    .select('*,order_items(*),payments(*)')
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (API.session.tenantId) query = query.eq('tenant_id', API.session.tenantId);
  if (API.session.outletId) query = query.eq('outlet_id', API.session.outletId);
  const { data, error } = await query;
  if (error) throw error;
  const orders = await normalizeCloudOrders(data || []);
  return { success: true, orders, data: orders };
}

async function cloudShiftCashPreview(shiftId) {
  const { data: shift, error: shiftError } = await CLOUD.client
    .from('shifts')
    .select('id,opening_cash,petty_cash,started_at,staff_id')
    .eq('id', shiftId)
    .maybeSingle();
  if (shiftError) throw shiftError;
  if (!shift) throw new Error('Open shift was not found');

  const { data: payments, error: paymentsError } = await CLOUD.client
    .from('payments')
    .select('amount,change_amount,method,refund_payments(amount),orders!inner(shift_id,order_status)')
    .eq('method', 'tunai')
    .eq('orders.shift_id', shiftId);
  let cashCollected = 0;
  if (!paymentsError && Array.isArray(payments)) {
    cashCollected = payments.reduce((sum, payment) => {
      const refunded = (payment.refund_payments || [])
        .reduce((refundSum, refundPayment) => refundSum + normalizeShiftMoney(refundPayment.amount), 0);
      return sum + normalizeShiftMoney(payment.amount) - normalizeShiftMoney(payment.change_amount) - refunded;
    }, 0);
  } else {
    const { data: orders, error: ordersError } = await CLOUD.client
      .from('orders')
      .select('payments(amount,change_amount,method,refund_payments(amount))')
      .eq('shift_id', shiftId)
      .not('order_status', 'in', '(voided,cancelled)');
    if (ordersError) throw (paymentsError || ordersError);
    cashCollected = (orders || []).flatMap((order) => order.payments || [])
      .filter((payment) => payment.method === 'tunai')
      .reduce((sum, payment) => {
        const refunded = (payment.refund_payments || [])
          .reduce((refundSum, refundPayment) => refundSum + normalizeShiftMoney(refundPayment.amount), 0);
        return sum + normalizeShiftMoney(payment.amount) - normalizeShiftMoney(payment.change_amount) - refunded;
      }, 0);
  }

  const openingCash = normalizeShiftMoney(shift.opening_cash);
  const pettyCash = normalizeShiftMoney(shift.petty_cash);
  // Cash given back for orders of closed shifts (kas keluar).
  let cashOut = 0;
  const { data: movements, error: movementsError } = await CLOUD.client
    .from('shift_cash_movements').select('amount').eq('shift_id', shiftId).eq('kind', 'cash_out');
  if (!movementsError) cashOut = (movements || []).reduce((sum, row) => sum + normalizeShiftMoney(row.amount), 0);
  return {
    openingCash,
    pettyCash,
    cashCollected: normalizeShiftMoney(cashCollected),
    cashOut,
    expectedCash: openingCash + cashCollected + pettyCash - cashOut,
    startedAt: shift.started_at,
    staffId: shift.staff_id,
  };
}

async function cloudCatalog(kind) {
  const table = kind === 'categories' ? 'categories' : 'products';
  let query = CLOUD.client.from(table).select('*').is('deleted_at', null).order(kind === 'categories' ? 'display_order' : 'name');
  if (API.session.tenantId) query = query.eq('tenant_id', API.session.tenantId);
  if (kind === 'categories') query = query.order('name');
  const { data, error } = await query;
  if (error) throw error;
  if (kind === 'categories') {
    const { data: products } = await CLOUD.client.from('products').select('category_id').eq('tenant_id', API.session.tenantId).is('deleted_at', null);
    const counts = new Map();
    for (const product of products || []) counts.set(product.category_id, (counts.get(product.category_id) || 0) + 1);
    return { success: true, categories: (data || []).map((category) => ({ ...category, product_count: counts.get(category.id) || 0 })) };
  }
  return { success: true, products: (data || []).map(normalizeCloudProduct) };
}

function normalizeCloudProduct(product) {
  const price = numberOrZero(product.unit_price ?? product.price);
  const cost = numberOrZero(product.cost_amount ?? product.cost);
  return {
    ...product,
    price,
    cost,
    costAmount: cost,
    margin: price - cost,
    foodCostBps: price > 0 ? Math.round(cost * 10000 / price) : 0,
    status: product.is_sold_out ? 'soldout' : product.status,
  };
}

async function cloudModifiers() {
  const [groupsResult, optionsResult, linksResult] = await Promise.all([
    CLOUD.client.from('modifier_groups').select('*').eq('tenant_id', API.session.tenantId).is('deleted_at', null).order('display_order'),
    CLOUD.client.from('modifier_options').select('*').eq('tenant_id', API.session.tenantId).is('deleted_at', null).order('display_order'),
    CLOUD.client.from('product_modifiers').select('modifier_group_id').eq('tenant_id', API.session.tenantId),
  ]);
  const failure = [groupsResult, optionsResult, linksResult].find((result) => result.error);
  if (failure) throw failure.error;
  const optionsByGroup = new Map();
  for (const option of optionsResult.data || []) {
    if (!optionsByGroup.has(option.group_id)) optionsByGroup.set(option.group_id, []);
    optionsByGroup.get(option.group_id).push({ ...option, price_adjustment: option.unit_price });
  }
  const countByGroup = new Map();
  for (const link of linksResult.data || []) countByGroup.set(link.modifier_group_id, (countByGroup.get(link.modifier_group_id) || 0) + 1);
  return {
    success: true,
    modifiers: (groupsResult.data || []).map((group) => ({
      ...group,
      type: group.selection_type,
      required: Boolean(group.is_required),
      options: optionsByGroup.get(group.id) || [],
      product_count: countByGroup.get(group.id) || 0,
    })),
  };
}

async function cloudProductCostMap(productIds = []) {
  if (!productIds.length) return new Map();
  const { data, error } = await CLOUD.client.from('products').select('id,cost_amount,unit_price').in('id', productIds);
  if (error) throw error;
  return new Map((data || []).map((product) => [product.id, numberOrZero(product.cost_amount) || Math.round(numberOrZero(product.unit_price) * 0.45)]));
}

function cloudDateRange(url) {
  if (url.searchParams.get('range') === 'all') return null;
  const from = url.searchParams.get('dateFrom');
  const to = url.searchParams.get('dateTo') || from;
  if (!from && !to) return null;
  return { from: wibDayStart(from || to), to: wibDayEnd(to) };
}

async function cloudReportOrders(url) {
  const range = cloudDateRange(url);
  return allRows(() => {
    let query = CLOUD.client.from('orders')
      .select('id,total,subtotal,discount,tax,service_charge,order_type,order_status,payment_status,created_at,staff_id,kds_auto_completed,payments(method,amount,change_amount),order_items(product_id,product_name,quantity,unit_price,unit_cost,subtotal,created_at,updated_at,kitchen_status,kds_auto_completed)')
      .is('deleted_at', null);
    if (range?.from) query = query.gte('created_at', range.from);
    if (range?.to) query = query.lte('created_at', range.to);
    if (API.session.tenantId) query = query.eq('tenant_id', API.session.tenantId);
    if (API.session.outletId) query = query.eq('outlet_id', API.session.outletId);
    return query;
  });
}

function isRevenueOrder(order) {
  return !['voided', 'cancelled'].includes(order.order_status) && order.payment_status !== 'cancelled';
}

async function cloudRefundTotal(orderIds = []) {
  let total = 0;
  // In groups, because a request cannot carry hundreds of order ids.
  for (let start = 0; start < orderIds.length; start += 100) {
    const { data, error } = await CLOUD.client.from('refunds').select('amount').eq('kind', 'refund').in('order_id', orderIds.slice(start, start + 100));
    if (error) throw error;
    total += (data || []).reduce((sum, refund) => sum + numberOrZero(refund.amount), 0);
  }
  return total;
}

async function cloudReportSales(url) {
  const orders = (await cloudReportOrders(url)).filter(isRevenueOrder);
  const totalRefund = await cloudRefundTotal(orders.map((order) => order.id).filter(Boolean));
  const summary = orders.reduce((sum, order) => {
    sum.gross_sales += numberOrZero(order.subtotal);
    sum.total_discount += numberOrZero(order.discount);
    sum.total_tax += numberOrZero(order.tax);
    sum.total_sc += numberOrZero(order.service_charge);
    sum.total_orders += 1;
    return sum;
  }, { gross_sales: 0, total_discount: 0, total_refund: totalRefund, net_sales: 0, total_tax: 0, total_sc: 0, total_collected: 0, total_orders: 0 });
  summary.net_sales = summary.gross_sales - summary.total_discount - summary.total_refund;
  summary.total_collected = summary.net_sales;
  const byType = new Map();
  const byPayment = new Map();
  for (const order of orders) {
    const type = order.order_type || 'Lainnya';
    const row = byType.get(type) || { order_type: type, order_count: 0, total_sales: 0 };
    row.order_count += 1; row.total_sales += numberOrZero(order.subtotal) - numberOrZero(order.discount); byType.set(type, row);

    const orderPayments = new Map();
    for (const payment of order.payments || []) {
      const method = normalizePaymentMethodForWrite(payment.method) || 'lainnya';
      const collected = Math.max(0, numberOrZero(payment.amount) - numberOrZero(payment.change_amount));
      orderPayments.set(method, (orderPayments.get(method) || 0) + collected);
    }
    for (const [method, collected] of orderPayments) {
      const paymentRow = byPayment.get(method) || { payment_method: method, transaction_count: 0, total_sales: 0 };
      paymentRow.transaction_count += 1;
      paymentRow.total_sales += collected;
      byPayment.set(method, paymentRow);
    }
  }
  return {
    success: true,
    data: {
      summary,
      byOrderType: [...byType.values()],
      byPaymentMethod: [...byPayment.values()].sort((a, b) => b.total_sales - a.total_sales),
    },
  };
}

async function cloudReportProducts(url) {
  const orders = (await cloudReportOrders(url)).filter(isRevenueOrder);
  const productIds = [...new Set(orders.flatMap((order) => (order.order_items || []).map((item) => item.product_id).filter(Boolean)))];
  const [costByProduct, productsResult, categoriesResult] = await Promise.all([
    cloudProductCostMap(productIds),
    productIds.length ? CLOUD.client.from('products').select('id,category_id,name,cost_amount,unit_price').in('id', productIds) : { data: [] },
    CLOUD.client.from('categories').select('id,name').eq('tenant_id', API.session.tenantId),
  ]);
  if (productsResult.error) throw productsResult.error;
  if (categoriesResult.error) throw categoriesResult.error;
  const productMeta = new Map((productsResult.data || []).map((p) => [p.id, p]));
  const categoryNames = new Map((categoriesResult.data || []).map((c) => [c.id, c.name]));
  const rows = new Map();
  for (const order of orders) for (const item of order.order_items || []) {
    const key = item.product_id || item.product_name;
    const meta = productMeta.get(item.product_id) || {};
    const qty = numberOrZero(item.quantity);
    const revenue = qty * numberOrZero(item.unit_price);
    const unitCost = numberOrZero(item.unit_cost) || costByProduct.get(item.product_id) || Math.round(numberOrZero(item.unit_price) * 0.45);
    const row = rows.get(key) || { product_name: item.product_name || meta.name || 'Item', category_name: categoryNames.get(meta.category_id) || 'Uncategorized', total_qty: 0, total_revenue: 0, total_cost: 0, unit_cost: unitCost };
    row.total_qty += qty; row.total_revenue += revenue; row.total_cost += unitCost * qty;
    row.avg_price = row.total_qty ? row.total_revenue / row.total_qty : 0;
    row.unit_cost = row.total_qty ? row.total_cost / row.total_qty : unitCost;
    rows.set(key, row);
  }
  return { success: true, data: { products: [...rows.values()].sort((a, b) => b.total_revenue - a.total_revenue) } };
}

async function cloudReportCashiers(url) {
  const orders = await cloudReportOrders(url);
  const staffIds = [...new Set(orders.map((order) => order.staff_id).filter(Boolean))];
  const { data: staff, error } = staffIds.length ? await CLOUD.client.from('staff_profiles').select('id,name').in('id', staffIds) : { data: [] };
  if (error) throw error;
  const names = new Map((staff || []).map((person) => [person.id, person.name]));
  const rows = new Map();
  for (const order of orders) {
    const key = order.staff_id || 'system';
    const row = rows.get(key) || { name: names.get(order.staff_id) || 'Admin', total_orders: 0, total_sales: 0, void_count: 0, avg_order_value: 0 };
    if (['voided', 'cancelled'].includes(order.order_status)) row.void_count += 1;
    else { row.total_orders += 1; row.total_sales += numberOrZero(order.total); }
    row.avg_order_value = row.total_orders ? row.total_sales / row.total_orders : 0;
    rows.set(key, row);
  }
  return { success: true, data: { cashiers: [...rows.values()].sort((a, b) => b.total_sales - a.total_sales) } };
}

async function cloudMenuEngineering(url) {
  const products = (await cloudReportProducts(url)).data.products;
  const avgQty = products.length ? products.reduce((s, p) => s + numberOrZero(p.total_qty), 0) / products.length : 0;
  const enriched = products.map((p) => {
    const unitCost = numberOrZero(p.unit_cost);
    const avgPrice = numberOrZero(p.avg_price);
    const profitMargin = Math.max(0, avgPrice - unitCost);
    const highQty = numberOrZero(p.total_qty) >= avgQty;
    const highMargin = profitMargin >= avgPrice * 0.5;
    const classification = highQty && highMargin ? 'star' : highQty ? 'plowhorse' : highMargin ? 'puzzle' : 'dog';
    return { ...p, unit_cost: unitCost, profit_margin: profitMargin, total_profit: profitMargin * numberOrZero(p.total_qty), classification };
  });
  const summary = { stars: 0, plowhorses: 0, puzzles: 0, dogs: 0 };
  for (const p of enriched) summary[p.classification === 'star' ? 'stars' : `${p.classification}s`] += 1;
  return { success: true, data: { products: enriched, averages: { avgQty, avgProfitMargin: 0 }, summary } };
}

async function cloudOutlets(method, url, options = {}) {
  if (method === 'GET') {
    const { data, error } = await CLOUD.client.from('outlets').select('*,staff_profiles(id)').eq('tenant_id', API.session.tenantId).is('deleted_at', null).order('name');
    if (error) throw error;
    const today = wibDay();
    const orders = await allRows(() => CLOUD.client.from('orders').select('outlet_id,total,order_status').eq('tenant_id', API.session.tenantId).gte('created_at', wibDayStart(today)).lte('created_at', wibDayEnd(today)).is('deleted_at', null));
    const stats = new Map();
    for (const order of orders || []) {
      if (['voided', 'cancelled'].includes(order.order_status)) continue;
      const row = stats.get(order.outlet_id) || { today_orders: 0, today_revenue: 0 };
      row.today_orders += 1; row.today_revenue += numberOrZero(order.total); stats.set(order.outlet_id, row);
    }
    return { success: true, outlets: (data || []).map((o) => ({ ...o, ...(stats.get(o.id) || {}), staff_count: (o.staff_profiles || []).length })) };
  }
  const body = JSON.parse(options.body || '{}');
  const match = url.pathname.match(/^\/outlets\/([^/]+)$/);
  return cloudModule('backoffice.saveOutlet', { ...body, id: match?.[1] || body.id || null });
}

async function cloudKdsAnalytics(url) {
  const orders = (await cloudReportOrders(url)).filter((order) => !['voided', 'cancelled'].includes(order.order_status));
  const items = await cloudKdsItems(orders);
  const measuredOrders = orders.filter((order) => !order.kds_auto_completed);
  const measuredItems = items.filter((item) => !item.kds_auto_completed);
  const done = measuredItems.filter((item) => item.kitchen_status === 'completed');
  const prepSeconds = done.map((item) => item.prep_seconds).filter((n) => Number.isFinite(n) && n >= 0);
  const avgPrepTimeSeconds = prepSeconds.length ? prepSeconds.reduce((a, b) => a + b, 0) / prepSeconds.length : 0;
  const overSlaItemsCount = measuredItems.filter((item) => item.elapsed_seconds > item.production_time * 60).length;
  const productRows = [...measuredItems.reduce((map, item) => {
    const row = map.get(item.product_id || item.product_name) || { name: item.product_name, prep: [], production_time: item.production_time, orders_count: 0 };
    row.orders_count += numberOrZero(item.quantity) || 1;
    if (item.kitchen_status === 'completed') row.prep.push(item.prep_seconds / 60);
    row.production_time = item.production_time;
    map.set(item.product_id || item.product_name, row);
    return map;
  }, new Map()).values()].map((row) => ({
    name: row.name,
    avg_prep_minutes: row.prep.length ? row.prep.reduce((a, b) => a + b, 0) / row.prep.length : 0,
    production_time: row.production_time,
    orders_count: row.orders_count,
  }));
  const bySpeed = (a, b) => a.avg_prep_minutes - b.avg_prep_minutes || a.name.localeCompare(b.name);
  return {
    success: true,
    data: {
      avgPrepTimeSeconds,
      completedOrders: measuredOrders.filter((o) => o.order_status === 'completed').length,
      totalOrders: measuredOrders.length,
      overSlaItemsCount,
      totalItemsCount: measuredItems.length,
      fastestProducts: productRows.slice().sort(bySpeed).slice(0, 5),
      slowestProducts: productRows.slice().sort((a, b) => bySpeed(b, a)).slice(0, 5),
    }
  };
}

async function cloudProductionTimeCategories() {
  const [categoriesResult, productsResult] = await Promise.all([
    CLOUD.client.from('categories').select('id,name').eq('tenant_id', API.session.tenantId).is('deleted_at', null).order('display_order'),
    CLOUD.client.from('products').select('id,category_id,production_time_minutes').eq('tenant_id', API.session.tenantId).is('deleted_at', null),
  ]);
  if (categoriesResult.error) throw categoriesResult.error;
  if (productsResult.error) throw productsResult.error;
  const today = new URLSearchParams({ dateFrom: wibDay(), dateTo: wibDay() });
  const orders = (await cloudReportOrders(new URL(`https://nashty.local/kds?${today}`))).filter((order) => !['voided', 'cancelled'].includes(order.order_status));
  const items = (await cloudKdsItems(orders, productsResult.data || [])).filter((item) => !item.kds_auto_completed);
  return { success: true, data: (categoriesResult.data || []).map((category) => {
    const products = (productsResult.data || []).filter((p) => p.category_id === category.id);
    const target = products.length ? Math.round(products.reduce((s, p) => s + numberOrZero(p.production_time_minutes || 10), 0) / products.length) : 10;
    const productIds = new Set(products.map((p) => p.id));
    const categoryItems = items.filter((item) => productIds.has(item.product_id));
    const done = categoryItems.filter((item) => item.kitchen_status === 'completed');
    const onTime = categoryItems.filter((item) => item.elapsed_seconds <= item.production_time * 60).length;
    const overdue = categoryItems.length - onTime;
    return {
      ...category,
      target_minutes: target,
      product_count: products.length,
      avg_prep_minutes: done.length ? done.reduce((s, item) => s + item.prep_seconds / 60, 0) / done.length : 0,
      total_items_today: categoryItems.length,
      on_time_items_today: onTime,
      on_time_rate: categoryItems.length ? Math.round((onTime / categoryItems.length) * 100) : 0,
      overdue_items_today: overdue,
      overdue_rate: categoryItems.length ? Math.round((overdue / categoryItems.length) * 100) : 0,
    };
  }) };
}

async function cloudKdsItems(orders, products = null) {
  const productIds = [...new Set(orders.flatMap((order) => (order.order_items || []).map((item) => item.product_id).filter(Boolean)))];
  let productRows = products || [];
  if (!products && productIds.length) {
    const result = await CLOUD.client.from('products').select('id,category_id,name,production_time_minutes').in('id', productIds);
    if (result.error) throw result.error;
    productRows = result.data || [];
  }
  const productById = new Map(productRows.map((product) => [product.id, product]));
  const now = Date.now();
  return orders.flatMap((order) => (order.order_items || []).map((item) => {
    const product = productById.get(item.product_id) || {};
    const started = Date.parse(item.created_at);
    const ended = item.kitchen_status === 'completed' ? Date.parse(item.updated_at) : now;
    const seconds = Math.max(0, (ended - started) / 1000);
    return {
      ...item,
      product_name: item.product_name || product.name || 'Item',
      production_time: numberOrZero(product.production_time_minutes) || 10,
      prep_seconds: seconds,
      elapsed_seconds: seconds,
    };
  }));
}

async function cloudActivityLogs() {
  return cloudModule('backoffice.listActivityLogs', { limit: 100 });
}

async function cloudTeamUsers(filters = {}) {
  return cloudModule('backoffice.listUsers', filters);
}

async function handleCloudRequest(endpoint, options = {}) {
  if (!CLOUD) return undefined;
  const method = (options.method || 'GET').toUpperCase();
  const url = new URL(endpoint, 'https://nashty.local');
  if (method !== 'GET') {
    if (url.pathname.startsWith('/settings/')) {
      const body = JSON.parse(options.body || '{}');
      const settings = { ...(body.settings || {}) };
      if (Array.isArray(body.paymentMethods)) settings.paymentMethods = body.paymentMethods;
      return cloudModule('backoffice.saveSettings', { settings });
    }
    if (url.pathname === '/outlets' || url.pathname.startsWith('/outlets/')) return cloudOutlets(method, url, options);
    const kdsCategoryMatch = url.pathname.match(/^\/kds\/production-time\/category\/([^/]+)$/);
    if (method === 'PUT' && kdsCategoryMatch) {
      const body = JSON.parse(options.body || '{}');
      return cloudModule('backoffice.updateCategoryProductionTime', { categoryId: kdsCategoryMatch[1], timeMinutes: body.timeMinutes });
    }
    const duplicateMatch = url.pathname.match(/^\/products\/([^/]+)\/duplicate$/);
    if (method === 'POST' && duplicateMatch) return cloudModule('backoffice.duplicateProduct', { id: duplicateMatch[1] });
    return undefined;
  }
  if (url.pathname.startsWith('/settings/')) return cloudSettings();
  if (url.pathname === '/dashboard/kpi') return cloudDashboard(url);
  if (url.pathname === '/dashboard/weekly-chart') return cloudWeeklyChart(url);
  if (url.pathname === '/dashboard/customers') return cloudCustomerAnalytics(url);
  if (url.pathname === '/dashboard/recent-orders') return cloudRecentOrders(url);
  if (url.pathname === '/categories') return cloudCatalog('categories');
  if (url.pathname === '/products') return cloudCatalog('products');
  if (url.pathname === '/modifiers') return cloudModifiers();
  if (url.pathname === '/reports/sales') return cloudReportSales(url);
  if (url.pathname === '/reports/products') return cloudReportProducts(url);
  if (url.pathname === '/reports/cashiers') return cloudReportCashiers(url);
  if (url.pathname === '/reports/menu-engineering') return cloudMenuEngineering(url);
  if (url.pathname === '/outlets') return cloudOutlets(method, url, options);
  if (url.pathname === '/kds/analytics') return cloudKdsAnalytics(url);
  if (url.pathname === '/kds/production-time/categories') return cloudProductionTimeCategories();
  if (url.pathname === '/activity-logs') return cloudActivityLogs();
  return undefined;
}

async function ensureCloudBackofficeStaff(action, payload = {}) {
  if (!CLOUD || !action.startsWith('backoffice.')) return;
  const needsOwner = action === 'backoffice.saveSettings'
    && payload.settings
    && Object.prototype.hasOwnProperty.call(payload.settings, 'voidPin');
  const allowedRoles = needsOwner ? ['owner'] : ['manager', 'owner'];
  if (allowedRoles.includes(CLOUD.staffRole?.())) return;
  const staff = (await CLOUD.getStaff()).filter((person) => allowedRoles.includes(person.role));
  if (!staff.length) throw new Error(needsOwner ? 'Owner staff profile is required' : 'Manager or owner staff profile is required');
  await new Promise((resolve, reject) => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.62);z-index:99999;display:grid;place-items:center';
    const form = document.createElement('form');
    form.setAttribute('role', 'dialog');
    form.setAttribute('aria-modal', 'true');
    form.setAttribute('aria-labelledby', 'backoffice-staff-title');
    form.style.cssText = 'position:relative;width:min(420px,92vw);background:#14151b;color:#fff;border:1px solid #30323a;border-radius:18px;padding:36px 22px 22px;box-shadow:0 20px 60px rgba(0,0,0,.4);display:grid;gap:12px';
    form.innerHTML = `<button type="button" aria-label="Tutup verifikasi" data-close style="position:absolute;top:14px;right:14px;width:32px;height:32px;border-radius:8px;background:#20222a;color:#d8d9df;border:1px solid #343743;display:grid;place-items:center;cursor:pointer;font-size:20px;line-height:1">x</button>
      <div style="font-size:12px;color:#f85a00;font-weight:800;letter-spacing:.08em">MANAGER ACCESS</div>
      <div id="backoffice-staff-title" style="font-size:20px;font-weight:900">Verifikasi Backoffice</div>
      <select required style="padding:12px;border-radius:10px;background:#0d0e13;color:#fff;border:1px solid #333"></select>
      <input required type="password" inputmode="numeric" minlength="4" maxlength="12" placeholder="PIN staff" style="padding:12px;border-radius:10px;background:#0d0e13;color:#fff;border:1px solid #333">
      <div role="alert" style="min-height:18px;color:#ff7676;font-size:13px"></div>
      <button data-submit style="padding:12px;border:0;border-radius:10px;background:#f85a00;color:#fff;font-weight:900">Lanjut</button>`;
    const select = form.querySelector('select');
    const pin = form.querySelector('input');
    const error = form.querySelector('[role="alert"]');
    const close = form.querySelector('[data-close]');
    const submit = form.querySelector('[data-submit]');
    close.addEventListener('click', () => {
      overlay.remove();
      reject(new Error('Staff verification cancelled'));
    });
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close.click();
    });
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close.click();
    });
    for (const person of staff) select.append(new Option(`${person.name} · ${person.role}`, person.id));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      error.textContent = '';
      submit.disabled = true;
      try {
        const result = await CLOUD.staffLogin(select.value, pin.value);
        if (!allowedRoles.includes(result.staffRole)) throw new Error(needsOwner ? 'Owner access is required' : 'Manager or owner access is required');
        overlay.remove();
        resolve();
      } catch (cause) {
        error.textContent = cause.message || 'Staff verification failed';
        submit.disabled = false;
      }
    });
    overlay.append(form);
    document.body.append(overlay);
    pin.focus();
  });
}

async function cloudModule(action, payload = {}) {
  await ensureCloudBackofficeStaff(action, payload);
  try {
    return await CLOUD.invoke('module-data', { action, payload }, newIdempotencyKey());
  } catch (error) {
    if (action.startsWith('backoffice.') && (error.status === 401 || error.status === 403)) {
      CLOUD.clearStaffSession?.();
      await ensureCloudBackofficeStaff(action, payload);
      return CLOUD.invoke('module-data', { action, payload }, newIdempotencyKey());
    }
    throw error;
  }
}

const API = {
  // Current session data. Authentication is restored only from a real session.
  session: {
    admin: null,
    adminToken: null,
    currentApp: null,
    
    token: storedNashtyToken || null,
    user: storedNashtyUser,
    tenantId: storedNashtyUser?.tenant_id || storedNashtyUser?.tenantId || null,
    outletId: storedNashtyOutlet?.id || storedNashtyUser?.outlet_id || storedNashtyUser?.outletId || null,
    shiftId: null,
    shift: null
  },

  // Helper: Make HTTP request
  async request(endpoint, options = {}) {
    try {
      clearExpiredStoredSessions();
      const cloudResponse = await handleCloudRequest(endpoint, options);
      if (cloudResponse) return cloudResponse;
      if (CLOUD) {
        throw new Error(`Cloud API route is not implemented: ${options.method || 'GET'} ${endpoint}`);
      }

      const headers = {
        'Content-Type': 'application/json',
        ...options.headers
      };

      // Add Authorization header if token exists
      if (API.session.token) {
        headers['Authorization'] = `Bearer ${API.session.token}`;
      }
      
      // Add Admin token if exists
      if (API.session.adminToken && endpoint.startsWith('/main/')) {
        headers['Authorization'] = `Bearer ${API.session.adminToken}`;
      }

      const response = await fetch(`${API_BASE}${endpoint}`, {
        headers,
        ...options
      });

      const text = await response.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch (_) {
        data = { error: text || `HTTP ${response.status}` };
      }

      if (!response.ok) {
        throw new Error(data.error || data.message || `Request failed (${response.status})`);
      }

      return data;
    } catch (error) {
      console.error(`API Error [${endpoint}]:`, error);
      throw error;
    }
  },

  // ========== MAIN AUTH ==========
  mainAuth: {
    async login(username, password) {
      const data = await API.request('/main/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });

      if (data.success && data.token) {
        // Store main admin session
        API.session.admin = data.user;
        API.session.adminToken = data.token;
        API.session.tenantId = data.user.tenantId;
        
        // Store in localStorage
        const mainSession = {
          admin: data.user,
          adminToken: data.token,
          tenantId: data.user.tenantId,
          timestamp: new Date().toISOString()
        };
        writeSession('nashty_main_session', mainSession);
      }

      return data;
    },

    async validate(token) {
      return API.request('/main/auth/validate', {
        method: 'POST',
        body: JSON.stringify({ token })
      });
    },

    logout() {
      localStorage.removeItem('nashty_main_session');
      API.session.admin = null;
      API.session.adminToken = null;
    },

    // Restore main session from localStorage
    restoreSession() {
      const saved = readStoredJson('nashty_main_session', null);
      const savedAt = saved?.timestamp ? Date.parse(saved.timestamp) : NaN;
      if (!saved?.admin || !saved?.adminToken || !Number.isFinite(savedAt)) return false;
      if (sessionIdleExpired(saved)) {
        localStorage.removeItem('nashty_main_session');
        return false;
      }
      API.session.admin = saved.admin;
      API.session.adminToken = saved.adminToken;
      API.session.tenantId = saved.tenantId || null;
      return true;
    },

    // Get available apps
    async getAvailableApps() {
      return API.request('/main/auth/apps');
    }
  },

  // ========== STAFF AUTH ==========
  auth: {
    async getStaff(outletId = null) {
      if (CLOUD) return { staff: await CLOUD.getStaff() };
      const query = outletId ? `?outletId=${outletId}` : '';
      return API.request(`/auth/staff${query}`);
    },

    async login(pin, outletId = null, staffId = null) {
      if (CLOUD) {
        if (!staffId) throw new Error('Staff selection is required');
        const result = await CLOUD.staffLogin(staffId, pin);
        const user = { id: result.staffId, name: result.staffName, role: result.staffRole,
          tenantId: result.tenantId, outletId: result.outletId };
        API.session.user = user; API.session.tenantId = result.tenantId; API.session.outletId = result.outletId;
        writeSession('nashty_session', { ...API.session, token: 'cloud-session' });
        return { success: true, user, token: 'cloud-session' };
      }
      const data = await API.request('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ pin, outletId })
      });

      if (data.success && data.user && data.token) {
        // Store session
        API.session.token = data.token;
        API.session.user = data.user;
        API.session.tenantId = data.user.tenantId;
        API.session.outletId = data.user.outletId;
        
        // Store in localStorage
        writeSession('nashty_session', API.session);
      }
      return data;
    },
    logout() {
      localStorage.removeItem('nashty_session');
      CLOUD?.clearStaffSession?.();
      API.session.token = null;
      API.session.user = storedNashtyUser || null;
      API.session.tenantId = storedNashtyUser?.tenant_id || storedNashtyUser?.tenantId || null;
      API.session.outletId = storedNashtyOutlet?.id || storedNashtyUser?.outlet_id || storedNashtyUser?.outletId || null;
      API.session.shiftId = null;
      API.session.shift = null;
    },

    persistSession() {
      writeSession('nashty_session', API.session);
    },

    // Restore staff session from localStorage
    restoreSession() {
      const saved = readStoredJson('nashty_session', null);
      if (!saved?.token || !saved?.user) return false;
      if (!hasSessionTimestamp(saved)) {
        writeSession('nashty_session', saved);
        API.session = { ...API.session, ...stampSession(saved) };
        return true;
      }
      if (sessionIdleExpired(saved)) {
        API.auth.logout();
        return false;
      }
      API.session = { ...API.session, ...saved };
      return true;
    }
  },

  // ========== USERS ==========
  users: {
    async getAll(filters = {}) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      if (CLOUD) {
        return cloudTeamUsers(filters);
      }
      const params = new URLSearchParams({ tenantId: API.session.tenantId, ...filters });
      return API.request(`/users?${params}`);
    },
    async create(userData) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      if (CLOUD) return cloudModule('backoffice.saveUser', userData);
      return API.request('/users', {
        method: 'POST',
        body: JSON.stringify({ tenantId: API.session.tenantId, ...userData })
      });
    },
    async update(id, userData) {
      if (CLOUD) return cloudModule('backoffice.saveUser', { ...userData, id });
      return API.request(`/users/${id}`, {
        method: 'PUT',
        body: JSON.stringify(userData)
      });
    },
    async updateStatus(id, status) {
      if (CLOUD) {
        const current = (await this.getAll()).users.find((user) => user.id === id);
        if (!current) throw new Error('User not found');
        return cloudModule('backoffice.saveUser', { ...current, id, outletId: current.outlet_id, status });
      }
      return API.request(`/users/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
    },
    async delete(id) {
      if (CLOUD) return cloudModule('backoffice.deleteUser', { id });
      return API.request(`/users/${id}`, { method: 'DELETE' });
    }
  },

  // ========== MENU ==========
  menu: {
    async getOutletMenu(outletId) {
      if (!outletId) outletId = API.session.outletId;
      if (!outletId) throw new Error('No outlet ID provided or in session');
      if (CLOUD) {
        const [categoriesResult, productsResult, groupsResult, optionsResult, linksResult] = await Promise.all([
          CLOUD.client.from('categories').select('*').eq('tenant_id', API.session.tenantId).eq('status', 'active').is('deleted_at', null).order('display_order').order('name'),
          CLOUD.client.from('products').select('*').eq('tenant_id', API.session.tenantId).eq('status', 'active').is('deleted_at', null).order('name'),
          CLOUD.client.from('modifier_groups').select('*').eq('tenant_id', API.session.tenantId).eq('status', 'active').is('deleted_at', null).order('display_order'),
          CLOUD.client.from('modifier_options').select('*').eq('tenant_id', API.session.tenantId).eq('status', 'active').is('deleted_at', null).order('display_order'),
          CLOUD.client.from('product_modifiers').select('*').eq('tenant_id', API.session.tenantId).order('display_order'),
        ]);
        const failure = [categoriesResult, productsResult, groupsResult, optionsResult, linksResult].find((result) => result.error);
        if (failure) throw failure.error;
        const activeCategoryIds = new Set((categoriesResult.data || []).map((category) => category.id));
        const activeProducts = (productsResult.data || []).filter((product) => activeCategoryIds.has(product.category_id));
        const optionsByGroup = new Map();
        for (const option of optionsResult.data || []) {
          if (!optionsByGroup.has(option.group_id)) optionsByGroup.set(option.group_id, []);
          optionsByGroup.get(option.group_id).push({ id: option.id, name: option.name, price_adjustment: option.unit_price });
        }
        const groups = new Map((groupsResult.data || []).map((group) => [group.id, {
          ...group, type: group.selection_type, required: group.is_required ? 1 : 0,
          options: optionsByGroup.get(group.id) || [],
        }]));
        const groupsByProduct = new Map();
        for (const link of linksResult.data || []) {
          if (!groupsByProduct.has(link.product_id)) groupsByProduct.set(link.product_id, []);
          const group = groups.get(link.modifier_group_id); if (group) groupsByProduct.get(link.product_id).push(group);
        }
        return { success: true, data: {
          categories: categoriesResult.data || [],
          items: activeProducts.map((product) => ({ ...product, price: product.unit_price,
            category_name: (categoriesResult.data || []).find((category) => category.id === product.category_id)?.name,
            status: product.is_sold_out ? 'sold_out' : product.status,
            modifier_groups: groupsByProduct.get(product.id) || [],
          })),
        } };
      }
      return API.request(`/menu/outlet/${outletId}`);
    }
  },

  // ========== CATEGORIES ==========
  categories: {
    async getAll() {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      const response = await API.request(`/categories?tenantId=${API.session.tenantId}`);
      // Normalize response format
      return {
        success: true,
        data: response.categories || []
      };
    },

    async getById(id) {
      if (CLOUD) {
        const { data, error } = await CLOUD.client.from('categories').select('*').eq('id', id).single();
        if (error) throw error;
        return { success: true, data };
      }
      const response = await API.request(`/categories/${id}`);
      return {
        success: true,
        data: response.category
      };
    },

    async create(data) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      if (CLOUD) return cloudModule('backoffice.saveCategory', data);
      return API.request('/categories', {
        method: 'POST',
        body: JSON.stringify({ ...data, tenantId: API.session.tenantId })
      });
    },

    async update(id, data) {
      if (CLOUD) return cloudModule('backoffice.saveCategory', { ...data, id });
      return API.request(`/categories/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      });
    },

    async updateStatus(id, status) {
      if (CLOUD) {
        const current = await this.getById(id);
        return cloudModule('backoffice.saveCategory', { ...current.data, id, status });
      }
      return API.request(`/categories/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
    },

    async getProducts(id) {
      if (CLOUD) {
        const { data, error } = await CLOUD.client.from('products').select('*').eq('category_id', id).is('deleted_at', null).order('name');
        if (error) throw error;
        return { success: true, products: (data || []).map(normalizeCloudProduct) };
      }
      return API.request(`/categories/${id}/products`);
    },

    async reorder(categoryIds) {
      if (!CLOUD) throw new Error('Urutan kategori hanya bisa diubah di mode cloud');
      return cloudModule('backoffice.reorderCategories', { categoryIds });
    },

    async delete(id) {
      if (CLOUD) return cloudModule('backoffice.deleteCategory', { id });
      return API.request(`/categories/${id}`, {
        method: 'DELETE'
      });
    }
  },

  // ========== PRODUCTS ==========
  products: {
    async getAll(filters = {}) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      
      const params = new URLSearchParams({
        tenantId: API.session.tenantId,
        ...filters
      });

      const response = await API.request(`/products?${params}`);
      // Normalize response format
      return {
        success: true,
        data: response.products || []
      };
    },

    async getById(id) {
      if (CLOUD) {
        const [{ data: product, error }, { data: links, error: linkError }] = await Promise.all([
          CLOUD.client.from('products').select('*').eq('id', id).single(),
          CLOUD.client.from('product_modifiers').select('modifier_group_id').eq('product_id', id),
        ]);
        if (error) throw error;
        if (linkError) throw linkError;
        return { success: true, data: { ...normalizeCloudProduct(product), modifiers: (links || []).map((link) => ({ id: link.modifier_group_id })) } };
      }
      const response = await API.request(`/products/${id}`);
      return {
        success: true,
        data: response.product
      };
    },

    async toggleFavorite(id) {
      if (CLOUD) {
        const current = await this.getById(id);
        return cloudModule('backoffice.saveProduct', { ...current.data, price: current.data.unit_price, costAmount: current.data.cost_amount, categoryId: current.data.category_id, isFavorite: !current.data.is_favorite });
      }
      return API.request(`/products/${id}/favorite`, {
        method: 'PATCH'
      });
    },

    async create(data) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      if (CLOUD) return cloudModule('backoffice.saveProduct', { ...data, costAmount: data.costAmount ?? data.cost });
      return API.request('/products', {
        method: 'POST',
        body: JSON.stringify({ ...data, tenantId: API.session.tenantId })
      });
    },

    async update(id, data) {
      if (CLOUD) return cloudModule('backoffice.saveProduct', { ...data, id, costAmount: data.costAmount ?? data.cost });
      return API.request(`/products/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      });
    },

    async updateStatus(id, status) {
      if (CLOUD) {
        const current = await this.getById(id);
        return cloudModule('backoffice.saveProduct', {
          ...current.data,
          id,
          price: current.data.unit_price,
          costAmount: current.data.cost_amount,
          categoryId: current.data.category_id,
          status: status === 'inactive' ? 'inactive' : 'active',
          isSoldOut: status === 'soldout' || status === 'sold_out',
          modifierGroupIds: (current.data.modifiers || []).map((modifier) => modifier.id),
        });
      }
      return API.request(`/products/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
    },

    async removeFromCategory(id) {
      if (CLOUD) return this.updateStatus(id, 'inactive');
      // Unlink product from its category by setting category_id via update
      return API.request(`/products/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ categoryId: null })
      });
    },

    async delete(id) {
      if (CLOUD) return cloudModule('backoffice.deleteProduct', { id });
      return API.request(`/products/${id}`, {
        method: 'DELETE'
      });
    },

    async duplicate(id) {
      if (CLOUD) return cloudModule('backoffice.duplicateProduct', { id });
      return API.request(`/products/${id}/duplicate`, { method: 'POST', body: JSON.stringify({}) });
    }
  },

  // ========== MODIFIERS ==========
  modifiers: {
    async getAll() {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      return API.request(`/modifiers?tenantId=${API.session.tenantId}`);
    },

    async getById(id) {
      if (CLOUD) {
        const [{ data: group, error }, { data: options, error: optionsError }] = await Promise.all([
          CLOUD.client.from('modifier_groups').select('*').eq('id', id).single(),
          CLOUD.client.from('modifier_options').select('*').eq('group_id', id).is('deleted_at', null).order('display_order'),
        ]);
        if (error) throw error;
        if (optionsError) throw optionsError;
        return { success: true, modifier: { ...group, type: group.selection_type, required: Boolean(group.is_required), options: options || [] } };
      }
      return API.request(`/modifiers/${id}`);
    },

    async create(data) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      if (CLOUD) return cloudModule('backoffice.saveModifierGroup', data);
      return API.request('/modifiers', {
        method: 'POST',
        body: JSON.stringify({ ...data, tenantId: API.session.tenantId })
      });
    },

    async update(id, data) {
      if (CLOUD) return cloudModule('backoffice.saveModifierGroup', { ...data, id });
      return API.request(`/modifiers/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      });
    },

    async delete(id) {
      if (CLOUD) return cloudModule('backoffice.deleteModifierGroup', { id });
      return API.request(`/modifiers/${id}`, {
        method: 'DELETE'
      });
    },

    async createOption(groupId, data) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      if (CLOUD) return cloudModule('backoffice.saveModifierOption', { ...data, groupId });
      return API.request(`/modifiers/${groupId}/options`, {
        method: 'POST',
        body: JSON.stringify({ ...data, tenantId: API.session.tenantId })
      });
    },

    async deleteOption(optionId) {
      if (CLOUD) return cloudModule('backoffice.deleteModifierOption', { id: optionId });
      return API.request(`/modifiers/options/${optionId}`, {
        method: 'DELETE'
      });
    },

    async getProducts(groupId) {
      if (CLOUD) {
        const { data, error } = await CLOUD.client.from('product_modifiers').select('products(*)').eq('modifier_group_id', groupId);
        if (error) throw error;
        return { success: true, products: (data || []).map((row) => row.products).filter(Boolean).map(normalizeCloudProduct) };
      }
      return API.request(`/modifiers/${groupId}/products`);
    },

    async assignProduct(groupId, productId) {
      if (CLOUD) return cloudModule('backoffice.assignProductModifier', { groupId, productId });
      return API.request(`/modifiers/${groupId}/assign-product`, {
        method: 'POST',
        body: JSON.stringify({ productId })
      });
    },

    async unassignProduct(groupId, productId) {
      if (CLOUD) return cloudModule('backoffice.unassignProductModifier', { groupId, productId });
      return API.request(`/modifiers/${groupId}/unassign-product/${productId}`, {
        method: 'DELETE'
      });
    }
  },

  // ========== MEMBERS ==========
  members: {
    async search(query = '') {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');

      const raw = String(query || '').trim();
      const phoneTerm = raw.replace(/\D/g, '');
      if (!raw && !phoneTerm) return { success: true, members: [] };

      if (CLOUD) {
        const safeNameTerm = raw.replace(/[%,()]/g, ' ').trim();
        const phoneTerms = [...new Set([
          phoneTerm,
          phoneTerm.startsWith('0') ? `62${phoneTerm.slice(1)}` : '',
          phoneTerm.startsWith('62') ? `0${phoneTerm.slice(2)}` : '',
        ].filter(Boolean))];
        const filters = [];
        if (safeNameTerm) filters.push(`name.ilike.%${safeNameTerm}%`, `legacy_id.ilike.%${safeNameTerm}%`);
        for (const term of phoneTerms) filters.push(`phone.ilike.%${term}%`, `legacy_id.ilike.%${term}%`);

        let request = CLOUD.client
          .from('members')
          .select('id,legacy_id,name,phone,email,status,created_at,updated_at')
          .eq('tenant_id', API.session.tenantId)
          .eq('status', 'active')
          .is('deleted_at', null)
          .order('name', { ascending: true })
          .limit(20);
        if (filters.length) request = request.or(filters.join(','));

        const { data, error } = await request;
        if (error) throw error;

        const nameTerm = raw.toLowerCase();
        const members = (data || [])
          .filter((member) => {
            const name = String(member.name || '').toLowerCase();
            const phone = String(member.phone || '');
            const legacyId = String(member.legacy_id || '').toLowerCase();
            const normalizedPhone = phone.replace(/\D/g, '');
            return name.includes(nameTerm)
              || legacyId.includes(nameTerm)
              || phone.includes(raw)
              || phoneTerms.some((term) => normalizedPhone.includes(term) || legacyId.includes(term));
          })
          .slice(0, 20)
          .map((member) => ({
            id: member.id,
            legacyId: member.legacy_id,
            name: member.name,
            phone: member.phone,
            email: member.email,
            status: member.status,
          }));

        return { success: true, members };
      }

      return { success: true, members: [] };
    }
  },

  // ========== ORDERS ==========
  orders: {
    async create(orderData, { idempotencyKey } = {}) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      if (!API.session.outletId) throw new Error('No outlet ID in session');
      if (!API.session.user) throw new Error('No user in session');

      const payload = {
        tenantId: API.session.tenantId,
        outletId: API.session.outletId,
        userId: API.session.user.id,
        shiftId: API.session.shiftId,
        ...orderData
      };

      if (CLOUD) {
        const shiftId = orderData.shiftId || API.session.shiftId;
        if (!shiftId) throw new Error('Open staff shift is required');
        const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        const cloudOrder = {
          ...orderData, shiftId,
          memberId: orderData.memberId || null,
          orderType: normalizeOrderTypeForWrite(orderData.orderType),
          notes: orderData.notes || null,
          deliveryNote: orderData.deliveryNote || null,
          guestCount: Number(orderData.guestCount || 0),
          paymentStatus: orderData.paymentStatus || (orderData.payments?.length ? 'paid' : 'pending'),
          payments: (orderData.payments || []).map((payment) => ({
            method: normalizePaymentMethodForWrite(payment.method),
            amount: payment.amount, changeAmount: payment.change ?? payment.changeAmount ?? 0,
          })),
          items: (orderData.items || []).map((item) => ({
            productId: item.productId, quantity: item.quantity, notes: item.notes,
            modifiers: (item.modifiers || []).filter((modifier) => uuidPattern.test(modifier.optionId))
              .map((modifier) => ({ optionId: modifier.optionId, quantity: modifier.quantity || 1 })),
          })),
        };
        const result = await CLOUD.invoke('create-order', cloudOrder, idempotencyKey || newIdempotencyKey());
        return { success: true, order: { id: result.orderId, order_number: result.orderNumber, total: result.total } };
      }

      return API.request('/orders', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },

    async getAll(filters = {}) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      if (CLOUD) {
        let query = CLOUD.client.from('orders').select('*,order_items(*),payments(*)').order('created_at', { ascending: false });
        if (API.session.outletId) query = query.eq('outlet_id', API.session.outletId);
        if (filters.status === 'done') query = query.eq('payment_status', 'paid').not('order_status', 'in', '(voided,cancelled)');
        else if (filters.status === 'open') query = query.eq('payment_status', 'pending').not('order_status', 'in', '(voided,cancelled)');
        else if (filters.status) query = query.eq('order_status', filters.status);
        if (filters.dateFrom) query = query.gte('created_at', `${filters.dateFrom}T00:00:00+07:00`);
        if (filters.dateTo) query = query.lte('created_at', `${filters.dateTo}T23:59:59+07:00`);
        const limit = Number(filters.limit) || 1000;
        const offset = Number(filters.offset) || 0;
        const { data, error } = await query.range(offset, offset + limit - 1);
        if (error) throw error;
        return { success: true, orders: await normalizeCloudOrders(data || []) };
      }
      
      const params = new URLSearchParams({
        tenantId: API.session.tenantId,
        outletId: API.session.outletId,
        ...filters
      });

      return API.request(`/orders?${params}`);
    },

    async getByShift(shiftId) {
      if (!shiftId) throw new Error('Shift ID is required');
      if (CLOUD) {
        let query = CLOUD.client.from('orders')
          .select('*,order_items(*),payments(*)')
          .eq('shift_id', shiftId)
          .order('created_at', { ascending: false });
        if (API.session.tenantId) query = query.eq('tenant_id', API.session.tenantId);
        if (API.session.outletId) query = query.eq('outlet_id', API.session.outletId);
        const { data, error } = await query;
        if (error) throw error;
        return { success: true, orders: await normalizeCloudOrders(data || []) };
      }
      return API.request(`/orders/shift/${shiftId}`);
    },

    async getById(id) {
      if (CLOUD) {
        let query = CLOUD.client.from('orders').select('*,order_items(*),payments(*)').eq('id', id).maybeSingle();
        if (API.session.tenantId) query = query.eq('tenant_id', API.session.tenantId);
        if (API.session.outletId) query = query.eq('outlet_id', API.session.outletId);
        const { data, error } = await query;
        if (error) throw error;
        if (!data) throw new Error('Order not found');
        return { success: true, order: (await normalizeCloudOrders([data]))[0] };
      }
      return API.request(`/orders/${id}`);
    },

    async updateStatus(id, status) {
      if (CLOUD) {
        const targetStatus = typeof status === 'string' ? status : (status.kitchenStatus || status.status);
        const result = await CLOUD.invoke('kds-transition', { orderId: id, targetStatus }, newIdempotencyKey());
        return { success: true, order: result };
      }
      return API.request(`/orders/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify(status)
      });
    },

    async settle(id, payment) {
      const method = normalizePaymentMethodForWrite(payment.method || 'tunai');
      const amount = Number(payment.amount || 0);
      const changeAmount = Number(payment.change ?? payment.changeAmount ?? 0);
      if (CLOUD) {
        if (amount <= 0 || changeAmount < 0 || changeAmount > amount) throw new Error('payment amount or change is invalid');
        const result = await CLOUD.invoke('settle-open-bill', {
          orderId: id,
          method,
          amount,
          changeAmount,
        }, newIdempotencyKey());
        return { success: true, order: result };
      }
      return API.request(`/orders/${id}/settle`, {
        method: 'POST',
        body: JSON.stringify({ method, amount, change: changeAmount })
      });
    },

    async void(id, reason, voidBy, managerPin, approvalId = null) {
      if (CLOUD) {
        // The server records the staff signed in on this terminal as the one who voids.
        const result = await CLOUD.invoke('reverse-order', {
          orderId: id, type: 'void', reason, voidPin: managerPin, ...(approvalId ? { approvalId } : {}),
        }, newIdempotencyKey());
        return { success: true, refund: result };
      }
      return API.request(`/orders/${id}/void`, {
        method: 'PUT',
        body: JSON.stringify({ reason, voidBy, managerPin })
      });
    },

    async getConfig(outletId) {
      return API.request(`/orders/config/${outletId}`);
    }
  },

  // ========== SHIFTS ==========
  shifts: {
    async start(startCash, pettyCash) {
      if (!API.session.outletId) throw new Error('No outlet ID in session');
      if (!API.session.user) throw new Error('No user in session');

      try {
        if (CLOUD) {
          const result = await CLOUD.invoke('manage-shift', { action: 'open', openingCash: startCash, pettyCash }, newIdempotencyKey());
          const openedShift = {
            id: result.shiftId,
            ...result,
            opening_cash: normalizeShiftMoney(startCash),
            openingCash: normalizeShiftMoney(startCash),
            petty_cash: normalizeShiftMoney(pettyCash),
            pettyCash: normalizeShiftMoney(pettyCash),
            started_at: result.started_at || result.startedAt || new Date().toISOString(),
            startedAt: result.startedAt || result.started_at || new Date().toISOString(),
            user_name: API.session.user?.name,
            userName: API.session.user?.name,
          };
          API.session.shiftId = result.shiftId; API.session.shift = openedShift;
          writeSession('nashty_session', API.session);
          return { success: true, shift: openedShift };
        }
        const data = await API.request('/shifts/start', {
          method: 'POST',
          body: JSON.stringify({
            outletId: API.session.outletId,
            userId: API.session.user.id,
            startCash,
            pettyCash
          })
        });

        if (data.success && data.shift) {
          API.session.shiftId = data.shift.id;
          API.session.shift = data.shift;
          writeSession('nashty_session', API.session);
        }

        return data;
      } catch (err) {
        if (CLOUD && /shifts_one_open_per_terminal/i.test(err?.message || '')) {
          try {
            const activeRes = await API.shifts.getActive();
            if (activeRes.shift) {
              return { success: true, shift: activeRes.shift, autoResumed: true };
            }
            if (activeRes.terminalConflict) {
              throw terminalShiftActiveError(activeRes.terminalConflict);
            }
          } catch (activeError) {
            if (activeError?.code === 'TERMINAL_SHIFT_ACTIVE') throw activeError;
            console.error('Failed to load the terminal shift after an open-shift conflict:', activeError);
          }
          throw terminalShiftActiveError();
        }
        if (!CLOUD && err.message && err.message.includes('already has an open shift')) {
          console.warn('API Start caught open shift error, auto-fetching active shift...');
          const activeRes = await API.request(`/shifts/active?userId=${API.session.user.id}&_t=${Date.now()}`);
          if (activeRes.shift) {
            API.session.shiftId = activeRes.shift.id;
            API.session.shift = activeRes.shift;
            writeSession('nashty_session', API.session);
            return { success: true, shift: activeRes.shift, autoResumed: true };
          }
        }
        throw err;
      }
    },

    async updatePettyCash(shiftId, amount) {
      if (CLOUD) {
        const result = await CLOUD.invoke('manage-shift', { action: 'adjustPettyCash', shiftId, amount }, newIdempotencyKey());
        API.session.shift = { ...(API.session.shift || {}), id: shiftId, petty_cash: result.pettyCash, pettyCash: result.pettyCash };
        writeSession('nashty_session', API.session);
        return { success: true, shift: API.session.shift };
      }
      const data = await API.request(`/shifts/${shiftId}/petty-cash`, {
        method: 'POST',
        body: JSON.stringify({ amount })
      });

      if (data.success && data.shift) {
        API.session.shift = data.shift;
        writeSession('nashty_session', API.session);
      }

      return data;
    },

    async end(shiftId, endCash, notes = '') {
      if (CLOUD) {
        const shiftSnapshot = { ...(API.session.shift || {}) };
        const { count, error: openBillError } = await CLOUD.client
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('shift_id', shiftId)
          .eq('payment_status', 'pending')
          .not('order_status', 'in', '(voided,cancelled)');
        if (openBillError) throw openBillError;
        if (count > 0) throw new Error(`Tidak bisa menutup shift. Ada ${count} Open Bill yang belum lunas. open bill must be settled before closing shift`);
        const result = await CLOUD.invoke('manage-shift', { action: 'close', shiftId, closingCash: endCash, notes }, newIdempotencyKey());
        API.session.shiftId = null; API.session.shift = null;
        writeSession('nashty_session', API.session);
        return { success: true, report: normalizeShiftReportForUi(result, shiftSnapshot) };
      }
      const data = await API.request(`/shifts/${shiftId}/end`, {
        method: 'POST',
        body: JSON.stringify({ endCash, notes })
      });

      if (data.success) {
        API.session.shiftId = null;
        API.session.shift = null;
        writeSession('nashty_session', API.session);
      }

      return data;
    },

    async cashPreview(shiftId) {
      if (CLOUD) return cloudShiftCashPreview(shiftId);
      const shift = API.session.shift || {};
      const stats = await API.shifts.getStats(shiftId).catch(() => ({ stats: {} }));
      const openingCash = normalizeShiftMoney(shift.start_cash ?? shift.opening_cash ?? shift.openingCash);
      const pettyCash = normalizeShiftMoney(shift.petty_cash ?? shift.pettyCash);
      const cashCollected = normalizeShiftMoney(stats.stats?.cash_collected ?? stats.stats?.cashCollected);
      return { openingCash, pettyCash, cashCollected, expectedCash: openingCash + cashCollected + pettyCash };
    },

    async getActive() {
      if (!API.session.user) throw new Error('No user in session');
      
      const data = CLOUD ? await (async () => {
        const { data: terminal, error: terminalError } = await CLOUD.client
          .from('terminal_devices').select('id,name')
          .eq('outlet_id', API.session.outletId)
          .maybeSingle();
        if (terminalError) throw terminalError;
        if (!terminal) throw new Error('Terminal POS aktif tidak ditemukan');

        const [terminalShiftResult, staffShiftResult] = await Promise.all([
          CLOUD.client.from('shifts').select('*')
            .eq('terminal_device_id', terminal.id)
            .eq('outlet_id', API.session.outletId)
            .eq('status', 'open')
            .maybeSingle(),
          CLOUD.client.from('shifts').select('*')
            .eq('staff_id', API.session.user.id)
            .eq('outlet_id', API.session.outletId)
            .eq('status', 'open')
            .maybeSingle(),
        ]);
        if (terminalShiftResult.error) throw terminalShiftResult.error;
        if (staffShiftResult.error) throw staffShiftResult.error;

        const shift = terminalShiftResult.data;
        if (shift && shift.staff_id !== API.session.user.id) {
          const { data: shiftStaff } = await CLOUD.client.from('staff_profiles').select('name')
            .eq('id', shift.staff_id)
            .maybeSingle();
          const staffName = shiftStaff?.name || 'kasir sebelumnya';
          return {
            success: true,
            shift: null,
            terminalConflict: {
              shiftId: shift.id,
              staffId: shift.staff_id,
              staffName,
              shift: { ...shift, user_name: staffName },
              terminalName: terminal.name,
              message: `Shift kasir ${staffName} masih aktif di terminal ini. Ganti ke kasir tersebut untuk mengakhiri shift, atau minta manager mengambil alih.`,
            },
          };
        }

        const staffShift = staffShiftResult.data;
        if (!shift && staffShift?.terminal_device_id) {
          return {
            success: true,
            shift: null,
            terminalConflict: {
              shiftId: staffShift.id,
              staffId: staffShift.staff_id,
              staffName: API.session.user.name || 'kasir ini',
              terminalName: terminal.name,
              message: `Kasir ${API.session.user.name || 'ini'} masih memiliki shift aktif di terminal lain. Akhiri shift tersebut terlebih dahulu.`,
            },
          };
        }

        return { success: true, shift: shift || staffShift || null };
      })() : await API.request(`/shifts/active?userId=${API.session.user.id}&_t=${Date.now()}`);
      
      if (data.shift) {
        API.session.shiftId = data.shift.id;
        API.session.shift = data.shift;
        writeSession('nashty_session', API.session);
      } else {
        API.session.shiftId = null;
        API.session.shift = null;
        writeSession('nashty_session', API.session);
      }

      return data;
    },

    async getStats(shiftId) {
      if (CLOUD) {
        const { data: orders, error } = await CLOUD.client
          .from('orders')
          .select('total,subtotal,discount,payment_status,order_status,deleted_at,payments(amount)')
          .eq('shift_id', shiftId)
          .is('deleted_at', null);
        if (error) throw error;
        const completedOrders = (orders || []).filter((order) => (
          order.payment_status === 'paid'
          || order.payment_status === 'completed'
          || order.order_status === 'completed'
        ));
        const grossSales = completedOrders.reduce((sum, order) => sum + Number(order.subtotal || 0), 0);
        const totalDiscount = completedOrders.reduce((sum, order) => sum + Number(order.discount || 0), 0);
        const totalRefund = completedOrders.reduce((sum, order) => sum + Math.abs((order.payments || []).filter((payment) => Number(payment.amount) < 0).reduce((s, payment) => s + Number(payment.amount || 0), 0)), 0);
        const netSales = grossSales - totalDiscount - totalRefund;
        return {
          success: true,
          stats: {
            total_revenue: netSales,
            paid_orders: completedOrders.length,
            net_sales: netSales,
            completed_orders: completedOrders.length
          }
        };
      }
      const data = await API.request(`/shifts/${shiftId}/summary`);
      const summary = data?.data?.summary || {};
      return {
        success: data.success,
        stats: {
          total_revenue: summary.net_sales || 0,
          paid_orders: summary.completed_orders || 0,
          ...summary
        }
      };
    },

    async getHistory(filters = {}) {
      const limit = Math.min(Math.max(Number(filters.limit || 7), 1), 7);
      const shiftId = filters.shiftId || filters.shift_id || null;
      if (CLOUD) {
        const { data, error } = await CLOUD.client.rpc('get_shift_history', {
          p_limit: limit,
          p_shift_id: shiftId,
        });
        if (error) throw error;
        const shifts = (data && Array.isArray(data.shifts) ? data.shifts : [])
          .map(normalizeShiftHistoryForUi)
          .filter((shift) => (shift.status || '').toLowerCase() === 'closed')
          .sort((a, b) => new Date(b.ended_at || b.endedAt || 0) - new Date(a.ended_at || a.endedAt || 0))
          .slice(0, limit);
        return { success: true, shifts };
      }
      const params = new URLSearchParams({
        outletId: API.session.outletId,
        ...filters,
        limit,
      });

      return API.request(`/shifts?${params}`);
    }
  },

  // ========== DASHBOARD ==========
  dashboard: {
    async getKPI(filters = {}) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      
      const params = new URLSearchParams({
        tenantId: API.session.tenantId,
        outletId: API.session.outletId,
        ...filters
      });

      return API.request(`/dashboard/kpi?${params}`);
    },

    async getRecentOrders(limit = 10) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      
      const params = new URLSearchParams({
        tenantId: API.session.tenantId,
        outletId: API.session.outletId,
        limit
      });

      return API.request(`/dashboard/recent-orders?${params}`);
    }
  },

  customerAnalytics: {
    async get(filters = {}) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      const params = new URLSearchParams({
        tenantId: API.session.tenantId,
        outletId: API.session.outletId,
        ...filters
      });
      return API.request(`/dashboard/customers?${params}`);
    }
  },
  
  // ========== SETTINGS ==========
  settings: {
    async get() {
      if (!API.session.outletId) throw new Error('No outlet ID in session');
      if (CLOUD) return cloudSettings();
      return API.request(`/settings/${API.session.outletId}`);
    },
    async getAll() {
      return this.get();
    },
    async getReceiptSettings() {
      const data = await this.get();
      const receiptSettings = {};
      Object.entries(data.settings || {}).forEach(([key, value]) => {
        if (key.startsWith('receipt')) receiptSettings[key] = value;
      });
      return receiptSettings;
    },
    async getKitchenReceiptSettings() {
      const data = await this.get();
      const receiptSettings = {};
      Object.entries(data.settings || {}).forEach(([key, value]) => {
        if (key.startsWith('receipt')) receiptSettings[key] = value;
      });
      Object.entries(data.settings || {}).forEach(([key, value]) => {
        if (key.startsWith('kitchenReceipt')) receiptSettings[key.replace(/^kitchenReceipt/, 'receipt')] = value;
      });
      return receiptSettings;
    },
    async getPaymentMethods() {
      const data = await this.get();
      return Array.isArray(data.paymentMethods)
        ? data.paymentMethods
        : (Array.isArray(data.settings?.paymentMethods) ? data.settings.paymentMethods : []);
    },
    async update(settingsObj) {
      if (!API.session.outletId) throw new Error('No outlet ID in session');
      if (CLOUD) return cloudModule('backoffice.saveSettings', { settings: settingsObj });
      return API.request(`/settings/${API.session.outletId}`, {
        method: 'PUT',
        body: JSON.stringify({ settings: settingsObj })
      });
    }
  },

  // ========== KDS ==========
  kds: {
    async getAnalytics(filters = {}) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      const params = new URLSearchParams({
        tenantId: API.session.tenantId,
        outletId: API.session.outletId,
        ...filters
      });
      return API.request(`/kds/analytics?${params}`);
    },
    async getProductionTimeCategories() {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      const params = new URLSearchParams({
        tenantId: API.session.tenantId,
        outletId: API.session.outletId
      });
      return API.request(`/kds/production-time/categories?${params}`);
    },
    async updateCategoryProductionTime(categoryId, timeMinutes) {
      return API.request(`/kds/production-time/category/${categoryId}`, {
        method: 'PUT',
        body: JSON.stringify({
          tenantId: API.session.tenantId,
          timeMinutes
        })
      });
    }
  },
  // ========== OUTLETS ==========
  outlets: {
    async getAll() {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      return API.request(`/outlets?tenantId=${API.session.tenantId}`);
    },
    async create(data) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      return API.request('/outlets', {
        method: 'POST',
        body: JSON.stringify({ tenantId: API.session.tenantId, ...data })
      });
    },
    async update(id, data) {
      return API.request(`/outlets/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      });
    }
  },

  // ========== REPORTS ==========
  reports: {
    async getSales(filters = {}) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      const params = new URLSearchParams({ tenantId: API.session.tenantId, ...filters });
      return API.request(`/reports/sales?${params}`);
    },
    async getProducts(filters = {}) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      const params = new URLSearchParams({ tenantId: API.session.tenantId, ...filters });
      return API.request(`/reports/products?${params}`);
    },
    async getCashiers(filters = {}) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      const params = new URLSearchParams({ tenantId: API.session.tenantId, ...filters });
      return API.request(`/reports/cashiers?${params}`);
    },
    async getMenuEngineering(filters = {}) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      const params = new URLSearchParams({ tenantId: API.session.tenantId, ...filters });
      return API.request(`/reports/menu-engineering?${params}`);
    }
  },

  // ========== UTILITIES ==========
  utils: {
    // Check if main admin is logged in
    isAdminLoggedIn() {
      return !!API.session.adminToken;
    },
    
    // Check if staff is logged in
    isStaffLoggedIn() {
      return !!API.session.token;
    },
    
    // Get current app
    getCurrentApp() {
      return API.session.currentApp;
    },
    
    // Set current app
    setCurrentApp(app) {
      API.session.currentApp = app;
    },
    
    // Clear all sessions (full logout)
    clearAllSessions() {
      localStorage.removeItem('nashty_main_session');
      localStorage.removeItem('nashty_session');
      if (sessionIdleTimer) clearTimeout(sessionIdleTimer);
      sessionIdleTimer = null;
      API.session = {
        admin: null,
        adminToken: null,
        currentApp: null,
        token: null,
        user: null,
        tenantId: null,
        outletId: null,
        shiftId: null,
        shift: null
      };
    }
  }
};

// Auto-restore sessions on load
if (typeof window !== 'undefined') {
  // Try to restore main session first
  const mainSessionRestored = API.mainAuth.restoreSession();
  
  if (!mainSessionRestored) {
    // If no main session, try to restore staff session
    API.auth.restoreSession();
  }
  initSessionIdleTracking();
}

// Export for use
if (typeof module !== 'undefined' && module.exports) {
  module.exports = API;
}

// Global namespace
window.API = API;
window.APIv2 = API;
