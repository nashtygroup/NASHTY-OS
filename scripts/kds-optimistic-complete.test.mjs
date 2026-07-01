import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const interactions = await readFile(new URL('../kds/frontend/js/interactions.js', import.meta.url), 'utf8');
const app = await readFile(new URL('../kds/frontend/js/app.js', import.meta.url), 'utf8');

test('KDS swipe completion updates UI before waiting for cloud transition', () => {
  const markDone = interactions.match(/async function markDone\(orderId\)\{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(markDone, /window\.pendingKdsDoneIds\.add\(orderId\);[\s\S]*o\.status = 'done';[\s\S]*render\(\);/);
  assert.match(markDone, /await window\.API\.orders\.updateKitchenStatus\(orderId, 'served'\);/);
  assert.ok(
    markDone.indexOf("o.status = 'done';") < markDone.indexOf("await window.API.orders.updateKitchenStatus"),
    'local status must change before the network request resolves',
  );
});

test('KDS refresh does not re-render orders while completion is pending', () => {
  assert.match(app, /const pendingDoneIds = window\.pendingKdsDoneIds \|\| new Set\(\);/);
  assert.match(app, /data\.orders\.filter\(o => !pendingDoneIds\.has\(o\.id\)\)\.map/);
});
