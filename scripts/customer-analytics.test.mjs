import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [dashboardPage, businessPage, nav, shell, apiClient, dashboardRoute, dashboardRefresh] = await Promise.all([
  readFile(new URL('../backoffice/frontend/js/pages/dashboard.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/js/pages/business.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/js/nav.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/routes/dashboard.ts', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/frontend/js/dashboard-auto-refresh.js', import.meta.url), 'utf8'),
]);

test('Backoffice dashboard shows guest-count customer analytics from POS orders', () => {
  assert.match(dashboardPage, /customerAnalytics/);
  assert.match(dashboardPage, /Jumlah Pelanggan/);
  assert.match(dashboardPage, /Chart Pelanggan/);
  assert.match(dashboardPage, /\/dashboard\/customers\?/);
  assert.match(dashboardPage, /dashboard-revenue-chart/);
  assert.match(dashboardPage, /dashboard-customer-chart/);
  assert.match(dashboardPage, /data-sales-by-type/);
});

test('Backoffice exposes a dedicated customer analytics segment with shared filters', () => {
  assert.match(nav, /customer-analytics/);
  assert.match(shell, /nav\('customer-analytics',this\)/);
  assert.match(businessPage, /PAGES\['customer-analytics'\]/);
  assert.match(businessPage, /analyticsFilterButtons\(currentCustomerAnalyticsFilter, 'changeCustomerAnalyticsFilter'\)/);
  assert.match(businessPage, /API\.customerAnalytics\.get\(getDateRange\(currentCustomerAnalyticsFilter\)\)/);
});

test('Customer analytics is wired through local and cloud data paths', () => {
  assert.match(dashboardRoute, /router\.get\('\/customers'/);
  assert.match(dashboardRoute, /SUM\(COALESCE\(o\.guest_count, 0\)\)/);
  assert.match(dashboardRoute, /range === 'all'/);
  assert.match(apiClient, /async function cloudCustomerAnalytics\(url\)/);
  assert.match(apiClient, /url\.pathname === '\/dashboard\/customers'/);
  assert.match(apiClient, /customerAnalytics: \{/);
  assert.match(dashboardRefresh, /API\.request\('\/dashboard\/customers\?' \+ kpiParams\)/);
  assert.match(dashboardRefresh, /querySelector\('\.dashboard-revenue-chart'\)/);
  assert.match(dashboardRefresh, /querySelector\('\.dashboard-customer-chart'\)/);
  assert.match(dashboardRefresh, /querySelector\('\[data-sales-by-type\]'\)/);
});
