type WorkerEnv = Record<string, string | undefined>;

type HandlerDeps = {
  env: WorkerEnv;
  firebase?: FirebaseCustomersGateway;
  repository?: MembersRepository;
  createSupabaseClient?: (url: string, key: string) => SupabaseQueryClient;
};

type SupabaseQueryClient = {
  from(table: string): any;
};

type FirebaseCustomer = {
  id: string;
  data: Record<string, unknown>;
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

type WorkerSummary = {
  ok: boolean;
  deferred: boolean;
  mode: SyncMode;
  retryAfter: string | null;
  totalRead: number;
  valid: number;
  skipped: number;
  upserted: number;
  failed: number;
  errors: Array<{ legacyId: string; error: string }>;
};

type SyncMode = 'bootstrap' | 'incremental';

type SyncCursor = {
  updatedAt: string;
  documentId: string | null;
};

type CustomersSyncState = {
  mode: SyncMode;
  bootstrapPageToken: string | null;
  cursorUpdatedAt: string;
  cursorDocumentId: string | null;
  retryAfter: string | null;
  consecutiveFailures: number;
};

type FirebaseCustomersPage = {
  customers: FirebaseCustomer[];
  nextPageToken: string | null;
};

type FirebaseCustomersGateway = {
  listCustomersPage(input: {
    mode: SyncMode;
    limit: number;
    pageToken: string | null;
    cursor: SyncCursor;
  }): Promise<FirebaseCustomersPage>;
};

type MembersRepository = {
  getOrCreateSyncState(tenantId: string, now: Date): Promise<CustomersSyncState>;
  upsertMembers(rows: MemberRow[]): Promise<number>;
  saveSyncProgress(input: {
    tenantId: string;
    mode: SyncMode;
    bootstrapPageToken: string | null;
    cursorUpdatedAt: string;
    cursorDocumentId: string | null;
    nowIso: string;
  }): Promise<void>;
  deferAfterQuotaError(input: {
    tenantId: string;
    consecutiveFailures: number;
    retryAfter: string;
    error: string;
    nowIso: string;
  }): Promise<void>;
};

const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 500;
const BATCH_SIZE = 500;
const BOOTSTRAP_OVERLAP_MS = 5 * 60 * 1000;
const QUOTA_BACKOFF_BASE_MS = 15 * 60 * 1000;
const QUOTA_BACKOFF_MAX_MS = 6 * 60 * 60 * 1000;

export function createWorkerHandler(deps: HandlerDeps): (request: Request) => Promise<Response> {
  return async (request: Request) => {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    const auth = authorizeWorkerRequest(request.headers, deps.env);
    if (!auth.ok) return json({ error: auth.error }, auth.status);

    try {
      const body = await readJsonBody(request);
      const limit = resolveLimit(body);
      const tenantId = requiredUuid(
        optionalString(body.tenantId) || requiredEnv(deps.env, 'FIREBASE_CUSTOMERS_SYNC_TENANT_ID'),
        'tenantId',
      );
      const repository = deps.repository || new SupabaseMembersRepository(
        requiredCreateSupabaseClient(deps)(
          requiredEnv(deps.env, 'SUPABASE_URL'),
          requiredEnv(deps.env, 'SUPABASE_SERVICE_ROLE_KEY'),
        ),
      );
      const firebase = deps.firebase || new RestFirestoreCustomersGateway({
        projectId: requiredEnv(deps.env, 'FIREBASE_PROJECT_ID'),
        clientEmail: requiredEnv(deps.env, 'FIREBASE_CLIENT_EMAIL'),
        privateKey: normalizePrivateKey(requiredEnv(deps.env, 'FIREBASE_PRIVATE_KEY')),
      });

      return json(await runCustomersSync({ firebase, repository, tenantId, limit }), 200);
    } catch (error) {
      return json({ ok: false, error: sanitizeError(error) }, 500);
    }
  };
}

export async function runCustomersSync(input: {
  firebase: FirebaseCustomersGateway;
  repository: MembersRepository;
  tenantId: string;
  limit: number;
  now?: Date;
}): Promise<WorkerSummary> {
  const now = input.now || new Date();
  const nowIso = now.toISOString();
  const state = await input.repository.getOrCreateSyncState(input.tenantId, now);
  const summary: WorkerSummary = {
    ok: true,
    deferred: false,
    mode: state.mode,
    retryAfter: state.retryAfter,
    totalRead: 0,
    valid: 0,
    skipped: 0,
    upserted: 0,
    failed: 0,
    errors: [],
  };

  if (state.retryAfter && new Date(state.retryAfter).getTime() > now.getTime()) {
    summary.deferred = true;
    return summary;
  }

  let page: FirebaseCustomersPage;
  try {
    page = await input.firebase.listCustomersPage({
      mode: state.mode,
      limit: input.limit,
      pageToken: state.mode === 'bootstrap' ? state.bootstrapPageToken : null,
      cursor: {
        updatedAt: state.cursorUpdatedAt,
        documentId: state.cursorDocumentId,
      },
    });
  } catch (error) {
    if (!isQuotaError(error)) throw error;
    const consecutiveFailures = state.consecutiveFailures + 1;
    const retryAfter = new Date(now.getTime() + quotaBackoffMs(consecutiveFailures)).toISOString();
    await input.repository.deferAfterQuotaError({
      tenantId: input.tenantId,
      consecutiveFailures,
      retryAfter,
      error: sanitizeError(error),
      nowIso,
    });
    summary.ok = false;
    summary.deferred = true;
    summary.retryAfter = retryAfter;
    return summary;
  }

  const customers = page.customers;
  summary.totalRead = customers.length;

  const rows: MemberRow[] = [];
  for (const customer of customers) {
    const transformed = transformCustomer(customer.id, customer.data, input.tenantId, nowIso);
    if (!transformed) {
      summary.skipped += 1;
      continue;
    }
    rows.push(transformed);
    summary.valid += 1;
  }

  for (let index = 0; index < rows.length; index += BATCH_SIZE) {
    const batch = rows.slice(index, index + BATCH_SIZE);
    try {
      summary.upserted += await input.repository.upsertMembers(batch);
    } catch (error) {
      for (const row of batch) {
        try {
          summary.upserted += await input.repository.upsertMembers([row]);
        } catch (rowError) {
          summary.failed += 1;
          summary.errors.push({ legacyId: row.legacy_id, error: sanitizeError(rowError) });
        }
      }
    }
  }

  if (summary.failed > 0) {
    summary.ok = false;
    return summary;
  }

  const lastCustomer = customers.at(-1);
  const lastUpdatedAt = lastCustomer
    ? toIsoString(lastCustomer.data.updated_at, '')
    : '';
  if (state.mode === 'incremental' && lastCustomer && !lastUpdatedAt) {
    throw new Error(`Firebase customer ${lastCustomer.id} has invalid updated_at cursor`);
  }

  await input.repository.saveSyncProgress({
    tenantId: input.tenantId,
    mode: state.mode === 'bootstrap' && page.nextPageToken ? 'bootstrap' : 'incremental',
    bootstrapPageToken: state.mode === 'bootstrap' ? page.nextPageToken : null,
    cursorUpdatedAt: state.mode === 'incremental' && lastUpdatedAt
      ? lastUpdatedAt
      : state.cursorUpdatedAt,
    cursorDocumentId: state.mode === 'incremental' && lastCustomer
      ? lastCustomer.id
      : state.cursorDocumentId,
    nowIso,
  });

  return summary;
}

export function transformCustomer(legacyId: string, data: Record<string, unknown>, tenantId: string, nowIso: string): MemberRow | null {
  const name = optionalString(data.full_name);
  if (!name) return null;
  const phone = optionalString(data.whatsapp_number)
    || optionalString(data.formatted_whatsapp_number)
    || `firebase:${legacyId}`;
  const createdAt = toIsoString(data.created_at, nowIso);
  const updatedAt = toIsoString(data.updated_at, createdAt);
  return {
    tenant_id: tenantId,
    legacy_id: legacyId,
    name,
    phone,
    email: optionalString(data.email),
    status: 'active',
    created_at: createdAt,
    updated_at: updatedAt,
    deleted_at: null,
  };
}

export function authorizeWorkerRequest(headers: Headers, env: WorkerEnv): { ok: true } | { ok: false; status: number; error: string } {
  const expected = env.CRM_TRANSACTION_SYNC_WORKER_SECRET?.trim();
  if (!expected) return { ok: false, status: 500, error: 'worker_secret_missing' };
  const provided = headers.get('x-crm-worker-secret')?.trim();
  if (!provided) return { ok: false, status: 401, error: 'unauthorized' };
  if (!timingSafeEqual(provided, expected)) return { ok: false, status: 403, error: 'forbidden' };
  return { ok: true };
}

class SupabaseMembersRepository implements MembersRepository {
  constructor(private readonly client: SupabaseQueryClient) {}

  async getOrCreateSyncState(tenantId: string, now: Date): Promise<CustomersSyncState> {
    const existing = await this.findSyncState(tenantId);
    if (existing) return existing;

    const nowIso = now.toISOString();
    const initial = {
      tenant_id: tenantId,
      mode: 'bootstrap',
      bootstrap_started_at: nowIso,
      bootstrap_page_token: null,
      cursor_updated_at: new Date(now.getTime() - BOOTSTRAP_OVERLAP_MS).toISOString(),
      cursor_document_id: null,
      consecutive_failures: 0,
      retry_after: null,
      updated_at: nowIso,
    };
    const { error } = await this.client
      .from('firebase_customers_sync_state')
      .upsert(initial, { onConflict: 'tenant_id', ignoreDuplicates: true });
    if (error) throw error;
    const created = await this.findSyncState(tenantId);
    if (!created) throw new Error('Firebase customers sync state could not be created');
    return created;
  }

  async upsertMembers(rows: MemberRow[]): Promise<number> {
    if (rows.length === 0) return 0;
    const { data, error } = await this.client
      .from('members')
      .upsert(rows, { onConflict: 'tenant_id,legacy_id' })
      .select('legacy_id');
    if (error) throw error;
    return data?.length ?? rows.length;
  }

  async saveSyncProgress(input: {
    tenantId: string;
    mode: SyncMode;
    bootstrapPageToken: string | null;
    cursorUpdatedAt: string;
    cursorDocumentId: string | null;
    nowIso: string;
  }): Promise<void> {
    const { error } = await this.client
      .from('firebase_customers_sync_state')
      .update({
        mode: input.mode,
        bootstrap_page_token: input.bootstrapPageToken,
        cursor_updated_at: input.cursorUpdatedAt,
        cursor_document_id: input.cursorDocumentId,
        consecutive_failures: 0,
        retry_after: null,
        last_error: null,
        last_success_at: input.nowIso,
        updated_at: input.nowIso,
      })
      .eq('tenant_id', input.tenantId);
    if (error) throw error;
  }

  async deferAfterQuotaError(input: {
    tenantId: string;
    consecutiveFailures: number;
    retryAfter: string;
    error: string;
    nowIso: string;
  }): Promise<void> {
    const { error } = await this.client
      .from('firebase_customers_sync_state')
      .update({
        consecutive_failures: input.consecutiveFailures,
        retry_after: input.retryAfter,
        last_error: input.error,
        updated_at: input.nowIso,
      })
      .eq('tenant_id', input.tenantId);
    if (error) throw error;
  }

  private async findSyncState(tenantId: string): Promise<CustomersSyncState | null> {
    const { data, error } = await this.client
      .from('firebase_customers_sync_state')
      .select('mode,bootstrap_page_token,cursor_updated_at,cursor_document_id,retry_after,consecutive_failures')
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      mode: data.mode as SyncMode,
      bootstrapPageToken: data.bootstrap_page_token || null,
      cursorUpdatedAt: String(data.cursor_updated_at),
      cursorDocumentId: data.cursor_document_id || null,
      retryAfter: data.retry_after || null,
      consecutiveFailures: Number(data.consecutive_failures || 0),
    };
  }
}

type RestFirestoreConfig = {
  projectId: string;
  clientEmail: string;
  privateKey: string;
};

class RestFirestoreCustomersGateway implements FirebaseCustomersGateway {
  private accessToken: { value: string; expiresAt: number } | null = null;

  constructor(private readonly config: RestFirestoreConfig) {}

  async listCustomersPage(input: {
    mode: SyncMode;
    limit: number;
    pageToken: string | null;
    cursor: SyncCursor;
  }): Promise<FirebaseCustomersPage> {
    return input.mode === 'bootstrap'
      ? this.listBootstrapPage(input.limit, input.pageToken)
      : this.listIncrementalPage(input.limit, input.cursor);
  }

  private async listBootstrapPage(limit: number, pageToken: string | null): Promise<FirebaseCustomersPage> {
    const url = new URL(this.collectionUrl('customers'));
    url.searchParams.set('pageSize', String(limit));
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const response = await this.request(url.toString(), { method: 'GET' });
    if (!response.ok) throw new FirestoreHttpError('Firestore customers list', response.status);
    const body = await response.json() as { documents?: FirestoreRestDocument[]; nextPageToken?: string };
    return {
      customers: (body.documents || []).map(documentFromRest),
      nextPageToken: body.nextPageToken || null,
    };
  }

  private async listIncrementalPage(limit: number, cursor: SyncCursor): Promise<FirebaseCustomersPage> {
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: 'customers' }],
      orderBy: [
        { field: { fieldPath: 'updated_at' }, direction: 'ASCENDING' },
        { field: { fieldPath: '__name__' }, direction: 'ASCENDING' },
      ],
      limit,
    };
    if (cursor.documentId) {
      structuredQuery.startAt = {
        before: false,
        values: [
          { timestampValue: cursor.updatedAt },
          { referenceValue: this.documentName('customers', cursor.documentId) },
        ],
      };
    } else {
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: 'updated_at' },
          op: 'GREATER_THAN_OR_EQUAL',
          value: { timestampValue: cursor.updatedAt },
        },
      };
    }
    const response = await this.request(`${this.databaseUrl()}:runQuery`, {
      method: 'POST',
      body: JSON.stringify({ structuredQuery }),
    });
    if (!response.ok) throw new FirestoreHttpError('Firestore customers query', response.status);
    const body = await response.json() as Array<{ document?: FirestoreRestDocument }>;
    return {
      customers: body.filter((row) => row.document).map((row) => documentFromRest(row.document as FirestoreRestDocument)),
      nextPageToken: null,
    };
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

  private documentName(collection: string, id: string): string {
    return `projects/${this.config.projectId}/databases/(default)/documents/${collection}/${id}`;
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

class FirestoreHttpError extends Error {
  constructor(prefix: string, readonly status: number) {
    super(`${prefix} failed ${status}`);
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

function documentFromRest(doc: FirestoreRestDocument): FirebaseCustomer {
  const id = doc.name.split('/').pop() || '';
  return { id, data: decodeFields(doc.fields || {}) };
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

function optionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toIsoString(value: unknown, fallback: string): string {
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return fallback;
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      return await request.json() as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

function resolveLimit(body: Record<string, unknown>): number {
  const requested = body.limit;
  const raw = Number(requested || DEFAULT_LIMIT);
  if (!Number.isFinite(raw) || raw < 1) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.floor(raw));
}

function requiredCreateSupabaseClient(deps: HandlerDeps): (url: string, key: string) => SupabaseQueryClient {
  if (!deps.createSupabaseClient) throw new Error('createSupabaseClient dependency is required');
  return deps.createSupabaseClient;
}

function requiredEnv(env: WorkerEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function requiredUuid(value: string, name: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`${name} must be a UUID`);
  }
  return value;
}

function normalizePrivateKey(value: string): string {
  return value.replace(/\\n/g, '\n');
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

function sanitizeError(error: unknown): string {
  const message = error instanceof Error
    ? error.message
    : typeof error === 'object' && error !== null
      ? JSON.stringify(error)
      : String(error);
  return message
    .replace(/"private_key"\s*:\s*"[^"]+"/gi, '"private_key":"[redacted]"')
    .replace(/-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----/g, '[redacted-private-key]')
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, 'sb_secret_[redacted]')
    .slice(0, 500);
}

function isQuotaError(error: unknown): boolean {
  return (typeof error === 'object' && error !== null && 'status' in error && Number(error.status) === 429)
    || /Firestore .* failed 429/i.test(error instanceof Error ? error.message : String(error));
}

function quotaBackoffMs(consecutiveFailures: number): number {
  const exponent = Math.max(0, Math.min(10, consecutiveFailures - 1));
  return Math.min(QUOTA_BACKOFF_MAX_MS, QUOTA_BACKOFF_BASE_MS * (2 ** exponent));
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

function json(body: unknown, status: number): Response {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
