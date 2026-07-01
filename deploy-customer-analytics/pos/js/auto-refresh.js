/**
 * AUTO-REFRESH MODULE
 * Automatically refreshes product data from backend
 * for real-time sync with Backoffice edits
 */

(function() {
  'use strict';

  // Configuration
  const REFRESH_INTERVAL = 3000; // near real-time without reloading the page
  let refreshTimer = null;
  let lastRefreshTime = null;
  let isRefreshing = false;

  /**
   * Load fresh menu data from backend
   */
  async function refreshMenuData() {
    if (isRefreshing) {
      console.log('[AUTO-REFRESH] Already refreshing, skipping...');
      return;
    }

    try {
      isRefreshing = true;
      console.log('[AUTO-REFRESH] Fetching latest menu data...');

      // Get current outlet ID from localStorage
      const outletId = localStorage.getItem('nashty_outlet_id') || 'demo-outlet';
      
      // Fetch fresh menu data with modifiers
      const response = await API.menu.getOutletMenu(outletId);
      
      if (!response || !response.data || !response.data.items) {
        console.warn('[AUTO-REFRESH] No menu data received');
        return;
      }

      const freshMenuItems = response.data.items;
      
      // Transform menu data to MENU format (same as app.js)
      const freshMenu = freshMenuItems.map(p => {
        const opts = [];
        const addons = [];
        
        // Process modifier groups (same logic as app.js)
        if (p.modifier_groups) {
          p.modifier_groups.forEach(g => {
            // Addon/Tambahan goes to addons array
            if (g.type === 'addon' || g.name.toLowerCase().includes('addon') || g.name.toLowerCase().includes('tambahan')) {
              (g.options || []).forEach(o => addons.push({ id: o.id, n: o.name, p: o.price_adjustment }));
            } else {
              // Regular modifiers go to opts array
              opts.push({
                name: g.name,
                req: g.required === 1,
                multi: g.max_select > 1,
                choices: (g.options || []).map(o => ({ id: o.id, n: o.name, p: o.price_adjustment }))
              });
            }
          });
        }

        const isSoldOut = p.status === 'soldout' || p.status === 'sold_out' || p.is_active === 0 || p.status === 'inactive';

        return {
          id: p.id,
          cat: p.category_id,
          n: p.name,
          p: p.price,
          d: p.description || '',
          ico: p.category_name && p.category_name.toLowerCase().includes('minum') ? 'tea' : 'rice',
          sold: isSoldOut,
          opts: opts,
          addons: addons
        };
      });
      
      // Check if there are any changes
      const hasChanges = detectChanges(MENU, freshMenu);
      
      if (hasChanges) {
        console.log('[AUTO-REFRESH] Changes detected, updating UI...');
        
        // Update MENU array
        MENU = freshMenu;

        // Re-render UI
        if (typeof initCats === 'function') initCats();
        if (typeof renderMenu === 'function') renderMenu();
        
        lastRefreshTime = new Date();
        
        // Show notification
        showRefreshNotification('Menu updated');
        
        console.log('[AUTO-REFRESH] UI updated successfully');
      } else {
        console.log('[AUTO-REFRESH] No changes detected');
        lastRefreshTime = new Date();
      }

    } catch (error) {
      console.error('[AUTO-REFRESH] Error refreshing:', error);
    } finally {
      isRefreshing = false;
    }
  }

  /**
   * Detect if there are changes between old and new product lists
   */
  function detectChanges(oldMenu, newMenu) {
    if (!oldMenu || !newMenu) return true;
    if (oldMenu.length !== newMenu.length) return true;

    // Check for changes in products
    for (let i = 0; i < oldMenu.length; i++) {
      const oldP = oldMenu[i];
      const newP = newMenu.find(p => p.id === oldP.id);
      
      if (!newP) return true;
      
      // Check critical fields
      if (oldP.sold !== newP.sold) return true;
      if (oldP.p !== newP.p) return true;
      if (oldP.n !== newP.n) return true;
      
      // Check modifiers (opts)
      if (!oldP.opts || !newP.opts) {
        if (oldP.opts !== newP.opts) return true;
      } else if (oldP.opts.length !== newP.opts.length) {
        return true;
      } else {
        // Deep check modifier groups
        for (let j = 0; j < oldP.opts.length; j++) {
          const oldOpt = oldP.opts[j];
          const newOpt = newP.opts[j];
          
          if (!oldOpt || !newOpt) return true;
          if (oldOpt.name !== newOpt.name) return true;
          if (oldOpt.req !== newOpt.req) return true;
          if (oldOpt.multi !== newOpt.multi) return true;
          
          // Check modifier choices
          if (!oldOpt.choices || !newOpt.choices) {
            if (oldOpt.choices !== newOpt.choices) return true;
          } else if (oldOpt.choices.length !== newOpt.choices.length) {
            return true;
          } else {
            for (let k = 0; k < oldOpt.choices.length; k++) {
              if (oldOpt.choices[k].n !== newOpt.choices[k].n) return true;
              if (oldOpt.choices[k].p !== newOpt.choices[k].p) return true;
            }
          }
        }
      }
      
      // Check addons
      if (!oldP.addons || !newP.addons) {
        if (oldP.addons !== newP.addons) return true;
      } else if (oldP.addons.length !== newP.addons.length) {
        return true;
      } else {
        for (let j = 0; j < oldP.addons.length; j++) {
          if (oldP.addons[j].n !== newP.addons[j].n) return true;
          if (oldP.addons[j].p !== newP.addons[j].p) return true;
        }
      }
    }

    return false;
  }

  /**
   * Show refresh notification
   */
  function showRefreshNotification(message) {
    // Create notification element if it doesn't exist
    let notif = document.getElementById('refresh-notification');
    if (!notif) {
      notif = document.createElement('div');
      notif.id = 'refresh-notification';
      notif.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: #4CAF50;
        color: white;
        padding: 12px 20px;
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        z-index: 10000;
        font-size: 14px;
        font-weight: 500;
        opacity: 0;
        transition: opacity 0.3s ease;
        pointer-events: none;
      `;
      document.body.appendChild(notif);
    }

    notif.textContent = '✓ ' + message;
    notif.style.opacity = '1';

    setTimeout(() => {
      notif.style.opacity = '0';
    }, 3000);
  }

  /**
   * Manual refresh function
   */
  window.manualRefresh = async function() {
    console.log('[AUTO-REFRESH] Manual refresh triggered');
    await refreshMenuData();
  };

  /**
   * Start auto-refresh polling
   */
  function startAutoRefresh() {
    console.log('[AUTO-REFRESH] Starting auto-refresh every', REFRESH_INTERVAL / 1000, 'seconds');
    
    // Initial refresh
    setTimeout(() => refreshMenuData(), 2000);
    
    // Set up polling
    refreshTimer = setInterval(refreshMenuData, REFRESH_INTERVAL);
    
  }

  /**
   * Stop auto-refresh
   */
  function stopAutoRefresh() {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
      console.log('[AUTO-REFRESH] Stopped');
    }
  }

  /**
   * Initialize auto-refresh when DOM is ready
   */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      startAutoRefresh();
    });
  } else {
    startAutoRefresh();
  }

  // Expose to window for debugging
  window.AutoRefresh = {
    start: startAutoRefresh,
    stop: stopAutoRefresh,
    refresh: refreshMenuData,
    getLastRefresh: () => lastRefreshTime
  };

  console.log('[AUTO-REFRESH] Module loaded. Auto-refresh enabled.');
})();
