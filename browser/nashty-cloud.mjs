import { createClient } from '@supabase/supabase-js';

const config = window.NashtyConfig?.values ?? {};
const enabled = Boolean(config.supabaseUrl && config.supabasePublishableKey);
const edgeFunctionProxyBaseUrl = typeof config.edgeFunctionProxyBaseUrl === 'string' ? config.edgeFunctionProxyBaseUrl.replace(/\/$/, '') : '';
const client = enabled ? createClient(config.supabaseUrl, config.supabasePublishableKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
}) : null;
const staffTokenKey = 'nashty_staff_session';
const staffRoleKey = 'nashty_staff_role';
const staffLastActiveKey = 'nashty_staff_last_active_at';
const staffExpiresKey = 'nashty_staff_expires_at';
const STAFF_IDLE_MS = 60 * 60 * 1000;
// A wrong manager or void PIN, a refused discount or a void that needs a manager is an answer
// for the cashier, not a broken sign-in, so it must not sign the cashier out.
const KEEP_SESSION_CODES = new Set(['42501', 'PIN_INVALID', 'STAFF_LOCKED', 'MANAGER_REQUIRED', 'APPROVAL_FAILED']);
function sessionRejected(cause) {
  return cause.status === 401 || (cause.status === 403 && !KEEP_SESSION_CODES.has(cause.code));
}
let staffExpiryTimer = null;

function normalizeOrderType(value) {
  return ({ 'dine-in': 'dine', takeaway: 'take', take_away: 'take' })[value] || value || 'dine';
}

function isoOrNow(value) {
  const date = new Date(value || Date.now());
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function requireClient() {
  if (!client) throw new Error('Supabase runtime configuration is missing');
  return client;
}

function rememberStaffSession(result) {
  const now = Date.now();
  const expiresAt = Date.parse(result.expiresAt || '') || now + STAFF_IDLE_MS;
  sessionStorage.setItem(staffTokenKey, result.staffSessionToken);
  sessionStorage.setItem(staffRoleKey, result.staffRole);
  sessionStorage.setItem(staffLastActiveKey, String(now));
  sessionStorage.setItem(staffExpiresKey, String(expiresAt));
  localStorage.removeItem(staffTokenKey);
  localStorage.removeItem(staffRoleKey);
  localStorage.removeItem(staffLastActiveKey);
  localStorage.removeItem(staffExpiresKey);
  scheduleStaffExpiryCheck();
}

function sessionNumber(key) {
  const value = Number(sessionStorage.getItem(key) || localStorage.getItem(key));
  return Number.isFinite(value) ? value : 0;
}

function staffSessionExpired(now = Date.now()) {
  const token = sessionStorage.getItem(staffTokenKey) || localStorage.getItem(staffTokenKey);
  if (!token) return false;
  const lastActiveAt = sessionNumber(staffLastActiveKey);
  const expiresAt = sessionNumber(staffExpiresKey);
  return !lastActiveAt || !expiresAt || now - lastActiveAt > STAFF_IDLE_MS || now >= expiresAt;
}

function staffToken() {
  if (staffSessionExpired()) {
    expireStaffSession();
    return null;
  }
  return sessionStorage.getItem(staffTokenKey) || localStorage.getItem(staffTokenKey);
}

function staffRole() { return staffToken() ? (sessionStorage.getItem(staffRoleKey) || localStorage.getItem(staffRoleKey)) : null; }

function clearStaffSession() {
  sessionStorage.removeItem(staffTokenKey);
  sessionStorage.removeItem(staffRoleKey);
  sessionStorage.removeItem(staffLastActiveKey);
  sessionStorage.removeItem(staffExpiresKey);
  localStorage.removeItem(staffTokenKey);
  localStorage.removeItem(staffRoleKey);
  localStorage.removeItem(staffLastActiveKey);
  localStorage.removeItem(staffExpiresKey);
  if (staffExpiryTimer) clearTimeout(staffExpiryTimer);
  staffExpiryTimer = null;
}

function expireStaffSession() {
  const hadSession = Boolean(sessionStorage.getItem(staffTokenKey) || localStorage.getItem(staffTokenKey));
  clearStaffSession();
  if (!hadSession) return;
  window.dispatchEvent(new CustomEvent('nashty:staff-session-expired'));
  if (document.visibilityState !== 'hidden') window.location.reload();
}

function touchStaffSession() {
  if (!staffToken()) return;
  sessionStorage.setItem(staffLastActiveKey, String(Date.now()));
  scheduleStaffExpiryCheck();
}

function scheduleStaffExpiryCheck() {
  if (staffExpiryTimer) clearTimeout(staffExpiryTimer);
  if (!sessionStorage.getItem(staffTokenKey) && !localStorage.getItem(staffTokenKey)) return;
  const now = Date.now();
  const nextIdle = sessionNumber(staffLastActiveKey) + STAFF_IDLE_MS;
  const nextAbsolute = sessionNumber(staffExpiresKey);
  const delay = Math.max(1000, Math.min(nextIdle, nextAbsolute) - now);
  staffExpiryTimer = setTimeout(() => {
    if (staffSessionExpired()) expireStaffSession();
    else scheduleStaffExpiryCheck();
  }, delay);
}

async function invoke(name, body, idempotencyKey) {
  const headers = {};
  const token = staffToken();
  if (token) headers['x-staff-session'] = token;
  if (idempotencyKey) headers['x-idempotency-key'] = idempotencyKey;
  if (edgeFunctionProxyBaseUrl) {
    const { data: auth, error: authError } = await requireClient().auth.getSession();
    if (authError || !auth.session?.access_token) throw new Error('Terminal authentication is required');
    const response = await fetch(`${edgeFunctionProxyBaseUrl}/${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: {
        ...headers,
        authorization: `Bearer ${auth.session.access_token}`,
        apikey: config.supabasePublishableKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const cause = new Error(payload?.error?.message || payload?.message || 'Edge Function request failed');
      cause.name = 'FunctionsError';
      cause.status = response.status;
      cause.code = payload?.error?.code;
      cause.details = payload?.error?.details;
      if (sessionRejected(cause)) clearStaffSession();
      throw cause;
    }
    return payload?.data ?? payload;
  }
  const { data, error } = await requireClient().functions.invoke(name, { body, headers });
  if (error) {
    let message = error.message || 'Edge Function request failed';
    let code;
    let errorDetails;
    try {
      const details = await error.context?.clone?.().json?.();
      message = details?.error?.message || details?.message || message;
      code = details?.error?.code;
      errorDetails = details?.error?.details;
    } catch (_) {}
    const cause = new Error(message);
    cause.name = error.name || 'FunctionsError';
    cause.status = error.context?.status;
    cause.code = code;
    cause.details = errorDetails;
    if (sessionRejected(cause)) clearStaffSession();
    throw cause;
  }
  return data?.data ?? data;
}

if (enabled) {
  for (const eventName of ['click', 'keydown', 'pointerdown', 'touchstart']) {
    window.addEventListener(eventName, touchStaffSession, { passive: true });
  }
  scheduleStaffExpiryCheck();
}

window.NashtyCloud = Object.freeze({
  enabled,
  client,
  hasStaffSession: () => Boolean(staffToken()),
  staffRole,
  clearStaffSession,
  async terminalLogin(email, password) {
    const { data, error } = await requireClient().auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },
  async terminalLogout() {
    clearStaffSession();
    const { error } = await requireClient().auth.signOut();
    if (error) throw error;
  },
  async getStaff() {
    const { data, error } = await requireClient().from('staff_profiles')
      .select('id,name,role,outlet_id,status').eq('status', 'active').order('name');
    if (error) throw error;
    return data ?? [];
  },
  async staffLogin(staffId, pin) {
    const result = await invoke('staff-login', { staffId, pin });
    rememberStaffSession(result);
    return result;
  },
  invoke,
  // Asks a manager's own PIN on this terminal. Returns { approvalId, maxAmount, managerStaffId }.
  managerApproval({ purpose, managerStaffId, pin, maxAmount, reason, orderId = null }) {
    return invoke('manager-approval', { purpose, managerStaffId, pin, maxAmount, reason, ...(orderId ? { orderId } : {}) });
  },
  moduleAction(action, payload = {}) {
    return invoke('module-data', { action, payload });
  },
  async getKdsOrders() {
    const { data, error } = await requireClient().from('orders')
      .select('id,order_number,order_type,table_number,created_at,order_status,staff_id,order_items(id,product_id,product_name,quantity,notes,kitchen_status,products(production_time_minutes),order_item_modifiers(option_name,unit_price,quantity,kind,group_name))')
      .in('order_status', ['confirmed', 'preparing', 'ready']).order('created_at');
    if (error) throw error;
    return (data ?? []).map((order) => ({
      ...order,
      order_number: order.order_number || '#0000',
      order_type: normalizeOrderType(order.order_type),
      created_at: isoOrNow(order.created_at),
      table_number: order.table_number || null,
      order_items: (order.order_items || []).map((item) => ({
        ...item,
        product_name: item.product_name || 'Item',
        quantity: Number(item.quantity) || 1,
        production_time: Number(item.products?.production_time_minutes) || 10,
        modifiers: (item.order_item_modifiers || []).map((modifier) => ({
          optionName: modifier.option_name,
          groupName: modifier.group_name,
          quantity: Number(modifier.quantity) || 1,
          priceAdjustment: Number(modifier.unit_price) || 0,
          kind: modifier.kind,
        })),
      })),
    }));
  },
  subscribeOutlet(table, outletId, onChange) {
    const channel = requireClient().channel(`${table}:${outletId}:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table, filter: `outlet_id=eq.${outletId}` }, onChange)
      .subscribe((status) => { if (status === 'SUBSCRIBED') onChange({ eventType: 'CONNECTED' }); });
    return () => requireClient().removeChannel(channel);
  },
});
