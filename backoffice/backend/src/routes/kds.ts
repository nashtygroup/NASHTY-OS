import { Router } from 'express';
import { query, get, run } from '../db/database';

const router = Router();

function buildOutletFilter(outletId: any, alias = 'o') {
  return outletId ? ` AND ${alias}.outlet_id = ?` : '';
}

// GET /api/kds/production-time/categories — category targets + live kitchen stats
router.get('/production-time/categories', (req, res) => {
  try {
    const { tenantId, outletId, dateFrom, dateTo, range } = req.query;

    if (!tenantId) {
      return res.status(400).json({ error: 'tenantId required' });
    }

    const outletFilter = buildOutletFilter(outletId, 'o');
    const outletParams = outletId ? [outletId] : [];

    const categories = query(`
      SELECT
        c.id,
        c.name,
        c.description,
        c.status,
        COUNT(p.id) AS product_count,
        COALESCE(ROUND(AVG(COALESCE(p.production_time, 10))), 10) AS target_minutes,
        MIN(COALESCE(p.production_time, 10)) AS min_target_minutes,
        MAX(COALESCE(p.production_time, 10)) AS max_target_minutes
      FROM categories c
      LEFT JOIN products p
        ON p.category_id = c.id
       AND p.tenant_id = c.tenant_id
       AND p.deleted_at IS NULL
       AND COALESCE(p.status, 'active') != 'deleted'
      WHERE c.tenant_id = ?
        AND c.deleted_at IS NULL
        AND COALESCE(c.status, 'active') != 'deleted'
      GROUP BY c.id
      ORDER BY c.display_order, c.name
    `, [tenantId]) as any[];

    const stats = query(`
      SELECT
        c.id AS category_id,
        COUNT(DISTINCT o.id) AS total_orders,
        COUNT(oi.id) AS total_items,
        SUM(CASE WHEN o.kitchen_status IN ('ready', 'served') THEN 1 ELSE 0 END) AS completed_items,
        SUM(CASE
          WHEN o.completed_at IS NOT NULL
           AND (julianday(o.completed_at) - julianday(o.created_at)) * 24 * 60 <= COALESCE(p.production_time, 10)
          THEN 1 ELSE 0 END) AS on_time_items,
        SUM(CASE
          WHEN o.completed_at IS NOT NULL
           AND (julianday(o.completed_at) - julianday(o.created_at)) * 24 * 60 > COALESCE(p.production_time, 10)
          THEN 1 ELSE 0 END) AS overdue_items,
        AVG(CASE
          WHEN o.completed_at IS NOT NULL
          THEN (julianday(o.completed_at) - julianday(o.created_at)) * 24 * 60
          ELSE NULL END) AS avg_prep_minutes
      FROM categories c
      LEFT JOIN products p
        ON p.category_id = c.id
       AND p.tenant_id = c.tenant_id
       AND p.deleted_at IS NULL
      LEFT JOIN order_items oi ON oi.product_id = p.id
      LEFT JOIN orders o
        ON o.id = oi.order_id
       AND o.tenant_id = c.tenant_id
       AND DATE(o.created_at, 'localtime') = DATE('now', 'localtime')
       ${outletFilter}
       AND o.order_status != 'cancelled'
      WHERE c.tenant_id = ?
        AND c.deleted_at IS NULL
      GROUP BY c.id
    `, [...outletParams, tenantId]) as any[];

    const statsByCategory = new Map(stats.map((row: any) => [row.category_id, row]));
    const data = categories.map((category: any) => {
      const row = statsByCategory.get(category.id) || {};
      const totalItems = Number(row.total_items || 0);
      const overdueItems = Number(row.overdue_items || 0);
      const onTimeItems = Number(row.on_time_items || 0);
      return {
        ...category,
        product_count: Number(category.product_count || 0),
        target_minutes: Number(category.target_minutes || 10),
        min_target_minutes: Number(category.min_target_minutes || category.target_minutes || 10),
        max_target_minutes: Number(category.max_target_minutes || category.target_minutes || 10),
        total_orders_today: Number(row.total_orders || 0),
        total_items_today: totalItems,
        completed_items_today: Number(row.completed_items || 0),
        on_time_items_today: onTimeItems,
        overdue_items_today: overdueItems,
        on_time_rate: totalItems > 0 ? Math.round((onTimeItems / totalItems) * 100) : 0,
        overdue_rate: totalItems > 0 ? Math.round((overdueItems / totalItems) * 100) : 0,
        avg_prep_minutes: row.avg_prep_minutes ? Number(row.avg_prep_minutes) : 0
      };
    });

    res.json({ success: true, data });
  } catch (error: any) {
    console.error('KDS production time categories error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/kds/analytics — Get KDS KPI metrics for a tenant/outlet for today
router.get('/analytics', (req, res) => {
  try {
    const { tenantId, outletId, dateFrom, dateTo, range } = req.query;

    if (!tenantId) {
      return res.status(400).json({ error: 'tenantId required' });
    }

    const params: any[] = [tenantId];
    let outletFilter = '';
    let joinedOutletFilter = '';
    const allTime = range === 'all';
    const orderDateFilter = [
      dateFrom ? " AND DATE(created_at, 'localtime') >= DATE(?)" : '',
      dateTo ? " AND DATE(created_at, 'localtime') <= DATE(?)" : '',
      !dateFrom && !dateTo && !allTime ? " AND DATE(created_at, 'localtime') = DATE('now', 'localtime')" : ''
    ].join('');
    const joinedDateFilter = [
      dateFrom ? " AND DATE(o.created_at, 'localtime') >= DATE(?)" : '',
      dateTo ? " AND DATE(o.created_at, 'localtime') <= DATE(?)" : '',
      !dateFrom && !dateTo && !allTime ? " AND DATE(o.created_at, 'localtime') = DATE('now', 'localtime')" : ''
    ].join('');
    if (dateFrom) params.push(dateFrom);
    if (dateTo) params.push(dateTo);
    if (outletId) {
      outletFilter = ' AND outlet_id = ?';
      joinedOutletFilter = ' AND o.outlet_id = ?';
      params.push(outletId);
    }

    // Orders completed today
    const completedOrdersQuery = `
      SELECT id, created_at, completed_at
      FROM orders
      WHERE tenant_id = ? ${orderDateFilter} ${outletFilter}
        AND kitchen_status IN ('ready', 'served')
    `;
    const completedOrders = query(completedOrdersQuery, params) as any[];

    // Calculate Average Prep Time
    let totalSeconds = 0;
    for (const o of completedOrders) {
      if (o.completed_at) {
        const diff = new Date(o.completed_at + (o.completed_at.includes('Z') ? '' : 'Z')).getTime() - new Date(o.created_at + (o.created_at.includes('Z') ? '' : 'Z')).getTime();
        totalSeconds += Math.max(0, diff / 1000);
      }
    }
    const avgPrepTimeSeconds = completedOrders.length > 0 ? totalSeconds / completedOrders.length : 0;
    
    // Total Orders Today
    const totalOrders = get(`
      SELECT COUNT(*) as count 
      FROM orders 
      WHERE tenant_id = ? ${orderDateFilter} ${outletFilter}
    `, params) as { count: number };

    // Over SLA (We need items to calculate this precisely, or we can just proxy it for now)
    // For analytics proxy: count order items where completed_at > created_at + production_time
    // Since production_time is in products, we join.
    const overSlaItemsQuery = `
      SELECT oi.id 
      FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      JOIN products p ON oi.product_id = p.id
      WHERE o.tenant_id = ? ${joinedDateFilter} ${joinedOutletFilter}
        AND o.completed_at IS NOT NULL
        AND (julianday(o.completed_at) - julianday(o.created_at)) * 24 * 60 > p.production_time
    `;
    const overSlaItemsCount = (query(overSlaItemsQuery, params) as any[]).length;
    const totalItemsCount = (query(`SELECT oi.id FROM order_items oi JOIN orders o ON oi.order_id = o.id WHERE o.tenant_id = ? ${joinedDateFilter} ${joinedOutletFilter}`, params) as any[]).length;

    // Fastest products
    const productStats = query(`
      SELECT p.name, 
             AVG((julianday(o.completed_at) - julianday(o.created_at)) * 24 * 60) as avg_prep_minutes,
             COUNT(oi.id) as orders_count,
             p.production_time
      FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      JOIN products p ON oi.product_id = p.id
      WHERE o.tenant_id = ? ${joinedDateFilter} ${joinedOutletFilter}
        AND o.completed_at IS NOT NULL
      GROUP BY p.id
      ORDER BY avg_prep_minutes ASC
    `, params) as any[];

    // Slowest / Over SLA products
    const slowestProducts = [...productStats].sort((a, b) => b.avg_prep_minutes - a.avg_prep_minutes);

    res.json({
      success: true,
      data: {
        avgPrepTimeSeconds,
        completedOrders: completedOrders.length,
        totalOrders: totalOrders.count,
        overSlaItemsCount,
        totalItemsCount,
        fastestProducts: productStats.slice(0, 5),
        slowestProducts: slowestProducts.slice(0, 5)
      }
    });
  } catch (error: any) {
    console.error('KDS Analytics error:', error);
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/kds/production-time/category/:categoryId — Bulk update production time for category
router.put('/production-time/category/:categoryId', (req, res) => {
  try {
    const { categoryId } = req.params;
    const { tenantId, timeMinutes } = req.body;

    if (timeMinutes === undefined || typeof timeMinutes !== 'number') {
      return res.status(400).json({ error: 'timeMinutes is required and must be a number' });
    }
    if (!Number.isFinite(timeMinutes) || timeMinutes < 1 || timeMinutes > 240) {
      return res.status(400).json({ error: 'timeMinutes must be between 1 and 240' });
    }

    const category = get('SELECT id, tenant_id, name FROM categories WHERE id = ? AND deleted_at IS NULL', [categoryId]) as any;
    if (!category) {
      return res.status(404).json({ error: 'Category not found' });
    }
    if (tenantId && category.tenant_id !== tenantId) {
      return res.status(403).json({ error: 'Category tenant mismatch' });
    }

    const result = run(`
      UPDATE products
      SET production_time = ?, updated_at = ?
      WHERE category_id = ?
        AND tenant_id = ?
        AND deleted_at IS NULL
    `, [
      timeMinutes,
      new Date().toISOString(),
      categoryId,
      category.tenant_id
    ]);

    res.json({
      success: true,
      message: 'Waktu produksi kategori berhasil diperbarui',
      updatedProducts: (result as any)?.changes || 0
    });
  } catch (error: any) {
    console.error('Update production time error:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;
