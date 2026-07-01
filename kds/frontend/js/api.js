/**
 * NASHTY KDS API Client
 * Centralized API communication layer for Kitchen Display System
 * 
 * Auto-refreshes orders every 5 seconds
 * Handles kitchen status updates
 */

const CLOUD = window.NashtyCloud?.enabled ? window.NashtyCloud : null;
const API_BASE = CLOUD ? '' : window.NashtyConfig.getApiBaseUrl();

function readSharedAuthJson(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); }
  catch (_) { return null; }
}

const sharedUser = readSharedAuthJson('nashty_user');
const sharedOutlet = readSharedAuthJson('nashty_outlet');

const API = {
  // Current session data
  session: {
    token: localStorage.getItem('nashty_token'),
    user: sharedUser,
    tenantId: sharedUser?.tenant_id || sharedUser?.tenantId || null,
    outletId: sharedOutlet?.id || sharedUser?.outlet_id || sharedUser?.outletId || null,
    shiftId: null
  },

  // Helper: Make HTTP request
  async request(endpoint, options = {}) {
    try {
      const headers = {
        'Content-Type': 'application/json',
        ...options.headers
      };

      // Add Authorization header if token exists
      if (API.session.token) {
        headers['Authorization'] = `Bearer ${API.session.token}`;
      }

      const response = await fetch(`${API_BASE}${endpoint}`, {
        headers,
        ...options
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Request failed');
      }

      return data;
    } catch (error) {
      console.error(`API Error [${endpoint}]:`, error);
      throw error;
    }
  },

  // ========== AUTH ==========
  auth: {
    async login(pin, outletId = null) {
      const data = await API.request('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ pin, outletId })
      });

      if (data.success && data.user && data.token) {
        // Store session with token
        API.session.token = data.token;
        API.session.user = data.user;
        API.session.tenantId = data.user.tenantId;
        API.session.outletId = data.user.outletId;
        
        // Store in localStorage
        localStorage.setItem('nashty_kds_session', JSON.stringify(API.session));
        console.log('[KDS] Session stored:', API.session);
      }

      return data;
    },

    logout() {
      API.session = {
        token: null,
        user: null,
        tenantId: null,
        outletId: null,
        shiftId: null
      };
      localStorage.removeItem('nashty_kds_session');
    },

    // Restore session from localStorage
    restoreSession() {
      const stored = localStorage.getItem('nashty_kds_session');
      if (stored) {
        try {
          API.session = JSON.parse(stored);
          console.log('[KDS] Session restored:', API.session);
          return true;
        } catch (e) {
          console.error('[KDS] Failed to restore session:', e);
        }
      }
      return false;
    }
  },

  // ========== ORDERS (KDS Specific) ==========
  orders: {
    // Get KDS queue (all pending/preparing orders)
    async getKDSQueue(outletId) {
      const params = new URLSearchParams({
        outletId: outletId || API.session.outletId
      });

      const response = await API.request(`/orders/kitchen/queue?${params}`);
      return response;
    },

    // Get all orders with filters
    async getAll(filters = {}) {
      if (CLOUD) {
        const orders = await CLOUD.getKdsOrders();
        return { orders: orders.map((order) => ({ ...order, items: order.order_items || [] })) };
      }
      if (!API.session.tenantId) {
        console.warn('[KDS] No tenantId in session');
        return { orders: [] };
      }
      
      const params = new URLSearchParams({
        tenantId: API.session.tenantId,
        outletId: API.session.outletId || 'demo-outlet',
        ...filters
      });

      return API.request(`/orders?${params}`);
    },

    // Update kitchen status
    async updateKitchenStatus(orderId, status) {
      const validStatuses = ['pending', 'preparing', 'ready', 'served'];
      if (!validStatuses.includes(status)) {
        throw new Error(`Invalid kitchen status: ${status}. Must be one of: ${validStatuses.join(', ')}`);
      }

      if (CLOUD) {
        const targetStatus = ({ pending: 'preparing', served: 'completed' })[status] || status;
        if (targetStatus === 'ready' || targetStatus === 'completed') {
          const { data: current, error } = await CLOUD.client.from('orders').select('order_status').eq('id', orderId).single();
          if (error) throw error;
          const steps = ['confirmed', 'preparing', 'ready', 'completed'];
          const currentIndex = steps.indexOf(current.order_status);
          const targetIndex = steps.indexOf(targetStatus);
          if (currentIndex === targetIndex) {
            return { orderId, status: targetStatus };
          }
          if (currentIndex === -1 || targetIndex === -1 || currentIndex > targetIndex) {
            throw new Error(`Invalid kitchen status transition from ${current.order_status} to ${targetStatus}`);
          }
          let response = null;
          for (let i = currentIndex + 1; i <= targetIndex; i += 1) {
            response = await CLOUD.invoke('kds-transition', { orderId, targetStatus: steps[i] }, crypto.randomUUID());
          }
          return response;
        }
        return CLOUD.invoke('kds-transition', { orderId, targetStatus }, crypto.randomUUID());
      }
      return API.request(`/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ kitchenStatus: status })
      });
    },

    // Get kitchen statistics
    async getKitchenStats(outletId) {
      const params = new URLSearchParams({
        outletId: outletId || API.session.outletId
      });

      return API.request(`/orders/kitchen/stats?${params}`);
    },

    async getConfig(outletId) {
      try {
        if (CLOUD) {
          const response = await API.settings.get(outletId);
          return {
            config: {
              kdsWarnThreshold: response.settings?.kds_warn_minutes || 10,
              kdsUrgentThreshold: response.settings?.kds_urgent_minutes || 20,
              kdsSoundEnabled: response.settings?.kds_sound_enabled !== false,
              kdsAutoSort: response.settings?.kds_auto_sort !== false
            }
          };
        }
        const response = await API.request(`/settings/${outletId || API.session.outletId}`);
        return {
          config: {
            kdsWarnThreshold: response.settings?.kds_warn_minutes || 10,
            kdsUrgentThreshold: response.settings?.kds_urgent_minutes || 20,
            kdsSoundEnabled: response.settings?.kds_sound_enabled !== false,
            kdsAutoSort: response.settings?.kds_auto_sort !== false
          }
        };
      } catch (error) {
        console.error('[KDS] Failed to fetch config:', error);
        // Return defaults
        return {
          config: {
            kdsWarnThreshold: 10,
            kdsUrgentThreshold: 20,
            kdsSoundEnabled: true,
            kdsAutoSort: true
          }
        };
      }
    }
  },

  // ========== SETTINGS ==========
  settings: {
    async get(outletId) {
      if (CLOUD) {
        const targetOutletId = outletId || API.session.outletId;
        const { data, error } = await CLOUD.client.from('settings').select('key,value').or(`outlet_id.is.null,outlet_id.eq.${targetOutletId}`);
        if (error) throw error;
        const settings = {};
        for (const entry of data || []) settings[entry.key] = entry.value;
        return { success: true, settings };
      }
      return API.request(`/settings/${outletId || API.session.outletId}`);
    }
  }
};

// Auto-restore session on load
if (typeof window !== 'undefined') {
  API.auth.restoreSession();
}

// Export for use
if (typeof module !== 'undefined' && module.exports) {
  module.exports = API;
}

// Expose API globally for app.js guard clause
window.API = API;

console.log('[KDS API] Client initialized');
