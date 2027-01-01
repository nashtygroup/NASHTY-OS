import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8');
const context = {};
vm.runInNewContext(source.slice(source.indexOf('const wibDay ='), source.indexOf('function dashboardChartDays')) + '\nObject.assign(this, { wibDay, wibDayStart, wibDayEnd, allRows });', context);

test('business days run from midnight to midnight WIB', () => {
  assert.equal(context.wibDayStart('2027-01-02'), '2027-01-01T17:00:00.000Z');
  assert.equal(context.wibDayEnd('2027-01-02'), '2027-01-02T16:59:59.999Z');
  assert.equal(context.wibDay('2027-01-01T17:17:00+00:00'), '2027-01-02');
  assert.equal(context.wibDay('2027-01-02T16:59:00+00:00'), '2027-01-02');
  assert.doesNotMatch(source, /T00:00:00\.000Z|T23:59:59\.999Z/);
});

test('results longer than one page are read completely', async () => {
  const all = Array.from({ length: 2345 }, (_, id) => ({ id }));
  const query = { order() { return this; }, range: async (from, to) => ({ data: all.slice(from, to + 1), error: null }) };
  assert.equal((await context.allRows(() => query)).length, 2345);
  await assert.rejects(context.allRows(() => ({ ...query, range: async () => ({ data: null, error: new Error('down') }) })), /down/);
});
