import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIVE_TEST_MEMBER_ID,
  buildAutoSyncPayload,
  firebaseProductionTransactionIdForOrder,
  isOrderEligible,
  nextAttemptAt,
  processOneCrmTransactionSync,
  type AutoSyncConfig,
  type ClaimedSyncRow,
  type FirebaseTransactionGateway,
  type SyncRepository,
} from './crm-transaction-auto-sync';
import {
  EXPECTED_TRANSACTION_FIELDS,
  type FirebaseDocument,
  type FirestoreTransactionPayload,
  type OrderBundle,
} from './firebase-transaction-sync-poc';

const tenantId = '00000000-0000-0000-0000-000000000001';
const orderId = '33333333-3333-4333-8333-333333333333';
const receiptNumber = 'NASHTY-CRM-AUTO-TEST-001';
const customerId = 'TESTcustomerDocId001';
const createdById = 'TESTcreatedByUserDocId001';

const asTimestamp = (date: Date) => ({ seconds: Math.floor(date.getTime() / 1000), toDate: () => date });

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
  calls: string[] = [];
  customerLookups: Array<{ name: string; phone: string }> = [];
  async findCustomersByExact(name: string, phone: string): Promise<FirebaseDocument[]> {
    this.calls.push('read:customers');
    this.customerLookups.push({ name, phone });
    return this.customerDocs;
  }
  async getUser(): Promise<FirebaseDocument> { this.calls.push('read:users'); return this.userDoc; }
  async getTransaction(): Promise<FirebaseDocument> { this.calls.push('read:transactions'); return this.transactionDoc; }
  async findTransactionsByReceipt(): Promise<FirebaseDocument[]> { this.calls.push('read:receipt'); return this.receiptDocs; }
  async createTransaction(): Promise<void> { this.calls.push('create:transactions'); }
}

class FakeRepository implements SyncRepository {
  claimed: ClaimedSyncRow | null = { tenant_id: tenantId, order_id: orderId, attempts: 1, sync_status: 'processing', crm_receipt_number: receiptNumber };
  synced: Array<Record<string, unknown>> = [];
  failed: Array<Record<string, unknown>> = [];
  ensureCalls = 0;
  constructor(public currentBundle: OrderBundle | null = bundle()) {}
  async getOrderBundle(): Promise<OrderBundle | null> { return this.currentBundle; }
  async ensurePendingForPaidOrder(): Promise<'pending' | 'skipped'> { this.ensureCalls += 1; return this.currentBundle && isOrderEligible(this.currentBundle) ? 'pending' : 'skipped'; }
  async claimNext(): Promise<ClaimedSyncRow | null> {
    const row = this.claimed;
    this.claimed = null;
    return row;
  }
  async markSynced(input: Record<string, unknown>): Promise<void> { this.synced.push(input); }
  async markFailed(input: Record<string, unknown>): Promise<void> { this.failed.push(input); }
}

test('paid order with valid member creates a sync record and Firebase transaction', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository();
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'synced');
  assert.equal(result.firebaseTransactionId, firebaseProductionTransactionIdForOrder(orderId));
  assert.equal(repo.ensureCalls, 1);
  assert.equal(repo.synced.length, 1);
  assert.equal(firebase.calls.filter((call) => call === 'create:transactions').length, 1);
});

test('paid order without member is skipped before Firebase write', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository(bundle({ member_id: null }));
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'skipped');
  assert.equal(firebase.calls.includes('create:transactions'), false);
});

test('unpaid order is skipped before Firebase write', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository(bundle({ payment_status: 'pending' }));
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'skipped');
  assert.equal(firebase.calls.includes('create:transactions'), false);
});

test('void order is skipped before Firebase write', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository(bundle({ order_status: 'voided' }));
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'skipped');
  assert.equal(firebase.calls.includes('create:transactions'), false);
});

test('cancelled order is skipped before Firebase write', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository(bundle({ order_status: 'cancelled' }));
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'skipped');
  assert.equal(firebase.calls.includes('create:transactions'), false);
});

test('deleted order is skipped before Firebase write', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository(bundle({ deleted_at: '2026-07-11T10:00:00Z' }));
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'skipped');
  assert.equal(firebase.calls.includes('create:transactions'), false);
});

test('same order is not sent twice when sync row is already synced', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository();
  repo.claimed = null;
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'none');
  assert.equal(firebase.calls.length, 0);
});

test('existing identical Firebase document is not overwritten', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository();
  const { payload } = await buildAutoSyncPayload({ bundle: bundle(), firebase, config: config(), toFirestoreTimestamp: asTimestamp, now: new Date('2026-07-11T10:02:00Z') });
  firebase.transactionDoc = new FakeDoc(firebaseProductionTransactionIdForOrder(orderId), true, payload);
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp, now: new Date('2026-07-11T10:02:00Z') });
  assert.equal(result.status, 'already_synced');
  assert.equal(firebase.calls.includes('create:transactions'), false);
  assert.equal(repo.synced.length, 1);
});

test('different existing Firebase document fails without overwrite', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository();
  firebase.transactionDoc = new FakeDoc(firebaseProductionTransactionIdForOrder(orderId), true, { different: true });
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'failed');
  assert.equal(firebase.calls.includes('create:transactions'), false);
  assert.match(String(repo.failed.at(-1)?.error), /payload differs/);
});

test('duplicate receipt is detected before Firebase create', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository();
  firebase.receiptDocs = [new FakeDoc('other-doc', true, { receipt_number: receiptNumber })];
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'failed');
  assert.equal(firebase.calls.includes('create:transactions'), false);
  assert.match(String(repo.failed.at(-1)?.error), /duplicate receipt_number/);
});

test('customer mapping not found marks failed', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository();
  firebase.customerDocs = [];
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'failed');
  assert.match(String(repo.failed.at(-1)?.error), /mapping count is 0/);
});

test('customer mapping ambiguous marks failed', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository();
  firebase.customerDocs = [
    new FakeDoc(customerId, true, { full_name: 'TES', whatsapp_number: '123456' }),
    new FakeDoc('TESTcustomerDocId002', true, { full_name: 'TES', whatsapp_number: '123456' }),
  ];
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'failed');
  assert.match(String(repo.failed.at(-1)?.error), /mapping count is 2/);
});

test('missing created_by user marks failed', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository();
  firebase.userDoc = new FakeDoc(createdById, false);
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'failed');
  assert.match(String(repo.failed.at(-1)?.error), /created_by user/);
});

test('Firebase write failure is sanitized and scheduled for retry', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository();
  firebase.createTransaction = async () => { firebase.calls.push('create:transactions'); throw new Error('firebase unavailable private_key should not leak'); };
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp, now: new Date('2026-07-11T10:00:00Z') });
  assert.equal(result.status, 'failed');
  assert.equal(repo.failed.length, 1);
  assert.ok(repo.failed.at(-1)?.nextAttemptAt);
  assert.doesNotMatch(String(repo.failed.at(-1)?.error), /BEGIN PRIVATE KEY/);
});

test('retry after failed row creates one document only', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository();
  repo.claimed = { tenant_id: tenantId, order_id: orderId, attempts: 2, sync_status: 'processing', crm_receipt_number: receiptNumber };
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'synced');
  assert.equal(firebase.calls.filter((call) => call === 'create:transactions').length, 1);
});

test('payload has exactly 9 fields, notes null, number total, and timestamp-like dates', async () => {
  const firebase = new FakeFirebase();
  const { payload } = await buildAutoSyncPayload({ bundle: bundle(), firebase, config: config(), toFirestoreTimestamp: asTimestamp });
  assert.deepEqual(Object.keys(payload).sort(), [...EXPECTED_TRANSACTION_FIELDS].sort());
  assert.equal(payload.notes, null);
  assert.equal(typeof payload.total_bill, 'number');
  assert.equal(typeof (payload.transaction_date as { toDate?: unknown }).toDate, 'function');
  assert.equal(typeof (payload.created_at as { toDate?: unknown }).toDate, 'function');
});

test('customer mapping uses member phone before Firebase document legacy id', async () => {
  const firebase = new FakeFirebase();
  await buildAutoSyncPayload({
    bundle: bundle(
      { customer_name: 'TESTING', customer_phone: '654321' },
      { legacy_id: 'ieyVsM9duJ4wEPWKJ6V4', name: 'TESTING', phone: '654321' },
    ),
    firebase,
    config: config({ mode: 'enabled' }),
    toFirestoreTimestamp: asTimestamp,
  });
  assert.deepEqual(firebase.customerLookups.at(-1), { name: 'TESTING', phone: '654321' });
});

test('error sanitizer redacts private_key JSON values', async () => {
  const firebase = new FakeFirebase();
  const repo = new FakeRepository();
  firebase.createTransaction = async () => { throw new Error('{"private_key":"abc123"}'); };
  const result = await processOneCrmTransactionSync({ repository: repo, firebase, config: config(), orderId, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'failed');
  assert.doesNotMatch(String(repo.failed.at(-1)?.error), /abc123/);
});

test('live test mode rejects customer other than TES / 123456', async () => {
  const firebase = new FakeFirebase();
  await assert.rejects(
    () => buildAutoSyncPayload({ bundle: bundle({}, { name: 'OTHER' }), firebase, config: config(), toFirestoreTimestamp: asTimestamp }),
    /live test customer name/,
  );
});

test('live test mode rejects member id other than the approved TES member', async () => {
  const firebase = new FakeFirebase();
  await assert.rejects(
    () => buildAutoSyncPayload({ bundle: bundle({ member_id: '99999999-9999-4999-8999-999999999999' }, { id: '99999999-9999-4999-8999-999999999999' }), firebase, config: config(), toFirestoreTimestamp: asTimestamp }),
    /live test member id/,
  );
});

test('backoff is finite', () => {
  assert.equal(nextAttemptAt(99, new Date('2026-07-11T10:00:00Z')).toISOString(), '2026-07-11T11:00:00.000Z');
});

test('production document id uses pos prefix and does not touch existing POC prefix', () => {
  assert.equal(firebaseProductionTransactionIdForOrder(orderId), `pos_${orderId}`);
  assert.notEqual(firebaseProductionTransactionIdForOrder(orderId), `pos_test_${orderId}`);
});
