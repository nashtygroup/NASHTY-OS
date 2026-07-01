import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const business = await readFile(new URL('../backoffice/frontend/js/pages/business.js', import.meta.url), 'utf8');
const engineering = await readFile(new URL('../backoffice/frontend/js/pages/engineering.js', import.meta.url), 'utf8');

test('outlet add/edit uses the shared centered modal container', () => {
  assert.match(business, /id="mod-outlet"/);
  assert.match(business, /class="modal-overlay"/);
  assert.match(business, /class="modal-h"/);
  assert.match(business, /class="modal-b"/);
  assert.doesNotMatch(business, /modal-box|modal-head|modal-body/);
});

test('menu engineering exposes Cost integration entry points', () => {
  assert.match(engineering, /openCostFromMenuEngineering/);
  assert.match(engineering, /\/cost\/menu/);
  assert.match(engineering, /\/cost\/settings/);
  assert.match(engineering, /Cost System/);
});
