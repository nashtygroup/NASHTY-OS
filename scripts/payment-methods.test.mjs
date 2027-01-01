import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const payments = createRequire(import.meta.url)('../shared/payment-methods.js');
const byCode = (methods, code) => methods.find(method => method.code === code);

test('lists saved before this change keep their settings and show BCA as Debit BCA', () => {
  const methods = payments.catalog([{ id: 'x', name: 'BCA', status: 'inactive' }, { name: 'Tunai', status: 'active' }]);
  assert.equal(byCode(methods, 'bca').name, 'Debit BCA');
  assert.equal(byCode(methods, 'bca').status, 'inactive');
  assert.equal(byCode(methods, 'tunai').posId, 'cash');
  assert.equal(byCode(methods, 'tunai').status, 'active');
});

test('without saved settings the standard methods are on and the new ones are off', () => {
  const methods = payments.catalog([]);
  assert.equal(methods.filter(method => method.builtin && method.status === 'active').length, 8);
  for (const code of ['kredit_bca', 'kartu_kredit', 'kredit_amex', 'voucher_tiktok']) assert.equal(byCode(methods, code).status, 'inactive');
});

test('added and renamed methods survive a save and keep their code', () => {
  const start = payments.catalog([]);
  const added = [...start, payments.createCustom(start, { name: "Kredit D'Bank", color: '#112233' })];
  const code = added.at(-1).code;
  const renamed = added.map(method => method.code === code ? { ...method, name: payments.validName(added, 'Kredit Baru', code) } : method);
  const reloaded = payments.catalog(JSON.parse(JSON.stringify(payments.toSettings(renamed))));
  assert.equal(byCode(reloaded, code).name, 'Kredit Baru');
  assert.equal(byCode(reloaded, code).color, '#112233');
  assert.equal(reloaded.length, start.length + 1);
  payments.remember(payments.toSettings(renamed));
  assert.equal(payments.label(code), 'Kredit Baru');
});

test('duplicates and reserved names are refused', () => {
  const methods = payments.catalog([]);
  for (const name of ['BCA', 'debit bca', 'Kredit BCA', 'Cash', 'Open Bill', '!!', 'x']) {
    assert.throws(() => payments.createCustom(methods, { name }), undefined, name);
  }
});
