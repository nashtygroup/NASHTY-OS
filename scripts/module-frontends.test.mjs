import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('crm frontend is the full mockup single file wired to the authenticated module action contract', async () => {
  const html = await readFile(new URL('../crm/frontend/index.html', import.meta.url), 'utf8');
  assert.match(html, /NASHTY CRM/);
  assert.match(html, /\/runtime-config\.js/);
  assert.match(html, /\/nashty-cloud\.js/);
  assert.match(html, /\/shared\/module-runtime\.js/);
  assert.match(html, /NashtyModuleRuntime/);
  assert.match(html, /\.requireStaff\(/);
  assert.match(html, /\.action\(['"]crm\./);
  assert.match(html, /Number\.isFinite/);
  assert.doesNotMatch(html, /local-dev-user|Bypassed login|\/api\/(crm|costs)|innerHTML|eval\s*\(/i);
  assert.doesNotMatch(html, /date\.format\(new Date\(/);
});

test('cost frontend uses the nashty-cost-main UI with authenticated module runtime services', async () => {
  const html = await readFile(new URL('../cost/frontend/index.html', import.meta.url), 'utf8');
  const services = await readFile(new URL('../docs/nashty-cost-main/src/lib/services.ts', import.meta.url), 'utf8');
  const auth = await readFile(new URL('../docs/nashty-cost-main/src/context/AuthContext.tsx', import.meta.url), 'utf8');
  const main = await readFile(new URL('../docs/nashty-cost-main/src/main.tsx', import.meta.url), 'utf8');

  assert.match(html, /\/runtime-config\.js/);
  assert.match(html, /\/nashty-cloud\.js/);
  assert.match(html, /\/shared\/module-runtime\.js/);
  assert.match(html, /\/cost\/assets\/index-.*\.js/);
  assert.match(main, /<BrowserRouter basename="\/cost">/);
  assert.match(auth, /NashtyModuleRuntime\?\.requireStaff\(\{ roles: \['manager', 'owner'\] \}\)/);
  assert.match(services, /window\.NashtyModuleRuntime/);
  assert.match(services, /R\(\)\.action\(['"]cost\./);
  assert.match(services, /Number\.isFinite/);
  assert.doesNotMatch(`${html}\n${services}\n${auth}`, /local-dev-user|Bypassed login|\/api\/costs|eval\s*\(/i);
});
