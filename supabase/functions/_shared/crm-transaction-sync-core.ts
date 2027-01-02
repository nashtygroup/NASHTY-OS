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

export const PRODUCTION_TRANSACTION_PREFIX = 'pos_';
export const LIVE_TEST_MEMBER_ID = '11019965-b962-4cd2-bb6a-4e3eba85e81d';
export const LIVE_TEST_CUSTOMER_NAME = 'TES';
export const LIVE_TEST_LEGACY_ID = '123456';

type TransactionField = typeof EXPECTED_TRANSACTION_FIELDS[number];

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

export type FirebaseDocument = {
  id: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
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

export type AutoSyncConfig = {
  mode: 'disabled' | 'test-only' | 'enabled';
  createdById: string;
  maxAttempts: number;
  testMemberId: string;
  testCustomerName: string;
  testLegacyId: string;
};

export type ClaimedSyncRow = {
  tenant_id: string;
  order_id: string;
  attempts: number;
  sync_status: string;
  firebase_transaction_id?: string | null;
  crm_receipt_number?: string | null;
};

export type FirebaseTransactionGateway = {
  findCustomersByExact(name: string, phone: string): Promise<FirebaseDocument[]>;
  getUser(id: string): Promise<FirebaseDocument>;
  getTransaction(id: string): Promise<FirebaseDocument>;
  findTransactionsByReceipt(receiptNumber: string): Promise<FirebaseDocument[]>;
  createTransaction(id: string, payload: FirestoreTransactionPayload): Promise<void>;
};

export type SyncRepository = {
  getOrderBundle(orderId: string): Promise<OrderBundle | null>;
  ensurePendingForPaidOrder(orderId: string): Promise<'pending' | 'skipped'>;
  claimNext(orderId: string | null, maxAttempts: number): Promise<ClaimedSyncRow | null>;
  markSynced(input: SyncUpdateInput): Promise<void>;
  markFailed(input: SyncUpdateInput & { error: string; nextAttemptAt: string | null }): Promise<void>;
};

export type SyncUpdateInput = {
  tenantId: string;
  orderId: string;
  firebaseCustomerId: string;
  firebaseTransactionId: string;
  receiptNumber: string;
};

export type ProcessResult = {
  status: 'disabled' | 'none' | 'skipped' | 'synced' | 'already_synced' | 'failed';
  firebaseTransactionId?: string;
  sanitizedPayload?: Record<string, unknown>;
  error?: string;
};

export class AutoSyncGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AutoSyncGuardError';
  }
}

export function loadAutoSyncConfig(env: Record<string, string | undefined>): AutoSyncConfig {
  const mode = (env.CRM_FIREBASE_SYNC_MODE || 'disabled').trim();
  if (!['disabled', 'test-only', 'enabled'].includes(mode)) {
    throw new AutoSyncGuardError('CRM_FIREBASE_SYNC_MODE must be disabled, test-only, or enabled');
  }
  return {
    mode: mode as AutoSyncConfig['mode'],
    createdById: requiredEnv(env, 'FIREBASE_TRANSACTION_CREATED_BY_ID', env.FIREBASE_TEST_CREATED_BY_ID),
    maxAttempts: Number(env.CRM_FIREBASE_SYNC_MAX_ATTEMPTS || env.FIREBASE_SYNC_MAX_ATTEMPTS || 3),
    testMemberId: env.CRM_FIREBASE_SYNC_TEST_MEMBER_ID?.trim() || LIVE_TEST_MEMBER_ID,
    testCustomerName: env.CRM_FIREBASE_SYNC_TEST_CUSTOMER_NAME?.trim() || LIVE_TEST_CUSTOMER_NAME,
    testLegacyId: env.CRM_FIREBASE_SYNC_TEST_LEGACY_ID?.trim() || LIVE_TEST_LEGACY_ID,
  };
}

export function requiredEnv(env: Record<string, string | undefined>, name: string, fallback?: string): string {
  const value = (env[name] || fallback || '').trim();
  if (!value) throw new AutoSyncGuardError(`${name} is required`);
  return value;
}

export function firebaseProductionTransactionIdForOrder(orderId: string): string {
  return `${PRODUCTION_TRANSACTION_PREFIX}${orderId}`;
}

export function isOrderEligible(bundle: OrderBundle): boolean {
  const { order, member } = bundle;
  if (order.payment_status !== 'paid') return false;
  if (!['completed', 'confirmed'].includes(order.order_status)) return false;
  if (order.deleted_at || order.voided_at) return false;
  if (!order.member_id || !member) return false;
  return member.tenant_id === order.tenant_id && member.id === order.member_id && Boolean(member.legacy_id || member.phone);
}

export function assertLiveTestAllowed(bundle: OrderBundle, config: AutoSyncConfig): void {
  if (config.mode !== 'test-only') return;
  const { order, member } = bundle;
  if (!member) throw new AutoSyncGuardError('live test member is missing');
  if (member.id !== config.testMemberId) throw new AutoSyncGuardError('live test member id mismatch');
  if (member.name !== config.testCustomerName) throw new AutoSyncGuardError('live test customer name mismatch');
  if (member.legacy_id !== config.testLegacyId) throw new AutoSyncGuardError('live test legacy id mismatch');
  if (order.customer_name !== config.testCustomerName) throw new AutoSyncGuardError('live test order customer name mismatch');
  if (normalizeDigits(order.customer_phone) !== config.testLegacyId) throw new AutoSyncGuardError('live test order customer phone mismatch');
}

function normalizeDigits(value: unknown): string {
  return String(value || '').replace(/\D/g, '');
}

export async function buildAutoSyncPayload(input: {
  bundle: OrderBundle;
  firebase: Pick<FirebaseTransactionGateway, 'findCustomersByExact' | 'getUser'>;
  config: AutoSyncConfig;
  now?: Date;
  toFirestoreTimestamp?: (date: Date) => unknown;
}): Promise<{ payload: FirestoreTransactionPayload; firebaseCustomerId: string; timestampSource: string }> {
  if (!isOrderEligible(input.bundle)) throw new AutoSyncGuardError('order is not eligible for Firebase CRM transaction sync');
  assertLiveTestAllowed(input.bundle, input.config);
  const member = input.bundle.member;
  if (!member) throw new AutoSyncGuardError('member could not be resolved');
  const customerPhone = normalizeDigits(member.phone) || normalizeDigits(member.legacy_id);
  if (!customerPhone) throw new AutoSyncGuardError('member phone could not be resolved');
  const customerMatches = await input.firebase.findCustomersByExact(member.name, customerPhone);
  if (customerMatches.length !== 1) throw new AutoSyncGuardError(`customer mapping count is ${customerMatches.length}`);
  const user = await input.firebase.getUser(input.config.createdById);
  if (!user.exists) throw new AutoSyncGuardError('created_by user document was not verified');

  const timestamp = resolveTransactionTimestamp(input.bundle);
  const toTimestamp = input.toFirestoreTimestamp || ((date: Date) => date.toISOString());
  const payload = exactTransactionPayload({
    customer_id: customerMatches[0].id,
    customer_name: member.name,
    receipt_number: input.bundle.order.order_number,
    transaction_date: toTimestamp(timestamp.date),
    total_bill: Number(input.bundle.order.total),
    outlet: input.bundle.outlet?.name || '',
    notes: null,
    created_by: input.config.createdById,
    created_at: toTimestamp(input.now || new Date()),
  });
  validateAutoSyncPayload(payload);
  return { payload, firebaseCustomerId: customerMatches[0].id, timestampSource: timestamp.source };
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

export function validateAutoSyncPayload(payload: FirestoreTransactionPayload): void {
  const keys = Object.keys(payload).sort();
  const expected = [...EXPECTED_TRANSACTION_FIELDS].sort();
  if (JSON.stringify(keys) !== JSON.stringify(expected)) throw new AutoSyncGuardError('payload must contain exactly the 9 expected fields');
  if (!payload.customer_id) throw new AutoSyncGuardError('payload customer_id is missing');
  if (!payload.customer_name) throw new AutoSyncGuardError('payload customer_name is missing');
  if (!payload.receipt_number) throw new AutoSyncGuardError('payload receipt_number is missing');
  if (payload.notes !== null) throw new AutoSyncGuardError('payload notes must be null');
  if (typeof payload.total_bill !== 'number' || Number.isNaN(payload.total_bill)) throw new AutoSyncGuardError('payload total_bill must be a number');
  if (!payload.created_by) throw new AutoSyncGuardError('payload created_by is missing');
}

function resolveTransactionTimestamp(bundle: OrderBundle): { date: Date; source: string } {
  const paymentTime = bundle.payments
    .map((payment) => parseDate(payment.created_at))
    .filter((date): date is Date => Boolean(date))
    .sort((a, b) => b.getTime() - a.getTime())[0];
  if (paymentTime) return { date: paymentTime, source: 'payment.created_at' };
  const completedAt = parseDate(bundle.order.completed_at || null);
  if (completedAt) return { date: completedAt, source: 'orders.completed_at' };
  const createdAt = parseDate(bundle.order.created_at);
  if (!createdAt) throw new AutoSyncGuardError('order created_at is invalid');
  return { date: createdAt, source: 'orders.created_at' };
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function processOneCrmTransactionSync(input: {
  repository: SyncRepository;
  firebase: FirebaseTransactionGateway;
  config: AutoSyncConfig;
  orderId?: string | null;
  now?: Date;
  toFirestoreTimestamp?: (date: Date) => unknown;
}): Promise<ProcessResult> {
  if (input.config.mode === 'disabled') return { status: 'disabled' };
  if (input.orderId) await input.repository.ensurePendingForPaidOrder(input.orderId);
  const claimed = await input.repository.claimNext(input.orderId || null, input.config.maxAttempts);
  if (!claimed) return { status: 'none' };

  const firebaseTransactionId = firebaseProductionTransactionIdForOrder(claimed.order_id);
  try {
    const bundle = await input.repository.getOrderBundle(claimed.order_id);
    if (!bundle || !isOrderEligible(bundle)) return { status: 'skipped', firebaseTransactionId };
    const { payload, firebaseCustomerId } = await buildAutoSyncPayload({
      bundle,
      firebase: input.firebase,
      config: input.config,
      now: input.now,
      toFirestoreTimestamp: input.toFirestoreTimestamp,
    });
    const existingByReceipt = await input.firebase.findTransactionsByReceipt(payload.receipt_number);
    const unsafeReceiptDuplicate = existingByReceipt.some((doc) => doc.id !== firebaseTransactionId);
    if (unsafeReceiptDuplicate) throw new AutoSyncGuardError('duplicate receipt_number exists in Firebase transactions');

    const existingDoc = await input.firebase.getTransaction(firebaseTransactionId);
    if (existingDoc.exists) {
      if (!payloadsEqual(existingDoc.data() || {}, payload)) {
        throw new AutoSyncGuardError('existing Firebase transaction payload differs');
      }
      await input.repository.markSynced({
        tenantId: bundle.order.tenant_id,
        orderId: bundle.order.id,
        firebaseCustomerId,
        firebaseTransactionId,
        receiptNumber: bundle.order.order_number,
      });
      return { status: 'already_synced', firebaseTransactionId, sanitizedPayload: sanitizePayload(payload) };
    }

    await input.firebase.createTransaction(firebaseTransactionId, payload);
    await input.repository.markSynced({
      tenantId: bundle.order.tenant_id,
      orderId: bundle.order.id,
      firebaseCustomerId,
      firebaseTransactionId,
      receiptNumber: bundle.order.order_number,
    });
    return { status: 'synced', firebaseTransactionId, sanitizedPayload: sanitizePayload(payload) };
  } catch (error) {
    await input.repository.markFailed({
      tenantId: claimed.tenant_id,
      orderId: claimed.order_id,
      firebaseCustomerId: '',
      firebaseTransactionId,
      receiptNumber: claimed.crm_receipt_number || '',
      error: sanitizeError(error),
      nextAttemptAt: nextAttemptAt(claimed.attempts, input.now || new Date()).toISOString(),
    });
    return { status: 'failed', firebaseTransactionId, error: sanitizeError(error) };
  }
}

export function nextAttemptAt(attempts: number, now = new Date()): Date {
  const delaySeconds = Math.min(3600, 30 * 2 ** Math.max(0, attempts - 1));
  return new Date(now.getTime() + delaySeconds * 1000);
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

function mask(value: unknown): string {
  const text = String(value || '');
  if (text.length <= 8) return text ? '***' : '';
  return `${text.slice(0, 4)}...${text.slice(-4)}(${text.length})`;
}

export function sanitizeError(error: unknown): string {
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
