import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';

const defaultProjectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function assembleStatic({
  projectRoot = defaultProjectRoot,
  outputDir = process.env.NASHTY_STATIC_OUTPUT_DIR || join(defaultProjectRoot, 'deploy'),
  runtimeConfig = runtimeConfigFromEnvironment(),
  cloudflareTarget = process.env.NASHTY_CLOUDFLARE_TARGET || 'workers',
} = {}) {
  const root = projectRoot instanceof URL ? fileURLToPath(projectRoot) : resolve(projectRoot);
  const output = resolve(outputDir);

  if (output === root || output === dirname(output)) {
    throw new Error('Refusing to replace the project or filesystem root');
  }

  await resetOutputDir(output);
  await mkdir(output, { recursive: true });

  const metadataCopies = [
    copy(root, output, 'cloudflare/_headers', '_headers'),
  ];
  if (cloudflareTarget !== 'workers') {
    metadataCopies.push(copy(root, output, 'cloudflare/_redirects', '_redirects'));
  }

  await Promise.all([
    copy(root, output, 'index.html'),
    copy(root, output, 'api-client-v2.js'),
    copy(root, output, 'runtime-config.js'),
    ...metadataCopies,
    copyDirectory(root, output, 'shared', { filter: publicSharedFile }),
    copyDirectory(root, output, 'pos/frontend', { destination: 'pos', filter: productionFrontendFile }),
    copyDirectory(root, output, 'kds/frontend', { destination: 'kds', filter: productionFrontendFile }),
    copyDirectory(root, output, 'backoffice/frontend', { destination: 'backoffice', filter: productionFrontendFile }),
    copyDirectory(root, output, 'crm/frontend', { destination: 'crm', filter: productionFrontendFile }),
    copyDirectory(root, output, 'cost/frontend', { destination: 'cost', filter: productionFrontendFile }),
  ]);

  await build({
    entryPoints: [join(root, 'browser/nashty-cloud.mjs')], bundle: true,
    format: 'iife', platform: 'browser', target: ['es2020'], minify: true,
    outfile: join(output, 'nashty-cloud.js'),
  });

  await writeRuntimeConfig(root, output, runtimeConfig);

  return output;
}

export function runtimeConfigFromEnvironment(env = process.env) {
  const sourceConfig = env === process.env ? publicConfigFromSources() : {};
  const config = {
    apiBaseUrl: env.NASHTY_API_BASE_URL || '',
    supabaseUrl: env.NASHTY_SUPABASE_URL || sourceConfig.supabaseUrl || '',
    supabasePublishableKey: env.NASHTY_SUPABASE_PUBLISHABLE_KEY || sourceConfig.supabasePublishableKey || '',
    edgeFunctionProxyBaseUrl: env.NASHTY_EDGE_FUNCTION_PROXY_BASE_URL || '',
  };
  if ((env.CF_PAGES === '1' || env.NASHTY_REQUIRE_CLOUD_CONFIG === '1')
      && (!config.supabaseUrl || !config.supabasePublishableKey)) {
    throw new Error('Cloud build requires NASHTY_SUPABASE_URL and NASHTY_SUPABASE_PUBLISHABLE_KEY');
  }
  return config;
}

function publicConfigFromSources() {
  for (const relativePath of ['README.md', 'docs/PROJECT_SOURCE_OF_TRUTH.md']) {
    try {
      const source = readFileSync(join(defaultProjectRoot, relativePath), 'utf8');
      const config = {
        supabaseUrl: source.match(/^NASHTY_SUPABASE_URL=(\S+)/m)?.[1],
        supabasePublishableKey: source.match(/^NASHTY_SUPABASE_PUBLISHABLE_KEY=(\S+)/m)?.[1],
      };
      if (config.supabaseUrl && config.supabasePublishableKey) return config;
    } catch {
      // Try the next checked-in public configuration source.
    }
  }
  return {};
}

async function resetOutputDir(output) {
  try {
    await rm(output, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    if (['EBUSY', 'EPERM'].includes(error?.code)) {
      throw new Error(
        `Unable to reset static output directory because it is locked: ${output}\n`
        + 'Close any preview server, Explorer window, editor, or OneDrive sync handle using that folder, '
        + 'or set NASHTY_STATIC_OUTPUT_DIR to a different directory for this build.'
      );
    }
    throw error;
  }
}

async function writeRuntimeConfig(root, output, config) {
  const allowedConfig = {
    apiBaseUrl: config.apiBaseUrl || '',
    supabaseUrl: config.supabaseUrl || '',
    supabasePublishableKey: config.supabasePublishableKey || '',
    edgeFunctionProxyBaseUrl: config.edgeFunctionProxyBaseUrl || '',
  };
  const serialized = JSON.stringify(allowedConfig).replaceAll('<', '\\u003c');
  const bootstrap = await readFile(join(root, 'runtime-config.js'), 'utf8');
  await writeFile(
    join(output, 'runtime-config.js'),
    `window.__NASHTY_CONFIG__ = Object.freeze(${serialized});\n${bootstrap}`,
    'utf8',
  );
}

async function copy(root, output, relativePath, destinationPath = relativePath) {
  const destination = join(output, destinationPath);
  await mkdir(dirname(destination), { recursive: true });
  await cp(join(root, relativePath), destination);
}

async function copyDirectory(root, output, relativePath, options = {}) {
  const destination = options.destination ?? relativePath;
  await cp(join(root, relativePath), join(output, destination), {
    recursive: true,
    filter: options.filter,
  });
}

function publicSharedFile(source) {
  return !/([\\/])database([\\/]|$)/i.test(source)
    && !/\.(db|sqlite|sqlite3)(-wal|-shm)?$/i.test(source)
    && !/(^|[\\/])\.env(\.|$)/i.test(source);
}

function productionFrontendFile(source) {
  return !/\.(test|spec)\.[cm]?[jt]sx?$/i.test(source)
    && !/(^|[\\/])(__tests__|coverage)([\\/]|$)/i.test(source)
    && !/\.map$/i.test(source);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = await assembleStatic();
  console.log(`Static site assembled at ${output}`);
}
