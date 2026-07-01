import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { assembleStatic, runtimeConfigFromEnvironment } from './build-static.mjs';
import { appShellFor } from '../cloudflare/worker.mjs';

const projectRoot = new URL('../', import.meta.url);

test('Cloudflare builds fail closed without public Supabase configuration', () => {
  assert.throws(() => runtimeConfigFromEnvironment({ CF_PAGES: '1' }), /NASHTY_SUPABASE_URL/);
  assert.doesNotThrow(() => runtimeConfigFromEnvironment({
    CF_PAGES: '1', NASHTY_SUPABASE_URL: 'https://example.supabase.co', NASHTY_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  }));
});

test('default build config reads checked-in public Supabase source of truth', () => {
  const config = runtimeConfigFromEnvironment();

  assert.equal(config.supabaseUrl, 'https://oawpktqmwyjbsgmpziyx.supabase.co');
  assert.match(config.supabasePublishableKey, /^sb_publishable_/);
});

test('assembles only production-approved frontends without backend, legacy bundles, or secrets', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'nashty-static-'));

  try {
    await assembleStatic({
      projectRoot,
      outputDir,
      cloudflareTarget: 'pages',
      runtimeConfig: {
        apiBaseUrl: 'https://example.functions.supabase.co/api',
        supabaseUrl: 'https://example.supabase.co',
        supabasePublishableKey: 'sb_publishable_test',
      },
    });

    for (const relativePath of [
      'index.html',
      'api-client-v2.js',
      'pos/index.html',
      'kds/index.html',
      'backoffice/index.html',
      'crm/index.html',
      'cost/index.html',
      '_headers',
      '_redirects',
      'runtime-config.js',
    ]) {
      assert.equal(existsSync(join(outputDir, relativePath)), true, `${relativePath} is missing`);
    }

    const paths = await listFiles(outputDir);
    assert.equal(paths.some((path) => path.includes('/backend/')), false);
    assert.equal(paths.some((path) => /(^|\/)\.env(\.|$)/.test(path)), false);
    assert.equal(paths.some((path) => /\.(db|sqlite|sqlite3)$/i.test(path)), false);
    assert.equal(paths.some((path) => /^(crm|cost)\/dist\//.test(path)), false);
    assert.equal(paths.some((path) => /\.(test|spec)\.[cm]?[jt]sx?$/i.test(path)), false);
    assert.equal(paths.includes('main-launcher.html'), false);

    const headers = await readFile(join(outputDir, '_headers'), 'utf8');
    assert.match(headers, /Content-Security-Policy:/);
    assert.match(headers, /\/\*\/sw\.js[\s\S]*Cache-Control: no-store/);

    const redirects = await readFile(join(outputDir, '_redirects'), 'utf8');
    for (const moduleName of ['pos', 'kds', 'backoffice', 'crm', 'cost']) {
      assert.match(redirects, new RegExp(`/${moduleName}/\\*\\s+/${moduleName}/index\\.html\\s+200`));
    }

    const runtimeConfig = await readFile(join(outputDir, 'runtime-config.js'), 'utf8');
    assert.match(runtimeConfig, /https:\/\/example\.functions\.supabase\.co\/api/);
    assert.match(runtimeConfig, /sb_publishable_test/);
    assert.doesNotMatch(runtimeConfig, /service[_-]?role/i);

    const serviceWorker = await readFile(join(outputDir, 'pos/sw.js'), 'utf8');
    assert.doesNotMatch(serviceWorker, /nashty-api-cache/);
    assert.match(serviceWorker, /requestUrl\.origin !== self\.location\.origin/);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('worker target omits Pages redirects that Workers Assets reject', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'nashty-static-worker-'));

  try {
    await assembleStatic({
      projectRoot,
      outputDir,
      cloudflareTarget: 'workers',
      runtimeConfig: {
        apiBaseUrl: '',
        supabaseUrl: 'https://example.supabase.co',
        supabasePublishableKey: 'sb_publishable_test',
      },
    });

    assert.equal(existsSync(join(outputDir, '_headers')), true);
    assert.equal(existsSync(join(outputDir, '_redirects')), false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('static output directory can be redirected with NASHTY_STATIC_OUTPUT_DIR', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'nashty-static-env-'));
  const previousOutputDir = process.env.NASHTY_STATIC_OUTPUT_DIR;
  process.env.NASHTY_STATIC_OUTPUT_DIR = outputDir;

  try {
    const output = await assembleStatic({
      projectRoot,
      runtimeConfig: {
        apiBaseUrl: '',
        supabaseUrl: 'https://example.supabase.co',
        supabasePublishableKey: 'sb_publishable_test',
      },
    });

    assert.equal(output, outputDir);
    assert.equal(existsSync(join(outputDir, 'nashty-cloud.js')), true);
  } finally {
    if (previousOutputDir === undefined) delete process.env.NASHTY_STATIC_OUTPUT_DIR;
    else process.env.NASHTY_STATIC_OUTPUT_DIR = previousOutputDir;
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('worker shell routes module deep links without hijacking static files', () => {
  assert.equal(appShellFor('/pos'), '/pos/index.html');
  assert.equal(appShellFor('/pos/'), '/pos/index.html');
  assert.equal(appShellFor('/pos/orders/open'), '/pos/index.html');
  assert.equal(appShellFor('/crm/customers'), '/crm/index.html');
  assert.equal(appShellFor('/cost/recipes'), '/cost/index.html');
  assert.equal(appShellFor('/pos/js/auth.js'), null);
  assert.equal(appShellFor('/nashty-cloud.js'), null);
});

async function listFiles(root, relative = '') {
  const entries = await readdir(join(root, relative), { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const child = join(relative, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(root, child));
    else files.push(child.replaceAll('\\', '/'));
  }

  return files;
}
