# CRM Transaction Auto Sync Report

Tanggal: 2026-07-11

Last verified: 2026-07-18

## Scope

Phase ini menambahkan jalur automatic transaction sync dari order POS ber-member ke Firebase CRM transaction collection.

Yang dikerjakan:

- Order paid/completed dengan `member_id` valid otomatis masuk outbox `public.crm_transaction_sync`.
- Worker server-side mengambil row pending/failed, membangun payload Firestore, lalu membuat doc `transactions/pos_{order_id}`.
- Retry/idempotency dijaga via `crm_transaction_sync`, deterministic Firestore doc id, duplicate receipt guard, dan create-only write.
- Live write test hanya dilakukan untuk member TES / 123456.
- Edge Function `crm-transaction-sync-worker` sudah dideploy dan dipicu otomatis oleh Supabase Cron.

Yang tidak dikerjakan:

- Tidak mengubah frontend CRM runtime.
- Tidak mengubah Firebase rules.
- Tidak melakukan backfill.
- Tidak menjalankan live test untuk customer selain TES / 123456.

## Member Input Decision Points

Saat ini jalur yang menginput data member/customer ke CRM:

- POS tambah member diarahkan ke `https://nashtypeople.pages.dev/daftar`.
- Automatic transaction sync ini tidak membuat atau mengubah customer/member di Firebase CRM. Ia hanya mencari customer existing berdasarkan member POS yang sudah terhubung, lalu menulis transaction.
- POC/manual sync lama tetap ada sebagai bukti, tetapi automatic production doc id memakai prefix `pos_`, bukan `pos_test_`.

Jalur yang perlu keputusan sebelum diaktifkan lebih luas:

- Jika nanti ada fitur import/backfill member, harus tetap diputuskan terpisah karena itu akan menulis customer/member CRM, bukan transaction.
- Jika production member mapping memakai `legacy_id` non-nomor, worker fallback ke `members.phone` untuk lookup nomor Firebase customer. Data member tanpa phone valid akan gagal aman ke status `failed`.
- Karena launcher akan diarahkan ke `https://nashtypeople.pages.dev/`, CRM lama tidak perlu dijadikan target baru untuk input member.

## Implementation

Files:

- `scripts/crm-transaction-auto-sync.ts`
- `scripts/crm-transaction-auto-sync.test.ts`
- `scripts/crm-transaction-auto-sync-schema.test.mjs`
- `scripts/crm-transaction-sync-worker-edge.test.ts`
- `scripts/crm-transaction-sync-worker-schema.test.mjs`
- `supabase/functions/_shared/crm-transaction-sync-core.ts`
- `supabase/functions/crm-transaction-sync-worker/index.ts`
- `supabase/functions/crm-transaction-sync-worker/handler.ts`
- `supabase/migrations/0043_crm_transaction_auto_sync_outbox.sql`
- `supabase/migrations/0044_crm_transaction_sync_worker_schedule.sql`
- `supabase/migrations/0045_crm_transaction_sync_claim_next_rpc.sql`
- `supabase/migrations/0046_crm_transaction_sync_claim_next_setof.sql`
- `supabase/migrations/0048_crm_transaction_reenqueue_resets_attempts.sql`
- `package.json`
- `tsconfig.json`

Supabase migration `0043_crm_transaction_auto_sync_outbox`:

- Makes `crm_transaction_sync.firebase_customer_id` nullable for pending outbox rows.
- Adds `next_attempt_at` and `last_attempt_at`.
- Adds `enqueue_crm_transaction_sync_for_order_id(order_id)` to enqueue only eligible paid member orders.
- Adds `orders_enqueue_crm_transaction_sync` trigger on `public.orders`.
- Adds `claim_crm_transaction_sync(order_id, max_attempts)` for atomic claim with `for update skip locked`.
- Grants enqueue/claim only to `service_role`; no anon/authenticated execution.

Follow-up migration `0048_crm_transaction_reenqueue_resets_attempts` keeps successfully synced rows immutable, but resets `attempts`, `last_error`, and `next_attempt_at` when an eligible unsynced order is deliberately re-enqueued. This prevents a previously exhausted retry counter from making a manual recovery ineffective.

Worker behavior:

- Shared behavior lives in `supabase/functions/_shared/crm-transaction-sync-core.ts`.
- Manual diagnostic script and Edge Function use the same eligibility, payload, duplicate guard, retry, idempotency, and sanitizer logic.
- Default mode is disabled unless the server env sets `CRM_FIREBASE_SYNC_MODE`.
- `test-only` mode hard-blocks any live run that is not TES / 123456 / member `11019965-b962-4cd2-bb6a-4e3eba85e81d`.
- Firebase write is create-only to `transactions/pos_{order_id}`.
- Existing identical doc marks synced without overwrite.
- Existing different doc fails without overwrite.
- Duplicate receipt with different doc id fails before create.
- Errors are sanitized and scheduled for finite retry.

Edge Function deployment:

- Name: `crm-transaction-sync-worker`
- Target project: `oawpktqmwyjbsgmpziyx`
- Status: `ACTIVE`
- `verify_jwt`: `false`, because the handler enforces `x-crm-worker-secret` auth for internal scheduler calls.
- Unauthorized request result: HTTP `401` with safe response `{"error":"unauthorized"}`.
- Authorized internal no-op result: HTTP `200` with safe summary only.

Secrets required, names only:

- `CRM_FIREBASE_SYNC_MODE`
- `CRM_FIREBASE_SYNC_MAX_ATTEMPTS`
- `CRM_FIREBASE_SYNC_BATCH_SIZE`
- `CRM_TRANSACTION_SYNC_WORKER_SECRET`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `FIREBASE_TRANSACTION_CREATED_BY_ID`
- Vault: `crm_transaction_sync_worker_project_url`
- Vault: `crm_transaction_sync_worker_secret`

Scheduler:

- Extension `pg_cron` active.
- Extension `pg_net` active.
- Cron job: `crm-transaction-sync-worker-every-minute`
- Interval: `* * * * *`
- Command: `select public.invoke_crm_transaction_sync_worker();`
- Scheduler calls the Edge Function through `pg_net` using Vault-stored URL and worker secret.

## Live TES Test Evidence

### Scripted Worker Test Before Deployment

Live order inserted for TES only:

- Order id: `14b9e1a9-5dec-4546-8750-1cb42cf5eb57`
- Receipt: `NASHTY-CRM-AUTO-20260711-001`
- Member id: `11019965-b962-4cd2-bb6a-4e3eba85e81d`
- Customer: `TES / 123456`
- Total: `1200`

Automatic trigger result:

- `crm_transaction_sync.firebase_transaction_id`: `pos_14b9e1a9-5dec-4546-8750-1cb42cf5eb57`
- Initial status: `pending`
- Initial attempts: `0`

Worker result:

- Status: `synced`
- Attempts: `1`
- `last_error`: `null`
- `synced_at`: populated
- Exactly one sync row for the order.

Firestore read-back:

- Doc exists: `transactions/pos_14b9e1a9-5dec-4546-8750-1cb42cf5eb57`
- Field count: `9`
- Exact expected fields: yes
- `customer_name`: `TES`
- `receipt_number`: `NASHTY-CRM-AUTO-20260711-001`
- `total_bill`: `1200`
- `notes`: `null`
- Duplicate receipt count: `1`
- Uses production prefix `pos_`, not `pos_test_`.

Existing POC doc/row preserved:

- `pos_test_bc4cb6b2-ce01-4ef2-8d72-db058eed1eb5`
- Status remains `synced`
- Attempts remains `1`
- `last_error` remains `null`

### Scheduler/Edge Function Test After Deployment

Live order inserted for TES only:

- Order id: `98e15a88-0f2d-43cc-96c7-5170e01c8c02`
- Receipt: `NASHTY-CRM-WORKER-20260711-001`
- Member id: `11019965-b962-4cd2-bb6a-4e3eba85e81d`
- Customer: `TES / 123456`
- Total: `1300`

Automatic trigger result:

- `crm_transaction_sync.firebase_transaction_id`: `pos_98e15a88-0f2d-43cc-96c7-5170e01c8c02`
- Initial status: `pending`
- Initial attempts: `0`
- No worker script was run manually for this test.

Scheduler/worker evidence:

- Cron run at `2026-07-10 17:52:00+00` succeeded.
- `pg_net` response id `3` returned HTTP `200`.
- Safe response summary: `found=1`, `claimed=1`, `synced=1`, `failed=0`, `skipped=0`.

Final outbox result:

- Status: `synced`
- Attempts: `1`
- `last_error`: `null`
- `synced_at`: populated
- `last_attempt_at`: populated
- Exactly one sync row for the order.

Firestore read-back:

- Doc exists: `transactions/pos_98e15a88-0f2d-43cc-96c7-5170e01c8c02`
- Field count: `9`
- Exact expected fields: yes
- `customer_name`: `TES`
- `receipt_number`: `NASHTY-CRM-WORKER-20260711-001`
- `total_bill`: `1300`
- `notes`: `null`
- Duplicate receipt count: `1`
- Uses production prefix `pos_`, not `pos_test_`.

Other customer guard:

- Before live test, there were no `pending`, `failed`, or `processing` rows.
- The only order created for live scheduler test was explicit member `11019965-b962-4cd2-bb6a-4e3eba85e81d`.
- Firestore verification queried only the scheduler test receipt and deterministic doc id.
- No live test was run for any customer other than `TES / 123456`.

## Verification

Passed:

- `npm run test:crm-transaction-auto-sync`
- `npm run test:crm-transaction-sync-worker`
- `npm run test:crm-transaction-sync-worker-schema`
- `npm run test:crm-transaction-auto-sync-schema`
- `npm run test:firebase-transaction-poc`
- `npm run test:firebase-transaction-schema`
- `npm run typecheck:sync`
- `node --test scripts/create-order-schema.test.mjs`
- `node --test scripts/pos-cloud-order.test.mjs`
- `node --test scripts/pos-open-bill.test.mjs`
- `git diff --check -- package.json scripts/crm-transaction-auto-sync.ts scripts/crm-transaction-auto-sync.test.ts scripts/crm-transaction-auto-sync-schema.test.mjs supabase/migrations/0043_crm_transaction_auto_sync_outbox.sql`

Security checks:

- Diff scan found no service role key, private key, token, password, or Firebase admin SDK JSON.
- Frontend/deploy scan found no Firebase Admin/service role/auto-sync code in POS, Backoffice frontend, or deploy-customer-analytics.
- Firebase credential stays local via `.env` and service account file, not committed in this change.
- Supabase advisor was checked after DDL. Existing unrelated warnings remain. New scheduler dependency `pg_net` is reported by the advisor as extension-in-public; `pg_net` is not relocatable on this project, so it was left in its supported installed state to avoid breaking `net.http_post`.

## Deployment Status

Deployed.

Current automatic flow:

`Order paid`
-> `orders_enqueue_crm_transaction_sync`
-> row `pending` in `public.crm_transaction_sync`
-> cron job `crm-transaction-sync-worker-every-minute`
-> `public.invoke_crm_transaction_sync_worker()`
-> `pg_net` POST to `crm-transaction-sync-worker`
-> atomic claim RPC
-> Firestore create-only write
-> row `synced`.

Remaining risks:

- The scheduler runs every minute, so transaction visibility in Firebase is near-real-time, not synchronous with cashier payment.
- If Firebase or Edge Function is unavailable, rows move to `failed` with sanitized error and finite backoff until max attempts.
- Immediate post-payment invocation was not added in this phase; scheduler is the fallback and current trigger.
