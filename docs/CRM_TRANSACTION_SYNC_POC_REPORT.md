# CRM Transaction Sync POC Report

## Status

Phase 3 is complete and stopped after one verified Firebase write test. No deploy, frontend change, checkout integration, webhook, cron, trigger, listener, queue worker, or backfill was added.

## Scope Implemented

- Manual Firebase transaction sync POC script: `scripts/firebase-transaction-sync-poc.ts`
- Guard tests for the POC: `scripts/firebase-transaction-sync-poc.test.ts`
- Static migration contract tests: `scripts/firebase-transaction-sync-schema.test.mjs`
- Supabase mapping table migration: `supabase/migrations/0042_crm_transaction_sync.sql`
- Environment placeholders in `.env.example`
- Firebase Admin service-account ignore patterns in `.gitignore`

## Migration Status

Migration `0042_crm_transaction_sync` was applied to Supabase project `oawpktqmwyjbsgmpziyx` through Supabase MCP with the single 0042 SQL query only.

Read-only verification confirmed:

- Table exists: `public.crm_transaction_sync`
- Primary key: `id`
- Supabase order ID: `order_id`
- Firebase document ID: `firebase_transaction_id`
- Status field: `sync_status`
- Attempt count: `attempts`
- Last error: `last_error`
- Synced timestamp: `synced_at`
- Created timestamp: `created_at`
- Updated timestamp: `updated_at`
- Duplicate guard: unique `(tenant_id, order_id)`
- Indexes: `sync_status`, `tenant_id`, `order_id`
- RLS enabled
- Client access closed with restrictive `no_client_access` policy for `anon` and `authenticated`

## Test Data

Created exactly one Supabase test member and one paid order in the test-shaped Demo Tenant:

- Tenant: `00000000-0000-0000-0000-000000000001`
- Outlet: `Demo Outlet`
- Member: `TES`
- Member phone: `123456`
- Member `legacy_id`: `123456`
- Member ID: `11019965-b962-4cd2-bb6a-4e3eba85e81d`
- Order ID: `bc4cb6b2-ce01-4ef2-8d72-db058eed1eb5`
- Receipt/order number: `NASHTY-CRM-POC-20260710-001`
- Payment status: `paid`
- Order status: `completed`
- Total: `1000`
- Payment amount: `1000`

This order was inserted directly with no order items, so no inventory movement was created by this POC.

## Firestore Transaction Payload Contract

The POC built and wrote a payload with exactly these Firestore fields:

- `customer_id`
- `customer_name`
- `receipt_number`
- `transaction_date`
- `total_bill`
- `outlet`
- `notes`
- `created_by`
- `created_at`

Verified rules:

- `customer_name = TES`
- Firebase customer exact match count for `TES / 123456` was `1`
- `receipt_number = NASHTY-CRM-POC-20260710-001`
- `total_bill = 1000`
- `total_bill` type is number
- `outlet = Demo Outlet`
- `notes = null`
- `transaction_date` is a Firestore Timestamp
- `created_at` is a Firestore Timestamp
- `created_by` was verified against an existing Firestore `users/{id}` document and was not hardcoded in source
- No extra fields were present

## Firebase Write Test

Exactly one Firebase write test was run with `--write-test`.

Result:

- Write mode: `test-only`
- Firebase collection: `transactions`
- Write operation: `doc(id).create(payload)`
- Firebase transaction document ID: `pos_test_bc4cb6b2-ce01-4ef2-8d72-db058eed1eb5`
- POC result: `created`
- Timestamp source: `payment.created_at`

Read-back verification:

- Document exists: yes
- Exact 9 fields: yes
- Deterministic document count: `1`
- Duplicate receipt count for `NASHTY-CRM-POC-20260710-001`: `1`

No second Firebase write was run.

## Supabase Sync Row

`public.crm_transaction_sync` has exactly one row for the test order:

- Order ID: `bc4cb6b2-ce01-4ef2-8d72-db058eed1eb5`
- Firebase document ID: `pos_test_bc4cb6b2-ce01-4ef2-8d72-db058eed1eb5`
- Receipt number: `NASHTY-CRM-POC-20260710-001`
- Status: `synced`
- Attempts: `1`
- Last error: `null`
- `is_test`: `true`
- Duplicate sync rows: `0`

## Verification Results

Commands run:

```powershell
npm run test:firebase-transaction-poc
npm run test:firebase-transaction-schema
npm run typecheck:sync
git diff --check -- .gitignore .env.example package.json package-lock.json scripts/firebase-transaction-sync-poc.ts scripts/firebase-transaction-sync-poc.test.ts scripts/firebase-transaction-sync-schema.test.mjs supabase/migrations/0042_crm_transaction_sync.sql docs/CRM_TRANSACTION_SYNC_POC_REPORT.md
rg -n "\.(set|update|delete)\(|writeBatch|batch\(|runTransaction|bulkWriter|\.add\(" scripts/firebase-transaction-sync-poc.ts scripts/firebase-transaction-sync-poc.test.ts
rg -n "\.create\(" scripts/firebase-transaction-sync-poc.ts scripts/firebase-transaction-sync-poc.test.ts
```

Results:

- POC tests: 28 passed
- Schema tests: 3 passed
- Typecheck: passed
- Diff check: no whitespace errors; Git reported CRLF normalization warnings for `.gitignore` and `package.json`
- Firebase write-method scan: no Firebase `set`, `update`, `delete`, `add`, batch write, bulk writer, or transaction write found
- Allowed Firebase write scan: one `doc(id).create(payload)` in the POC implementation
- Secret scan: no real Firebase private key, token, service role value, or credential dump found in the POC diff; matches were dependency/package names and `.gitignore` service-account filename patterns

## Side Effects

Expected and approved POC side effects:

- Applied migration `0042_crm_transaction_sync`
- Inserted one Supabase member test row
- Inserted one Supabase paid order test row
- Inserted one Supabase payment test row
- Created one Firebase `transactions` document
- Inserted/updated one Supabase `crm_transaction_sync` row

No frontend, launcher, checkout flow, webhook, cron, trigger, listener, queue worker, backfill, deploy, Firestore rules, or existing Firebase transaction was changed.

## Remaining Risks And Decision Points

- The test order is a real paid order row in the Demo Tenant and may appear in broad reporting queries unless filtered by tenant/order.
- The current POC is manual only. Automatic sync still needs a separate design and approval.
- No retry/backoff worker exists by design.
- No production customer was used; the Firebase customer was the exact approved test identity `TES / 123456`.
- Main POS "Daftarkan Pelanggan Baru" already opens `https://nashtypeople.pages.dev/daftar`.
- Main launcher CRM button already opens `https://nashtypeople.pages.dev/`.
- `deploy-customer-analytics/pos/js/orders.js` still has older mirrored "new member at checkout" behavior and should be handled separately if that mirror is still used.
