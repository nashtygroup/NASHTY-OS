import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const files = await Promise.all([
  '../pos/frontend/js/app.js',
  '../pos/frontend/js/auth.js',
  '../pos/frontend/js/auto-refresh.js',
  '../pos/frontend/js/modal.js',
  '../pos/frontend/js/orders.js',
  '../pos/frontend/js/products.js',
  '../pos/frontend/js/cart.js',
  '../pos/frontend/js/history.js',
  '../pos/frontend/index.html',
  '../api-client-v2.js',
].map((path) => readFile(new URL(path, import.meta.url), 'utf8')));
const source = files.join('\n');

test('POS cloud orders preserve modifier option UUIDs instead of name-only modifiers', () => {
  assert.match(source, /addons\.push\(\{ id: o\.id, n: o\.name, p: o\.price_adjustment \}\)/);
  assert.match(source, /\{ id: o\.id, n: o\.name, p: o\.price_adjustment \}/);
  assert.match(source, /data-option-id/);
  assert.match(source, /selectedOptionIds/);
  assert.match(source, /apiModifiers\.push\(\{ optionId: optionId, quantity: 1 \}\)/);
});

test('POS cloud totals are rounded to integer rupiah before checkout', () => {
  assert.match(source, /const tax = Math\.round\(base \* taxRate \/ 100\)/);
  assert.match(source, /const svc = Math\.round\(base \* serviceRate \/ 100\)/);
  assert.match(source, /: Math\.round\(rawGrand\)/);
});

test('POS product cards stay compact with name and price only', () => {
  assert.match(source, /const textOnly = true/);
  assert.match(source, /textOnly \? '' : '<div class="mc-img">/);
  assert.match(source, /\(textOnly \? '' : '<div class="mc-desc">'/);
});

test('POS receipts can be shared by WhatsApp or email after payment and from history', () => {
  assert.match(source, /function shareReceipt\(txn, type\)/);
  assert.match(source, /https:\/\/wa\.me\//);
  assert.match(source, /mailto:/);
  assert.match(source, /shareLastPaidReceipt\('wa'\)/);
  assert.match(source, /shareSelectedReceipt\('wa'\)/);
  assert.match(source, /shareSelectedReceipt\('email'\)/);
});

test('POS history supports 7 day, 30 day, and all time filters', () => {
  assert.match(source, /Semua Waktu/);
  assert.doesNotMatch(source, /All Time/);
  assert.match(source, /setFilter\('all'/);
  assert.match(source, /setFilter\('last7'/);
  assert.match(source, /setFilter\('last30'/);
  assert.match(source, /histFilter === 'last7' \|\| histFilter === 'last30'/);
  assert.match(source, /histFilter === 'last7' \? 6 : 29/);
});

test('POS guest count is tablet friendly and sent with orders', () => {
  assert.match(source, /class="table-guest-row"/);
  assert.match(source, /aria-label="Jumlah tamu"/);
  assert.match(source, /guestCount: orderType === 'dine' \? guestCount : 0/);
  assert.match(source, /guestCount: Number\(orderData\.guestCount \|\| 0\)/);
  assert.match(source, /o\.guest_count \?\? o\.guestCount/);
});

test('POS member checkout sends CRM-compatible customer fields', () => {
  assert.match(source, /curMemberPhone = null/);
  assert.match(source, /id="mem-name-inp"/);
  assert.match(source, /customerName: curMember \|\| 'Guest'/);
  assert.match(source, /customerPhone: \(typeof curMemberPhone !== 'undefined' \? curMemberPhone : null\)/);
  assert.match(source, /Pelanggan ' \+ curMemberPhone/);
});

test('POS payment methods accept the cloud settings response shape', () => {
  assert.match(source, /paymentMethods: Array\.isArray\(settings\.paymentMethods\) \? settings\.paymentMethods : \[\]/);
  assert.match(source, /Array\.isArray\(data\.paymentMethods\)[\s\S]*\? data\.paymentMethods[\s\S]*Array\.isArray\(data\.settings\?\.paymentMethods\)/);
});
