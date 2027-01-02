import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const indexHtml = await readFile(new URL('../backoffice/frontend/index.html', import.meta.url), 'utf8');
const navJs = await readFile(new URL('../backoffice/frontend/js/nav.js', import.meta.url), 'utf8');
const historyJs = await readFile(new URL('../backoffice/frontend/js/pages/history.js', import.meta.url), 'utf8');

test('Backoffice exposes a Riwayat transaction segment in navigation', () => {
  assert.match(indexHtml, /nav\('transaction-history',this\)/);
  assert.match(indexHtml, /Riwayat/);
  assert.match(indexHtml, /js\/pages\/history\.js/);
  assert.match(navJs, /'transaction-history':'Riwayat Transaksi'/);
});

test('Riwayat transaction page uses integrated order APIs and opens detail modal', () => {
  assert.match(historyJs, /PAGES\['transaction-history'\]/);
  assert.match(historyJs, /API\.orders\.getAll/);
  assert.match(historyJs, /API\.orders\.getById/);
  assert.match(historyJs, /openTransactionDetail/);
  assert.match(historyJs, /id="transaction-detail-modal"/);
  assert.match(historyJs, /renderTransactionDetail/);
});
