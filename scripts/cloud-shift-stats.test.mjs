import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('cloud shift stats are read through Supabase instead of legacy REST summary', async () => {
  const apiClient = await readFile(new URL('../api-client-v2.js', import.meta.url), 'utf8');
  const getStats = apiClient.match(/async getStats\(shiftId\) \{[\s\S]*?\n    \},/)?.[0] ?? '';

  assert.match(getStats, /if \(CLOUD\)/);
  assert.match(getStats, /\.from\('orders'\)/);
  assert.match(getStats, /\.eq\('shift_id', shiftId\)/);
  assert.doesNotMatch(getStats.split('if (CLOUD)')[1].split('const data = await API.request')[0], /API\.request/);
});
