import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../shared/module-runtime.js', import.meta.url), 'utf8');

test('CRM and Cost module actions clear stale staff sessions and retry after verification', () => {
  assert.match(source, /error\.status === 401 \|\| error\.status === 403/);
  assert.match(source, /NashtyCloud\.clearStaffSession\?\.\(\)/);
  assert.match(source, /await requireStaff\(\{ roles: name\.startsWith\('cost\.'\) \? \['manager', 'owner'\] : undefined \}\)/);
});

test('module staff gate does not auto-redirect CRM or Cost away from deep links', () => {
  assert.doesNotMatch(source, /location\.assign\('\/'\);\s*throw new Error\('Terminal login is required'\)/);
  assert.match(source, /showTerminalLoginRequired\(cloud\)/);
  assert.match(source, /Login terminal diperlukan/);
});
