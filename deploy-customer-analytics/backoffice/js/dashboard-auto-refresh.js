/**
 * DASHBOARD AUTO-REFRESH
 * Automatically refreshes dashboard KPIs and charts when on dashboard page
 */

(function() {
  'use strict';

  // Configuration
  const REFRESH_INTERVAL = 15000; // 15 seconds
  let refreshTimer = null;
  let isActive = false;

  /**
   * Refresh Dashboard data
   */
  async function refreshDashboard() {
    // Only refresh if we're on dashboard page
    const currentPage = getCurrentPage();
    if (currentPage !== 'dashboard') {
      console.log('[DASHBOARD-REFRESH] Not on dashboard page, stopping refresh');
      stopAutoRefresh();
      return;
    }

    try {
      console.log('[DASHBOARD-REFRESH] Refreshing dashboard...');

      // Fetch fresh dashboard data
      const kpiParams = new URLSearchParams({
        tenantId: API.session.tenantId || 'demo-tenant',
        ...(API.session.outletId ? { outletId: API.session.outletId } : {}),
        ...(typeof currentDashboardFilter !== 'undefined' && typeof getDateRange === 'function' ? getDateRange(currentDashboardFilter) : {})
      });
      
      const [kpiRes, chartRes, customerRes] = await Promise.all([
        API.request('/dashboard/kpi?' + kpiParams),
        API.request('/dashboard/weekly-chart?' + kpiParams),
        API.request('/dashboard/customers?' + kpiParams)
      ]);

      if (kpiRes?.success && kpiRes.data) {
        updateKPIs(kpiRes.data);
        updateTopProducts(kpiRes.data.topProducts || []);
        updateSalesByType(kpiRes.data.salesByType || []);
      }

      if (chartRes?.success && chartRes.data) {
        updateWeeklyChart(chartRes.data);
      }
      if (customerRes?.success && customerRes.data) {
        updateCustomerAnalytics(customerRes.data);
      }
      
      console.log('[DASHBOARD-REFRESH] Dashboard updated successfully');

    } catch (error) {
      console.error('[DASHBOARD-REFRESH] Error refreshing:', error);
    }
  }

  /**
   * Update KPI cards
   */
  function updateKPIs(data) {
    const frS = window.frS || ((n) => {
      if (n === 0) return 'Rp 0';
      if (!n) return 'Rp 0';
      return 'Rp ' + Math.round(n).toLocaleString('id-ID');
    });

    const growthVal = data.growth || 0;

    // Update Pendapatan Hari Ini
    const revenueVal = document.querySelector('.kpi:nth-child(1) .kpi-val');
    const revenueSub = document.querySelector('.kpi:nth-child(1) .kpi-sub');
    const revenueDelta = document.querySelector('.kpi:nth-child(1) .kpi-delta');
    if (revenueVal) revenueVal.textContent = frS(data.netRevenue || 0);
    if (revenueSub) revenueSub.textContent = `${data.totalOrders || 0} transaksi`;
    if (revenueDelta) {
      revenueDelta.textContent = `${growthVal >= 0 ? '↑' : '↓'} ${Math.abs(growthVal)}% vs kemarin`;
      revenueDelta.className = 'kpi-delta ' + (growthVal >= 0 ? 'delta-up' : 'delta-dn');
    }

    // Update Rata-rata Order
    const avgVal = document.querySelector('.kpi:nth-child(2) .kpi-val');
    if (avgVal) avgVal.textContent = frS(data.averageOrderValue || 0);

    // Update Transaksi Hari Ini
    const ordersVal = document.querySelector('.kpi:nth-child(3) .kpi-val');
    if (ordersVal) ordersVal.textContent = data.totalOrders || 0;
  }

  function updateCustomerAnalytics(data) {
    const frS = window.frS || ((n) => {
      if (n === 0) return 'Rp 0';
      if (!n) return 'Rp 0';
      return 'Rp ' + Math.round(n).toLocaleString('id-ID');
    });
    const customerVal = document.querySelector('.kpi:nth-child(4) .kpi-val');
    const customerSub = document.querySelector('.kpi:nth-child(4) .kpi-sub');
    const customerDelta = document.querySelector('.kpi:nth-child(4) .kpi-delta');
    if (customerVal) customerVal.textContent = data.totalCustomers || 0;
    if (customerSub) customerSub.textContent = `${data.averageCustomersPerOrder || 0} pelanggan/order`;
    if (customerDelta) customerDelta.textContent = `${frS(data.averageSpendPerCustomer || 0)} / pelanggan`;
    updateCustomerChart(data.daily || []);
  }

  function updateCustomerChart(daily) {
    const container = document.querySelector('.dashboard-customer-chart');
    if (!container) return;
    const maxCustomers = Math.max(...daily.map((d) => Number(d.customers) || 0), 1);
    container.innerHTML = daily.length ? daily.map((d) => {
      const customers = Number(d.customers) || 0;
      const barHeight = Math.max(22, Math.round((customers / maxCustomers) * 140));
      return `
        <div class="bar-col">
          <div class="bar-val">${customers}</div>
          <div class="bar" style="height:${barHeight}px !important;background:linear-gradient(180deg,var(--bl),var(--gn))" title="${customers} pelanggan"></div>
          <div class="bar-lbl">${(d.dayName || '').substring(0, 3)}</div>
        </div>`;
    }).join('') : '<div style="padding:40px 0;text-align:center;width:100%;color:#999">Data pelanggan belum tersedia</div>';
  }

  /**
   * Update Top Products table
   */
  function updateTopProducts(products) {
    const tbody = document.querySelector('.two-col .card:nth-child(1) tbody');
    if (!tbody) return;

    const frS = window.frS || ((n) => {
      if (n === 0) return 'Rp 0';
      if (!n) return 'Rp 0';
      return 'Rp ' + Math.round(n).toLocaleString('id-ID');
    });

    if (products.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:20px;color:#999">Belum ada penjualan</td></tr>';
    } else {
      tbody.innerHTML = products.map((p, i) => {
        const colors = ['#F59E0B', '#9CA3AF', '#CD7C3F'];
        const bgColor = i < 3 ? colors[i] : 'var(--sf3)';
        const textColor = i < 3 ? '#fff' : 'var(--txt3)';
        
        return `
        <tr>
          <td><span style="width:22px;height:22px;border-radius:50%;background:${bgColor};color:${textColor};font-size:10px;font-weight:800;display:inline-flex;align-items:center;justify-content:center">${i + 1}</span></td>
          <td class="bold">${p.product_name || p.name || 'Unknown Product'}</td>
          <td>${p.total_qty || 0}</td>
          <td class="mono">${frS(p.total_sales || 0)}</td>
        </tr>`;
      }).join('');
    }
  }

  /**
   * Update Sales By Type
   */
  function updateSalesByType(byType) {
    const container = document.querySelector('[data-sales-by-type]');
    if (!container) return;

    const frS = window.frS || ((n) => {
      if (n === 0) return 'Rp 0';
      if (!n) return 'Rp 0';
      return 'Rp ' + Math.round(n).toLocaleString('id-ID');
    });

    const types = {
      'dine-in': { lbl: 'Dine In', col: '#22C55E' },
      'takeaway': { lbl: 'Take Away', col: '#F59E0B' },
      'gofood': { lbl: 'GoFood', col: '#E3175B' },
      'grabfood': { lbl: 'GrabFood', col: '#00B14F' },
      'shopeefood': { lbl: 'ShopeeFood', col: '#EE4D2D' }
    };

    const totalTypeSales = byType.reduce((sum, t) => sum + (t.total_sales || 0), 0) || 1;

    if (byType.length === 0) {
      container.innerHTML = '<div style="text-align:center;padding:15px;color:#999;font-size:13px">Belum ada data</div>';
    } else {
      container.innerHTML = byType.map(t => {
        const ty = types[t.order_type] || { lbl: t.order_type || 'Lainnya', col: '#888' };
        const pct = Math.round(((t.total_sales || 0) / totalTypeSales) * 100);
        
        return `
        <div>
          <div style="display:flex;justify-content:space-between;margin-bottom:3px">
            <span style="font-size:12px;font-weight:600;display:flex;align-items:center;gap:6px">
              <span style="width:8px;height:8px;border-radius:50%;background:${ty.col};display:inline-block"></span>${ty.lbl}
            </span>
            <span style="font-size:12px;font-family:var(--mo)">${frS(t.total_sales)}</span>
          </div>
          <div style="height:5px;background:var(--sf3);border-radius:3px;overflow:hidden">
            <div style="height:100%;width:${pct}%;background:${ty.col};border-radius:3px"></div>
          </div>
        </div>`;
      }).join('');
    }
  }

  /**
   * Update Weekly Chart - PROPORTIONAL V2.1 (Fixed 2026-06-21)
   */
  function updateWeeklyChart(chartData) {
    const chartContainer = document.querySelector('.dashboard-revenue-chart');
    if (!chartContainer) return;

    const frS = window.frS || ((n) => {
      if (n === 0) return 'Rp 0';
      if (!n) return 'Rp 0';
      return 'Rp ' + Math.round(n).toLocaleString('id-ID');
    });

    if (chartData.length === 0) {
      chartContainer.innerHTML = '<div style="padding:40px 0;text-align:center;width:100%;color:#999">Data belum tersedia</div>';
    } else {
      // Calculate revenue range for proportional scaling
      const revenues = chartData.map(c => c.revenue || 0);
      const maxRevenue = Math.max(...revenues, 1);
      const minRevenue = Math.min(...revenues.filter(r => r > 0), 0);
      
      console.log('🔁 AUTO-REFRESH Chart V2.1:', { revenues, maxRevenue, minRevenue });
      
      chartContainer.innerHTML = chartData.map((c, idx) => {
        const revenue = c.revenue || 0;
        let barHeight;
        
        if (revenue === 0) {
          barHeight = 30;
        } else if (maxRevenue === minRevenue) {
          barHeight = 100;
        } else {
          const percentage = (revenue - minRevenue) / (maxRevenue - minRevenue);
          barHeight = Math.round(40 + (percentage * 120));
        }
        
        return `
        <div class="bar-col">
          <div class="bar-val">${frS(revenue).replace('Rp ', '')}</div>
          <div class="bar" style="height:${barHeight}px !important;background:linear-gradient(180deg,var(--or),var(--orD))" title="${frS(revenue)}"></div>
          <div class="bar-lbl">${(c.dayName || '').substring(0, 3)}</div>
        </div>`;
      }).join('');
    }
  }

  /**
   * Get current page from URL hash or page state
   */
  function getCurrentPage() {
    // Try to get from global state if available
    if (window.currentPage) {
      return window.currentPage;
    }
    
    // Try to get from URL hash
    const hash = window.location.hash.replace('#', '');
    if (hash) {
      return hash;
    }

    // Try to get from page title
    const pageTitle = document.getElementById('trail-cur');
    if (pageTitle) {
      const titleText = pageTitle.textContent.trim();
      if (titleText === 'Dashboard') {
        return 'dashboard';
      }
    }

    return null;
  }

  /**
   * Start auto-refresh
   */
  function startAutoRefresh() {
    if (isActive) return;
    
    isActive = true;
    console.log('[DASHBOARD-REFRESH] Starting auto-refresh every', REFRESH_INTERVAL / 1000, 'seconds');
    
    // Initial refresh after 2 seconds
    setTimeout(() => refreshDashboard(), 2000);
    
    // Set up polling
    refreshTimer = setInterval(refreshDashboard, REFRESH_INTERVAL);
    
  }

  /**
   * Stop auto-refresh
   */
  function stopAutoRefresh() {
    if (!isActive) return;
    
    isActive = false;
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
      console.log('[DASHBOARD-REFRESH] Auto-refresh stopped');
    }
  }

  /**
   * Initialize auto-refresh when page changes to dashboard
   */
  function initPageObserver() {
    // Watch for page changes
    const observer = new MutationObserver(() => {
      const currentPage = getCurrentPage();
      if (currentPage === 'dashboard') {
        startAutoRefresh();
      } else if (isActive) {
        stopAutoRefresh();
      }
    });

    // Observe page-area for changes
    const pageArea = document.getElementById('page-area');
    if (pageArea) {
      observer.observe(pageArea, { childList: true, subtree: true });
    }

    // Also check on hash change
    window.addEventListener('hashchange', () => {
      const currentPage = getCurrentPage();
      if (currentPage === 'dashboard') {
        startAutoRefresh();
      } else if (isActive) {
        stopAutoRefresh();
      }
    });
  }

  /**
   * Initialize when DOM is ready
   */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPageObserver);
  } else {
    initPageObserver();
  }

  // Expose to window for debugging
  window.DashboardAutoRefresh = {
    start: startAutoRefresh,
    stop: stopAutoRefresh,
    refresh: refreshDashboard,
    isActive: () => isActive
  };

  console.log('[DASHBOARD-REFRESH] Module loaded');
})();
