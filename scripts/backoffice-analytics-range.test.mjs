import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [utils, dashboard, reports, engineering, kdsPage, apiClient, dashboardRoute, kdsRoute, financialService] = await Promise.all([
  readFile(new URL('../backoffice/frontend/js/utils.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/js/pages/dashboard.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/js/pages/business.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/js/pages/engineering.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/js/pages/kds.js', import.meta.url), 'utf8'),
  readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/routes/dashboard.ts', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/routes/kds.ts', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/services/FinancialCalculationService.ts', import.meta.url), 'utf8'),
]);

test('Backoffice analytics exposes the shared requested date filters', () => {
  for (const label of ['Hari Ini', '7 Hari', '30 Hari', 'Semua Waktu']) {
    assert.match(utils, new RegExp(label));
  }
  assert.match(dashboard, /analyticsFilterButtons\(currentDashboardFilter, 'changeDashboardFilter'\)/);
  assert.match(reports, /analyticsFilterButtons\(currentReportFilter, 'changeReportFilter'\)/);
  assert.match(engineering, /analyticsFilterButtons\(currentMEFilter, 'changeMEFilter'\)/);
  assert.match(kdsPage, /analyticsFilterButtons\(currentKdsAnalyticsFilter, 'changeKdsAnalyticsFilter'\)/);
});

test('Dashboard and KDS analytics pass date filters through local and cloud reads', () => {
  assert.match(dashboard, /getDateRange\(currentDashboardFilter\)/);
  assert.match(kdsPage, /API\.kds\.getAnalytics\(getDateRange\(currentKdsAnalyticsFilter\)\)/);
  assert.match(apiClient, /async getAnalytics\(filters = \{\}\)/);
  assert.match(apiClient, /range'\) === 'all'\) return null/);
  assert.match(apiClient, /url\.pathname === '\/dashboard\/kpi'\) return cloudDashboard\(url\)/);
  assert.match(apiClient, /url\.pathname === '\/kds\/analytics'\) return cloudKdsAnalytics\(url\)/);
});

test('Backend analytics treats range=all as all time instead of today', () => {
  assert.match(dashboardRoute, /range === 'all'/);
  assert.match(dashboardRoute, /dateFrom \|\| dateTo \|\| allTime/);
  assert.match(kdsRoute, /const allTime = range === 'all'/);
  assert.match(kdsRoute, /!dateFrom && !dateTo && !allTime/);
  assert.match(financialService, /getCashierPerformanceReport\(tenantId: string, outletId\?: string, dateFrom\?: string, dateTo\?: string\)/);
});

test('Dashboard chart buckets match the selected filter length', () => {
  assert.match(apiClient, /function dashboardChartDays\(range\)/);
  assert.match(apiClient, /range === 'today' \? 2/);
  assert.match(apiClient, /range === 'all' \? 30/);
  assert.match(dashboardRoute, /function dashboardChartDays\(range: any\)/);
  assert.match(dashboardRoute, /range === 'today' \? 2/);
  assert.match(dashboardRoute, /range === 'all' \? 30/);
});
