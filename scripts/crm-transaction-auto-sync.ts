import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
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
  type SyncRepository,
  type SyncUpdateInput,
} from '../supabase/functions/_shared/crm-transaction-sync-core';

export * from '../supabase/functions/_shared/crm-transaction-sync-core';

export class AdminFirebaseTransactionGateway implements FirebaseTransactionGateway {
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

  async findTransactionsByReceipt(receiptNumber: string): Promise<FirebaseDocument[]> {
    const snapshot = await this.db.collection(TRANSACTION_COLLECTION)
      .where('receipt_number', '==', receiptNumber)
      .get();
    return snapshot.docs.map((doc) => ({ id: doc.id, exists: doc.exists, data: () => doc.data() }));
  }

  async createTransaction(id: string, payload: FirestoreTransactionPayload): Promise<void> {
    await this.db.collection(TRANSACTION_COLLECTION).doc(id).create(payload);
  }
}

export class SupabaseCrmTransactionSyncRepository implements SyncRepository {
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

  const serviceAccountPath = requiredEnv(process.env, 'FIREBASE_SERVICE_ACCOUNT_PATH');
  const serviceAccount = JSON.parse(readFileSync(resolve(serviceAccountPath), 'utf8')) as ServiceAccount;
  if (getApps().length === 0) initializeApp({ credential: cert(serviceAccount) });

  const config = loadAutoSyncConfig(process.env);
  const repository = new SupabaseCrmTransactionSyncRepository(createClient(
    requiredEnv(process.env, 'SUPABASE_URL'),
    requiredEnv(process.env, 'SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false } },
  ));
  const result = await processOneCrmTransactionSync({
    repository,
    firebase: new AdminFirebaseTransactionGateway(),
    config,
    orderId: typeof args.get('--order-id') === 'string' ? String(args.get('--order-id')) : null,
    toFirestoreTimestamp: (date) => Timestamp.fromDate(date),
  });
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && process.argv[1].endsWith('crm-transaction-auto-sync.ts')) {
  main().catch((error) => {
    console.error('[fatal]', sanitizeError(error));
    process.exitCode = 1;
  });
}
