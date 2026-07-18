import test from 'node:test';
import assert from 'node:assert/strict';
import { runCustomersSync } from '../supabase/functions/firebase-customers-sync-worker/handler';

const tenantId = '00000000-0000-0000-0000-000000000001';
const now = new Date('2026-07-17T10:00:00.000Z');

function customer(id: string, updatedAt: string) {
  return {
    id,
    data: {
      full_name: `Customer ${id}`,
      whatsapp_number: `08${id}`,
      created_at: updatedAt,
      updated_at: updatedAt,
    },
  };
}

class FakeRepository {
  state: Record<string, unknown>;
  upserted: Array<Record<string, unknown>> = [];
  saved: Array<Record<string, unknown>> = [];
  deferred: Array<Record<string, unknown>> = [];

  constructor(state: Record<string, unknown>) {
    this.state = state;
  }

  async getOrCreateSyncState() { return this.state; }
  async upsertMembers(rows: Array<Record<string, unknown>>) {
    this.upserted.push(...rows);
    return rows.length;
  }
  async saveSyncProgress(progress: Record<string, unknown>) {
    this.saved.push(progress);
  }
  async deferAfterQuotaError(input: Record<string, unknown>) {
    this.deferred.push(input);
  }
}

test('incremental sync reads only after the saved Firestore cursor and advances it', async () => {
  const state = {
    mode: 'incremental',
    bootstrapPageToken: null,
    cursorUpdatedAt: '2026-07-17T09:00:00.000Z',
    cursorDocumentId: 'customer-a',
    retryAfter: null,
    consecutiveFailures: 0,
  };
  const repository = new FakeRepository(state);
  const requests: Array<Record<string, unknown>> = [];
  const firebase = {
    async listCustomersPage(input: Record<string, unknown>) {
      requests.push(input);
      return {
        customers: [customer('customer-b', '2026-07-17T09:30:00.000Z')],
        nextPageToken: null,
      };
    },
  };

  const summary = await runCustomersSync({
    firebase: firebase as any,
    repository: repository as any,
    tenantId,
    limit: 200,
    now,
  });

  assert.equal(summary.upserted, 1);
  assert.deepEqual(requests, [{
    mode: 'incremental',
    limit: 200,
    pageToken: null,
    cursor: {
      updatedAt: '2026-07-17T09:00:00.000Z',
      documentId: 'customer-a',
    },
  }]);
  assert.deepEqual(repository.saved, [{
    tenantId,
    mode: 'incremental',
    bootstrapPageToken: null,
    cursorUpdatedAt: '2026-07-17T09:30:00.000Z',
    cursorDocumentId: 'customer-b',
    nowIso: now.toISOString(),
  }]);
});

test('bootstrap sync persists the Firestore page token without rereading earlier documents', async () => {
  const repository = new FakeRepository({
    mode: 'bootstrap',
    bootstrapPageToken: 'page-2',
    cursorUpdatedAt: '2026-07-17T08:55:00.000Z',
    cursorDocumentId: null,
    retryAfter: null,
    consecutiveFailures: 0,
  });
  const requests: Array<Record<string, unknown>> = [];
  const firebase = {
    async listCustomersPage(input: Record<string, unknown>) {
      requests.push(input);
      return {
        customers: [customer('customer-c', '2026-07-17T09:45:00.000Z')],
        nextPageToken: 'page-3',
      };
    },
  };

  await runCustomersSync({
    firebase: firebase as any,
    repository: repository as any,
    tenantId,
    limit: 200,
    now,
  });

  assert.equal(requests[0]?.pageToken, 'page-2');
  assert.deepEqual(repository.saved[0], {
    tenantId,
    mode: 'bootstrap',
    bootstrapPageToken: 'page-3',
    cursorUpdatedAt: '2026-07-17T08:55:00.000Z',
    cursorDocumentId: null,
    nowIso: now.toISOString(),
  });
});

test('Firestore 429 creates a persistent cooldown and skips calls until retry time', async () => {
  const repository = new FakeRepository({
    mode: 'incremental',
    bootstrapPageToken: null,
    cursorUpdatedAt: '2026-07-17T09:00:00.000Z',
    cursorDocumentId: 'customer-a',
    retryAfter: null,
    consecutiveFailures: 0,
  });
  let calls = 0;
  const firebase = {
    async listCustomersPage() {
      calls += 1;
      throw Object.assign(new Error('Firestore customers query failed 429'), { status: 429 });
    },
  };

  const first = await runCustomersSync({
    firebase: firebase as any,
    repository: repository as any,
    tenantId,
    limit: 200,
    now,
  });

  assert.equal(first.deferred, true);
  assert.equal(calls, 1);
  assert.equal(repository.deferred.length, 1);
  assert.equal(repository.deferred[0]?.tenantId, tenantId);
  assert.equal(repository.deferred[0]?.consecutiveFailures, 1);
  assert.equal(repository.deferred[0]?.retryAfter, '2026-07-17T10:15:00.000Z');

  repository.state = {
    ...repository.state,
    retryAfter: '2026-07-17T10:15:00.000Z',
    consecutiveFailures: 1,
  };
  const second = await runCustomersSync({
    firebase: firebase as any,
    repository: repository as any,
    tenantId,
    limit: 200,
    now: new Date('2026-07-17T10:05:00.000Z'),
  });

  assert.equal(second.deferred, true);
  assert.equal(calls, 1);
});

test('sync checkpoint does not advance when a member cannot be upserted', async () => {
  const repository = new FakeRepository({
    mode: 'incremental',
    bootstrapPageToken: null,
    cursorUpdatedAt: '2026-07-17T09:00:00.000Z',
    cursorDocumentId: 'customer-a',
    retryAfter: null,
    consecutiveFailures: 0,
  });
  repository.upsertMembers = async () => {
    throw new Error('member constraint failed');
  };
  const firebase = {
    async listCustomersPage() {
      return {
        customers: [customer('customer-b', '2026-07-17T09:30:00.000Z')],
        nextPageToken: null,
      };
    },
  };

  const summary = await runCustomersSync({
    firebase: firebase as any,
    repository: repository as any,
    tenantId,
    limit: 200,
    now,
  });

  assert.equal(summary.ok, false);
  assert.equal(summary.failed, 1);
  assert.equal(repository.saved.length, 0);
});
