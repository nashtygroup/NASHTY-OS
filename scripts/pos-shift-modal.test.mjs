import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../pos/frontend/js/auth.js', import.meta.url), 'utf8');

test('POS start shift modal binds controls inside the active modal only', () => {
  assert.match(source, /document\.getElementById\('petty-cash-modal'\)\?\.(?:remove|remove\(\))/);
  assert.match(source, /const startBtn = modal\.querySelector\('#start-shift-btn'\)/);
  assert.match(source, /const pettyCashInput = modal\.querySelector\('#petty-cash-input'\)/);
  assert.doesNotMatch(source, /const startBtn = document\.getElementById\('start-shift-btn'\)/);
  assert.doesNotMatch(source, /document\.getElementById\('petty-cash-input'\)\.value/);
});

test('POS start shift click gives visible progress and retryable errors', () => {
  assert.match(source, /id="start-shift-status"/);
  assert.match(source, /aria-live="polite"/);
  assert.match(source, /startBtn\.disabled = true/);
  assert.match(source, /setStatus\('Menghubungkan ke server POS\.\.\.', 'loading'\)/);
  assert.match(source, /setStatus\(`Gagal memulai shift: \$\{message\}`, 'error'\)/);
  assert.match(source, /startBtn\.disabled = false/);
  assert.doesNotMatch(source, /alert\('Gagal memulai shift:/);
});

test('POS active shift resume keeps staff session idle metadata', () => {
  assert.match(source, /API\.auth\.persistSession\(\)/);
  assert.doesNotMatch(source, /localStorage\.setItem\('nashty_session', JSON\.stringify\(API\.session\)\)/);
});

test('POS settlement modal shows expected cash before cashier enters actual cash', () => {
  assert.match(source, /cashPreview = await API\.shifts\.cashPreview\(API\.session\.shiftId\)/);
  assert.match(source, /Cash Yang Diharapkan/);
  assert.match(source, /expectedCash = cashPreview\.expectedCash/);
  assert.match(source, /Math\.max\(0, Number\(shift\.petty_cash \?\? shift\.pettyCash \?\? 0\)\)/);
});

test('POS shift report uses preserved close metadata instead of unknown defaults', () => {
  assert.match(source, /function shiftCashValue\(shift, snakeKey, camelKey\)/);
  assert.match(source, /shift\.user_name \|\| shift\.userName \|\| shift\.cashier_name \|\| shift\.cashierName \|\| currentUser\?\.name \|\| API\.session\?\.user\?\.name \|\| 'Kasir'/);
  assert.match(source, /const actualCash = shiftCashValue\(shift, 'closing_cash', 'closingCash'\)/);
  assert.match(source, /const pettyCash = shiftCashValue\(shift, 'petty_cash', 'pettyCash'\)/);
  assert.doesNotMatch(source, /Kasir: \$\{esc\(shift\.user_name \|\| 'Unknown'\)\}/);
});
