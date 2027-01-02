import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const TRANSACTION_COLLECTION = 'transactions';
export const EXPECTED_TRANSACTION_FIELDS = [
  'customer_id',
  'customer_name',
  'receipt_number',
  'transaction_date',
  'total_bill',
  'outlet',
  'notes',
  'created_by',
  'created_at',
] as const;

type TransactionField = typeof EXPECTED_TRANSACTION_FIELDS[number];

export type SyncConfig = {
  tenantId: string;
  writeMode: 'disabled' | 'test-only';
  testOnly: boolean;
  testCustomerName: string;
  testCustomerPhone: string;
  testOrderId: string;
  testCreatedById: string;
  maxAttempts: number;
};

export type OrderRow = {
  id: string;
  tenant_id: string;
  outlet_id: string;
  member_id: string | null;
  order_number: string;
  customer_name: string | null;
  customer_phone: string | null;
  total: number;
  payment_status: string;
  order_status: string;
  notes: string | null;
  voided_at: string | null;
  completed_at?: string | null;
  created_at: string;
  deleted_at: string | null;
};

export type MemberRow = {
  id: string;
  tenant_id: string;
  legacy_id: string | null;
  name: string;
  phone: string;
  deleted_at: string | null;
};

export type OutletRow = {
  id: string;
  tenant_id: string;
  name: string;
};

export type PaymentRow = {
  id: string;
  order_id: string;
  created_at: string;
};

export type OrderBundle = {
  order: OrderRow;
  member: MemberRow | null;
  outlet: OutletRow | null;
  payments: PaymentRow[];
};

export type FirebaseDocument = {
  id: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
};

export type FirebaseGateway = {
  findCustomersByExact(name: string, phone: string): Promise<FirebaseDocument[]>;
  getUser(id: string): Promise<FirebaseDocument>;
  getTransaction(id: string): Promise<FirebaseDocument>;
  createTransaction(id: string, payload: FirestoreTransactionPayload): Promise<void>;
};

export type SupabaseGateway = {
  getOrderBundle(orderId: string): Promise<OrderBundle | null>;
  getSyncRow(tenantId: string, orderId: string): Promise<{ attempts: number } | null>;
  markProcessing(input: SyncRowInput): Promise<void>;
  markSynced(input: SyncRowInput): Promise<void>;
  markFailed(input: SyncRowInput & { error: string }): Promise<void>;
  markConflict(input: SyncRowInput & { error: string }): Promise<void>;
};

export type SyncRowInput = {
  tenantId: string;
  orderId: string;
  firebaseCustomerId: string;
  firebaseTransactionId: string;
  crmReceiptNumber: string;
  attempts: number;
};

export type FirestoreTimestampLike = { toDate?: () => Date; isEqual?: (other: unknown) => boolean };

export type FirestoreTransactionPayload = Record<TransactionField, unknown> & {
  customer_id: string;
  customer_name: string;
  receipt_number: string;
  transaction_date: unknown;
  total_bill: number;
  outlet: string;
  notes: null;
  created_by: string;
  created_at: unknown;
};

export class SyncGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncGuardError';
  }
}

export function loadSyncConfig(env: NodeJS.ProcessEnv = process.env): SyncConfig {
  const writeMode = (env.FIREBASE_WRITE_MODE || 'disabled').trim();
  if (writeMode !== 'disabled' && writeMode !== 'test-only') {
    throw new SyncGuardError('FIREBASE_WRITE_MODE must be disabled or test-only');
  }
  return {
    tenantId: requiredEnv(env, 'SUPABASE_TENANT_ID'),
    writeMode,
    testOnly: parseStrictBoolean(env.FIREBASE_TEST_ONLY || 'false'),
    testCustomerName: env.FIREBASE_TEST_CUSTOMER_NAME?.trim() || 'TES',
    testCustomerPhone: env.FIREBASE_TEST_CUSTOMER_PHONE?.trim() || '123456',
    testOrderId: requiredEnv(env, 'FIREBASE_TEST_ORDER_ID'),
    testCreatedById: requiredEnv(env, 'FIREBASE_TEST_CREATED_BY_ID'),
    maxAttempts: Number(env.FIREBASE_SYNC_MAX_ATTEMPTS || 3),
  };
}

function requiredEnv(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new SyncGuardError(`${name} is required`);
  return value;
}

function parseStrictBoolean(value: string): boolean {
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new SyncGuardError('FIREBASE_TEST_ONLY must be true or false');
}

export function sanitizeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/[\r\n\t]+/g, ' ').replace(/"private_key"\s*:\s*"[^"]+"/gi, '"private_key":"[redacted]"').slice(0, 500);
}

export function firebaseTransactionIdForOrder(orderId: string): string {
  return `pos_test_${orderId}`;
}

export async function buildTransactionPayload(input: {
  orderId: string;
  config: SyncConfig;
  firebase: FirebaseGateway;
  supabase: Pick<SupabaseGateway, 'getOrderBundle'>;
  now?: Date;
  toFirestoreTimestamp?: (date: Date) => unknown;
}): Promise<{ payload: FirestoreTransactionPayload; context: SyncContext }> {
  const bundle = await input.supabase.getOrderBundle(input.orderId);
  if (!bundle) throw new SyncGuardError('order not found');

  const testCustomer = await resolveTestCustomer(input.firebase, input.config);
  const createdBy = await resolveCreatedBy(input.firebase, input.config);
  validateEligibility(bundle, input.config, testCustomer.id, createdBy);

  const timestamp = resolveTransactionTimestamp(bundle);
  const toTimestamp = input.toFirestoreTimestamp || ((date: Date) => Timestamp.fromDate(date));
  const payload = exactTransactionPayload({
    customer_id: testCustomer.id,
    customer_name: input.config.testCustomerName,
    receipt_number: bundle.order.order_number,
    transaction_date: toTimestamp(timestamp.date),
    total_bill: Number(bundle.order.total),
    outlet: bundle.outlet?.name || '',
    notes: null,
    created_by: createdBy,
    created_at: toTimestamp(input.now || new Date()),
  });

  validatePayload(payload);
  return {
    payload,
    context: {
      order: bundle.order,
      member: bundle.member,
      outlet: bundle.outlet,
      firebaseCustomerId: testCustomer.id,
      firebaseTransactionId: firebaseTransactionIdForOrder(bundle.order.id),
      transactionTimestampSource: timestamp.source,
    },
  };
}

type SyncContext = {
  order: OrderRow;
  member: MemberRow | null;
  outlet: OutletRow | null;
  firebaseCustomerId: string;
  firebaseTransactionId: string;
  transactionTimestampSource: 'payment.created_at' | 'orders.completed_at' | 'orders.created_at';
};

async function resolveTestCustomer(firebase: FirebaseGateway, config: SyncConfig): Promise<FirebaseDocument> {
  const matches = await firebase.findCustomersByExact(config.testCustomerName, config.testCustomerPhone);
  if (matches.length !== 1) throw new SyncGuardError(`test customer match count is ${matches.length}`);
  const data = matches[0].data() || {};
  if (data.full_name !== config.testCustomerName) throw new SyncGuardError('test customer name mismatch');
  if (data.whatsapp_number !== config.testCustomerPhone) throw new SyncGuardError('test customer phone mismatch');
  return matches[0];
}

async function resolveCreatedBy(firebase: FirebaseGateway, config: SyncConfig): Promise<string> {
  const user = await firebase.getUser(config.testCreatedById);
  if (!user.exists) throw new SyncGuardError('created_by user document was not verified');
  return config.testCreatedById;
}

export function validateEligibility(bundle: OrderBundle, config: SyncConfig, firebaseCustomerId: string, createdBy: string): void {
  const { order, member, outlet } = bundle;
  if (order.tenant_id !== config.tenantId) throw new SyncGuardError('invalid tenant');
  if (order.id !== config.testOrderId) throw new SyncGuardError('order is not explicitly marked as the configured test order');
  if (!config.testOnly) throw new SyncGuardError('FIREBASE_TEST_ONLY must be true');
  if (order.customer_name !== config.testCustomerName) throw new SyncGuardError('order customer_name does not match test customer');
  if (normalizeDigits(order.customer_phone) !== config.testCustomerPhone) throw new SyncGuardError('order customer_phone does not match test customer');
  if (order.payment_status !== 'paid') throw new SyncGuardError('order is not paid');
  if (!order.member_id) throw new SyncGuardError('order has no member');
  if (order.voided_at) throw new SyncGuardError('order is voided');
  if (order.deleted_at) throw new SyncGuardError('order is deleted');
  if (['cancelled', 'voided'].includes(order.order_status)) throw new SyncGuardError('order is cancelled or voided');
  if (!member) throw new SyncGuardError('member could not be resolved');
  if (member.tenant_id !== order.tenant_id || member.id !== order.member_id) throw new SyncGuardError('member does not match order');
  if (!member.legacy_id) throw new SyncGuardError('member legacy_id is missing');
  if (member.name !== config.testCustomerName) throw new SyncGuardError('member name does not match test customer');
  if (normalizeDigits(member.phone) !== config.testCustomerPhone) throw new SyncGuardError('member phone does not match test customer');
  if (member.legacy_id !== config.testCustomerPhone) throw new SyncGuardError('member legacy_id does not match test customer');
  if (!outlet || outlet.tenant_id !== order.tenant_id) throw new SyncGuardError('outlet could not be resolved');
  if (!firebaseCustomerId) throw new SyncGuardError('Firebase customer document was not verified');
  if (!createdBy) throw new SyncGuardError('created_by is not verified');
}

function normalizeDigits(value: unknown): string {
  return String(value || '').replace(/\D/g, '');
}

export function resolveTransactionTimestamp(bundle: OrderBundle): { date: Date; source: SyncContext['transactionTimestampSource'] } {
  const paymentTime = bundle.payments
    .map((payment) => parseDate(payment.created_at))
    .filter((date): date is Date => Boolean(date))
    .sort((a, b) => b.getTime() - a.getTime())[0];
  if (paymentTime) return { date: paymentTime, source: 'payment.created_at' };

  const completedAt = parseDate(bundle.order.completed_at || null);
  if (completedAt) return { date: completedAt, source: 'orders.completed_at' };

  const createdAt = parseDate(bundle.order.created_at);
  if (!createdAt) throw new SyncGuardError('order created_at is invalid');
  return { date: createdAt, source: 'orders.created_at' };
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function exactTransactionPayload(payload: FirestoreTransactionPayload): FirestoreTransactionPayload {
  return {
    customer_id: payload.customer_id,
    customer_name: payload.customer_name,
    receipt_number: payload.receipt_number,
    transaction_date: payload.transaction_date,
    total_bill: payload.total_bill,
    outlet: payload.outlet,
    notes: null,
    created_by: payload.created_by,
    created_at: payload.created_at,
  };
}

export function validatePayload(payload: FirestoreTransactionPayload): void {
  const keys = Object.keys(payload).sort();
  const expected = [...EXPECTED_TRANSACTION_FIELDS].sort();
  if (JSON.stringify(keys) !== JSON.stringify(expected)) throw new SyncGuardError('payload must contain exactly the 9 expected fields');
  if (payload.customer_name !== 'TES') throw new SyncGuardError('payload customer_name must be TES');
  if (payload.notes !== null) throw new SyncGuardError('payload notes must be null');
  if (payload.customer_id.length !== 20) throw new SyncGuardError('payload customer_id is not a Firestore customer ID');
  if (!payload.created_by) throw new SyncGuardError('payload created_by is missing');
}

export function assertWriteAllowed(config: SyncConfig, collectionName = TRANSACTION_COLLECTION): void {
  if (collectionName !== TRANSACTION_COLLECTION) throw new SyncGuardError('target collection must be transactions');
  if (config.writeMode !== 'test-only') throw new SyncGuardError('FIREBASE_WRITE_MODE must be test-only for writes');
  if (!config.testOnly) throw new SyncGuardError('FIREBASE_TEST_ONLY must be true for writes');
}

export async function syncSingleOrder(input: {
  orderId: string;
  config: SyncConfig;
  firebase: FirebaseGateway;
  supabase: SupabaseGateway;
  now?: Date;
  toFirestoreTimestamp?: (date: Date) => unknown;
}): Promise<{ status: 'created' | 'already_synced' | 'conflict'; sanitizedPayload: Record<string, unknown>; timestampSource: string }> {
  assertWriteAllowed(input.config);
  const { payload, context } = await buildTransactionPayload(input);
  const existing = await input.supabase.getSyncRow(context.order.tenant_id, context.order.id);
  const attempts = (existing?.attempts || 0) + 1;
  if (attempts > input.config.maxAttempts) throw new SyncGuardError('max sync attempts exceeded');

  const syncInput = {
    tenantId: context.order.tenant_id,
    orderId: context.order.id,
    firebaseCustomerId: context.firebaseCustomerId,
    firebaseTransactionId: context.firebaseTransactionId,
    crmReceiptNumber: context.order.order_number,
    attempts,
  };

  await input.supabase.markProcessing(syncInput);

  try {
    const existingDoc = await input.firebase.getTransaction(context.firebaseTransactionId);
    if (existingDoc.exists) {
      if (payloadsEqual(existingDoc.data() || {}, payload)) {
        await input.supabase.markSynced(syncInput);
        return {
          status: 'already_synced',
          sanitizedPayload: sanitizePayload(payload),
          timestampSource: context.transactionTimestampSource,
        };
      }
      await input.supabase.markConflict({ ...syncInput, error: 'existing Firebase transaction payload differs' });
      return {
        status: 'conflict',
        sanitizedPayload: sanitizePayload(payload),
        timestampSource: context.transactionTimestampSource,
      };
    }

    await input.firebase.createTransaction(context.firebaseTransactionId, payload);
    await input.supabase.markSynced(syncInput);
    return {
      status: 'created',
      sanitizedPayload: sanitizePayload(payload),
      timestampSource: context.transactionTimestampSource,
    };
  } catch (error) {
    await input.supabase.markFailed({ ...syncInput, error: sanitizeError(error) });
    throw error;
  }
}

export function payloadsEqual(left: Record<string, unknown>, right: FirestoreTransactionPayload): boolean {
  const leftKeys = Object.keys(left).sort();
  const rightKeys = [...EXPECTED_TRANSACTION_FIELDS].sort();
  if (JSON.stringify(leftKeys) !== JSON.stringify(rightKeys)) return false;
  return EXPECTED_TRANSACTION_FIELDS.every((key) => comparableValue(left[key]) === comparableValue(right[key]));
}

function comparableValue(value: unknown): string {
  if (value && typeof value === 'object') {
    const maybeTimestamp = value as FirestoreTimestampLike;
    if (typeof maybeTimestamp.toDate === 'function') return maybeTimestamp.toDate().toISOString();
  }
  return JSON.stringify(value);
}

export function sanitizePayload(payload: FirestoreTransactionPayload): Record<string, unknown> {
  return {
    ...payload,
    customer_id: mask(payload.customer_id),
    created_by: mask(payload.created_by),
    transaction_date: timestampToIso(payload.transaction_date),
    created_at: timestampToIso(payload.created_at),
  };
}

function timestampToIso(value: unknown): string | unknown {
  if (value && typeof value === 'object' && typeof (value as FirestoreTimestampLike).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return value;
}

function mask(value: string): string {
  if (!value) return '';
  if (value.length <= 8) return `${value.slice(0, 1)}***${value.slice(-1)}(${value.length})`;
  return `${value.slice(0, 4)}...${value.slice(-4)}(${value.length})`;
}

class AdminFirebaseGateway implements FirebaseGateway {
  constructor(private readonly db = getFirestore()) {}

  async findCustomersByExact(name: string, phone: string): Promise<FirebaseDocument[]> {
    const snapshot = await this.db.collection('customers')
      .where('full_name', '==', name)
      .where('whatsapp_number', '==', phone)
      .get();
    return snapshot.docs.map((doc) => ({ id: doc.id, exists: doc.exists, data: () => doc.data() }));
  }

  async getUser(id: string): Promise<FirebaseDocument> {
    const doc = await this.db.collection('users').doc(id).get();
    return { id: doc.id, exists: doc.exists, data: () => doc.data() };
  }

  async getTransaction(id: string): Promise<FirebaseDocument> {
    const doc = await this.db.collection(TRANSACTION_COLLECTION).doc(id).get();
    return { id: doc.id, exists: doc.exists, data: () => doc.data() };
  }

  async createTransaction(id: string, payload: FirestoreTransactionPayload): Promise<void> {
    await this.db.collection(TRANSACTION_COLLECTION).doc(id).create(payload);
  }
}

class SupabaseServiceGateway implements SupabaseGateway {
  constructor(private readonly client: SupabaseClient) {}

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

    return { order: order as OrderRow, member: member as MemberRow | null, outlet: outlet as OutletRow | null, payments: (payments || []) as PaymentRow[] };
  }

  async getSyncRow(tenantId: string, orderId: string): Promise<{ attempts: number } | null> {
    const { data, error } = await this.client
      .from('crm_transaction_sync')
      .select('attempts,tenant_id,order_id')
      .eq('tenant_id', tenantId)
      .eq('order_id', orderId)
      .maybeSingle();
    if (error) throw error;
    if (data && (data.tenant_id !== tenantId || data.order_id !== orderId)) throw new SyncGuardError('sync row tenant mismatch');
    return data ? { attempts: Number(data.attempts || 0) } : null;
  }

  async markProcessing(input: SyncRowInput): Promise<void> {
    await this.upsertSync(input, { sync_status: 'processing', last_error: null, synced_at: null });
  }

  async markSynced(input: SyncRowInput): Promise<void> {
    await this.upsertSync(input, { sync_status: 'synced', last_error: null, synced_at: new Date().toISOString() });
  }

  async markFailed(input: SyncRowInput & { error: string }): Promise<void> {
    await this.upsertSync(input, { sync_status: 'failed', last_error: input.error, synced_at: null });
  }

  async markConflict(input: SyncRowInput & { error: string }): Promise<void> {
    await this.upsertSync(input, { sync_status: 'conflict', last_error: input.error, synced_at: null });
  }

  private async single(table: string, match: Record<string, string>): Promise<Record<string, unknown> | null> {
    let query = this.client.from(table).select('*');
    for (const [key, value] of Object.entries(match)) query = query.eq(key, value);
    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    return data;
  }

  private async upsertSync(input: SyncRowInput, values: Record<string, unknown>): Promise<void> {
    const row = {
      tenant_id: input.tenantId,
      order_id: input.orderId,
      firebase_customer_id: input.firebaseCustomerId,
      firebase_transaction_id: input.firebaseTransactionId,
      crm_receipt_number: input.crmReceiptNumber,
      attempts: input.attempts,
      is_test: true,
      updated_at: new Date().toISOString(),
      ...values,
    };
    const { error } = await this.client
      .from('crm_transaction_sync')
      .upsert(row, { onConflict: 'tenant_id,order_id' });
    if (error) throw error;
  }
}

async function main(): Promise<void> {
  const args = new Map<string, string | boolean>();
  for (let index = 2; index < process.argv.length; index += 1) {
    const arg = process.argv[index];
    if (arg.startsWith('--') && process.argv[index + 1] && !process.argv[index + 1].startsWith('--')) {
      args.set(arg, process.argv[index + 1]);
      index += 1;
    } else {
      args.set(arg, true);
    }
  }

  const orderId = String(args.get('--order-id') || '').trim();
  if (!orderId) throw new SyncGuardError('--order-id is required');
  const write = args.has('--write-test');
  if (!write && !args.has('--dry-run')) throw new SyncGuardError('use --dry-run or --write-test');

  const serviceAccountPath = requiredEnv(process.env, 'FIREBASE_SERVICE_ACCOUNT_PATH');
  const serviceAccount = JSON.parse(readFileSync(resolve(serviceAccountPath), 'utf8')) as ServiceAccount;
  if (getApps().length === 0) initializeApp({ credential: cert(serviceAccount) });

  const config = loadSyncConfig();
  const firebase = new AdminFirebaseGateway();
  const supabase = new SupabaseServiceGateway(createClient(
    requiredEnv(process.env, 'SUPABASE_URL'),
    requiredEnv(process.env, 'SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false } },
  ));

  if (write) {
    const result = await syncSingleOrder({ orderId, config, firebase, supabase });
    console.log(JSON.stringify({ write: true, ...result }, null, 2));
    return;
  }

  const result = await buildTransactionPayload({ orderId, config, firebase, supabase });
  console.log(JSON.stringify({
    dryRun: true,
    firebaseTransactionId: result.context.firebaseTransactionId,
    timestampSource: result.context.transactionTimestampSource,
    sanitizedPayload: sanitizePayload(result.payload),
  }, null, 2));
}

if (process.argv[1] && process.argv[1].endsWith('firebase-transaction-sync-poc.ts')) {
  main().catch((error) => {
    console.error('[fatal]', sanitizeError(error));
    process.exitCode = 1;
  });
}
