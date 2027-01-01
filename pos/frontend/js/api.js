/**
 * NASHTY POS API Client
 * Centralized API communication layer
 * 
 * USAGE in HTML mockups:
 * <script src="api-client.js"></script>
 * 
 * Then use: API.auth.login(pin), API.products.getAll(), etc.
 */

const CLOUD = window.NashtyCloud?.enabled ? window.NashtyCloud : null;
const API_BASE = CLOUD ? '' : '/api';
const PAYMENT_LABELS = { tunai: 'Tunai', cash: 'Tunai', qris: 'QRIS', bca: 'Debit BCA', debit: 'Debit', transfer: 'Transfer', gofood: 'GoFood', grabfood: 'GrabFood', shopee: 'ShopeeFood', shopeefood: 'ShopeeFood' };

function normalizeOrderType(value) {
  return ({ 'dine-in': 'dine', takeaway: 'take', take_away: 'take' })[value] || value || 'dine';
}

function normalizePaymentLabel(value) {
  return PAYMENT_LABELS[String(value || '').trim().toLowerCase()] || value;
}

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function isoOrNow(value) {
  const date = new Date(value || Date.now());
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function normalizeCloudOrder(order) {
  const payments = Array.isArray(order.payments) ? order.payments : [];
  const payment = payments[0] || {};
  return {
    ...order,
    order_number: order.order_number || '#0000',
    order_type: normalizeOrderType(order.order_type),
    created_at: isoOrNow(order.created_at),
    cashier_name: order.cashier_name || order.staff_name || 'System',
    payment_method: normalizePaymentLabel(order.payment_method) || normalizePaymentLabel(payment.method) || 'Belum dibayar',
    subtotal: numberOrZero(order.subtotal),
    discount: numberOrZero(order.discount),
    tax: numberOrZero(order.tax),
    taxRateBps: order.tax_rate_bps,
    service_charge: numberOrZero(order.service_charge),
    serviceChargeRateBps: order.service_charge_rate_bps,
    total: numberOrZero(order.total),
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

const API = {
  // Current session data
  session: {
    token: null,
    user: null,
    tenantId: null,
    outletId: null,
    shiftId: null,
    shift: null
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
    async getStaff(outletId = null) {
      const query = outletId ? `?outletId=${outletId}` : '';
      return API.request(`/auth/staff${query}`);
    },

    async login(pin, outletId = null) {
      const data = await API.request('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ pin, outletId })
      });

      console.log('Login response:', data);

      if (data.success && data.user && data.token) {
        // Store session with token
        API.session.token = data.token;
        API.session.user = data.user;
        API.session.tenantId = data.user.tenantId;
        API.session.outletId = data.user.outletId;
        
        // Store in localStorage
        localStorage.setItem('nashty_session', JSON.stringify(API.session));
        console.log('Session stored:', API.session);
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
      localStorage.removeItem('nashty_session');
    },

    // Restore session from localStorage
    restoreSession() {
      const stored = localStorage.getItem('nashty_session');
      if (stored) {
        try {
          API.session = JSON.parse(stored);
          return true;
        } catch (e) {
          console.error('Failed to restore session:', e);
        }
      }
      return false;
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
      const response = await API.request(`/categories/${id}`);
      return {
        success: true,
        data: response.category
      };
    },

    async create(payload) {
      return API.request('/categories', {
        method: 'POST',
        body: JSON.stringify({ ...payload, tenantId: API.session.tenantId })
      });
    },

    async update(id, payload) {
      return API.request(`/categories/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
    },

    async updateStatus(id, status) {
      return API.request(`/categories/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
    },

    async getProducts(id) {
      return API.request(`/categories/${id}/products`);
    },

    async delete(id) {
      return API.request(`/categories/${id}`, {
        method: 'DELETE'
      });
    }
  },

  // ========== PRODUCTS ==========
  products: {
    async getAll(filters = {}) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      if (CLOUD) {
        let query = CLOUD.client.from('orders').select('*,order_items(*),payments(*)').order('created_at', { ascending: false });
        if (filters.status) query = query.eq('order_status', filters.status);
        const { data, error } = await query.limit(Number(filters.limit) || 1000);
        if (error) throw error;
        return { success: true, orders: (data || []).map(normalizeCloudOrder) };
      }
      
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
      const response = await API.request(`/products/${id}`);
      return {
        success: true,
        data: response.product
      };
    },

    async toggleFavorite(id) {
      return API.request(`/products/${id}/favorite`, {
        method: 'PATCH'
      });
    },

    async create(payload) {
      return API.request('/products', {
        method: 'POST',
        body: JSON.stringify({ ...payload, tenantId: API.session.tenantId })
      });
    },

    async update(id, payload) {
      return API.request(`/products/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
    },

    async updateStatus(id, status) {
      return API.request(`/products/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      });
    },

    async removeFromCategory(id) {
      return API.request(`/products/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ categoryId: null })
      });
    },

    async delete(id) {
      return API.request(`/products/${id}`, {
        method: 'DELETE'
      });
    }
  },

  // ========== ORDERS ==========
  orders: {
    async create(orderData) {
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

      return API.request('/orders', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },

    async getAll(filters = {}) {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      
      const params = new URLSearchParams({
        tenantId: API.session.tenantId,
        outletId: API.session.outletId,
        ...filters
      });

      return API.request(`/orders?${params}`);
    },

    async getById(id) {
      return API.request(`/orders/${id}`);
    },

    async updateStatus(id, status) {
      return API.request(`/orders/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify(status)
      });
    }
  },

  // ========== SHIFTS ==========
  shifts: {
    async start(startCash, pettyCash) {
      if (!API.session.outletId) throw new Error('No outlet ID in session');
      if (!API.session.user) throw new Error('No user in session');

      try {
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
          localStorage.setItem('nashty_session', JSON.stringify(API.session));
        }

        return data;
      } catch (err) {
        if (err.message && err.message.includes('already has an open shift')) {
          console.warn('API Start caught open shift error, auto-fetching active shift...');
          const activeRes = await API.request(`/shifts/active?userId=${API.session.user.id}&_t=${Date.now()}`);
          if (activeRes.shift) {
            API.session.shiftId = activeRes.shift.id;
            API.session.shift = activeRes.shift;
            localStorage.setItem('nashty_session', JSON.stringify(API.session));
            return { success: true, shift: activeRes.shift, autoResumed: true };
          }
        }
        throw err;
      }
    },

    async updatePettyCash(shiftId, amount) {
      const data = await API.request(`/shifts/${shiftId}/petty-cash`, {
        method: 'POST',
        body: JSON.stringify({ amount })
      });

      if (data.success && data.shift) {
        API.session.shift = data.shift;
        localStorage.setItem('nashty_session', JSON.stringify(API.session));
      }

      return data;
    },

    async end(shiftId, endCash, notes = '') {
      const data = await API.request(`/shifts/${shiftId}/end`, {
        method: 'POST',
        body: JSON.stringify({ endCash, notes })
      });

      if (data.success) {
        API.session.shiftId = null;
        API.session.shift = null;
        localStorage.setItem('nashty_session', JSON.stringify(API.session));
      }

      return data;
    },

    async getActive() {
      if (!API.session.user) throw new Error('No user in session');
      
      const data = await API.request(`/shifts/active?userId=${API.session.user.id}&_t=${Date.now()}`);
      
      if (data.shift) {
        API.session.shiftId = data.shift.id;
        API.session.shift = data.shift;
        localStorage.setItem('nashty_session', JSON.stringify(API.session));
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
      const data = await API.request(`/shifts/${shiftId}/stats`);
      return data;
    },

    async getHistory(filters = {}) {
      const params = new URLSearchParams({
        outletId: API.session.outletId,
        ...filters
      });

      return API.request(`/shifts?${params}`);
    }
  },

  // ========== MENU ==========
  menu: {
    async getOutletMenu(outletId) {
      if (!outletId) throw new Error('No outlet ID provided');
      
      return API.request(`/menu/outlet/${outletId}`);
    }
  },

  // ========== SETTINGS ==========
  settings: {
    async getAll() {
      if (!API.session.outletId) throw new Error('No outlet ID in session');
      
      return API.request(`/settings/${API.session.outletId}`);
    },

    async getReceiptSettings() {
      if (!API.session.outletId) throw new Error('No outlet ID in session');
      
      const data = await API.request(`/settings/${API.session.outletId}`);
      
      // Extract receipt-related settings
      const receiptSettings = {};
      if (data.settings) {
        Object.keys(data.settings).forEach(key => {
          if (key.startsWith('receipt')) {
            receiptSettings[key] = data.settings[key];
          }
        });
      }
      
      return receiptSettings;
    },

    async getKitchenReceiptSettings() {
      if (!API.session.outletId) throw new Error('No outlet ID in session');

      const data = await API.request(`/settings/${API.session.outletId}`);
      const receiptSettings = {};
      const settings = data.settings || {};
      Object.keys(settings).forEach(key => {
        if (key.startsWith('receipt')) receiptSettings[key] = settings[key];
      });
      Object.keys(settings).forEach(key => {
        if (key.startsWith('kitchenReceipt')) {
          receiptSettings[key.replace(/^kitchenReceipt/, 'receipt')] = settings[key];
        }
      });

      return receiptSettings;
    },

    async getPaymentMethods() {
      if (!API.session.outletId) throw new Error('No outlet ID in session');
      const data = await API.request(`/settings/${API.session.outletId}`);
      return Array.isArray(data.paymentMethods) ? data.paymentMethods : [];
    },

    async save(payload) {
      if (!API.session.outletId) throw new Error('No outlet ID in session');
      return API.request(`/settings/${API.session.outletId}`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    }
  },

  receipts: {
    async preview(payload) {
      return API.request('/receipts/preview', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },
    async printJob(payload) {
      return API.request('/receipts/print-job', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },
    async print(payload) {
      return API.request('/receipts/print', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },
    async test(kind = 'full', profile = '58mm') {
      return API.request(`/receipts/test/${encodeURIComponent(kind)}?profile=${encodeURIComponent(profile)}`);
    }
  },

  modifiers: {
    async getAll() {
      if (!API.session.tenantId) throw new Error('No tenant ID in session');
      const response = await API.request(`/modifiers?tenantId=${API.session.tenantId}`);
      return {
        success: true,
        modifiers: response.modifiers || []
      };
    },

    async create(payload) {
      return API.request('/modifiers', {
        method: 'POST',
        body: JSON.stringify({ ...payload, tenantId: API.session.tenantId })
      });
    },

    async update(id, payload) {
      return API.request(`/modifiers/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
    },

    async delete(id) {
      return API.request(`/modifiers/${id}`, {
        method: 'DELETE'
      });
    },

    async createOption(groupId, payload) {
      return API.request(`/modifiers/${groupId}/options`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    },

    async deleteOption(optionId) {
      return API.request(`/modifiers/options/${optionId}`, {
        method: 'DELETE'
      });
    },

    async getProducts(groupId) {
      return API.request(`/modifiers/${groupId}/products`);
    },

    async assignProduct(groupId, productId) {
      return API.request(`/modifiers/${groupId}/assign-product`, {
        method: 'POST',
        body: JSON.stringify({ productId })
      });
    },

    async unassignProduct(groupId, productId) {
      return API.request(`/modifiers/${groupId}/unassign-product/${productId}`, {
        method: 'DELETE'
      });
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
