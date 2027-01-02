import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const files = await Promise.all([
  readFile(new URL('../docs/nashty-cost-main/src/types/index.ts', import.meta.url), 'utf8'),
  readFile(new URL('../backoffice/backend/src/routes/costs.ts', import.meta.url), 'utf8'),
  readFile(new URL('../supabase/migrations/0039_transaction_fee_settings.sql', import.meta.url), 'utf8'),
]);

test('transaction fee defaults match approved business rules', () => {
  for (const source of files) {
    assert.match(source, /gofood['"]?\s*[:,]\s*20/);
    assert.match(source, /grabfood['"]?\s*[:,]\s*20/);
    assert.match(source, /shopeefood['"]?\s*[:,]\s*20/);
    assert.match(source, /gofood['"]?\s*[:,]\s*1000/);
    assert.match(source, /qris['"]?\s*[:,]\s*0\.7/);
    assert.match(source, /debitBca['"]?\s*[:,]\s*0\.15/);
    assert.match(source, /debitNonBca['"]?\s*[:,]\s*1\b/);
  }
});
