import 'dotenv/config';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import {
  FieldPath,
  GeoPoint,
  Timestamp,
  getFirestore,
  type CollectionReference,
  type DocumentData,
  type DocumentReference,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';

type TypeName =
  | 'string'
  | 'number'
  | 'boolean'
  | 'timestamp'
  | 'array'
  | 'object'
  | 'reference'
  | 'null'
  | 'geopoint'
  | 'bytes'
  | 'unknown';

type FieldStats = {
  path: string;
  occurrences: number;
  nulls: number;
  emptyValues: number;
  types: Map<TypeName, number>;
  examples: unknown[];
  children: Map<string, FieldStats>;
};

type CollectionAudit = {
  path: string;
  groupName: string;
  depth: number;
  parentPattern?: string;
  docCount: number | null;
  docCountNote: string;
  sampledCount: number;
  sampleMethod: string;
  sampledDocIds: string[];
  fields: Map<string, FieldStats>;
  examples: Array<Record<string, unknown>>;
  subcollections: Array<{ path: string; sampledParents: number; discoveredOnDocs: number }>;
};

const DEFAULT_SERVICE_ACCOUNT_FILE = 'nashty-cost-firebase-adminsdk-fbsvc-7434feeca6.json';
const OUTPUT_PATH = resolve('FIRESTORE_DATABASE_REPORT.md');
const MAX_SAMPLE_DOCS = Number(process.env.FIRESTORE_AUDIT_SAMPLE_SIZE || 100);
const SMALL_COLLECTION_FULL_SCAN_LIMIT = Number(process.env.FIRESTORE_AUDIT_FULL_SCAN_LIMIT || 200);
const MAX_EXAMPLES_PER_FIELD = 3;
const MAX_DOCUMENT_EXAMPLES = 2;
const MAX_DEPTH = Number(process.env.FIRESTORE_AUDIT_MAX_DEPTH || 4);

const sensitiveFieldPattern =
  /(name|nama|full_name|email|phone|telp|whatsapp|wa|address|alamat|token|password|secret|key|credential|auth|pin|otp|createdBy|updatedBy|supplier|chef|penanggung|role|photo|url)/i;

function credentialPath(): string {
  const envPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim();
  if (envPath) return resolve(envPath);
  const fallback = resolve(DEFAULT_SERVICE_ACCOUNT_FILE);
  if (existsSync(fallback)) return fallback;
  throw new Error('FIREBASE_SERVICE_ACCOUNT_PATH is required.');
}

function initializeReadOnlyFirestore() {
  const serviceAccount = JSON.parse(readFileSync(credentialPath(), 'utf8')) as ServiceAccount;
  if (getApps().length === 0) {
    initializeApp({ credential: cert(serviceAccount) });
  }
  return getFirestore();
}

function typeOfValue(value: unknown): TypeName {
  if (value === null) return 'null';
  if (value instanceof Timestamp || value instanceof Date) return 'timestamp';
  if (Array.isArray(value)) return 'array';
  if (value instanceof GeoPoint) return 'geopoint';
  if (value && typeof value === 'object') {
    if ('path' in value && 'firestore' in value) return 'reference';
    if (Buffer.isBuffer(value) || value instanceof Uint8Array) return 'bytes';
    return 'object';
  }
  if (typeof value === 'string') return 'string';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  return 'unknown';
}

function isEmptyValue(value: unknown): boolean {
  if (value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (value && typeof value === 'object' && !(value instanceof Timestamp) && !(value instanceof Date)) {
    return Object.keys(value as Record<string, unknown>).length === 0;
  }
  return false;
}

function createFieldStats(path: string): FieldStats {
  return {
    path,
    occurrences: 0,
    nulls: 0,
    emptyValues: 0,
    types: new Map(),
    examples: [],
    children: new Map(),
  };
}

function incrementType(stats: FieldStats, type: TypeName) {
  stats.types.set(type, (stats.types.get(type) || 0) + 1);
}

function maskScalar(path: string, value: unknown): unknown {
  const lowerPath = path.toLowerCase();
  if (value === null) return null;
  if (value instanceof Timestamp || value instanceof Date) return 'Timestamp';
  if (value instanceof GeoPoint) return 'GeoPoint';
  if (value && typeof value === 'object' && 'path' in value && 'firestore' in value) {
    return `ref:${(value as DocumentReference).path.replace(/\/[^/]+/g, '/masked-id')}`;
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return 'Bytes';

  if (typeof value === 'string') {
    if (sensitiveFieldPattern.test(path)) return `masked-${lowerPath.split('.').pop() || 'value'}`;
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) return 'masked-email';
    if (/^\+?\d[\d\s().-]{6,}$/.test(value)) return 'masked-phone';
    if (value.length > 80) return `${value.slice(0, 20)}...masked`;
    if (/id$|_id$|Id$/.test(path) || lowerPath.includes('id')) return 'masked-id';
    return value;
  }
  return value;
}

function sanitizeValue(path: string, value: unknown, depth = 0): unknown {
  if (depth > 5) return '[nested-depth-limit]';
  const type = typeOfValue(value);
  if (type !== 'object' && type !== 'array') return maskScalar(path, value);
  if (Array.isArray(value)) {
    return value.slice(0, 2).map((item, index) => sanitizeValue(`${path}[${index}]`, item, depth + 1));
  }
  const output: Record<string, unknown> = {};
  const entries = Object.entries(value as Record<string, unknown>).slice(0, 20);
  for (const [key, child] of entries) {
    output[key] = sanitizeValue(path ? `${path}.${key}` : key, child, depth + 1);
  }
  return output;
}

function addExample(stats: FieldStats, value: unknown) {
  if (stats.examples.length >= MAX_EXAMPLES_PER_FIELD) return;
  const sanitized = sanitizeValue(stats.path, value);
  const encoded = JSON.stringify(sanitized);
  if (!stats.examples.some((item) => JSON.stringify(item) === encoded)) {
    stats.examples.push(sanitized);
  }
}

function analyzeField(stats: FieldStats, value: unknown) {
  stats.occurrences += 1;
  const type = typeOfValue(value);
  incrementType(stats, type);
  if (value === null) stats.nulls += 1;
  if (isEmptyValue(value)) stats.emptyValues += 1;
  addExample(stats, value);

  if (value && typeof value === 'object' && !Array.isArray(value) && type === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const childPath = `${stats.path}.${key}`;
      const childStats = stats.children.get(key) || createFieldStats(childPath);
      analyzeField(childStats, child);
      stats.children.set(key, childStats);
    }
  }

  if (Array.isArray(value)) {
    for (const item of value.slice(0, 25)) {
      if (item && typeof item === 'object' && !Array.isArray(item) && typeOfValue(item) === 'object') {
        for (const [key, child] of Object.entries(item as Record<string, unknown>)) {
          const childPath = `${stats.path}[].${key}`;
          const childStats = stats.children.get(`[].${key}`) || createFieldStats(childPath);
          analyzeField(childStats, child);
          stats.children.set(`[].${key}`, childStats);
        }
      }
    }
  }
}

function analyzeDocument(audit: CollectionAudit, snapshot: QueryDocumentSnapshot<DocumentData>) {
  const data = snapshot.data();
  audit.sampledDocIds.push(snapshot.id);
  if (audit.examples.length < MAX_DOCUMENT_EXAMPLES) {
    audit.examples.push(sanitizeValue('', { id: snapshot.id, ...data }) as Record<string, unknown>);
  }
  for (const [key, value] of Object.entries(data)) {
    const stats = audit.fields.get(key) || createFieldStats(key);
    analyzeField(stats, value);
    audit.fields.set(key, stats);
  }
}

async function safeCount(collectionRef: CollectionReference): Promise<{ count: number | null; note: string }> {
  try {
    const result = await collectionRef.count().get();
    return { count: result.data().count, note: 'count() aggregate query' };
  } catch (error) {
    return { count: null, note: `count unavailable: ${(error as Error).message}` };
  }
}

async function sampleDocuments(collectionRef: CollectionReference, docCount: number | null) {
  const limit = docCount !== null && docCount <= SMALL_COLLECTION_FULL_SCAN_LIMIT
    ? docCount
    : MAX_SAMPLE_DOCS;
  const snapshot = await collectionRef.orderBy(FieldPath.documentId()).limit(Math.max(1, limit)).get();
  const method = docCount !== null && docCount <= SMALL_COLLECTION_FULL_SCAN_LIMIT
    ? `full read of ${snapshot.size} docs because count <= ${SMALL_COLLECTION_FULL_SCAN_LIMIT}`
    : `first ${snapshot.size} docs ordered by document ID; sample cap ${MAX_SAMPLE_DOCS}`;
  return { docs: snapshot.docs, method };
}

function collectionPattern(path: string): string {
  return path
    .split('/')
    .map((segment, index) => (index % 2 === 1 ? '{docId}' : segment))
    .join('/');
}

async function auditCollection(
  collectionRef: CollectionReference,
  depth: number,
  audits: CollectionAudit[],
  visitedPatterns: Set<string>,
) {
  const pattern = collectionPattern(collectionRef.path);
  if (visitedPatterns.has(pattern)) return;
  visitedPatterns.add(pattern);

  const count = await safeCount(collectionRef);
  const sample = await sampleDocuments(collectionRef, count.count);
  const audit: CollectionAudit = {
    path: pattern,
    groupName: collectionRef.id,
    depth,
    parentPattern: depth > 0 ? pattern.split('/').slice(0, -1).join('/') : undefined,
    docCount: count.count,
    docCountNote: count.note,
    sampledCount: sample.docs.length,
    sampleMethod: sample.method,
    sampledDocIds: [],
    fields: new Map(),
    examples: [],
    subcollections: [],
  };

  for (const doc of sample.docs) {
    analyzeDocument(audit, doc);
  }

  audits.push(audit);

  if (depth >= MAX_DEPTH) return;

  const discovered = new Map<string, { ref: CollectionReference; discoveredOnDocs: number }>();
  for (const doc of sample.docs) {
    const subcollections = await doc.ref.listCollections();
    for (const subcollection of subcollections) {
      const subPattern = collectionPattern(subcollection.path);
      const existing = discovered.get(subPattern);
      if (existing) {
        existing.discoveredOnDocs += 1;
      } else {
        discovered.set(subPattern, { ref: subcollection, discoveredOnDocs: 1 });
      }
    }
  }

  for (const [subPattern, detail] of discovered.entries()) {
    audit.subcollections.push({
      path: subPattern,
      sampledParents: sample.docs.length,
      discoveredOnDocs: detail.discoveredOnDocs,
    });
    await auditCollection(detail.ref, depth + 1, audits, visitedPatterns);
  }
}

function typeList(stats: FieldStats): string {
  return [...stats.types.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([type, count]) => `${type}${count > 1 ? ` (${count})` : ''}`)
    .join(', ');
}

function fieldStatus(stats: FieldStats, sampledCount: number): string {
  if (sampledCount === 0) return 'unknown';
  const ratio = stats.occurrences / sampledCount;
  if (ratio === 1 && stats.nulls === 0) return 'selalu ada';
  if (ratio >= 0.5) return 'opsional';
  return 'jarang ditemukan';
}

function describeField(path: string, stats: FieldStats): string {
  const name = path.toLowerCase();
  if (name.includes('created')) return 'Waktu atau pembuat data dibuat.';
  if (name.includes('updated')) return 'Waktu atau aktor perubahan terakhir.';
  if (name.endsWith('id') || name.includes('refid')) return 'Identifier atau penghubung ke document lain.';
  if (name.includes('harga') || name.includes('hpp') || name.includes('total') || name.includes('margin')) return 'Nilai finansial/perhitungan biaya.';
  if (name.includes('qty') || name.includes('stok') || name.includes('yield')) return 'Kuantitas, stok, atau hasil pemakaian bahan.';
  if (name.includes('kategori') || name.includes('grup') || name.includes('status') || name.includes('tipe')) return 'Klasifikasi/status data.';
  if (stats.children.size > 0) return 'Nested object atau array dengan struktur turunan.';
  return 'Field data aplikasi.';
}

function formatExample(value: unknown): string {
  const text = JSON.stringify(value);
  if (!text) return '';
  return text.length > 90 ? `${text.slice(0, 87)}...` : text;
}

function flattenFields(stats: FieldStats[], sampledCount: number, level = 0): string[] {
  const rows: string[] = [];
  for (const stat of stats.sort((a, b) => a.path.localeCompare(b.path))) {
    rows.push(
      `| ${'&nbsp;'.repeat(level * 2)}\`${stat.path}\` | ${typeList(stat)} | ${fieldStatus(stat, sampledCount)} | ${describeField(stat.path, stat)} | \`${formatExample(stat.examples[0])}\` |`,
    );
    if (stat.children.size > 0) {
      rows.push(...flattenFields([...stat.children.values()], sampledCount, level + 1));
    }
  }
  return rows;
}

function inferBusinessFunction(audit: CollectionAudit): string {
  const name = audit.groupName.toLowerCase();
  const fields = [...audit.fields.keys()].join(' ').toLowerCase();
  if (name === 'bahan') return 'Master bahan baku, harga beli, satuan, yield, dan stok.';
  if (name === 'menus') return 'Master menu jual beserta komposisi, HPP, margin, dan komisi channel.';
  if (name === 'recipes' || name === 'subrecipes') return 'Resep atau sub-resep yang menggabungkan bahan dan resep lain.';
  if (name === 'kategori') return 'Master kategori untuk bahan, resep, atau menu.';
  if (name === 'riwayatharga') return 'Log perubahan harga bahan.';
  if (name === 'inventorilogs') return 'Log mutasi stok bahan.';
  if (name === 'settings') return 'Konfigurasi global biaya, komisi, payment fee, dan identitas restoran.';
  if (name === 'customers') return 'Data pelanggan/member yang mungkin dipakai integrasi CRM.';
  if (fields.includes('transaction') || fields.includes('payment')) return 'Data transaksi atau pembayaran.';
  return 'Collection aplikasi; fungsi diperkirakan dari nama dan field yang ditemukan.';
}

function relationshipFindings(audits: CollectionAudit[]): string[] {
  const collectionNames = new Set(audits.map((audit) => audit.groupName.toLowerCase()));
  const lines: string[] = [];
  for (const audit of audits) {
    for (const field of audit.fields.values()) {
      const lower = field.path.toLowerCase();
      if (lower.endsWith('id') || lower.includes('refid')) {
        let target = 'collection lain';
        if (lower.includes('bahan')) target = 'bahan';
        if (lower.includes('recipe') || lower.includes('refid')) target = 'recipes/subRecipes atau bahan berdasarkan field `type`';
        if (lower.includes('menu')) target = 'menus';
        if (lower.includes('customer')) target = 'customers';
        if (lower.includes('transaction')) target = 'transactions';
        lines.push(`- \`${audit.path}.${field.path}\` tampak menjadi penghubung ke ${target}.`);
      }
    }
  }
  if (collectionNames.has('menus') && collectionNames.has('recipes')) {
    lines.push('- `menus.items[].refId` dan `recipes.items[].refId` membentuk graph komposisi bahan/resep.');
  }
  if (collectionNames.has('riwayatharga') && collectionNames.has('bahan')) {
    lines.push('- `riwayatHarga.bahanId` menyimpan riwayat perubahan harga untuk document di `bahan`.');
  }
  if (collectionNames.has('inventorilogs') && collectionNames.has('bahan')) {
    lines.push('- `inventoriLogs.bahanId` menyimpan mutasi stok untuk document di `bahan`.');
  }
  return [...new Set(lines)];
}

function inconsistencyFindings(audits: CollectionAudit[]): string[] {
  const lines: string[] = [];
  for (const audit of audits) {
    for (const field of audit.fields.values()) {
      if (field.types.size > 1) {
        lines.push(`- \`${audit.path}.${field.path}\` memiliki lebih dari satu tipe: ${typeList(field)}.`);
      }
      if (field.occurrences < audit.sampledCount) {
        lines.push(`- \`${audit.path}.${field.path}\` hanya muncul pada ${field.occurrences}/${audit.sampledCount} sample.`);
      }
      if (field.nulls > 0) {
        lines.push(`- \`${audit.path}.${field.path}\` berisi null pada ${field.nulls} sample.`);
      }
      if (field.emptyValues > 0) {
        lines.push(`- \`${audit.path}.${field.path}\` memiliki nilai kosong pada ${field.emptyValues} sample.`);
      }
    }
  }
  return lines.length > 0 ? lines : ['- Tidak ada inkonsistensi besar yang terlihat dari sample read-only.'];
}

function inferredSchema(audit: CollectionAudit): Record<string, string> {
  const schema: Record<string, string> = {};
  for (const field of audit.fields.values()) {
    schema[field.path] = typeList(field);
  }
  return schema;
}

function renderReport(audits: CollectionAudit[]): string {
  const generatedAt = new Date().toISOString();
  const topLevel = audits.filter((audit) => audit.depth === 0);
  const totalKnownDocs = audits.reduce((sum, audit) => sum + (audit.docCount || 0), 0);
  const domain = topLevel.some((audit) => ['bahan', 'menus', 'recipes'].includes(audit.groupName))
    ? 'manajemen costing restoran: bahan baku, resep, menu, stok, harga, dan pengaturan biaya'
    : 'aplikasi operasional dengan domain yang diinferensikan dari struktur data';

  const lines: string[] = [
    '# Firestore Database Report',
    '',
    `Generated: ${generatedAt}`,
    '',
    'Audit mode: read-only. Script hanya melakukan `listCollections()`, aggregate `count()`, query `get()` dengan `limit`, dan `listCollections()` pada document sample. Tidak ada operasi create, update, delete, batch write, transaction write, deploy, atau perubahan rules.',
    '',
    '## 1. Executive Summary',
    '',
    `Database Firestore ini tampak digunakan untuk ${domain}. Audit menemukan ${topLevel.length} top-level collection dan ${audits.length - topLevel.length} pola subcollection dari sample. Total document yang dapat dihitung melalui aggregate count adalah sekitar ${totalKnownDocs} document di collection yang ditemukan.`,
    '',
    '## 2. Database Overview',
    '',
    '| Collection | Jumlah Document | Sample | Fungsi Singkat |',
    '| ---------- | --------------- | ------ | -------------- |',
  ];

  for (const audit of topLevel) {
    lines.push(`| \`${audit.path}\` | ${audit.docCount ?? 'tidak tersedia'} | ${audit.sampledCount} | ${inferBusinessFunction(audit)} |`);
  }

  lines.push('', '## 3. Collection Details', '');

  for (const audit of audits) {
    lines.push(
      `### ${audit.path}`,
      '',
      `- Nama collection: \`${audit.groupName}\``,
      `- Perkiraan fungsi: ${inferBusinessFunction(audit)}`,
      `- Jumlah document: ${audit.docCount ?? 'tidak tersedia'} (${audit.docCountNote})`,
      `- Jumlah sample: ${audit.sampledCount}`,
      `- Metode sampling: ${audit.sampleMethod}`,
      `- Subcollection: ${audit.subcollections.length > 0 ? audit.subcollections.map((item) => `\`${item.path}\``).join(', ') : 'tidak ditemukan pada sample'}`,
      '',
      '| Field | Tipe Data | Required/Optional | Deskripsi | Contoh |',
      '| ----- | --------- | ----------------- | --------- | ------ |',
    );
    lines.push(...flattenFields([...audit.fields.values()], audit.sampledCount));
    lines.push('');

    if (audit.subcollections.length > 0) {
      lines.push('| Subcollection | Parent Sample | Ditemukan Pada Parent |', '| ------------- | ------------- | --------------------- |');
      for (const sub of audit.subcollections) {
        lines.push(`| \`${sub.path}\` | ${sub.sampledParents} | ${sub.discoveredOnDocs} |`);
      }
      lines.push('');
    }
  }

  lines.push('## 4. Relationships Between Collections', '');
  lines.push(...relationshipFindings(audits));

  lines.push('', '## 5. Data Format Examples', '');
  for (const audit of audits) {
    lines.push(`### ${audit.path}`, '', '```json');
    lines.push(JSON.stringify(audit.examples[0] || {}, null, 2));
    lines.push('```', '');
  }

  lines.push('## 6. Schema Inconsistencies', '');
  lines.push(...inconsistencyFindings(audits));

  lines.push('', '## 7. Inferred Database Schema', '');
  for (const audit of audits) {
    lines.push(`### ${audit.path}`, '', '```json');
    lines.push(JSON.stringify(inferredSchema(audit), null, 2));
    lines.push('```', '');
  }

  lines.push(
    '## 8. Risks and Important Findings',
    '',
    '- Firestore bersifat schemaless, jadi integrasi atau migrasi perlu validator eksplisit berdasarkan field required/optional di atas.',
    '- Field ID berbentuk string biasa seperti `bahanId`, `refId`, atau `customer_id` perlu dicek referential integrity secara terpisah sebelum migrasi.',
    '- Field opsional, null, string kosong, dan tipe campuran dapat menyebabkan error saat dipindahkan ke database relasional dengan kolom strict.',
    '- Contoh data pada laporan sudah disensor; jangan gunakan laporan ini sebagai backup database.',
    '- Audit subcollection hanya dapat memastikan subcollection yang muncul pada document sample.',
    '',
    '## 9. Conclusion',
    '',
    `Struktur database menunjukkan domain ${domain}. Collection utama dapat diinterpretasikan dari nama dan field-nya, tetapi kualitas konsistensi perlu dievaluasi pada temuan opsional/tidak konsisten di bagian 6 sebelum integrasi atau migrasi. Database tampak siap untuk pemetaan schema awal, dengan catatan validasi referensi dan normalisasi field harus dilakukan di tahap berikutnya.`,
    '',
  );

  return lines.join('\n');
}

async function main(): Promise<void> {
  const firestore = initializeReadOnlyFirestore();
  const collections = await firestore.listCollections();
  const audits: CollectionAudit[] = [];
  const visitedPatterns = new Set<string>();

  for (const collectionRef of collections.sort((a, b) => a.id.localeCompare(b.id))) {
    await auditCollection(collectionRef, 0, audits, visitedPatterns);
  }

  const report = renderReport(audits);
  writeFileSync(OUTPUT_PATH, report, 'utf8');
  console.log(JSON.stringify({
    readOnly: true,
    output: OUTPUT_PATH,
    collections: audits.length,
    topLevelCollections: collections.length,
    sampleCap: MAX_SAMPLE_DOCS,
  }, null, 2));
}

main().catch((error) => {
  console.error('[fatal]', (error as Error).message);
  process.exitCode = 1;
});
