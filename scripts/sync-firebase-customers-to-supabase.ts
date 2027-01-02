import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { createClient } from '@supabase/supabase-js';

type FirestoreCustomer = {
  full_name?: unknown;
  whatsapp_number?: unknown;
  formatted_whatsapp_number?: unknown;
  email?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
};

type MemberRow = {
  tenant_id: string;
  legacy_id: string;
  name: string;
  phone: string;
  email: string | null;
  status: 'active';
  created_at: string;
  updated_at: string;
  deleted_at: null;
};

type Summary = {
  totalRead: number;
  valid: number;
  skipped: number;
  upserted: number;
  failed: number;
  errors: Array<{ legacyId: string; error: string }>;
};

const BATCH_SIZE = 500;
const args = new Set(process.argv.slice(2));
const dryRun = process.env.DRY_RUN === 'true' || args.has('--dry-run');

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function optionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toIsoString(value: unknown, fallback: string): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: unknown }).toDate === 'function'
  ) {
    const date = (value as { toDate: () => Date }).toDate();
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  return fallback;
}

function transformCustomer(
  legacyId: string,
  data: FirestoreCustomer,
  tenantId: string,
  nowIso: string,
): { row?: MemberRow; warning?: string } {
  const name = optionalString(data.full_name);
  if (!name) {
    return { warning: `skip ${legacyId}: full_name is empty` };
  }

  const phone =
    optionalString(data.whatsapp_number) ??
    optionalString(data.formatted_whatsapp_number) ??
    `firebase:${legacyId}`;
  const createdAt = toIsoString(data.created_at, nowIso);
  const updatedAt = toIsoString(data.updated_at, createdAt);

  return {
    row: {
      tenant_id: tenantId,
      legacy_id: legacyId,
      name,
      phone,
      email: optionalString(data.email),
      status: 'active',
      created_at: createdAt,
      updated_at: updatedAt,
      deleted_at: null,
    },
  };
}

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

async function main(): Promise<void> {
  const tenantId = requiredEnv('SUPABASE_TENANT_ID');
  const serviceAccountPath = resolve(requiredEnv('FIREBASE_SERVICE_ACCOUNT_PATH'));
  const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, 'utf8')) as ServiceAccount;

  if (getApps().length === 0) {
    initializeApp({ credential: cert(serviceAccount) });
  }

  const firestore = getFirestore();
  const summary: Summary = { totalRead: 0, valid: 0, skipped: 0, upserted: 0, failed: 0, errors: [] };
  const nowIso = new Date().toISOString();
  const rows: MemberRow[] = [];

  let snapshot;
  try {
    snapshot = await firestore.collection('customers').get();
  } catch (error) {
    throw new Error(`Failed to read Firebase customers. Sync stopped without Firebase changes: ${(error as Error).message}`);
  }

  summary.totalRead = snapshot.size;

  for (const doc of snapshot.docs) {
    const transformed = transformCustomer(doc.id, doc.data() as FirestoreCustomer, tenantId, nowIso);
    if (transformed.warning) {
      console.warn(`[warn] ${transformed.warning}`);
      summary.skipped += 1;
      continue;
    }
    if (transformed.row) {
      rows.push(transformed.row);
      summary.valid += 1;
    }
  }

  if (dryRun) {
    console.log(JSON.stringify({ dryRun: true, sample: rows.slice(0, 5), summary }, null, 2));
    return;
  }

  const supabaseUrl = requiredEnv('SUPABASE_URL');
  const supabaseServiceRoleKey = requiredEnv('SUPABASE_SERVICE_ROLE_KEY');
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  for (const batch of chunks(rows, BATCH_SIZE)) {
    const { data, error } = await supabase
      .from('members')
      .upsert(batch, { onConflict: 'tenant_id,legacy_id' })
      .select('legacy_id');

    if (error) {
      for (const row of batch) {
        const { data: rowData, error: rowError } = await supabase
          .from('members')
          .upsert(row, { onConflict: 'tenant_id,legacy_id' })
          .select('legacy_id');
        if (rowError) {
          summary.failed += 1;
          summary.errors.push({ legacyId: row.legacy_id, error: rowError.message });
        } else {
          summary.upserted += rowData?.length ?? 1;
        }
      }
      continue;
    }

    summary.upserted += data?.length ?? batch.length;
  }

  console.log(JSON.stringify({ dryRun: false, summary }, null, 2));
  if (summary.failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error('[fatal]', (error as Error).message);
  process.exitCode = 1;
});
