import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authorizeWorkerRequest,
  createWorkerHandler,
  runWorkerBatch,
} from '../supabase/functions/crm-transaction-sync-worker/handler';
import {
  LIVE_TEST_MEMBER_ID,
  firebaseProductionTransactionIdForOrder,
  isOrderEligible,
  type AutoSyncConfig,
  type ClaimedSyncRow,
  type FirebaseDocument,
  type FirebaseTransactionGateway,
  type OrderBundle,
  type SyncRepository,
} from '../supabase/functions/_shared/crm-transaction-sync-core';

const tenantId = '00000000-0000-0000-0000-000000000001';
const orderId = '44444444-4444-4444-8444-444444444444';
const receiptNumber = 'NASHTY-CRM-WORKER-TEST-001';
const customerId = 'TESTcustomerDocId001';
const createdById = 'TESTcreatedByUserDocId001';
const secret = 'test-worker-secret';

function env(overrides: Record<string, string | undefined> = {}) {
  return {
    CRM_TRANSACTION_SYNC_WORKER_SECRET: secret,
    CRM_FIREBASE_SYNC_MODE: 'test-only',
    CRM_FIREBASE_SYNC_MAX_ATTEMPTS: '3',
    CRM_FIREBASE_SYNC_TEST_MEMBER_ID: LIVE_TEST_MEMBER_ID,
    CRM_FIREBASE_SYNC_TEST_CUSTOMER_NAME: 'TES',
    CRM_FIREBASE_SYNC_TEST_LEGACY_ID: '123456',
    FIREBASE_TRANSACTION_CREATED_BY_ID: createdById,
    ...overrides,
  };
}

function config(overrides: Partial<AutoSyncConfig> = {}): AutoSyncConfig {
  return {
    mode: 'test-only',
    createdById,
    maxAttempts: 3,
    testMemberId: LIVE_TEST_MEMBER_ID,
    testCustomerName: 'TES',
    testLegacyId: '123456',
    ...overrides,
  };
}

function bundle(orderOverrides: Partial<OrderBundle['order']> = {}, memberOverrides: Partial<NonNullable<OrderBundle['member']>> = {}): OrderBundle {
  return {
    order: {
      id: orderId,
      tenant_id: tenantId,
      outlet_id: '00000000-0000-0000-0000-000000000002',
      member_id: LIVE_TEST_MEMBER_ID,
      order_number: receiptNumber,
      customer_name: 'TES',
      customer_phone: '123456',
      total: 1000,
      payment_status: 'paid',
      order_status: 'completed',
      notes: null,
      voided_at: null,
      completed_at: '2026-07-11T10:00:00.000Z',
      created_at: '2026-07-11T09:58:00.000Z',
      deleted_at: null,
      ...orderOverrides,
    },
    member: {
      id: LIVE_TEST_MEMBER_ID,
      tenant_id: tenantId,
      legacy_id: '123456',
      name: 'TES',
      phone: '123456',
      deleted_at: null,
      ...memberOverrides,
    },
    outlet: {
      id: '00000000-0000-0000-0000-000000000002',
      tenant_id: tenantId,
      name: 'Demo Outlet',
    },
    payments: [{ id: 'pay-1', order_id: orderId, created_at: '2026-07-11T10:01:00.000Z' }],
  };
}

class FakeDoc implements FirebaseDocument {
  constructor(readonly id: string, readonly exists: boolean, private readonly value?: Record<string, unknown>) {}
  data(): Record<string, unknown> | undefined { return this.value; }
}

class FakeFirebase implements FirebaseTransactionGateway {
  customerDocs: FirebaseDocument[] = [new FakeDoc(customerId, true, { full_name: 'TES', whatsapp_number: '123456' })];
  userDoc: FirebaseDocument = new FakeDoc(createdById, true, { name: 'Verified User' });
  transactionDoc: FirebaseDocument = new FakeDoc(firebaseProductionTransactionIdForOrder(orderId), false);
  receiptDocs: FirebaseDocument[] = [];
  writes = 0;
  customerLookups: Array<{ name: string; phone: string }> = [];
  async findCustomersByExact(name: string, phone: string): Promise<FirebaseDocument[]> {
    this.customerLookups.push({ name, phone });
    return this.customerDocs;
  }
  async getUser(): Promise<FirebaseDocument> { return this.userDoc; }
  async getTransaction(): Promise<FirebaseDocument> { return this.transactionDoc; }
  async findTransactionsByReceipt(): Promise<FirebaseDocument[]> { return this.receiptDocs; }
  async createTransaction(): Promise<void> { this.writes += 1; }
}

class FakeRepository implements SyncRepository {
  claimed: ClaimedSyncRow | null = { tenant_id: tenantId, order_id: orderId, attempts: 1, sync_status: 'processing', crm_receipt_number: receiptNumber };
  synced: Array<Record<string, unknown>> = [];
  failed: Array<Record<string, unknown>> = [];
  constructor(public currentBundle: OrderBundle | null = bundle()) {}
  async getOrderBundle(): Promise<OrderBundle | null> { return this.currentBundle; }
  async ensurePendingForPaidOrder(): Promise<'pending' | 'skipped'> { return this.currentBundle && isOrderEligible(this.currentBundle) ? 'pending' : 'skipped'; }
  async claimNext(): Promise<ClaimedSyncRow | null> {
    const row = this.claimed;
    this.claimed = null;
    return row;
  }
  async markSynced(input: Record<string, unknown>): Promise<void> { this.synced.push(input); }
  async markFailed(input: Record<string, unknown>): Promise<void> { this.failed.push(input); }
}

function workerRequest(headers: Record<string, string> = {}, body: Record<string, unknown> = {}) {
  return new Request('https://example.test/functions/v1/crm-transaction-sync-worker', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

test('worker rejects request without authorization', () => {
  const result = authorizeWorkerRequest(new Headers(), env());
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
});

test('worker rejects wrong internal secret', () => {
  const result = authorizeWorkerRequest(new Headers({ 'x-crm-worker-secret': 'wrong' }), env());
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
});

test('worker rejects authenticated non-internal caller without the worker secret', async () => {
  const handler = createWorkerHandler({ env: env(), repository: new FakeRepository(), firebase: new FakeFirebase() });
  const response = await handler(workerRequest({ authorization: 'Bearer user.jwt' }));
  assert.equal(response.status, 401);
});

test('authorized worker invocation no-ops safely when no pending row exists', async () => {
  const repo = new FakeRepository();
  repo.claimed = null;
  const handler = createWorkerHandler({ env: env(), repository: repo, firebase: new FakeFirebase() });
  const response = await handler(workerRequest({ 'x-crm-worker-secret': secret }));
  assert.equal(response.status, 200);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.ok, true);
  assert.equal(body.none, 1);
  assert.equal(body.synced, 0);
});

test('authorized worker invocation processes one pending row and returns safe summary', async () => {
  const repo = new FakeRepository();
  const firebase = new FakeFirebase();
  const handler = createWorkerHandler({ env: env(), repository: repo, firebase });
  const response = await handler(workerRequest({ 'x-crm-worker-secret': secret }, { limit: 1 }));
  assert.equal(response.status, 200);
  const text = await response.text();
  const body = JSON.parse(text);
  assert.equal(body.synced, 1);
  assert.equal(body.claimed, 1);
  assert.equal(firebase.writes, 1);
  assert.equal(repo.synced.length, 1);
  assert.doesNotMatch(text, /customer_id|created_by|private_key|service_role|payload/i);
});

test('worker maps customers with member phone when legacy id is a Firebase document id', async () => {
  const repo = new FakeRepository(bundle(
    { customer_name: 'TESTING', customer_phone: '654321' },
    { legacy_id: 'ieyVsM9duJ4wEPWKJ6V4', name: 'TESTING', phone: '654321' },
  ));
  const firebase = new FakeFirebase();
  const handler = createWorkerHandler({
    env: env({ CRM_FIREBASE_SYNC_MODE: 'enabled' }),
    repository: repo,
    firebase,
  });
  const response = await handler(workerRequest({ 'x-crm-worker-secret': secret }, { limit: 1 }));
  assert.equal(response.status, 200);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.synced, 1);
  assert.deepEqual(firebase.customerLookups.at(-1), { name: 'TESTING', phone: '654321' });
});

test('failed eligible row is marked failed with sanitized retry state', async () => {
  const repo = new FakeRepository();
  const firebase = new FakeFirebase();
  firebase.userDoc = new FakeDoc(createdById, false);
  const summary = await runWorkerBatch({
    limit: 1,
    repository: repo,
    firebase,
    config: config(),
    now: new Date('2026-07-11T10:02:00.000Z'),
    toFirestoreTimestamp: (date) => date.toISOString(),
  });
  assert.equal(summary.failed, 1);
  assert.equal(repo.failed.length, 1);
  assert.ok(repo.failed.at(-1)?.nextAttemptAt);
  assert.doesNotMatch(String(repo.failed.at(-1)?.error), /private_key|BEGIN PRIVATE KEY/);
});

test('row past max attempts is not processed when claim returns none', async () => {
  const repo = new FakeRepository();
  repo.claimed = null;
  const firebase = new FakeFirebase();
  const summary = await runWorkerBatch({
    limit: 1,
    repository: repo,
    firebase,
    config: config({ maxAttempts: 3 }),
    toFirestoreTimestamp: (date) => date.toISOString(),
  });
  assert.equal(summary.none, 1);
  assert.equal(firebase.writes, 0);
});

test('identical existing Firebase doc is idempotent', async () => {
  const repo = new FakeRepository();
  const firebase = new FakeFirebase();
  const payload = {
    customer_id: customerId,
    customer_name: 'TES',
    receipt_number: receiptNumber,
    transaction_date: '2026-07-11T10:01:00.000Z',
    total_bill: 1000,
    outlet: 'Demo Outlet',
    notes: null,
    created_by: createdById,
    created_at: '2026-07-11T10:02:00.000Z',
  };
  firebase.transactionDoc = new FakeDoc(firebaseProductionTransactionIdForOrder(orderId), true, payload);
  const summary = await runWorkerBatch({
    limit: 1,
    repository: repo,
    firebase,
    config: config(),
    now: new Date('2026-07-11T10:02:00.000Z'),
    toFirestoreTimestamp: (date) => date.toISOString(),
  });
  assert.equal(summary.alreadySynced, 1);
  assert.equal(firebase.writes, 0);
});

test('live test guard rejects non TES customer', async () => {
  const repo = new FakeRepository(bundle({}, { name: 'OTHER' }));
  const summary = await runWorkerBatch({
    limit: 1,
    repository: repo,
    firebase: new FakeFirebase(),
    config: config(),
    toFirestoreTimestamp: (date) => date.toISOString(),
  });
  assert.equal(summary.failed, 1);
  assert.match(String(repo.failed.at(-1)?.error), /live test customer name/);
});
