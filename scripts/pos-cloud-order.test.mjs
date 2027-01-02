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
  '../pos/frontend/js/utils.js',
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

test('POS hides inactive tax and service rows and passes transaction rates to receipts', () => {
  assert.match(source, /tax > 0 \? '<div class="sum-row"><span>Pajak ' \+ taxRate \+ '%/);
  assert.match(source, /svc > 0 \? '<div class="sum-row"><span>Service ' \+ serviceRate \+ '%/);
  assert.match(source, /taxLabel\.parentElement\.style\.display = tax > 0 \? 'flex' : 'none'/);
  assert.match(source, /serviceLabel\.parentElement\.style\.display = svc > 0 \? 'flex' : 'none'/);
  assert.match(source, /var \{ sub, disc, tax, svc, grand, taxRate, serviceRate \} = calcT\(\)/);
  assert.match(source, /taxRate: taxRate/);
  assert.match(source, /serviceRate: serviceRate/);
  assert.match(source, /taxRate: txn\.taxRate/);
  assert.match(source, /serviceRate: txn\.serviceRate/);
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
  assert.match(source, /var isDineOrder = effectiveOrderType === 'dine'/);
  assert.match(source, /guestCount: isDineOrder \? guestCount : 0/);
  assert.match(source, /guestCount: Number\(orderData\.guestCount \|\| 0\)/);
  assert.match(source, /o\.guest_count \?\? o\.guestCount/);
});

test('POS member checkout sends CRM-compatible customer fields', () => {
  assert.match(source, /curMemberPhone = null/);
  assert.match(source, /curMemberId = null/);
  assert.match(source, /id="mem-name-inp"/);
  assert.match(source, /memberId: curMemberId \|\| null/);
  assert.match(source, /customerName: curMember \|\| 'Guest'/);
  assert.match(source, /customerPhone: \(typeof curMemberPhone !== 'undefined' \? curMemberPhone : null\)/);
  assert.match(source, /memberId: orderData\.memberId \|\| null/);
  assert.match(source, /Pelanggan ' \+ curMemberPhone/);
});

test('POS history detail shows member identity for member orders', () => {
  assert.match(source, /memberId: o\.member_id \|\| o\.memberId \|\| null/);
  assert.match(source, /member: o\.member \|\| o\.member_name \|\| \(\(o\.member_id \|\| o\.memberId\) \? \(o\.customer_name \|\| o\.customerName \|\| 'Member'\) : null\)/);
  assert.match(source, /<div class="hd-rl">Member<\/div><div class="hd-rv">\$\{escHtml\(h\.member\)\}/);
});

test('POS member search reads tenant scoped Supabase members instead of mock members', () => {
  assert.doesNotMatch(source, /const MEMBERS =/);
  assert.match(source, /members: \{\s*async search\(query = ''\)/);
  assert.match(source, /from\('members'\)/);
  assert.match(source, /legacy_id\.ilike/);
  assert.match(source, /phoneTerm\.startsWith\('0'\) \? `62/);
  assert.match(source, /phoneTerm\.startsWith\('62'\) \? `0/);
  assert.match(source, /\.eq\('tenant_id', API\.session\.tenantId\)/);
  assert.match(source, /\.eq\('status', 'active'\)/);
  assert.match(source, /\.is\('deleted_at', null\)/);
  assert.match(source, /await API\.members\.search\(term\)/);
  assert.match(source, /type="search" inputmode="search"/);
  assert.match(source, /Cari nama, nomor HP, atau ID member/);
  assert.match(source, /pickMem\(member\.name, 'found', member\.phone, member\.id\)/);
});

test('POS payment methods accept the cloud settings response shape', () => {
  assert.match(source, /paymentMethods: Array\.isArray\(settings\.paymentMethods\) \? settings\.paymentMethods : \[\]/);
  assert.match(source, /Array\.isArray\(data\.paymentMethods\)[\s\S]*\? data\.paymentMethods[\s\S]*Array\.isArray\(data\.settings\?\.paymentMethods\)/);
});

test('POS delivery checkout writes ShopeeFood order type and delivery note for cloud receipts', () => {
  assert.match(source, /shopee: 'shopeefood'/);
  assert.match(source, /deliveryNote: isDineOrder \? null : \(delivNote \|\| null\)/);
  assert.match(source, /function normalizeOrderTypeForWrite\(value\)/);
  assert.match(source, /shopee: 'shopeefood'/);
  assert.match(source, /deliveryNote: orderData\.deliveryNote \|\| null/);
  assert.match(source, /deliveryNote: o\.delivery_note \|\| o\.deliveryNote \|\| ''/);
});

test('POS checkout accepts payment notes and reuses the field for delivery driver details', () => {
  assert.match(source, /id="payment-note-inp"/);
  assert.match(source, /grid-template-columns:repeat\(3,1fr\)/);
  assert.match(source, /pnl\.textContent = isDelivery \? 'Catatan Driver \/ PIN' : 'Catatan Pembayaran'/);
  assert.match(source, /pni\.placeholder = isDelivery \? 'Nama driver, nomor driver, nomor telepon, PIN\.\.\.'/);
  assert.match(source, /var orderNote = \[isDineOrder \? 'Jumlah tamu: ' \+ guestCount : '', \(!isDeliveryOrder && paymentNote\) \? paymentNote : ''\]/);
  assert.match(source, /notes: orderNote/);
  assert.match(source, /notes: orderData\.notes \|\| null/);
  assert.match(source, /orderNote: h\.orderNote \|\| h\.notes/);
});

test('POS cloud checkout uses outlet-owned fee settings and blocks stale defaults', () => {
  assert.match(source, /from\('outlets'\)\.select\('tax_enabled,tax_rate_bps,service_charge_enabled,service_charge_rate_bps'\)/);
  assert.match(source, /applyCloudOutletFeeSettings\(settings, outlet\)/);
  assert.match(source, /taxEnabled: Boolean\(outlet\.tax_enabled\)/);
  assert.match(source, /taxRate: numberOrZero\(outlet\.tax_rate_bps\) \/ 100/);
  assert.match(source, /window\.POS_SETTINGS_READY = false/);
  assert.match(source, /if \(window\.NashtyCloud\?\.enabled && !window\.POS_SETTINGS_READY\)/);
  assert.match(source, /Pengaturan POS belum sinkron/);
});

test('POS receipt queue number comes from the daily order sequence', () => {
  assert.match(source, /function queueNoFromOrderNumber\(orderNumber\)/);
  assert.match(source, /String\(orderNumber \|\| ''\)\.match\(\/-\(\\d\+\)\$\/\)/);
  assert.match(source, /var queueNo = queueNoFromOrderNumber\(orderNo\) \|\| nextLocalQueueNo\(now\)/);
  assert.match(source, /queueNo: txn\.queueNo \|\| queueNoFromOrderNumber\(txn\.no\)/);
  assert.match(source, /queueNo: h\.queueNo \|\| queueNoFromOrderNumber\(h\.no\)/);
  assert.doesNotMatch(source, /queueNo: txn\.id \? txn\.id \+ 10 : ''/);
  assert.doesNotMatch(source, /queueNo: h\.id \? h\.id \+ 10 : ''/);
});
