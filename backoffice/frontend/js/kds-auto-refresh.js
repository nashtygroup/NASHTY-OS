/**
 * KDS ANALYTICS AUTO-REFRESH
 * Automatically refreshes KDS analytics data when on kds-analytics page
 */

(function() {
  'use strict';

  // Configuration
  const REFRESH_INTERVAL = 10000; // 10 seconds
  let refreshTimer = null;
  let isActive = false;

  /**
   * Refresh KDS Analytics data
   */
  async function refreshKDSAnalytics() {
    // Only refresh if we're on kds-analytics page
    const currentPage = getCurrentPage();
    if (currentPage !== 'kds-analytics') {
      console.log('[KDS-REFRESH] Not on kds-analytics page, stopping refresh');
      stopAutoRefresh();
      return;
    }

    try {
      console.log('[KDS-REFRESH] Refreshing KDS analytics...');

      // Fetch fresh analytics data
      const res = await API.kds.getAnalytics(
        typeof currentKdsAnalyticsFilter !== 'undefined' && typeof getDateRange === 'function'
          ? getDateRange(currentKdsAnalyticsFilter)
          : {}
      );
      
      if (!res || !res.data) {
        console.warn('[KDS-REFRESH] No data received');
        return;
      }

      const analyticsData = res.data;
      
      // Update the KPIs
      updateKPIs(analyticsData);
      
      // Update the tables
      updateFastestProducts(analyticsData.fastestProducts || []);
      updateSlowestProducts(analyticsData.slowestProducts || []);
      
      console.log('[KDS-REFRESH] Analytics updated successfully');

    } catch (error) {
      console.error('[KDS-REFRESH] Error refreshing:', error);
    }
  }

  /**
   * Update KPI values in the UI
   */
  function updateKPIs(data) {
    const formatTime = (secs) => {
      if (!secs) return '0:00';
      const m = Math.floor(secs / 60);
      const s = Math.floor(secs % 60);
      return `${m}:${s.toString().padStart(2, '0')}`;
    };

    // Update Average Prep Time
    const avgPrepEl = document.querySelector('.kpi:nth-child(1) .kpi-val');
    if (avgPrepEl) {
      avgPrepEl.textContent = formatTime(data.avgPrepTimeSeconds || 0);
    }

    // Update Completed Orders
    const completedEl = document.querySelector('.kpi:nth-child(2) .kpi-val');
    const completedSubEl = document.querySelector('.kpi:nth-child(2) .kpi-sub');
    const completedDeltaEl = document.querySelector('.kpi:nth-child(2) .kpi-delta');
    if (completedEl) {
      completedEl.textContent = data.completedOrders || 0;
      if (completedSubEl) {
        completedSubEl.textContent = `dari ${data.totalOrders || 0} total`;
      }
      if (completedDeltaEl) {
        const completionRate = data.totalOrders > 0 ? Math.round((data.completedOrders / data.totalOrders) * 100) : 0;
        completedDeltaEl.textContent = `${completionRate}% completion`;
        completedDeltaEl.className = 'kpi-delta ' + (completionRate >= 80 ? 'delta-up' : 'delta-dn');
      }
    }

    // Update Over SLA
    const overSlaEl = document.querySelector('.kpi:nth-child(3) .kpi-val');
    const overSlaSubEl = document.querySelector('.kpi:nth-child(3) .kpi-sub');
    const overSlaDeltaEl = document.querySelector('.kpi:nth-child(3) .kpi-delta');
    if (overSlaEl) {
      overSlaEl.textContent = data.overSlaItemsCount || 0;
      if (overSlaDeltaEl) {
        const slaRate = data.totalItemsCount > 0 ? Math.round((data.overSlaItemsCount / data.totalItemsCount) * 100) : 0;
        overSlaDeltaEl.textContent = `${slaRate}% dari total item`;
        overSlaDeltaEl.className = 'kpi-delta ' + (slaRate <= 20 ? 'delta-up' : 'delta-dn');
      }
    }
  }

  /**
   * Update fastest products table
   */
  function updateFastestProducts(products) {
    const tbody = document.querySelector('.two-equal .card:nth-child(1) tbody');
    if (!tbody) return;

    const formatTime = (secs) => {
      if (!secs) return '0:00';
      const m = Math.floor(secs / 60);
      const s = Math.floor(secs % 60);
      return `${m}:${s.toString().padStart(2, '0')}`;
    };

    if (products.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center">Belum ada data</td></tr>';
    } else {
      tbody.innerHTML = products.map((p, i) => `
        <tr>
          <td><span class="badge badge-green">${i+1}</span></td>
          <td class="bold">${p.name}</td>
          <td class="mono">${formatTime(p.avg_prep_minutes * 60)}</td>
          <td class="mono">${p.production_time || 0} mnt</td>
          <td>${p.orders_count}</td>
        </tr>
      `).join('');
    }
  }

  /**
   * Update slowest products table
   */
  function updateSlowestProducts(products) {
    const tbody = document.querySelector('.two-equal .card:nth-child(2) tbody');
    if (!tbody) return;

    const formatTime = (secs) => {
      if (!secs) return '0:00';
      const m = Math.floor(secs / 60);
      const s = Math.floor(secs % 60);
      return `${m}:${s.toString().padStart(2, '0')}`;
    };

    if (products.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center">Belum ada data</td></tr>';
    } else {
      tbody.innerHTML = products.map((p, i) => `
        <tr>
          <td><span class="badge badge-red">${i+1}</span></td>
          <td class="bold">${p.name}</td>
          <td class="mono">${formatTime(p.avg_prep_minutes * 60)}</td>
          <td class="mono">${p.production_time || 0} mnt</td>
          <td>${p.orders_count}</td>
        </tr>
      `).join('');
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
      if (titleText === 'KDS — Analytics') {
        return 'kds-analytics';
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
    console.log('[KDS-REFRESH] Starting auto-refresh every', REFRESH_INTERVAL / 1000, 'seconds');
    
    // Initial refresh after 2 seconds
    setTimeout(() => refreshKDSAnalytics(), 2000);
    
    // Set up polling
    refreshTimer = setInterval(refreshKDSAnalytics, REFRESH_INTERVAL);
    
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
      console.log('[KDS-REFRESH] Auto-refresh stopped');
    }
  }

  /**
   * Initialize auto-refresh when page changes to kds-analytics
   */
  function initPageObserver() {
    // Watch for page changes
    const observer = new MutationObserver(() => {
      const currentPage = getCurrentPage();
      if (currentPage === 'kds-analytics') {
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
      if (currentPage === 'kds-analytics') {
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
  window.KDSAutoRefresh = {
    start: startAutoRefresh,
    stop: stopAutoRefresh,
    refresh: refreshKDSAnalytics,
    isActive: () => isActive
  };

  console.log('[KDS-REFRESH] Module loaded');
})();
