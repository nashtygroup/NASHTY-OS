import {
  TRANSACTION_COLLECTION,
  loadAutoSyncConfig,
  processOneCrmTransactionSync,
  requiredEnv,
  sanitizeError,
  type ClaimedSyncRow,
  type FirebaseDocument,
  type FirebaseTransactionGateway,
  type FirestoreTransactionPayload,
  type OrderBundle,
  type ProcessResult,
  type SyncRepository,
  type SyncUpdateInput,
} from '../_shared/crm-transaction-sync-core.ts';

export type WorkerEnv = Record<string, string | undefined>;

export type WorkerSummary = {
  ok: boolean;
  found: number;
  claimed: number;
  synced: number;
  failed: number;
  skipped: number;
  alreadySynced: number;
  none: number;
};

type HandlerDeps = {
  env: WorkerEnv;
  repository?: SyncRepository;
  firebase?: FirebaseTransactionGateway;
  createSupabaseClient?: (url: string, key: string) => SupabaseQueryClient;
};

type SupabaseQueryClient = {
  from(table: string): any;
  rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: unknown }>;
};

const DEFAULT_LIMIT = 3;
const MAX_LIMIT = 10;

export function createWorkerHandler(deps: HandlerDeps): (request: Request) => Promise<Response> {
  return async (request: Request) => {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    const auth = authorizeWorkerRequest(request.headers, deps.env);
    if (!auth.ok) return json({ error: auth.error }, auth.status);

    try {
      const limit = await resolveLimit(request, deps.env);
      const config = loadAutoSyncConfig(deps.env);
      const repository = deps.repository || new SupabaseEdgeCrmTransactionSyncRepository(
        requiredCreateSupabaseClient(deps)(
          requiredEnv(deps.env, 'SUPABASE_URL'),
          requiredEnv(deps.env, 'SUPABASE_SERVICE_ROLE_KEY'),
        ),
      );
      const firebase = deps.firebase || new RestFirestoreTransactionGateway({
        projectId: requiredEnv(deps.env, 'FIREBASE_PROJECT_ID'),
        clientEmail: requiredEnv(deps.env, 'FIREBASE_CLIENT_EMAIL'),
        privateKey: normalizePrivateKey(requiredEnv(deps.env, 'FIREBASE_PRIVATE_KEY')),
      });

      const summary = await runWorkerBatch({
        limit,
        repository,
        firebase,
        config,
        toFirestoreTimestamp: (date) => date.toISOString(),
      });
      return json(summary, 200);
    } catch (error) {
      return json({ ok: false, error: sanitizeError(error) }, 500);
    }
  };
}

function requiredCreateSupabaseClient(deps: HandlerDeps): (url: string, key: string) => SupabaseQueryClient {
  if (!deps.createSupabaseClient) throw new Error('createSupabaseClient dependency is required');
  return deps.createSupabaseClient;
}

export function authorizeWorkerRequest(headers: Headers, env: WorkerEnv): { ok: true } | { ok: false; status: number; error: string } {
  const expected = env.CRM_TRANSACTION_SYNC_WORKER_SECRET?.trim();
  if (!expected) return { ok: false, status: 500, error: 'worker_secret_missing' };
  const provided = headers.get('x-crm-worker-secret')?.trim();
  if (!provided) return { ok: false, status: 401, error: 'unauthorized' };
  if (!timingSafeEqual(provided, expected)) return { ok: false, status: 403, error: 'forbidden' };
  return { ok: true };
}

function timingSafeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  const max = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let index = 0; index < max; index += 1) diff |= (a[index] || 0) ^ (b[index] || 0);
  return diff === 0;
}

async function resolveLimit(request: Request, env: WorkerEnv): Promise<number> {
  let requested: unknown = null;
  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      requested = (await request.json() as { limit?: unknown }).limit;
    } catch {
      requested = null;
    }
  }
  const raw = Number(requested || env.CRM_TRANSACTION_SYNC_BATCH_SIZE || DEFAULT_LIMIT);
  if (!Number.isFinite(raw) || raw < 1) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.floor(raw));
}

export async function runWorkerBatch(input: {
  limit: number;
  repository: SyncRepository;
  firebase: FirebaseTransactionGateway;
  config: ReturnType<typeof loadAutoSyncConfig>;
  now?: Date;
  toFirestoreTimestamp?: (date: Date) => unknown;
}): Promise<WorkerSummary> {
  const summary: WorkerSummary = {
    ok: true,
    found: 0,
    claimed: 0,
    synced: 0,
    failed: 0,
    skipped: 0,
    alreadySynced: 0,
    none: 0,
  };

  for (let index = 0; index < input.limit; index += 1) {
    const result: ProcessResult = await processOneCrmTransactionSync({
      repository: input.repository,
      firebase: input.firebase,
      config: input.config,
      now: input.now,
      toFirestoreTimestamp: input.toFirestoreTimestamp,
    });
    if (result.status === 'none' || result.status === 'disabled') {
      summary.none += 1;
      break;
    }
    summary.found += 1;
    summary.claimed += 1;
    if (result.status === 'synced') summary.synced += 1;
    else if (result.status === 'already_synced') summary.alreadySynced += 1;
    else if (result.status === 'failed') summary.failed += 1;
    else if (result.status === 'skipped') summary.skipped += 1;
  }

  return summary;
}

function json(body: unknown, status: number): Response {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function normalizePrivateKey(value: string): string {
  return value.replace(/\\n/g, '\n');
}

export class SupabaseEdgeCrmTransactionSyncRepository implements SyncRepository {
  constructor(private readonly client: SupabaseQueryClient) {}

  async getOrderBundle(orderId: string): Promise<OrderBundle | null> {
    const { data: order, error } = await this.client.from('orders').select('*').eq('id', orderId).maybeSingle();
    if (error) throw error;
    if (!order) return null;
    const member = order.member_id
      ? await this.single('members', { id: order.member_id, tenant_id: order.tenant_id })
      : null;
    const outlet = await this.single('outlets', { id: order.outlet_id, tenant_id: order.tenant_id });
    const { data: payments, error: paymentsError } = await this.client
      .from('payments')
      .select('id,order_id,created_at')
      .eq('tenant_id', order.tenant_id)
      .eq('order_id', order.id)
      .order('created_at', { ascending: false });
    if (paymentsError) throw paymentsError;
    return { order: order as OrderBundle['order'], member: member as OrderBundle['member'], outlet: outlet as OrderBundle['outlet'], payments: (payments || []) as OrderBundle['payments'] };
  }

  async ensurePendingForPaidOrder(orderId: string): Promise<'pending' | 'skipped'> {
    const { data, error } = await this.client.rpc('enqueue_crm_transaction_sync_for_order_id', { p_order_id: orderId });
    if (error) throw error;
    return data ? 'pending' : 'skipped';
  }

  async claimNext(orderId: string | null, maxAttempts: number): Promise<ClaimedSyncRow | null> {
    const { data, error } = orderId
      ? await this.client.rpc('claim_crm_transaction_sync', { p_order_id: orderId, p_max_attempts: maxAttempts })
      : await this.client.rpc('claim_next_crm_transaction_sync', { p_max_attempts: maxAttempts });
    if (error) throw error;
    if (Array.isArray(data)) return (data[0] || null) as ClaimedSyncRow | null;
    return data as ClaimedSyncRow | null;
  }

  async markSynced(input: SyncUpdateInput): Promise<void> {
    const { error } = await this.client
      .from('crm_transaction_sync')
      .update({
        firebase_customer_id: input.firebaseCustomerId,
        firebase_transaction_id: input.firebaseTransactionId,
        crm_receipt_number: input.receiptNumber,
        sync_status: 'synced',
        last_error: null,
        synced_at: new Date().toISOString(),
        next_attempt_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('tenant_id', input.tenantId)
      .eq('order_id', input.orderId);
    if (error) throw error;
  }

  async markFailed(input: SyncUpdateInput & { error: string; nextAttemptAt: string | null }): Promise<void> {
    const { error } = await this.client
      .from('crm_transaction_sync')
      .update({
        firebase_customer_id: input.firebaseCustomerId || null,
        firebase_transaction_id: input.firebaseTransactionId,
        crm_receipt_number: input.receiptNumber || null,
        sync_status: 'failed',
        last_error: input.error,
        next_attempt_at: input.nextAttemptAt,
        updated_at: new Date().toISOString(),
      })
      .eq('tenant_id', input.tenantId)
      .eq('order_id', input.orderId);
    if (error) throw error;
  }

  private async single(table: string, match: Record<string, string>): Promise<Record<string, unknown> | null> {
    let query = this.client.from(table).select('*');
    for (const [key, value] of Object.entries(match)) query = query.eq(key, value);
    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    return data;
  }
}

type RestFirestoreConfig = {
  projectId: string;
  clientEmail: string;
  privateKey: string;
};

export class RestFirestoreTransactionGateway implements FirebaseTransactionGateway {
  private accessToken: { value: string; expiresAt: number } | null = null;

  constructor(private readonly config: RestFirestoreConfig) {}

  async findCustomersByExact(name: string, phone: string): Promise<FirebaseDocument[]> {
    return this.runQuery('customers', [
      fieldFilter('full_name', 'EQUAL', { stringValue: name }),
      fieldFilter('whatsapp_number', 'EQUAL', { stringValue: phone }),
    ]);
  }

  async getUser(id: string): Promise<FirebaseDocument> {
    return this.getDocument('users', id);
  }

  async getTransaction(id: string): Promise<FirebaseDocument> {
    return this.getDocument(TRANSACTION_COLLECTION, id);
  }

  async findTransactionsByReceipt(receiptNumber: string): Promise<FirebaseDocument[]> {
    return this.runQuery(TRANSACTION_COLLECTION, [
      fieldFilter('receipt_number', 'EQUAL', { stringValue: receiptNumber }),
    ]);
  }

  async createTransaction(id: string, payload: FirestoreTransactionPayload): Promise<void> {
    const response = await this.request(`${this.collectionUrl(TRANSACTION_COLLECTION)}?documentId=${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify({ fields: encodeFields(payload) }),
    });
    if (!response.ok) throw new Error(`Firestore create failed ${response.status}`);
  }

  private async getDocument(collection: string, id: string): Promise<FirebaseDocument> {
    const response = await this.request(`${this.collectionUrl(collection)}/${encodeURIComponent(id)}`, { method: 'GET' });
    if (response.status === 404) return { id, exists: false, data: () => undefined };
    if (!response.ok) throw new Error(`Firestore get failed ${response.status}`);
    const doc = await response.json() as FirestoreRestDocument;
    return documentFromRest(doc);
  }

  private async runQuery(collection: string, filters: Record<string, unknown>[]): Promise<FirebaseDocument[]> {
    const response = await this.request(`${this.databaseUrl()}:runQuery`, {
      method: 'POST',
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collection }],
          where: { compositeFilter: { op: 'AND', filters } },
        },
      }),
    });
    if (!response.ok) throw new Error(`Firestore query failed ${response.status}`);
    const rows = await response.json() as Array<{ document?: FirestoreRestDocument }>;
    return rows.filter((row) => row.document).map((row) => documentFromRest(row.document as FirestoreRestDocument));
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    const token = await this.getAccessToken();
    return fetch(url, {
      ...init,
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });
  }

  private collectionUrl(collection: string): string {
    return `${this.databaseUrl()}/${collection}`;
  }

  private databaseUrl(): string {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.config.projectId)}/databases/(default)/documents`;
  }

  private async getAccessToken(): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    if (this.accessToken && this.accessToken.expiresAt - 60 > now) return this.accessToken.value;

    const assertion = await signServiceAccountJwt(this.config, now);
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!response.ok) throw new Error(`Firebase token request failed ${response.status}`);
    const data = await response.json() as { access_token?: string; expires_in?: number };
    if (!data.access_token) throw new Error('Firebase token response missing access_token');
    this.accessToken = { value: data.access_token, expiresAt: now + Number(data.expires_in || 3600) };
    return this.accessToken.value;
  }
}

type FirestoreRestDocument = {
  name: string;
  fields?: Record<string, FirestoreRestValue>;
};

type FirestoreRestValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  nullValue?: null;
  timestampValue?: string;
  booleanValue?: boolean;
};

function fieldFilter(fieldPath: string, op: string, value: FirestoreRestValue): Record<string, unknown> {
  return { fieldFilter: { field: { fieldPath }, op, value } };
}

function documentFromRest(doc: FirestoreRestDocument): FirebaseDocument {
  const id = doc.name.split('/').pop() || '';
  const data = decodeFields(doc.fields || {});
  return { id, exists: true, data: () => data };
}

function encodeFields(payload: FirestoreTransactionPayload): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [key, value] of Object.entries(payload)) fields[key] = encodeValue(value);
  return fields;
}

function encodeValue(value: unknown): FirestoreRestValue {
  if (value === null) return { nullValue: null };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return { timestampValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  return { stringValue: String(value || '') };
}

function decodeFields(fields: Record<string, FirestoreRestValue>): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) data[key] = decodeValue(value);
  return data;
}

function decodeValue(value: FirestoreRestValue): unknown {
  if ('nullValue' in value) return null;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('booleanValue' in value) return value.booleanValue;
  return undefined;
}

async function signServiceAccountJwt(config: RestFirestoreConfig, now: number): Promise<string> {
  const header = base64UrlJson({ alg: 'RS256', typ: 'JWT' });
  const payload = base64UrlJson({
    iss: config.clientEmail,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  });
  const input = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(config.privateKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(input));
  return `${input}.${base64UrlBytes(new Uint8Array(signature))}`;
}

function base64UrlJson(value: Record<string, unknown>): string {
  return base64UrlBytes(new TextEncoder().encode(JSON.stringify(value)));
}

function base64UrlBytes(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const base64 = pem.replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s/g, '');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}
