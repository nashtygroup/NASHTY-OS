import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [utils, menu, kds] = await Promise.all([
  read('../backoffice/frontend/js/utils.js'),
  read('../backoffice/frontend/js/pages/menu.js'),
  read('../backoffice/frontend/js/pages/kds.js'),
]);

test('names with quotes survive being placed in onclick arguments', () => {
  const context = {};
  vm.runInNewContext(utils.match(/function encArg\(value\)\{.*\}/)[0] + '\nthis.encArg = encArg;', context);
  for (const name of ["Mighty's", "a(b)*c!'", 'Ayam & "Nasi"', '']) {
    const encoded = context.encArg(name);
    assert.doesNotMatch(encoded, /['"()*!<>&]/);
    assert.equal(decodeURIComponent(encoded), name);
  }
  assert.doesNotMatch(menu + kds, /encodeURIComponent\(/);
});

test('product filter matches by category id', () => {
  assert.match(menu, /<option value="\$\{c\.id\}">\$\{c\.name\}<\/option>/);
  assert.match(menu, /String\(p\.categoryId\) === catFilter/);
});
