import { Router } from 'express';
import { query } from '../db/database';
import { FinancialCalculationService } from '../services/FinancialCalculationService';

const router = Router();

function localDateKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function dashboardChartDays(range: any) {
  return range === 'today' ? 2 : range === 'all' ? 30 : range === '30d' ? 30 : 7;
}

function dashboardCustomChartDays(dateFrom: any, dateTo: any) {
  const from = new Date(`${dateFrom || dateTo || localDateKey(new Date())}T00:00:00`);
  const to = new Date(`${dateTo || dateFrom || localDateKey(new Date())}T00:00:00`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return 7;
  const diff = Math.floor((to.getTime() - from.getTime()) / 86400000) + 1;
  return Math.min(Math.max(diff, 1), 60);
}

function dashboardChartDates(range: any, dateTo: any, dateFrom: any) {
  const end = new Date(`${dateTo || localDateKey(new Date())}T00:00:00`);
  const safeEnd = Number.isNaN(end.getTime()) ? new Date() : end;
  const dates: string[] = [];
  const days = range === 'custom' ? dashboardCustomChartDays(dateFrom, dateTo) : dashboardChartDays(range);
  for (let i = days - 1; i >= 0; i -= 1) {
    const day = new Date(safeEnd);
    day.setDate(safeEnd.getDate() - i);
    dates.push(localDateKey(day));
  }
  return dates;
}

function dashboardChartWindow(queryParams: any) {
  const dates = dashboardChartDates(queryParams.range, queryParams.dateTo, queryParams.dateFrom);
  return { dates, dateFrom: dates[0], dateTo: dates[dates.length - 1] };
}

function buildPaidOrderWhere(queryParams: any) {
  const { tenantId, outletId, dateFrom, dateTo, range } = queryParams;
  let whereClause = "WHERE o.tenant_id = ? AND o.payment_status = 'paid' AND o.order_status != 'cancelled'";
  const params: any[] = [tenantId];

  if (outletId) {
    whereClause += ' AND o.outlet_id = ?';
    params.push(outletId);
  }
  if (dateFrom) {
    whereClause += " AND DATE(o.created_at, 'localtime') >= DATE(?)";
    params.push(dateFrom);
  }
  if (dateTo) {
    whereClause += " AND DATE(o.created_at, 'localtime') <= DATE(?)";
    params.push(dateTo);
  }
  if (!dateFrom && !dateTo && range !== 'all') {
    whereClause += " AND DATE(o.created_at, 'localtime') = DATE('now', 'localtime')";
  }

  return { whereClause, params, allTime: range === 'all' };
}

// GET /api/dashboard/kpi — Dashboard KPIs
router.get('/kpi', (req, res) => {
  try {
    const { tenantId, outletId, dateFrom, dateTo, range } = req.query;

    if (!tenantId) {
      return res.status(400).json({ error: 'tenantId required' });
    }

    let whereClause = "WHERE o.tenant_id = ? AND o.payment_status = 'paid' AND o.order_status != 'cancelled'";
    const params: any[] = [tenantId];

    if (outletId) {
      whereClause += ' AND o.outlet_id = ?';
      params.push(outletId);
    }
    if (dateFrom) {
      whereClause += " AND DATE(o.created_at, 'localtime') >= DATE(?)";
      params.push(dateFrom);
    }
    if (dateTo) {
      whereClause += " AND DATE(o.created_at, 'localtime') <= DATE(?)";
      params.push(dateTo);
    }

    const allTime = range === 'all';
    const rangeParams = dateFrom || dateTo || allTime
      ? [whereClause, params]
      : [`${whereClause} AND DATE(o.created_at, 'localtime') = DATE('now', 'localtime')`, params];
    const yesterdayParams = [`${whereClause} AND DATE(o.created_at, 'localtime') = DATE('now', '-1 day', 'localtime')`, params];

    const kpi = FinancialCalculationService.getDashboardKpi(tenantId as string, rangeParams, yesterdayParams);
    const topProducts = FinancialCalculationService.getTopProducts(tenantId as string, rangeParams, 10);
    const salesByType = FinancialCalculationService.getSalesByOrderType(tenantId as string, rangeParams);

    res.json({
      success: true,
      data: {
        date: new Date().toISOString().split('T')[0],
        totalOrders: kpi.today?.total_orders || 0,
        grossRevenue: kpi.today?.gross_sales || 0,
        netRevenue: kpi.today?.net_sales || 0,
        totalCollected: kpi.today?.total_collected || 0,
        totalCogs: kpi.today?.total_cogs || 0,
        grossProfit: kpi.today?.gross_profit || 0,
        totalDiscounts: kpi.today?.total_discount || 0,
        averageOrderValue: kpi.today?.avg_order_value || 0,
        paymentMethods: [],
        yesterday: kpi.yesterday,
        growth: kpi.growth,
        topProducts,
        salesByType
      }
    });
  } catch (error: any) {
    console.error('Get KPI error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/dashboard/recent-orders — Recent orders
router.get('/customers', (req, res) => {
  try {
    const { tenantId } = req.query;

    if (!tenantId) {
      return res.status(400).json({ error: 'tenantId required' });
    }

    const { whereClause, params, allTime } = buildPaidOrderWhere(req.query);
    const chartWindow = dashboardChartWindow(req.query);
    const dailyWhere = buildPaidOrderWhere({
      ...req.query,
      dateFrom: chartWindow.dateFrom,
      dateTo: chartWindow.dateTo,
      range: undefined
    });
    const summary = query(`
      SELECT
        COUNT(*) as total_orders,
        COALESCE(SUM(COALESCE(o.guest_count, 0)), 0) as total_customers,
        COALESCE(SUM(o.total), 0) as total_sales,
        COALESCE(AVG(o.total), 0) as avg_order_value,
        SUM(CASE WHEN NULLIF(o.customer_phone, '') IS NOT NULL THEN 1 ELSE 0 END) as member_orders
      FROM orders o
      ${whereClause}
    `, params)[0] || {};
    const daily = query(`
      SELECT
        DATE(o.created_at, 'localtime') as date,
        COUNT(*) as order_count,
        COALESCE(SUM(COALESCE(o.guest_count, 0)), 0) as customers,
        COALESCE(SUM(o.total), 0) as revenue
      FROM orders o
      ${dailyWhere.whereClause}
      GROUP BY DATE(o.created_at, 'localtime')
      ORDER BY date ASC
    `, dailyWhere.params).map((row: any) => ({
      ...row,
      dayName: new Date(`${row.date}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'short' })
    }));
    const dailyByDate = new Map(daily.map((row: any) => [row.date, row]));
    const byOrderType = query(`
      SELECT
        COALESCE(o.order_type, 'lainnya') as order_type,
        COUNT(*) as order_count,
        COALESCE(SUM(COALESCE(o.guest_count, 0)), 0) as customers,
        COALESCE(SUM(o.total), 0) as revenue
      FROM orders o
      ${whereClause}
      GROUP BY COALESCE(o.order_type, 'lainnya')
      ORDER BY customers DESC
    `, params);

    const customers = Number(summary.total_customers || 0);
    const sales = Number(summary.total_sales || 0);
    const orders = Number(summary.total_orders || 0);
    const memberOrders = Number(summary.member_orders || 0);

    res.json({
      success: true,
      data: {
        allTime,
        totalCustomers: customers,
        totalOrders: orders,
        totalSales: sales,
        averageOrderValue: Math.round(Number(summary.avg_order_value || 0)),
        averageSpendPerCustomer: customers ? Math.round(sales / customers) : 0,
        averageCustomersPerOrder: orders ? Number((customers / orders).toFixed(1)) : 0,
        memberOrders,
        nonMemberOrders: Math.max(0, orders - memberOrders),
        daily: chartWindow.dates.map((date) => dailyByDate.get(date) || {
          date,
          dayName: new Date(`${date}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'short' }),
          order_count: 0,
          customers: 0,
          revenue: 0
        }),
        byOrderType
      }
    });
  } catch (error: any) {
    console.error('Customer analytics error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.get('/recent-orders', (req, res) => {
  try {
    const { tenantId, outletId, limit = 10 } = req.query;

    if (!tenantId) {
      return res.status(400).json({ error: 'tenantId required' });
    }

    let sql = `
      SELECT o.id, o.order_number, o.order_type, o.table_number,
             o.total, o.payment_method, o.order_status, o.created_at,
             u.name as cashier_name
      FROM orders o
      LEFT JOIN users u ON o.user_id = u.id
      WHERE o.tenant_id = ?
    `;
    const params: any[] = [tenantId];

    if (outletId) {
      sql += ' AND o.outlet_id = ?';
      params.push(outletId);
    }

    sql += ' ORDER BY o.created_at DESC LIMIT ?';
    params.push(Number(limit));

    const orders = query(sql, params);

    res.json({ success: true, orders });
  } catch (error: any) {
    console.error('Get recent orders error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/dashboard/weekly-chart — 7-day revenue chart
router.get('/weekly-chart', (req, res) => {
  try {
    const { tenantId, outletId } = req.query;

    if (!tenantId) {
      return res.status(400).json({ error: 'tenantId required' });
    }

    const chartWindow = dashboardChartWindow(req.query);
    let whereClause = "WHERE o.tenant_id = ? AND o.payment_status = 'paid' AND o.order_status != 'cancelled'";
    const params: any[] = [tenantId];

    if (outletId) {
      whereClause += ' AND o.outlet_id = ?';
      params.push(outletId);
    }
    whereClause += " AND DATE(o.created_at, 'localtime') >= DATE(?) AND DATE(o.created_at, 'localtime') <= DATE(?)";
    params.push(chartWindow.dateFrom, chartWindow.dateTo);

    const rows = query(`
        SELECT
          DATE(o.created_at, 'localtime') as date,
          COUNT(*) as order_count,
          COALESCE(SUM(o.total), 0) as revenue,
          COALESCE(AVG(o.total), 0) as avg_order_value
        FROM orders o
        ${whereClause}
        GROUP BY DATE(o.created_at, 'localtime')
        ORDER BY date ASC
      `, params);
    const byDate = new Map(rows.map((row: any) => [row.date, row]));
    const result = chartWindow.dates.map((date) => {
      const row: any = byDate.get(date) || {};
      return {
        date,
        dayName: new Date(`${date}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'short' }),
        order_count: row.order_count || 0,
        revenue: row.revenue || 0,
        avg_order_value: row.avg_order_value || 0
      };
    });

    res.json({ success: true, data: result });
  } catch (error: any) {
    console.error('Weekly chart error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/dashboard/payment-distribution — Payment method distribution
router.get('/payment-distribution', (req, res) => {
  try {
    const { tenantId, outletId, dateFrom, dateTo } = req.query;

    if (!tenantId) {
      return res.status(400).json({ error: 'tenantId required' });
    }

    let whereClause = "WHERE o.tenant_id = ? AND o.payment_status = 'paid' AND o.order_status != 'cancelled'";
    const params: any[] = [tenantId];

    if (outletId) { whereClause += ' AND o.outlet_id = ?'; params.push(outletId); }
    if (dateFrom) { whereClause += " AND DATE(o.created_at, 'localtime') >= DATE(?)"; params.push(dateFrom); }
    if (dateTo) { whereClause += " AND DATE(o.created_at, 'localtime') <= DATE(?)"; params.push(dateTo); }

    if (!dateFrom && !dateTo) {
      whereClause += " AND DATE(o.created_at, 'localtime') = DATE('now', 'localtime')";
    }

    const result = FinancialCalculationService.getPaymentDistribution(tenantId as string, [whereClause, params]);
    const total = result.reduce((sum: number, d: any) => sum + (d.total_amount || 0), 0);

    res.json({ success: true, data: result, total });
  } catch (error: any) {
    console.error('Payment distribution error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/dashboard/top-products — Top 10 products
router.get('/top-products', (req, res) => {
  try {
    const { tenantId, outletId, period = 'today' } = req.query;

    if (!tenantId) {
      return res.status(400).json({ error: 'tenantId required' });
    }

    let whereClause = "WHERE o.tenant_id = ? AND o.payment_status = 'paid' AND o.order_status != 'cancelled'";
    const params: any[] = [tenantId];

    if (outletId) { whereClause += ' AND o.outlet_id = ?'; params.push(outletId); }

    switch (period) {
      case 'today':
        whereClause += " AND DATE(o.created_at, 'localtime') = DATE('now', 'localtime')";
        break;
      case 'week':
        whereClause += " AND DATE(o.created_at, 'localtime') >= DATE('now', '-7 days', 'localtime')";
        break;
      case 'month':
        whereClause += " AND DATE(o.created_at, 'localtime') >= DATE('now', '-30 days', 'localtime')";
        break;
    }

    const products = FinancialCalculationService.getTopProducts(tenantId as string, [whereClause, params], 10);

    res.json({ success: true, data: products });
  } catch (error: any) {
    console.error('Top products error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/dashboard/hourly-sales — Hourly sales heatmap
router.get('/hourly-sales', (req, res) => {
  try {
    const { tenantId, outletId, date } = req.query;

    if (!tenantId) {
      return res.status(400).json({ error: 'tenantId required' });
    }

    const targetDate = date || new Date().toISOString().split('T')[0];

    let whereClause = "WHERE o.tenant_id = ? AND o.payment_status = 'paid' AND o.order_status != 'cancelled' AND DATE(o.created_at, 'localtime') = DATE(?)";
    const params: any[] = [tenantId, targetDate];

    if (outletId) {
      whereClause += ' AND o.outlet_id = ?';
      params.push(outletId);
    }

    const result = FinancialCalculationService.getHourlySales(tenantId as string, [whereClause, params]);

    res.json({ success: true, date: targetDate, data: result });
  } catch (error: any) {
    console.error('Hourly sales error:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;
