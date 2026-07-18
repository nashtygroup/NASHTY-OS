import { createHash } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { cert, deleteApp, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

const COLLECTIONS = ['bahan', 'kategori', 'menus', 'recipes', 'riwayatHarga', 'settings', 'users'];
const CRM_TABLES = [
  'crm_customers',
  'crm_transactions',
  'crm_rewards',
  'crm_point_transactions',
  'crm_reviews',
  'crm_transaction_sync',
];
const DEFAULT_REPORT_DIR = path.resolve('migration-artifacts', 'cost-firestore-supabase');
const FIREBASE_APP_NAME = 'cost-firestore-migration';

function parseArgs(argv) {
  const args = { execute: false, reportDir: DEFAULT_REPORT_DIR };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--execute') args.execute = true;
    else if (arg === '--smoke-test') args.smokeTest = true;
    else if (arg === '--tenant-id') args.tenantId = argv[++i];
    else if (arg === '--report-dir') args.reportDir = path.resolve(argv[++i]);
    else if (arg === '--help') args.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

function usage() {
  return [
    'Usage: node scripts/migrate-cost-firestore-to-supabase.mjs [--tenant-id <uuid>] [--report-dir <dir>] [--smoke-test] [--execute]',
    '',
    'Default mode is dry-run. Supabase writes require --execute.',
    'Firebase is always read-only and requires FIREBASE_READ_ONLY=true.',
  ].join('\n');
}

function assertFirebaseReadOnly() {
  if (process.env.FIREBASE_READ_ONLY !== 'true') {
    throw new Error('FIREBASE_READ_ONLY=true is required before reading Firebase.');
  }
}

async function requireExistingFile(filePath, envName) {
  if (!filePath || !filePath.trim()) throw new Error(`${envName} is required.`);
  const resolved = path.resolve(filePath.trim());
  try {
    await access(resolved);
  } catch {
    throw new Error(`${envName} file was not found: ${resolved}`);
  }
  return resolved;
}

function installFirebaseWriteGuards(db) {
  const blocked = () => {
    throw new Error('Firebase write blocked: FIREBASE_READ_ONLY=true');
  };
  const docRef = db.doc('__read_only_guard__/sentinel');
  const collectionRef = db.collection('__read_only_guard__');
  for (const method of ['set', 'create', 'update', 'delete']) {
    Object.getPrototypeOf(docRef)[method] = blocked;
  }
  Object.getPrototypeOf(collectionRef).add = blocked;
  db.batch = blocked;
  db.runTransaction = blocked;
  db.recursiveDelete = blocked;
}

function toJson(value) {
  if (value == null) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === 'object') {
    if (value.path) return value.path;
    const out = {};
    for (const [key, entry] of Object.entries(value)) out[key] = toJson(entry);
    return out;
  }
  return value;
}

function decodeFirestoreValue(value) {
  if (!value || typeof value !== 'object') return null;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('stringValue' in value) return value.stringValue;
  if ('bytesValue' in value) return value.bytesValue;
  if ('referenceValue' in value) return value.referenceValue.split('/documents/').at(-1);
  if ('geoPointValue' in value) return value.geoPointValue;
  if ('arrayValue' in value) return (value.arrayValue.values ?? []).map(decodeFirestoreValue);
  if ('mapValue' in value) {
    return Object.fromEntries(Object.entries(value.mapValue.fields ?? {}).map(([key, entry]) => [key, decodeFirestoreValue(entry)]));
  }
  return value;
}

function decodeFirestoreDocument(document) {
  const data = Object.fromEntries(Object.entries(document.fields ?? {}).map(([key, value]) => [key, decodeFirestoreValue(value)]));
  const id = document.name.split('/').at(-1);
  return {
    id,
    path: document.name.split('/documents/').at(-1),
    createTime: document.createTime ?? null,
    updateTime: document.updateTime ?? null,
    data,
  };
}

function asNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function asInteger(value, fallback = 0) {
  return Math.round(asNumber(value, fallback));
}

function asBool(value, fallback = false) {
  return typeof value === 'boolean' ? value : fallback;
}

function cleanString(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text.length ? text : null;
}

function stableUuid(parts) {
  const bytes = createHash('sha1').update(parts.join(':')).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function slugify(name, id) {
  const slug = String(name || 'item')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 72);
  return `${slug || 'item'}-${String(id).slice(0, 8)}`;
}

async function readFirestore(serviceAccountPath) {
  const { db, app, serviceAccount, resolvedPath } = await initializeCostFirestore(serviceAccountPath);
  const collections = {};
  try {
    for (const collectionName of COLLECTIONS) {
      const snap = await withRetry(() => db.collection(collectionName).get(), `read Firestore collection ${collectionName}`);
      collections[collectionName] = snap.docs.map((doc) => ({
        id: doc.id,
        path: doc.ref.path,
        createTime: doc.createTime?.toDate?.().toISOString() ?? null,
        updateTime: doc.updateTime?.toDate?.().toISOString() ?? null,
        data: toJson(doc.data()),
      }));
    }
  } finally {
    await deleteApp(app);
  }
  return { projectId: serviceAccount.project_id, databaseId: '(default)', credentialPath: resolvedPath, clientEmail: serviceAccount.client_email, appName: FIREBASE_APP_NAME, collections };
}

async function initializeCostFirestore(serviceAccountPath) {
  assertFirebaseReadOnly();
  const expectedProjectId = process.env.FIREBASE_COST_PROJECT_ID?.trim();
  if (!expectedProjectId) throw new Error('FIREBASE_COST_PROJECT_ID is required.');
  const resolvedPath = await requireExistingFile(serviceAccountPath, 'FIREBASE_COST_CREDENTIALS_PATH');
  const serviceAccount = JSON.parse(await readFile(resolvedPath, 'utf8'));
  if (serviceAccount.project_id !== expectedProjectId) {
    throw new Error(`Firebase Cost credential project mismatch: credential project_id is "${serviceAccount.project_id}", but FIREBASE_COST_PROJECT_ID is "${expectedProjectId}". Refusing to read Firestore.`);
  }
  const existingApp = getApps().find((app) => app.name === FIREBASE_APP_NAME);
  const app = existingApp ?? initializeApp({
    credential: cert(serviceAccount),
    projectId: expectedProjectId,
  }, FIREBASE_APP_NAME);
  const verifiedApp = getApp(FIREBASE_APP_NAME);
  if (verifiedApp.name !== FIREBASE_APP_NAME) throw new Error('Failed to initialize named Firebase Cost app.');
  const db = getFirestore(verifiedApp);
  installFirebaseWriteGuards(db);
  console.error(JSON.stringify({
    firebaseCostCredentialPath: resolvedPath,
    firebaseCostProjectId: serviceAccount.project_id,
    firebaseCostClientEmail: serviceAccount.client_email,
    firebaseAppName: FIREBASE_APP_NAME,
  }, null, 2));
  return { db, app: verifiedApp, serviceAccount, resolvedPath };
}

async function smokeTestCostFirestore(serviceAccountPath) {
  const { db, app, serviceAccount, resolvedPath } = await initializeCostFirestore(serviceAccountPath);
  try {
    const snap = await withRetry(() => db.collection('settings').limit(1).get(), 'smoke read Firestore settings');
    return {
      ok: true,
      credentialPath: resolvedPath,
      projectId: serviceAccount.project_id,
      clientEmail: serviceAccount.client_email,
      appName: FIREBASE_APP_NAME,
      collection: 'settings',
      docsRead: snap.size,
      sampleIds: snap.docs.map((doc) => doc.id),
    };
  } finally {
    await deleteApp(app);
  }
}

async function withRetry(operation, label, attempts = 5) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (![8, 10, 13, 14].includes(error.code) || attempt === attempts) break;
      const delayMs = 1000 * attempt * attempt;
      console.warn(`${label} failed with retryable Firestore code ${error.code}; retrying in ${delayMs}ms (${attempt}/${attempts})`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

function normalizeItems(items, maps) {
  return (Array.isArray(items) ? items : []).map((item) => {
    const type = item.type === 'recipe' ? 'recipe' : 'bahan';
    const legacyRefId = cleanString(item.refId || item.ingredientId);
    const mappedRefId = type === 'recipe' ? maps.recipe.get(legacyRefId) : maps.ingredient.get(legacyRefId);
    return {
      ...item,
      type,
      legacyRefId,
      refId: mappedRefId ?? legacyRefId,
      ingredientId: type === 'bahan' ? mappedRefId ?? legacyRefId : undefined,
      qty: asNumber(item.qty ?? item.quantity, 1),
      quantity: asNumber(item.quantity ?? item.qty, 1),
      hargaPerUnit: asNumber(item.hargaPerUnit, 0),
      subtotal: asNumber(item.subtotal, 0),
    };
  });
}

function buildTransforms(source, tenantId) {
  const maps = {
    ingredient: new Map(),
    recipe: new Map(),
    menu: new Map(),
    product: new Map(),
    category: new Map(),
  };
  for (const doc of source.collections.bahan) maps.ingredient.set(doc.id, stableUuid([tenantId, 'cost_ingredients', doc.id]));
  for (const doc of source.collections.recipes) maps.recipe.set(doc.id, stableUuid([tenantId, 'cost_recipes', 'recipe', doc.id]));
  for (const doc of source.collections.menus) {
    const id = stableUuid([tenantId, 'cost_recipes', 'menu', doc.id]);
    maps.menu.set(doc.id, id);
    maps.product.set(doc.id, id);
  }
  for (const doc of source.collections.kategori) maps.category.set(doc.id, stableUuid([tenantId, 'categories', doc.id]));

  const categoryUsage = classifyCategories(source);
  const ingredients = source.collections.bahan.map((doc) => ({
    id: maps.ingredient.get(doc.id),
    tenant_id: tenantId,
    legacy_id: doc.id,
    name: cleanString(doc.data.nama) ?? doc.id,
    category: cleanString(doc.data.kategori),
    purchase_price: asNumber(doc.data.hargaBeli),
    purchase_quantity: asNumber(doc.data.qtyBeli, 1),
    unit: cleanString(doc.data.satuan),
    yield_ratio: asNumber(doc.data.yieldPct, 1),
    stock_quantity: asNumber(doc.data.stok),
    minimum_stock: asNumber(doc.data.stokMin),
    supplier: cleanString(doc.data.supplier),
    created_at: doc.data.createdAt ?? doc.createTime,
    updated_at: doc.data.updatedAt ?? doc.updateTime,
    deleted_at: null,
  }));

  const recipes = source.collections.recipes.map((doc) => ({
    id: maps.recipe.get(doc.id),
    tenant_id: tenantId,
    legacy_id: doc.id,
    name: cleanString(doc.data.nama) ?? doc.id,
    category: cleanString(doc.data.kategori),
    status: doc.data.status === 'final' ? 'active' : cleanString(doc.data.status) ?? 'draft',
    hpp_total: asNumber(doc.data.hppTotal),
    sale_price: 0,
    food_cost_bps: 0,
    margin: 0,
    iteration: asInteger(doc.data.iteration ?? doc.data.iterasi, 1),
    responsible_chef: cleanString(doc.data.chef ?? doc.data.chefPenanggung ?? doc.data.responsibleChef),
    items: normalizeItems(doc.data.items, maps),
    yield_total: asNumber(doc.data.yieldTotal, 1),
    yield_unit: cleanString(doc.data.yieldSatuan),
    notes: cleanString(doc.data.catatan ?? doc.data.notes),
    is_menu: false,
    include_overhead: false,
    include_labor: false,
    include_other_cost: false,
    hpp_ingredients: asNumber(doc.data.hppTotal),
    overhead_amount: 0,
    labor_amount: 0,
    other_cost_amount: 0,
    suggested_price: 0,
    image_url: null,
    commission_breakdown: {},
    created_at: doc.data.createdAt ?? doc.createTime,
    updated_at: doc.data.updatedAt ?? doc.updateTime,
    deleted_at: null,
  }));

  const menuRecipes = source.collections.menus.map((doc) => {
    const totalHpp = asNumber(doc.data.totalHpp);
    const salePrice = asInteger(doc.data.hargaJual);
    return {
      id: maps.menu.get(doc.id),
      tenant_id: tenantId,
      legacy_id: doc.id,
      name: cleanString(doc.data.nama) ?? doc.id,
      category: cleanString(doc.data.kategori),
      status: 'active',
      hpp_total: totalHpp,
      sale_price: salePrice,
      food_cost_bps: asInteger(asNumber(doc.data.foodCostPct) * 100),
      margin: asNumber(doc.data.margin, salePrice - totalHpp),
      iteration: 1,
      responsible_chef: cleanString(doc.data.chef ?? doc.data.chefPenanggung),
      items: normalizeItems(doc.data.items, maps),
      yield_total: 1,
      yield_unit: 'porsi',
      notes: cleanString(doc.data.catatan ?? doc.data.notes),
      is_menu: true,
      include_overhead: asBool(doc.data.inclOverhead, true),
      include_labor: asBool(doc.data.inclLabor, false),
      include_other_cost: asBool(doc.data.inclBiayaLain, false),
      hpp_ingredients: asNumber(doc.data.hppBahan),
      overhead_amount: asNumber(doc.data.overhead),
      labor_amount: asNumber(doc.data.labor),
      other_cost_amount: asNumber(doc.data.biayaLain),
      suggested_price: asNumber(doc.data.suggested),
      image_url: cleanString(doc.data.imageUrl ?? doc.data.photoURL),
      commission_breakdown: doc.data.commission ?? {},
      created_at: doc.data.createdAt ?? doc.createTime,
      updated_at: doc.data.updatedAt ?? doc.updateTime,
      deleted_at: null,
    };
  });

  const posCategories = [...categoryUsage.menu].map((name) => {
    const id = stableUuid([tenantId, 'pos_category', name]);
    return {
      id,
      tenant_id: tenantId,
      legacy_id: `firebase-menu-category:${name}`,
      name,
      slug: slugify(name, id),
      description: null,
      display_order: 0,
      status: 'active',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      deleted_at: null,
    };
  });
  const categoryByName = new Map(posCategories.map((category) => [category.name, category.id]));

  const products = source.collections.menus.map((doc) => {
    const name = cleanString(doc.data.nama) ?? doc.id;
    const id = maps.product.get(doc.id);
    const categoryName = cleanString(doc.data.kategori) ?? 'Menu';
    return {
      id,
      tenant_id: tenantId,
      category_id: categoryByName.get(categoryName) ?? stableUuid([tenantId, 'pos_category', categoryName]),
      legacy_id: doc.id,
      name,
      slug: slugify(name, id),
      description: cleanString(doc.data.notes ?? doc.data.catatan),
      unit_price: asInteger(doc.data.hargaJual),
      cost_amount: asNumber(doc.data.totalHpp),
      sku: null,
      image_url: cleanString(doc.data.imageUrl ?? doc.data.photoURL),
      is_favorite: false,
      is_sold_out: false,
      stock_tracking: false,
      stock_quantity: 0,
      production_time_minutes: 10,
      status: 'active',
      created_at: doc.data.createdAt ?? doc.createTime,
      updated_at: doc.data.updatedAt ?? doc.updateTime,
      deleted_at: null,
    };
  });

  const priceHistory = source.collections.riwayatHarga.map((doc) => ({
    id: stableUuid([tenantId, 'cost_price_history', doc.id]),
    tenant_id: tenantId,
    ingredient_id: maps.ingredient.get(doc.data.bahanId),
    legacy_id: doc.id,
    old_price: asNumber(doc.data.hargaLama),
    new_price: asNumber(doc.data.hargaBaru),
    delta: asNumber(doc.data.hargaBaru) - asNumber(doc.data.hargaLama),
    delta_percent: asNumber(doc.data.delta),
    created_at: doc.data.createdAt ?? doc.createTime,
    deleted_at: null,
    notes: cleanString(doc.data.catatan),
    updated_by: cleanString(doc.data.updatedBy),
  }));

  const settingsDoc = source.collections.settings[0];
  const settings = settingsDoc
    ? [{
        tenant_id: tenantId,
        outlet_id: null,
        key: 'cost.settings',
        value: { cost_management: settingsDoc.data },
      }]
    : [];

  const rawArchive = COLLECTIONS.flatMap((collectionName) => source.collections[collectionName].map((doc) => ({
    tenant_id: tenantId,
    source_project_id: source.projectId,
    source_database_id: source.databaseId,
    collection_name: collectionName,
    legacy_id: doc.id,
    source_path: doc.path,
    raw: doc.data,
    source_created_at: doc.createTime,
    source_updated_at: doc.updateTime,
  })));

  const mappings = [
    ...ingredients.map((row) => mapping(source.projectId, tenantId, 'bahan', row.legacy_id, 'cost_ingredients', row.id)),
    ...recipes.map((row) => mapping(source.projectId, tenantId, 'recipes', row.legacy_id, 'cost_recipes', row.id)),
    ...menuRecipes.map((row) => mapping(source.projectId, tenantId, 'menus', row.legacy_id, 'cost_recipes', row.id, { is_menu: true })),
    ...products.map((row) => mapping(source.projectId, tenantId, 'menus', row.legacy_id, 'products', row.id)),
    ...priceHistory.map((row) => mapping(source.projectId, tenantId, 'riwayatHarga', row.legacy_id, 'cost_price_history', row.id)),
  ];

  return {
    maps,
    categoryUsage,
    ingredients,
    costRecipes: [...recipes, ...menuRecipes],
    posCategories,
    products,
    recipeProducts: menuRecipes.map((recipe) => ({ tenant_id: tenantId, recipe_id: recipe.id, product_id: recipe.id })),
    priceHistory,
    settings,
    rawArchive,
    mappings,
  };
}

function mapping(projectId, tenantId, sourceCollection, sourceLegacyId, targetTable, targetId, relation = {}) {
  return {
    tenant_id: tenantId,
    source_project_id: projectId,
    source_collection: sourceCollection,
    source_legacy_id: sourceLegacyId,
    target_table: targetTable,
    target_id: targetId,
    relation,
  };
}

function classifyCategories(source) {
  const menu = new Set();
  const ingredient = new Set();
  const recipe = new Set();
  for (const doc of source.collections.kategori) {
    const name = cleanString(doc.data.nama);
    if (!name) continue;
    const group = cleanString(doc.data.grup);
    if (group === 'bahan' || group === 'ingredient') ingredient.add(name);
    else if (group === 'recipe') recipe.add(name);
    else if (group === 'menu') menu.add(name);
    else menu.add(name);
  }
  for (const doc of source.collections.bahan) if (cleanString(doc.data.kategori)) ingredient.add(cleanString(doc.data.kategori));
  for (const doc of source.collections.recipes) if (cleanString(doc.data.kategori)) recipe.add(cleanString(doc.data.kategori));
  for (const doc of source.collections.menus) if (cleanString(doc.data.kategori)) menu.add(cleanString(doc.data.kategori));
  return { menu, ingredient, recipe };
}

function validateTransforms(source, target) {
  const errors = [];
  const warnings = [];
  const recipeLegacyIds = new Set();
  for (const row of target.costRecipes) {
    if (recipeLegacyIds.has(row.legacy_id)) errors.push(`Duplicate cost_recipes legacy_id: ${row.legacy_id}`);
    recipeLegacyIds.add(row.legacy_id);
    for (const item of row.items) {
      if (!item.legacyRefId) {
        errors.push(`${row.legacy_id} has item without refId`);
      } else if (item.type === 'recipe' && !target.maps.recipe.has(item.legacyRefId)) {
        errors.push(`${row.legacy_id} references missing recipe ${item.legacyRefId}`);
      } else if (item.type !== 'recipe' && !target.maps.ingredient.has(item.legacyRefId)) {
        errors.push(`${row.legacy_id} references missing ingredient ${item.legacyRefId}`);
      }
    }
  }
  for (const row of target.priceHistory) {
    if (!row.ingredient_id) errors.push(`price history ${row.legacy_id} references missing ingredient`);
  }
  if (source.collections.users.length > 0) {
    warnings.push(`${source.collections.users.length} Firebase users archived only; Supabase Auth users are not created.`);
  }
  return { errors, warnings };
}

async function tableCount(client, table, tenantId) {
  const { count, error } = await client.from(table).select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId);
  if (error) throw error;
  return count ?? 0;
}

async function targetCounts(client, tenantId) {
  const tables = ['categories', 'products', 'cost_ingredients', 'cost_recipes', 'cost_price_history', ...CRM_TABLES];
  const entries = await Promise.all(tables.map(async (table) => [table, await tableCount(client, table, tenantId)]));
  const { count: membersCount, error } = await client
    .from('members')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .not('legacy_id', 'is', null);
  if (error) throw error;
  return Object.fromEntries([...entries, ['members_firebase_derived', membersCount ?? 0]]);
}

async function crmChecksums(client, tenantId) {
  const result = {};
  for (const table of CRM_TABLES) {
    const { data, error } = await client.from(table).select('*').eq('tenant_id', tenantId).order('id');
    if (error) throw error;
    result[table] = checksumRows(data ?? []);
  }
  const { data: members, error: membersError } = await client
    .from('members')
    .select('*')
    .eq('tenant_id', tenantId)
    .not('legacy_id', 'is', null)
    .order('id');
  if (membersError) throw membersError;
  result.members_firebase_derived = checksumRows(members ?? []);
  return result;
}

function checksumRows(rows) {
  const hash = createHash('md5');
  for (const row of rows) hash.update(createHash('md5').update(JSON.stringify(row)).digest('hex'));
  return { count: rows.length, checksum: hash.digest('hex') };
}

async function existingRows(client, table, tenantId, columns = 'id,legacy_id,name,deleted_at') {
  const { data, error } = await client.from(table).select(columns).eq('tenant_id', tenantId);
  if (error) throw error;
  return data ?? [];
}

async function buildCleanupPlan(client, tenantId, target) {
  const [products, categories, costIngredients, costRecipes, priceHistory] = await Promise.all([
    existingRows(client, 'products', tenantId, 'id,legacy_id,name,deleted_at,status'),
    existingRows(client, 'categories', tenantId, 'id,legacy_id,name,deleted_at,status'),
    existingRows(client, 'cost_ingredients', tenantId),
    existingRows(client, 'cost_recipes', tenantId, 'id,legacy_id,name,deleted_at,is_menu'),
    existingRows(client, 'cost_price_history', tenantId, 'id,legacy_id,deleted_at'),
  ]);
  const targetIds = {
    products: new Set(target.products.map((row) => row.id)),
    categories: new Set(target.posCategories.map((row) => row.id)),
    cost_ingredients: new Set(target.ingredients.map((row) => row.id)),
    cost_recipes: new Set(target.costRecipes.map((row) => row.id)),
    cost_price_history: new Set(target.priceHistory.map((row) => row.id)),
  };
  const sourceLegacy = {
    products: new Set(target.products.map((row) => row.legacy_id)),
    categories: new Set(target.posCategories.map((row) => row.legacy_id)),
    cost_ingredients: new Set(target.ingredients.map((row) => row.legacy_id)),
    cost_recipes: new Set(target.costRecipes.map((row) => row.legacy_id)),
    cost_price_history: new Set(target.priceHistory.map((row) => row.legacy_id)),
  };
  const rowsByTable = { products, categories, cost_ingredients: costIngredients, cost_recipes: costRecipes, cost_price_history: priceHistory };
  const cleanup = [];
  for (const [table, rows] of Object.entries(rowsByTable)) {
    for (const row of rows) {
      let classification = 'unknown';
      let action = 'skip';
      let reason = 'No provenance marker matched.';
      if (targetIds[table].has(row.id) || sourceLegacy[table].has(row.legacy_id)) {
        classification = 'firebase_actual';
        action = 'replace';
        reason = 'Matched Firebase target id or legacy_id.';
      } else if (row.legacy_id) {
        classification = 'firebase_clone_or_sync';
        action = 'preserve';
        reason = 'Existing row has legacy_id and may be Firebase-derived.';
      } else if (table === 'products' || table === 'categories' || table.startsWith('cost_')) {
        classification = 'dummy';
        action = 'soft_delete';
        reason = 'Tenant-scoped business row has no legacy_id and is superseded by Firebase actual data.';
      }
      cleanup.push({ table, row, classification, action, reason });
    }
  }
  return cleanup;
}

async function upsertMany(client, table, rows, onConflict) {
  if (rows.length === 0) return;
  const { error } = await client.from(table).upsert(rows, { onConflict });
  if (error) throw error;
}

async function softDeleteDummyRows(client, cleanup, migrationRunId) {
  for (const entry of cleanup.filter((item) => item.classification === 'dummy' && item.action === 'soft_delete')) {
    await upsertMany(client, 'cleanup_audit', [{
      tenant_id: entry.row.tenant_id,
      migration_run_id: migrationRunId,
      table_name: entry.table,
      record_id: entry.row.id,
      legacy_id: entry.row.legacy_id,
      classification: entry.classification,
      action: entry.action,
      reason: entry.reason,
      snapshot: entry.row,
    }], 'tenant_id,migration_run_id,table_name,record_id,action');
    const { error } = await client.from(entry.table).update({ deleted_at: new Date().toISOString() }).eq('tenant_id', entry.row.tenant_id).eq('id', entry.row.id);
    if (error) throw error;
  }
}

async function executeMigration(client, source, target, tenantId, beforeCounts, beforeChecksums, validation, cleanup) {
  const migrationKey = `cost-firestore:${source.projectId}:${tenantId}`;
  const runPayload = {
    migration_key: migrationKey,
    tenant_id: tenantId,
    source_project_id: source.projectId,
    source_database_id: source.databaseId,
    status: 'running',
    execute_mode: true,
    source_counts: countSource(source),
    target_counts_before: beforeCounts,
    crm_checksums_before: beforeChecksums ?? {},
    report: { validation },
  };
  const { data: run, error: runError } = await client.from('migration_runs').upsert(runPayload, { onConflict: 'migration_key' }).select('id').single();
  if (runError) throw runError;
  const migrationRunId = run.id;

  await softDeleteDummyRows(client, cleanup.map((entry) => ({ ...entry, row: { ...entry.row, tenant_id: tenantId } })), migrationRunId);
  await upsertMany(client, 'raw_firebase_documents', target.rawArchive.map((row) => ({ ...row, migration_run_id: migrationRunId })), 'tenant_id,collection_name,legacy_id');
  await upsertMany(client, 'firebase_id_mappings', target.mappings.map((row) => ({ ...row, migration_run_id: migrationRunId })), 'tenant_id,source_collection,source_legacy_id,target_table');
  await upsertMany(client, 'categories', target.posCategories, 'tenant_id,legacy_id');
  await upsertMany(client, 'cost_ingredients', target.ingredients, 'tenant_id,legacy_id');
  await upsertMany(client, 'cost_recipes', target.costRecipes, 'tenant_id,legacy_id');
  await upsertMany(client, 'products', target.products, 'tenant_id,legacy_id');
  await upsertMany(client, 'cost_recipe_products', target.recipeProducts, 'tenant_id,recipe_id,product_id');
  await upsertMany(client, 'cost_price_history', target.priceHistory, 'tenant_id,legacy_id');
  for (const row of target.settings) {
    const { error } = await client.from('settings').upsert(row, { onConflict: 'tenant_id,outlet_id,key' });
    if (error) throw error;
  }

  const afterCounts = await targetCounts(client, tenantId);
  const afterChecksums = await crmChecksums(client, tenantId);
  const { error: finishError } = await client.from('migration_runs').update({
    status: 'success',
    target_counts_after: afterCounts,
    crm_checksums_after: afterChecksums ?? {},
    finished_at: new Date().toISOString(),
  }).eq('id', migrationRunId);
  if (finishError) throw finishError;
  return { migrationRunId, afterCounts, afterChecksums };
}

function countSource(source) {
  return Object.fromEntries(COLLECTIONS.map((collectionName) => [collectionName, source.collections[collectionName].length]));
}

function buildRollbackSql(tenantId) {
  return `-- Rollback only Supabase changes for tenant ${tenantId}. Firebase is never modified.\n` +
    `begin;\n` +
    `update public.products set deleted_at=null where tenant_id='${tenantId}' and id in (select record_id from public.cleanup_audit where tenant_id='${tenantId}' and table_name='products' and action='soft_delete');\n` +
    `update public.categories set deleted_at=null where tenant_id='${tenantId}' and id in (select record_id from public.cleanup_audit where tenant_id='${tenantId}' and table_name='categories' and action='soft_delete');\n` +
    `update public.cost_ingredients set deleted_at=null where tenant_id='${tenantId}' and id in (select record_id from public.cleanup_audit where tenant_id='${tenantId}' and table_name='cost_ingredients' and action='soft_delete');\n` +
    `update public.cost_recipes set deleted_at=null where tenant_id='${tenantId}' and id in (select record_id from public.cleanup_audit where tenant_id='${tenantId}' and table_name='cost_recipes' and action='soft_delete');\n` +
    `update public.cost_price_history set deleted_at=null where tenant_id='${tenantId}' and id in (select record_id from public.cleanup_audit where tenant_id='${tenantId}' and table_name='cost_price_history' and action='soft_delete');\n` +
    `commit;\n`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(usage());
    return;
  }
  process.env.FIREBASE_READ_ONLY ??= 'true';
  assertFirebaseReadOnly();
  const tenantId = args.tenantId ?? process.env.SUPABASE_TENANT_ID;
  if (!tenantId) throw new Error('SUPABASE_TENANT_ID or --tenant-id is required.');
  const costCredentialsPath = process.env.FIREBASE_COST_CREDENTIALS_PATH;
  if (!costCredentialsPath) throw new Error('FIREBASE_COST_CREDENTIALS_PATH is required. Do not use FIREBASE_SERVICE_ACCOUNT_PATH for Cost migration.');
  if (!process.env.FIREBASE_COST_PROJECT_ID) throw new Error('FIREBASE_COST_PROJECT_ID is required.');

  if (args.smokeTest) {
    const smoke = await smokeTestCostFirestore(costCredentialsPath);
    console.log(JSON.stringify({ status: 'SUCCESS', mode: 'smoke_test', firebase: smoke }, null, 2));
    return;
  }

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Supabase service role environment is required.');

  const source = await readFirestore(costCredentialsPath);
  const target = buildTransforms(source, tenantId);
  const validation = validateTransforms(source, target);
  const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const beforeCounts = await targetCounts(client, tenantId);
  const beforeChecksums = await crmChecksums(client, tenantId);
  const cleanup = await buildCleanupPlan(client, tenantId, target);

  const unknownDeletes = cleanup.filter((entry) => entry.classification === 'unknown' && entry.action !== 'preserve');
  if (unknownDeletes.length > 0) validation.errors.push(`${unknownDeletes.length} unknown rows would be changed.`);

  let execution = { mode: args.execute ? 'execute' : 'dry_run' };
  if (args.execute) {
    if (validation.errors.length > 0) throw new Error(`Validation failed: ${validation.errors.join('; ')}`);
    execution = { ...execution, ...(await executeMigration(client, source, target, tenantId, beforeCounts, beforeChecksums, validation, cleanup)) };
  }

  const report = {
    status: validation.errors.length > 0 ? 'BLOCKED' : args.execute ? 'SUCCESS' : 'PARTIAL_SUCCESS',
    mode: execution.mode,
    firebase: {
      projectId: source.projectId,
      databaseId: source.databaseId,
      credentialPath: source.credentialPath,
      clientEmail: source.clientEmail,
      appName: source.appName,
      mcpStatus: 'blocked_403_serviceusage_permission',
      counts: countSource(source),
    },
    supabase: { tenantId, countsBefore: beforeCounts, crmChecksumsBefore: beforeChecksums },
    classification: cleanup.reduce((acc, entry) => {
      acc[entry.classification] = (acc[entry.classification] ?? 0) + 1;
      return acc;
    }, {}),
    cleanupPlan: cleanup.map((entry) => ({
      table: entry.table,
      id: entry.row.id,
      legacy_id: entry.row.legacy_id,
      name: entry.row.name,
      classification: entry.classification,
      action: entry.action,
      reason: entry.reason,
    })),
    mappingCounts: {
      ingredients: target.ingredients.length,
      recipes: target.costRecipes.filter((row) => !row.is_menu).length,
      menus: target.costRecipes.filter((row) => row.is_menu).length,
      products: target.products.length,
      priceHistory: target.priceHistory.length,
      rawArchive: target.rawArchive.length,
      usersArchivedOnly: source.collections.users.length,
    },
    categoryUsage: {
      menu: [...target.categoryUsage.menu].sort(),
      ingredient: [...target.categoryUsage.ingredient].sort(),
      recipe: [...target.categoryUsage.recipe].sort(),
    },
    validation,
    execution,
    rollback: { available: true, file: 'rollback.sql', firebaseWrites: false },
  };

  await mkdir(args.reportDir, { recursive: true });
  await writeFile(path.join(args.reportDir, 'dry-run-report.json'), JSON.stringify(report, null, 2));
  await writeFile(path.join(args.reportDir, 'rollback.sql'), buildRollbackSql(tenantId));
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
