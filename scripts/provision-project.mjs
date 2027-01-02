// Prepares a fresh Supabase project for first use, after the migrations and supabase/seed.sql:
// one terminal login, one staff member per role with a random PIN, and no Firebase jobs
// until their secrets exist. Safe to run again: existing staff and terminals are left alone.
//
//   DATABASE_URL=... NASHTY_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//   TERMINAL_EMAIL=pos@example.com CREDENTIALS_FILE=C:/path/outside/repo/logins.txt \
//   node scripts/provision-project.mjs
import { randomBytes, randomInt, createHash } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const STAFF = [
  { name: 'Owner', role: 'owner' },
  { name: 'Manager', role: 'manager' },
  { name: 'Kasir', role: 'cashier' },
  { name: 'Kitchen', role: 'kitchen' },
];

// The POS PIN pad takes exactly four digits.
export const randomPin = () => String(randomInt(0, 10_000)).padStart(4, '0');

// query(sql, params) => rows
export async function provisionDatabase(query, { terminalUserId, makePin = randomPin }) {
  const [outlet] = await query(`select o.id, o.tenant_id from public.outlets o
    join public.tenants t on t.id = o.tenant_id
    where o.deleted_at is null and o.status = 'active' order by o.created_at limit 1`);
  if (!outlet) throw new Error('No outlet found: run the migrations and supabase/seed.sql first');

  await query(`insert into public.terminal_devices(tenant_id, outlet_id, auth_user_id, name, device_key_hash)
    values ($1, $2, $3, 'POS 1', $4) on conflict (auth_user_id) do nothing`,
  [outlet.tenant_id, outlet.id, terminalUserId, createHash('sha256').update(randomBytes(32)).digest('hex')]);

  const created = [];
  for (const staff of STAFF) {
    const [existing] = await query(`select 1 from public.staff_profiles
      where tenant_id = $1 and role = $2 and deleted_at is null limit 1`, [outlet.tenant_id, staff.role]);
    if (existing) continue;
    const pin = makePin();
    await query(`insert into public.staff_profiles(id, tenant_id, outlet_id, name, role, pin_hash)
      values (gen_random_uuid(), $1, $2, $3, $4, extensions.crypt($5, extensions.gen_salt('bf', 10)))`,
    [outlet.tenant_id, outlet.id, staff.name, staff.role, pin]);
    created.push({ ...staff, pin });
  }

  // Without these secrets the Firebase sync jobs fail on every run.
  const [{ ready }] = await query(`select count(*) = 2 as ready from vault.decrypted_secrets
    where name in ('crm_transaction_sync_worker_project_url', 'crm_transaction_sync_worker_secret')`);
  const pausedJobs = ready ? [] : await query(`select jobname, cron.unschedule(jobid) from cron.job
    where jobname like 'crm-transaction-sync-worker%' or jobname like 'firebase-customers-sync-worker%'`);
  return { created, pausedJobs: pausedJobs.map(job => job.jobname) };
}

async function main() {
  const need = name => {
    if (!process.env[name]) throw new Error(`${name} is required`);
    return process.env[name];
  };
  const databaseUrl = need('DATABASE_URL');
  const supabaseUrl = need('NASHTY_SUPABASE_URL');
  const serviceKey = need('SUPABASE_SERVICE_ROLE_KEY');
  const email = need('TERMINAL_EMAIL');
  const credentialsFile = need('CREDENTIALS_FILE');
  // Checked before anything is created: PINs cannot be recovered if they are not written down.
  if (existsSync(credentialsFile)) throw new Error('CREDENTIALS_FILE already exists; choose a new path');

  const { createClient } = await import('@supabase/supabase-js');
  const { default: pg } = await import('pg');
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } }).auth.admin;
  const db = new pg.Client({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false } });
  await db.connect();
  try {
    const known = (await db.query('select id from auth.users where email = $1', [email.toLowerCase()])).rows[0];
    let terminalUserId = known?.id;
    let password = null;
    if (!terminalUserId) {
      password = randomBytes(12).toString('base64url');
      const { data, error } = await admin.createUser({ email, password, email_confirm: true });
      if (error) throw error;
      terminalUserId = data.user.id;
      writeFileSync(credentialsFile, `Terminal email: ${email}\nTerminal password: ${password}\n`, { mode: 0o600 });
    }
    await db.query('begin');
    const result = await provisionDatabase(async (sql, params) => (await db.query(sql, params)).rows, { terminalUserId });
    if (result.created.length) {
      writeFileSync(credentialsFile, result.created.map(s => `${s.name} (${s.role}) PIN: ${s.pin}\n`).join(''), { flag: 'a', mode: 0o600 });
    }
    await db.query('commit');
    console.log(`Staff created: ${result.created.length}. Paused jobs: ${result.pausedJobs.join(', ') || 'none'}.`);
    console.log(password || result.created.length ? `Logins written to ${credentialsFile}` : 'Nothing new to write.');
  } catch (error) {
    await db.query('rollback').catch(() => {});
    throw error;
  } finally {
    await db.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
