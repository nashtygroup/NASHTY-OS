# NASHTY OS Source of Truth and PRD

Last updated: 2026-07-18

This document is the project source of truth for product scope, architecture, migration state, and production readiness. Calculation details live in `docs/FINANCIAL_FORMULAS.md`; this file records what the system is and which boundaries must not drift.

## 1. Product Summary

NASHTY OS is a multi-module restaurant operating system:

- Launcher: one entrypoint for staff to open operational modules.
- POS: cashier PIN login, shift open/close, menu browsing, cart, guest count, paid checkout, Open Bill save/settlement, void/refund, receipt sharing, and real printer integration.
- KDS: outlet-scoped kitchen queue with item/order status transitions, optional KDS-off auto-completion, and optimistic completion handling.
- Backoffice: dashboard, reports, menu/catalog, modifiers, outlets, users, POS settings, receipt settings, KDS settings, activity logs, CRM, and Cost operations.
- CRM: customer profiles, POS-linked spending, points, rewards, reviews, and manual transactions.
- Cost: ingredients, inventory logs, price history, recipe/menu costing, HPP, margin, platform-profit preview, and product cost sync.

Current production target is Cloudflare Workers/Pages Assets for static frontends plus Supabase PostgreSQL, Auth, Realtime, and Edge Functions for authenticated reads and transactional commands.

## 2. Current Repository Structure

```text
.
|-- index.html                 Launcher source.
|-- api-client-v2.js           Browser API facade for cloud and local fallback.
|-- runtime-config.js          Public runtime config bootstrap.
|-- backoffice/
|   |-- backend/               Legacy Express/SQLite runtime retained for local dev, tests, and rollback.
|   `-- frontend/              Backoffice source UI.
|-- pos/frontend/              POS source UI.
|-- kds/frontend/              KDS source UI.
|-- crm/frontend/              CRM browser entrypoint; current runtime is bundled in index.html.
|-- cost/frontend/             Deployable Cost PWA bundle copied into Cloudflare output.
|-- docs/nashty-cost-main/     Cost source app used to rebuild the Cost bundle and parity fixtures.
|-- shared/                    Shared module runtime, receipt formatter, printer adapter, and rollback DB.
|-- browser/                   Supabase browser transport and Realtime facade.
|-- cloudflare/                Headers, redirects, and Worker shell routing.
|-- supabase/
|   |-- migrations/            Authoritative PostgreSQL schema and RPC functions, currently through 0053.
|   |-- functions/             Edge Functions and shared function kernel.
|   `-- tests/                 SQL function tests.
|-- scripts/                   Static build, migration, schema, security, and contract tests.
|-- tests/                     Playwright E2E configuration/specs.
|-- deploy/                    Generated Cloudflare artifact, ignored and reproducible with `npm run build`.
`-- docs/
    |-- PROJECT_SOURCE_OF_TRUTH.md
    `-- FINANCIAL_FORMULAS.md
```

Removed legacy duplicate backends: `pos/backend/` and `kds/backend/`. Their production paths are now the shared cloud client plus Supabase commands; local fallback remains in `backoffice/backend`.

## 3. Commands

```bash
npm ci
npm test
npm run build
npm run test:e2e
```

Focused checks:

```bash
npm run test:static
npm run test:cutover
```

Data migration rehearsal:

```bash
node scripts/sqlite-cutover.mjs export shared/database/nashty.db migration-artifacts/sqlite-export.json
node scripts/sqlite-cutover.mjs import-sql migration-artifacts/sqlite-export.json migration-artifacts/import.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migration-artifacts/import.sql
node scripts/reconcile-cutover.mjs migration-artifacts/sqlite-export.json "$DATABASE_URL"
```

Cloud builds require public runtime values:

```text
NASHTY_SUPABASE_URL=https://oawpktqmwyjbsgmpziyx.supabase.co
NASHTY_SUPABASE_PUBLISHABLE_KEY=sb_publishable_JlA2gdfAq2j_bWJiREoWxQ_ehzCV8Wq
```

Server-only values must stay out of Git and frontend code:

```text
SUPABASE_SERVICE_ROLE_KEY=<configure-in-supabase>
ALLOWED_ORIGINS=https://nashtydeploy.zaidanberkuliah.workers.dev
```

Previously exposed Supabase/database/JWT credentials must be rotated before production activation. The publishable key above is public runtime configuration used by `scripts/build-static.mjs`; do not paste service-role, database, JWT, or other server-only secret values into this document.

## 4. Architecture Decision

Chosen architecture: cloud-first static frontend plus Supabase backend, with Express/SQLite retained only as a local fallback and rollback aid.

```text
Cloudflare static modules
  |-- Supabase Auth for terminal/device identity
  |-- Supabase Data API for RLS-protected reads
  |-- Supabase Realtime for committed outlet-scoped invalidation
  `-- Supabase Edge Functions for staff login and transactional commands
        `-- PostgreSQL RPC functions for orders, payments, stock, points, shifts, audit, CRM, Cost, and Backoffice commands
```

Important rules:

- Cloudflare must not contain server secrets.
- Browser clients may use only public Supabase configuration.
- Client-supplied tenant, outlet, role, totals, tax, points, stock, and cost values are filters/input only, never authorization truth.
- Financial, stock, points, shift, void, refund, CRM mutation, Cost mutation, and privileged Backoffice operations stay in Edge Functions/database functions.
- Realtime is an invalidation signal. Refetch canonical state after reconnects or failed optimistic updates.
- SQLite/Express remains only for local development, migration evidence, and rollback until owner-approved cutover.

## 5. Identity and Roles

Identity has two layers:

1. A provisioned terminal/device signs in to Supabase Auth and is assigned to one tenant and outlet.
2. Staff unlocks a module by PIN through the `staff-login` Edge Function.
3. The command verifies PIN hash, role, outlet assignment, active status, failed attempts, and lockout.
4. A short-lived staff session token is returned once; only a hash is stored.

Roles:

- `cashier`: POS, own shift, order creation, menu/config reads.
- `kitchen`: KDS queue reads and preparation state updates for assigned outlet.
- `manager`: cashier permissions plus void/refund approval and most menu/config/team actions.
- `owner`: tenant-wide access including owner management.

Operational credential note:

- Current seeded/demo staff PIN for POS, KDS, Backoffice module unlocks, and manager approval is `1111` for every staff role.
- Backoffice POS settings can set a numeric `voidPin`; cloud manager approval accepts the outlet `voidPin` before falling back to manager/owner staff approval.
- Migration `0038` also provides a direct void command path that can validate the configured outlet `voidPin` for void/refund flows.
- Older references to `1234`, `2345`, `3456`, `0000`, or `5678` are stale unless they are isolated test fixtures.

## 6. Product Requirements

### POS

- Staff PIN login and session restore.
- Open, resume, adjust petty cash, and close shifts.
- Load active categories, products, modifiers, outlet settings, payment methods, and receipt settings.
- Build cart with modifiers/add-ons, discounts, notes, order type, table/customer data, and dine-in guest count.
- Create paid orders through an atomic command with idempotency key.
- Create unpaid Open Bills without payment rows, keep them visible in history, settle them later through the `settle-open-bill` command, and block shift close while unsettled Open Bills remain.
- Void/refund requires manager/owner approval or configured outlet void PIN.
- Receipt printing uses shared formatter and separate client/kitchen printer slots.
- Bluetooth printer slots attempt saved-device reconnection before asking the cashier to pair again.
- Receipt sharing by WhatsApp/email is available after payment and from history.
- Authenticated/cross-origin data must not be cached by the POS service worker.

### KDS

- Show outlet-scoped queue from canonical order/item state.
- Enforce status progression: `confirmed -> preparing -> ready -> completed`.
- Invalid/backward transitions are rejected except by explicit approved recovery.
- Completing an order updates item completion state and operational timing.
- Backoffice KDS settings include a `kdsEnabled` toggle. When disabled, new POS orders are auto-completed for kitchen state and marked with `kds_auto_completed` so KDS analytics can exclude them from prep-time measurements.
- Reconnect must refetch canonical queue state.

### Backoffice

- Manage dashboard, reports, catalog, modifiers, outlets, team/users, POS settings, receipt settings, KDS production time, activity logs, CRM, and Cost operations.
- Cloud command coverage now includes settings, outlet, staff/user CRUD, category/product CRUD, modifier CRUD, product-modifier assignment, category production time, and activity/team reads.
- Local Express routes remain useful for development and rollback, but production writes should prefer Supabase commands.

### CRM

- Manage customers, points, rewards, transactions, and reviews.
- POS orders sync customer spending/points during order creation.
- Refunds and voids must update projected CRM spending using refund-adjusted POS net totals.
- Loyalty/point changes must be auditable and atomic with orders/refunds when linked.
- Firebase CRM customers are imported read-only into tenant-scoped Supabase `members`; the scheduled worker uses a private checkpoint, incremental cursor, and persistent quota backoff. Manual dry-run/write tooling remains available for controlled recovery.

### Cost

- Manage ingredients, stock adjustments, price history, categories, recipes, menus, HPP, sale price, food cost, margin, and platform-profit preview.
- Cost schema supports Firebase-parity fields, inventory logs, and menu/image metadata.
- Cost menu sync updates `products.unit_price` and `products.cost_amount` when Cost owns menu pricing.
- Cost settings include platform commission and transaction-fee defaults; these feed preview math and POS/Cost business-rule tests.
- Price and recipe mutations must be tenant-scoped, audited, and command-driven.
- The completed Cost Firestore migration preserves raw source documents, Firebase-to-Supabase ID mappings, cleanup evidence, and recipe-product links so reconciliation and rollback remain auditable.

## 7. Database Schema Summary

Authoritative schema lives in `supabase/migrations/`.

Current local migration head: `0053_firebase_customers_sync_quota_fix.sql`.

MCP Supabase check on 2026-07-18 confirmed the linked live project at `https://oawpktqmwyjbsgmpziyx.supabase.co` has applied the local migration set through `0053_firebase_customers_sync_quota_fix`. Some live migration versions use deployment timestamps or omit the local numeric prefix; compare by migration name and behavior, not version string alone.

Core tables:

- Tenancy and access: `tenants`, `outlets`, `staff_profiles`, `terminal_devices`, `auth_security_config`, `staff_login_state`, `staff_sessions`, `staff_login_attempts`.
- Catalog: `categories`, `products`, `modifier_groups`, `modifier_options`, `product_modifiers`, `settings`.
- Operations: `shifts`, `shift_reports`, `orders`, `order_items`, `order_item_modifiers`, `payments`; new shifts are terminal-bound and POS orders require an active shift.
- Ledgers/audit: `members`, `stock_movements`, `point_transactions`, `refunds`, `refund_items`, `refund_payments`, `manager_approvals`, `audit_events`, `command_idempotency`.
- CRM: `crm_customers`, `crm_transactions`, `crm_rewards`, `crm_point_transactions`, `crm_reviews`, `crm_transaction_sync`, `firebase_customers_sync_state`.
- Cost: `cost_ingredients`, `cost_recipes`, `cost_price_history`, `cost_inventory_logs`, `cost_recipe_products`.
- Migration control/evidence: `migration_runs`, `raw_firebase_documents`, `firebase_id_mappings`, `cleanup_audit`.

Schema constraints:

- UUID primary keys with `legacy_id` preserved during migration where applicable.
- Money is integer rupiah using `bigint`.
- Rates use basis points or constrained numeric values.
- `tenant_id` and often `outlet_id` are present on operational tables.
- `orders.guest_count` is constrained to `0..99`.
- `orders.payment_status='pending'` is the durable Open Bill state; Open Bills must not insert payments until settlement.
- KDS auto-completed orders/items are marked with `kds_auto_completed` for reporting exclusions.
- POS order creation requires an open shift for the same tenant, outlet, staff, and—when bound—terminal device; the shift row is locked before the order is inserted.
- Shift history is outlet-scoped and capped at the latest seven closed shifts. It uses immutable `shift_reports` snapshots when available and labels legacy reconstructions explicitly.
- Firebase customer sync state and migration evidence tables deny browser access; service-role workers/tooling own these paths.
- RLS is enabled on exposed tables.
- Sensitive tables use restrictive no-client-access policies and are reachable only through service-role command paths.
- Direct writes to protected financial/stock/points/audit tables are denied.
- Append-only ledgers reject update/delete/truncate through triggers.
- Idempotency is enforced for order and command execution.

## 8. ERD

```mermaid
erDiagram
  tenants ||--o{ outlets : owns
  tenants ||--o{ staff_profiles : has
  tenants ||--o{ categories : has
  tenants ||--o{ products : has
  tenants ||--o{ members : has
  tenants ||--o{ crm_customers : has
  tenants ||--o{ cost_ingredients : has

  outlets ||--o{ terminal_devices : assigns
  outlets ||--o{ shifts : runs
  outlets ||--o{ orders : receives
  staff_profiles ||--o{ staff_sessions : unlocks
  terminal_devices ||--o{ staff_sessions : issues
  staff_profiles ||--o{ shifts : opens
  staff_profiles ||--o{ orders : creates
  shifts ||--o{ shift_reports : closes_with

  categories ||--o{ products : groups
  products ||--o{ product_modifiers : uses
  modifier_groups ||--o{ modifier_options : contains
  modifier_groups ||--o{ product_modifiers : attaches

  shifts ||--o{ orders : contains
  orders ||--o{ order_items : contains
  order_items ||--o{ order_item_modifiers : snapshots
  products ||--o{ order_items : sold_as
  orders ||--o{ payments : paid_by
  orders ||--o{ refunds : reversed_by
  refunds ||--o{ refund_items : returns
  refunds ||--o{ refund_payments : allocates
  manager_approvals ||--o{ refunds : authorizes

  products ||--o{ stock_movements : moves
  members ||--o{ point_transactions : earns
  orders ||--o{ point_transactions : sources
  orders ||--o{ audit_events : audits

  crm_customers ||--o{ crm_transactions : has
  crm_customers ||--o{ crm_point_transactions : has
  crm_customers ||--o{ crm_reviews : has
  crm_rewards ||--o{ crm_point_transactions : redeems

  cost_ingredients ||--o{ cost_price_history : tracks
  cost_ingredients ||--o{ cost_inventory_logs : moves
  cost_recipes ||--o{ products : syncs_menu_cost
```

## 9. Transaction Boundaries and Formula Ownership

Financial and operational formulas are documented in `docs/FINANCIAL_FORMULAS.md`.

Create order must run in one PostgreSQL transaction:

1. Lock shift, product, modifier, and stock rows.
2. Validate terminal, staff session, outlet, role, item availability, guest count, and order/payment compatibility.
3. Recompute subtotal, discount, tax, service charge, and total server-side.
4. Allocate unique order number.
5. Insert order, item snapshots, modifier snapshots, and payments.
6. Validate payment sum and change.
7. Deduct stock.
8. Add CRM points if applicable.
9. For Open Bill, skip payment insertion only when the payload explicitly chooses the Open Bill path and the command validates that no payment rows are included.
10. Append immutable audit/outbox evidence.
11. Commit once or roll back everything.

Void/refund must require manager/owner approval or configured void PIN, create immutable reversal records, restore stock/points exactly once when applicable, update CRM projected spending, and return the previous result on duplicate idempotency key.

Open Bill settlement must run through the `settle-open-bill` Edge Function/RPC path, insert validated payment evidence, update `orders.payment_status` to `paid`, preserve idempotency, and remain blocked for voided/cancelled/already-settled orders.

Paid POS member orders also enqueue Firebase CRM transaction sync evidence in `public.crm_transaction_sync`. The current automatic path is documented in `docs/CRM_TRANSACTION_AUTO_SYNC_REPORT.md`: order trigger -> outbox row -> Supabase cron -> `public.invoke_crm_transaction_sync_worker()` -> `crm-transaction-sync-worker` Edge Function -> create-only Firestore write to `transactions/pos_{order_id}`.

Firebase CRM customer import is a separate, read-only source path documented in `README-sync.md`: Firestore `customers` read -> `firebase-customers-sync-worker` -> tenant-scoped upsert into `public.members`. It never writes to Firebase. Bootstrap pagination and incremental cursors live in `public.firebase_customers_sync_state`; HTTP 429 responses create a persistent cooldown before another Firebase read.

Shift close must snapshot Z-report numbers once, with expected cash calculated as:

```text
expected_cash = opening_cash + cash_collected + remaining_petty_cash
```

Migration `0029` repairs historical shift report cash variance rows to match that formula. Later Open Bill work adds an extra shift-close guard: a shift cannot close while it still owns non-cancelled pending-payment Open Bills.

## 10. Migration and Live Runtime Status

MCP-verified on 2026-07-18:

- Supabase project URL: `https://oawpktqmwyjbsgmpziyx.supabase.co`.
- Applied migration set includes `0047_firebase_customers_sync_worker_schedule`, `0048_crm_transaction_reenqueue_resets_attempts`, `0049_shift_isolation_runtime_guard`, `0050_shift_history_read_rpc`, the `0051`/`0052` Cost migration-safety and numeric-precision changes, and `0053_firebase_customers_sync_quota_fix`.
- Active JWT-protected Edge Functions: `create-order`, `kds-transition`, `manage-shift`, `manager-approval`, `module-data`, `reverse-order`, `staff-login`, and `settle-open-bill`.
- Active internal Edge Functions: `crm-transaction-sync-worker` and `firebase-customers-sync-worker`. Both use `verify_jwt=false` and enforce the shared internal secret header for scheduler calls.
- Active cron jobs: `crm-transaction-sync-worker-every-minute` runs every minute; `firebase-customers-sync-worker-every-five-minutes` runs every five minutes. The obsolete every-minute Firebase customer job is not active.
- RLS is enabled on the listed public application tables in the linked project.

Local migration files after `0029`:

- `0030_staff_session_idle_timeout.sql`: staff session idle-timeout repair.
- `0031_restore_cost_command_rpc_wrapper.sql` and `0034_restore_cost_parity_rpc.sql`: Cost RPC drift history and restored parity implementation.
- `0032_allow_pos_discounts_without_approval.sql`: discount approval rule alignment.
- `0033_tax_service_toggle_settings.sql`: POS tax/service setting toggles.
- `0035_cost_price_history_audit_columns.sql`: Cost price audit metadata.
- `0036_kds_enabled_order_autocomplete.sql` and `0037_kds_autocomplete_stats_marker.sql`: KDS-off order autocomplete and analytics marker.
- `0038_void_order_with_pin_command.sql`: direct void command using configured `voidPin`.
- `0039_transaction_fee_settings.sql`: transaction-fee setting defaults.
- `0040_settle_open_bill_command.sql` and `0041_create_order_open_bill_support.sql`: Open Bill creation, settlement, and shift-close guard.
- `0042_crm_transaction_sync.sql`: CRM transaction sync mapping/outbox table.
- `0043_crm_transaction_auto_sync_outbox.sql`: automatic outbox enqueue for eligible paid POS member orders.
- `0044_crm_transaction_sync_worker_schedule.sql`: Supabase cron and pg_net invocation for the worker.
- `0045_crm_transaction_sync_claim_next_rpc.sql` and `0046_crm_transaction_sync_claim_next_setof.sql`: worker claim RPC refinements.
- `0047_firebase_customers_sync_worker_schedule.sql`: initial scheduled Firebase customer-to-member worker.
- `0048_crm_transaction_reenqueue_resets_attempts.sql`: resets retry state when an unsynced eligible order is re-enqueued.
- `0049_shift_isolation_runtime_guard.sql`: active-shift requirement, terminal binding, row locking, and Open Bill close guard.
- `0050_shift_history_read_rpc.sql`: authenticated, outlet-scoped last-seven shift history with snapshot/reconstruction status.
- `0051_cost_firestore_migration_safety.sql` and `0052_cost_product_sync_numeric_precision.sql`: Cost migration evidence tables, recipe-product mapping, and HPP precision preservation.
- `0053_firebase_customers_sync_quota_fix.sql`: private sync checkpoint, incremental cursor, persistent 429 cooldown, and five-minute schedule.

## 11. Migration and Readiness Status

Completed locally:

- Deterministic Cloudflare artifact assembly.
- Cloudflare headers/redirects and Worker shell routing.
- PostgreSQL migrations through `0053`, verified against the linked live project.
- Edge Function kernel and command functions for auth, order creation, KDS transition, manager approval, reversal, shift management, and module data.
- Open Bill Edge Function/RPC path for settlement.
- Backoffice cloud command coverage for catalog/settings/outlets/users/modifiers/KDS production time.
- POS cloud order payload normalization, guest count support, Open Bill support, void PIN flow, receipt sharing, and printer slot tests.
- KDS optimistic completion, KDS-off auto-completion, and status transition contract coverage.
- CRM/Cost schema, command coverage, Firebase-parity Cost fields, product cost sync, transaction-fee settings, POS refund sync, Firebase CRM transaction auto-sync, and read-only Firebase customer-to-member sync.
- Shift isolation and last-seven closed-shift history are live; history prefers immutable snapshots and safely reconstructs legacy rows without a snapshot.
- Cost Firestore migration completed successfully with 263 raw documents archived, 303 ID mappings, zero unresolved recipe/product references, and tenant-scoped rollback evidence. See `docs/COST_FIRESTORE_SUPABASE_MIGRATION_REPORT.md`.
- CRM is currently shipped as a large bundled `crm/frontend/index.html`; Cost is shipped from the `cost/frontend` PWA bundle, with source/parity work retained in `docs/nashty-cost-main`.
- Legacy duplicate `pos/backend` and `kds/backend` removed.

Still blocked before production activation:

- Run live authenticated E2E against the intended Supabase project and deployed Cloudflare URL.
- Rotate exposed historical credentials and review logs.
- Seed real terminal/staff fixtures and reset imported/demo PINs.
- Run final SQLite freeze/export/import/reconcile against a read-only snapshot.
- Confirm Backoffice cloud command coverage against live RLS and role fixtures, especially owner/manager-only writes.
- Keep `shared/database/nashty.db` until owner-approved cutover and rollback window are complete.
- Decide when to remove or archive `backoffice/backend` after cutover acceptance.

## 12. Test Strategy

Required gates:

- `npm test` for Node contract/schema/static/security tests under `scripts/`.
- `npm run build` for Cloudflare artifact assembly.
- Supabase local reset and SQL/Edge checks before cloud deploy.
- Playwright E2E for login, shift open/close, POS order/payment, KDS transitions, void/refund, CRM, Cost, Backoffice commands, and RLS isolation.
- Migration reconciliation against a read-only SQLite snapshot before cutover.
- Production dependency audit with dev-tool advisories separated from runtime issues.

Current contract coverage includes auth, Edge kernel, command surfaces, schema/RLS, ledger immutability, order creation, KDS transition/completion, shifts, void PIN, printer/receipt formatting, CRM/Cost commands, cloud error surfaces, local financial parity, and static build output.

Newer focused coverage also includes Open Bill creation/history/settlement/shift-close blocking, terminal/shift isolation, shift-history RPC behavior, transaction-fee defaults, KDS enable/disable integration, KDS auto-complete analytics markers, Backoffice transaction-history UI, Bluetooth saved-printer reconnect, Cost migration safety/precision, CRM transaction auto-sync/re-enqueue, and Firebase customer cursor/quota-backoff tests.

## 13. Cleanup Report

Deleted or superseded:

- Legacy docs and drafts were consolidated into this source-of-truth file.
- Legacy duplicate/draft CRM/Cost bundles were consolidated into the current module entrypoints.
- CRM has since been rebundled into `crm/frontend/index.html`; do not assume separate `crm/frontend/app.js` or `crm/frontend/styles.css` exist.
- Cost deploy artifacts in `cost/frontend/assets/` are generated bundle outputs; update them from `docs/nashty-cost-main` source when rebuilding Cost.
- Legacy duplicate `pos/backend/` and `kds/backend/` were removed.
- One-off root checks/tests were superseded by `scripts/` and `tests/`.
- Debug screenshots and visual QA artifacts are not architectural source, even if some are still present in the working tree for evidence.

Kept intentionally:

- `shared/database/nashty.db` as rollback and migration evidence.
- `migration-artifacts/` as latest export/import/reconciliation evidence.
- `deploy/` as generated verification/deploy artifact; ignored and reproducible.
- `backoffice/backend` as legacy local fallback and rollback runtime until owner-approved cutover is complete.
- `docs/FINANCIAL_FORMULAS.md` as the canonical formula reference.

## 14. Future Work

1. Run and record live authenticated E2E on staging/production-like Supabase and Cloudflare.
2. Rotate credentials and reset demo/imported staff PINs.
3. Freeze SQLite, export/import/reconcile, and archive cutover evidence.
4. Canary deploy the Cloudflare artifact.
5. Monitor Edge errors, Realtime reconnects, RLS denials, shift reports, refunds, financial totals, Firebase sync cursors, and quota cooldowns.
6. Remove or archive Express/SQLite runtime only after owner acceptance and rollback window.
