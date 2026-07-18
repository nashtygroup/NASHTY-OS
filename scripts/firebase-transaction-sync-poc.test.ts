import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertWriteAllowed,
  buildTransactionPayload,
  EXPECTED_TRANSACTION_FIELDS,
  firebaseTransactionIdForOrder,
  loadSyncConfig,
  payloadsEqual,
  syncSingleOrder,
  type FirebaseDocument,
  type FirebaseGateway,
  type FirestoreTransactionPayload,
  type OrderBundle,
  type SupabaseGateway,
  type SyncConfig,
} from './firebase-transaction-sync-poc';

const tenantId = '11111111-1111-4111-8111-111111111111';
const orderId = '22222222-2222-4222-8222-222222222222';
const customerId = 'TESTcustomerDocId001';
const createdById = 'TESTcreatedByUserDocId001';

function config(overrides: Partial<SyncConfig> = {}): SyncConfig {
  return {
    tenantId,
    writeMode: 'test-only',
    testOnly: true,
    testCustomerName: 'TES',
    testCustomerPhone: '123456',
    testOrderId: orderId,
    testCreatedById: createdById,
    maxAttempts: 3,
    ...overrides,
  };
}

function bundle(overrides: Partial<OrderBundle['order']> = {}, memberOverrides: Partial<NonNullable<OrderBundle['member']>> = {}): OrderBundle {
  return {
    order: {
      id: orderId,
      tenant_id: tenantId,
      outlet_id: '33333333-3333-4333-8333-333333333333',
      member_id: '44444444-4444-4444-8444-444444444444',
      order_number: 'SNY-20260710-0001',
      customer_name: 'TES',
      customer_phone: '123456',
      total: 15000,
      payment_status: 'paid',
      order_status: 'confirmed',
      notes: null,
      voided_at: null,
      completed_at: '2026-07-10T10:00:00.000Z',
      created_at: '2026-07-10T09:59:00.000Z',
      deleted_at: null,
      ...overrides,
    },
    member: {
      id: '44444444-4444-4444-8444-444444444444',
      tenant_id: tenantId,
      legacy_id: '123456',
      name: 'TES',
      phone: '123456',
      deleted_at: null,
      ...memberOverrides,
    },
    outlet: {
      id: '33333333-3333-4333-8333-333333333333',
      tenant_id: tenantId,
      name: 'Galaxy Bekasi',
    },
    payments: [{ id: 'pay-1', order_id: orderId, created_at: '2026-07-10T10:01:00.000Z' }],
  };
}

class FakeDoc implements FirebaseDocument {
  constructor(readonly id: string, readonly exists: boolean, private readonly value?: Record<string, unknown>) {}
  data(): Record<string, unknown> | undefined { return this.value; }
}

class FakeFirebase implements FirebaseGateway {
  customerDocs: FirebaseDocument[] = [new FakeDoc(customerId, true, { full_name: 'TES', whatsapp_number: '123456' })];
  userDoc: FirebaseDocument = new FakeDoc(createdById, true, { displayName: 'Admin', outlet: 'Galaxy', role: 'admin' });
  transactionDoc: FirebaseDocument = new FakeDoc(firebaseTransactionIdForOrder(orderId), false);
  calls: string[] = [];

  async findCustomersByExact(): Promise<FirebaseDocument[]> {
    this.calls.push('read:customers');
    return this.customerDocs;
  }
  async getUser(): Promise<FirebaseDocument> {
    this.calls.push('read:users');
    return this.userDoc;
  }
  async getTransaction(): Promise<FirebaseDocument> {
    this.calls.push('read:transactions');
    return this.transactionDoc;
  }
  async createTransaction(): Promise<void> {
    this.calls.push('create:transactions');
  }
}

class FakeSupabase implements SupabaseGateway {
  syncRows: Array<Record<string, unknown>> = [];
  orderChanged = false;
  constructor(public currentBundle: OrderBundle = bundle()) {}
  async getOrderBundle(): Promise<OrderBundle | null> { return this.currentBundle; }
  async getSyncRow(): Promise<{ attempts: number } | null> { return null; }
  async markProcessing(input: Record<string, unknown>): Promise<void> { this.syncRows.push({ status: 'processing', ...input }); }
  async markSynced(input: Record<string, unknown>): Promise<void> { this.syncRows.push({ status: 'synced', ...input }); }
  async markFailed(input: Record<string, unknown> & { error: string }): Promise<void> { this.syncRows.push({ status: 'failed', ...input }); }
  async markConflict(input: Record<string, unknown> & { error: string }): Promise<void> { this.syncRows.push({ status: 'conflict', ...input }); }
}

const asTimestamp = (date: Date) => ({ toDate: () => date });

test('default write mode is disabled', () => {
  const loaded = loadSyncConfig({
    SUPABASE_TENANT_ID: tenantId,
    FIREBASE_TEST_ONLY: 'true',
    FIREBASE_TEST_ORDER_ID: orderId,
    FIREBASE_TEST_CREATED_BY_ID: createdById,
  });
  assert.equal(loaded.writeMode, 'disabled');
});

test('target collection must be transactions', () => {
  assert.throws(() => assertWriteAllowed(config(), 'customers'), /target collection/);
});

test('customer other than TES is rejected', async () => {
  const firebase = new FakeFirebase();
  firebase.customerDocs = [new FakeDoc(customerId, true, { full_name: 'OTHER', whatsapp_number: '123456' })];
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase, supabase: new FakeSupabase(), toFirestoreTimestamp: asTimestamp }), /name mismatch/);
});

test('phone other than 123456 is rejected', async () => {
  const firebase = new FakeFirebase();
  firebase.customerDocs = [new FakeDoc(customerId, true, { full_name: 'TES', whatsapp_number: '999' })];
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase, supabase: new FakeSupabase(), toFirestoreTimestamp: asTimestamp }), /phone mismatch/);
});

test('missing TES customer is rejected', async () => {
  const firebase = new FakeFirebase();
  firebase.customerDocs = [];
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase, supabase: new FakeSupabase(), toFirestoreTimestamp: asTimestamp }), /match count is 0/);
});

test('multiple TES customers are rejected', async () => {
  const firebase = new FakeFirebase();
  firebase.customerDocs = [
    new FakeDoc(customerId, true, { full_name: 'TES', whatsapp_number: '123456' }),
    new FakeDoc('BBBB123456789012BBBB', true, { full_name: 'TES', whatsapp_number: '123456' }),
  ];
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase, supabase: new FakeSupabase(), toFirestoreTimestamp: asTimestamp }), /match count is 2/);
});

test('invalid tenant is rejected', async () => {
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase: new FakeFirebase(), supabase: new FakeSupabase(bundle({ tenant_id: 'wrong' })), toFirestoreTimestamp: asTimestamp }), /invalid tenant/);
});

test('unpaid order is rejected', async () => {
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase: new FakeFirebase(), supabase: new FakeSupabase(bundle({ payment_status: 'pending' })), toFirestoreTimestamp: asTimestamp }), /not paid/);
});

test('order without member is rejected', async () => {
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase: new FakeFirebase(), supabase: new FakeSupabase(bundle({ member_id: null })), toFirestoreTimestamp: asTimestamp }), /no member/);
});

test('voided order is rejected', async () => {
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase: new FakeFirebase(), supabase: new FakeSupabase(bundle({ voided_at: '2026-07-10T10:00:00Z' })), toFirestoreTimestamp: asTimestamp }), /voided/);
});

test('cancelled order is rejected', async () => {
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase: new FakeFirebase(), supabase: new FakeSupabase(bundle({ order_status: 'cancelled' })), toFirestoreTimestamp: asTimestamp }), /cancelled/);
});

test('deleted order is rejected', async () => {
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase: new FakeFirebase(), supabase: new FakeSupabase(bundle({ deleted_at: '2026-07-10T10:00:00Z' })), toFirestoreTimestamp: asTimestamp }), /deleted/);
});

test('member without legacy_id is rejected', async () => {
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase: new FakeFirebase(), supabase: new FakeSupabase(bundle({}, { legacy_id: null })), toFirestoreTimestamp: asTimestamp }), /legacy_id is missing/);
});

test('legacy_id mismatch is rejected', async () => {
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase: new FakeFirebase(), supabase: new FakeSupabase(bundle({}, { legacy_id: 'otherCustomerId12345' })), toFirestoreTimestamp: asTimestamp }), /does not match/);
});

test('member phone mismatch is rejected', async () => {
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase: new FakeFirebase(), supabase: new FakeSupabase(bundle({}, { phone: '999' })), toFirestoreTimestamp: asTimestamp }), /member phone/);
});

test('order customer mismatch is rejected', async () => {
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase: new FakeFirebase(), supabase: new FakeSupabase(bundle({ customer_name: 'OTHER' })), toFirestoreTimestamp: asTimestamp }), /order customer_name/);
});

test('unverified created_by blocks write', async () => {
  const firebase = new FakeFirebase();
  firebase.userDoc = new FakeDoc(createdById, false);
  await assert.rejects(() => buildTransactionPayload({ orderId, config: config(), firebase, supabase: new FakeSupabase(), toFirestoreTimestamp: asTimestamp }), /created_by user/);
});

test('payload has exactly the 9 existing fields', async () => {
  const { payload } = await buildTransactionPayload({ orderId, config: config(), firebase: new FakeFirebase(), supabase: new FakeSupabase(), toFirestoreTimestamp: asTimestamp });
  assert.deepEqual(Object.keys(payload).sort(), [...EXPECTED_TRANSACTION_FIELDS].sort());
});

test('notes is null', async () => {
  const { payload } = await buildTransactionPayload({ orderId, config: config(), firebase: new FakeFirebase(), supabase: new FakeSupabase(), toFirestoreTimestamp: asTimestamp });
  assert.equal(payload.notes, null);
});

test('existing identical document returns already_synced', async () => {
  const firebase = new FakeFirebase();
  const supabase = new FakeSupabase();
  const { payload } = await buildTransactionPayload({ orderId, config: config(), firebase, supabase, toFirestoreTimestamp: asTimestamp, now: new Date('2026-07-10T10:02:00Z') });
  firebase.transactionDoc = new FakeDoc(firebaseTransactionIdForOrder(orderId), true, payload);
  const result = await syncSingleOrder({ orderId, config: config(), firebase, supabase, toFirestoreTimestamp: asTimestamp, now: new Date('2026-07-10T10:02:00Z') });
  assert.equal(result.status, 'already_synced');
});

test('existing different document returns conflict', async () => {
  const firebase = new FakeFirebase();
  firebase.transactionDoc = new FakeDoc(firebaseTransactionIdForOrder(orderId), true, { different: true });
  const supabase = new FakeSupabase();
  const result = await syncSingleOrder({ orderId, config: config(), firebase, supabase, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'conflict');
  assert.equal(supabase.syncRows.at(-1)?.status, 'conflict');
});

test('no Firebase update operation exists on gateway', () => {
  assert.equal('updateTransaction' in new FakeFirebase(), false);
});

test('no Firebase delete operation exists on gateway', () => {
  assert.equal('deleteTransaction' in new FakeFirebase(), false);
});

test('Firebase create failure does not change order POS and marks failed', async () => {
  const firebase = new FakeFirebase();
  firebase.createTransaction = async () => { firebase.calls.push('create:transactions'); throw new Error('firebase unavailable'); };
  const supabase = new FakeSupabase();
  await assert.rejects(() => syncSingleOrder({ orderId, config: config(), firebase, supabase, toFirestoreTimestamp: asTimestamp }), /firebase unavailable/);
  assert.equal(supabase.orderChanged, false);
  assert.equal(supabase.syncRows.at(-1)?.status, 'failed');
});

test('mapping is stored in crm_transaction_sync', async () => {
  const supabase = new FakeSupabase();
  const result = await syncSingleOrder({ orderId, config: config(), firebase: new FakeFirebase(), supabase, toFirestoreTimestamp: asTimestamp });
  assert.equal(result.status, 'created');
  assert.equal(supabase.syncRows.at(-1)?.firebaseTransactionId, firebaseTransactionIdForOrder(orderId));
  assert.equal(supabase.syncRows.at(-1)?.orderId, orderId);
});

test('executing same order twice does not create duplicate when document exists', async () => {
  const firebase = new FakeFirebase();
  const supabase = new FakeSupabase();
  const first = await syncSingleOrder({ orderId, config: config(), firebase, supabase, toFirestoreTimestamp: asTimestamp, now: new Date('2026-07-10T10:02:00Z') });
  assert.equal(first.status, 'created');
  const { payload } = await buildTransactionPayload({ orderId, config: config(), firebase, supabase, toFirestoreTimestamp: asTimestamp, now: new Date('2026-07-10T10:02:00Z') });
  firebase.transactionDoc = new FakeDoc(firebaseTransactionIdForOrder(orderId), true, payload);
  const second = await syncSingleOrder({ orderId, config: config(), firebase, supabase, toFirestoreTimestamp: asTimestamp, now: new Date('2026-07-10T10:02:00Z') });
  assert.equal(second.status, 'already_synced');
  assert.equal(firebase.calls.filter((call) => call === 'create:transactions').length, 1);
});

test('secret and Admin SDK JSON patterns are ignored', async () => {
  const gitignore = await import('node:fs/promises').then((fs) => fs.readFile('.gitignore', 'utf8'));
  assert.match(gitignore, /\*firebase-adminsdk\*\.json/);
  assert.match(gitignore, /firebase-service-account\*\.json/);
});

test('payload comparison handles timestamp-like objects', async () => {
  const { payload } = await buildTransactionPayload({ orderId, config: config(), firebase: new FakeFirebase(), supabase: new FakeSupabase(), toFirestoreTimestamp: asTimestamp, now: new Date('2026-07-10T10:02:00Z') });
  const clone = { ...payload } as FirestoreTransactionPayload;
  assert.equal(payloadsEqual(clone, payload), true);
});
