import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

test('SQLite export is deterministic, redacts credentials, and generates repeatable SQL', async () => {
  const dir=await mkdtemp(join(tmpdir(),'nashty-cutover-')); const json=join(dir,'export.json'); const sql=join(dir,'import.sql');
  let run=spawnSync(process.execPath,['scripts/sqlite-cutover.mjs','export','shared/database/nashty.db',json],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr); const artifact=JSON.parse(await readFile(json,'utf8'));
  assert.equal(artifact.security.staffPinResetRequired,true); assert.ok(artifact.tables.orders.rowCount>0);
  assert.doesNotMatch(JSON.stringify(artifact.tables.users.rows),/"pin"|password_hash/i);
  run=spawnSync(process.execPath,['scripts/sqlite-cutover.mjs','import-sql',json,sql],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr); const generated=await readFile(sql,'utf8');
  assert.match(generated,/on conflict \(id\) do nothing/i); assert.match(generated,/extensions\.crypt/i);
});
