import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

for (const moduleName of ['crm']) {
  test(`${moduleName} frontend is source-based and uses only the authenticated module action contract`, async () => {
    const html = await readFile(new URL(`../${moduleName}/frontend/index.html`, import.meta.url), 'utf8');
    const app = await readFile(new URL(`../${moduleName}/frontend/app.js`, import.meta.url), 'utf8');
    assert.match(html, /\/runtime-config\.js/);
    assert.match(html, /\/nashty-cloud\.js/);
    assert.match(html, /\/shared\/module-runtime\.js/);
    assert.match(app, /R\.requireStaff/);
    assert.match(app, /R\.action\(['"](?:crm|cost)\./);
    assert.doesNotMatch(`${html}\n${app}`, /local-dev-user|Bypassed login|\/api\/(crm|costs)|innerHTML|eval\s*\(/i);
    assert.doesNotMatch(app, /date\.format\(new Date\(/);
    assert.match(app, /Number\.isFinite/);
  });
}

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
