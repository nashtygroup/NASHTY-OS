# POS Shift End-to-End Audit Report

Date: 2026-07-11

Last verified: 2026-07-18

## Root Cause

1. POS current report defaulted to today's orders when no explicit report option was passed. That means Shift B could display Shift A orders from the same day even though order creation and close snapshots were mostly shift-scoped.
2. The "7 settlement terakhir" UI queried `shift_reports` with `started_at >= now - 7 days`, so it implemented seven days, not seven closed shifts.
3. Historical settlement detail re-fetched orders and recalculated the report instead of using immutable `shift_reports` snapshot values.
4. Live Supabase drift existed: local `0041_create_order_open_bill_support.sql` had the Open Bill close guard, but the active live `manage_shift_command` did not.
5. `create_order_command` accepted a null `shiftId`; POS normally sends one, but the database contract did not strictly require it for POS order creation.
6. Active shift restore kept stale client shift state when no open shift was returned.

## Files Changed

- `api-client-v2.js`
- `pos/frontend/js/app.js`
- `supabase/migrations/0049_shift_isolation_runtime_guard.sql`
- `scripts/pos-shift-isolation.test.mjs`
- `docs/SHIFT_POS_E2E_AUDIT_REPORT.md`

No Firebase, CRM sync worker, cron, or Firebase configuration files were changed.

## Migration Added

`supabase/migrations/0049_shift_isolation_runtime_guard.sql`

Schema and index changes:

- Adds nullable `shifts.terminal_device_id`.
- Adds FK from `shifts(tenant_id, outlet_id, terminal_device_id)` to `terminal_devices`.
- Adds `shifts_one_open_per_terminal` partial unique index for new terminal-bound open shifts.
- Adds active-shift lookup index on `shifts`.
- Adds closed shift history index on `shift_reports(tenant_id, outlet_id, ended_at desc)`.

RPC changes:

- `create_order_command` now rejects null `shiftId`.
- `create_order_command` locks the open shift row with `for update` before order insert.
- `create_order_command` only accepts an open shift in the same tenant/outlet/staff and matching terminal when the shift is terminal-bound.
- `manage_shift_command` stores `terminal_device_id` on newly opened shifts.
- `manage_shift_command` blocks close when the shift still owns non-cancelled pending Open Bills.

## Frontend Changes

- Current POS report now defaults to `API.session.shiftId`.
- If no active shift exists, current report renders zero data instead of today's old orders.
- Active shift restore clears `API.session.shiftId` and `API.session.shift` when no open shift is found.
- Cloud checkout refuses to create an order without an active shift.
- Recent settlement list reads the last seven `shift_reports` ordered by `ended_at desc limit 7`.
- Historical settlement detail uses the selected `shift_reports` snapshot totals.

## Final Shift Lifecycle

1. Staff opens a shift through `manage-shift`.
2. Database creates a new shift UUID and stores tenant, outlet, terminal, staff, opening cash, and petty cash.
3. POS stores the returned shift ID in session.
4. POS order creation must include that active shift ID.
5. Database validates and locks the open shift before committing the order.
6. Current report reads only orders for `shift_id = API.session.shiftId`.
7. Close shift locks the shift, blocks pending Open Bills, computes totals by shift ID, inserts one immutable `shift_reports` row, and marks the shift closed.
8. POS clears current shift state after close.
9. History reads closed snapshots from `shift_reports`.

## Formula

Canonical cash formula remains:

```text
expected_cash = opening_cash + cash_collected + remaining_petty_cash
variance = actual_closing_cash - expected_cash
```

No financial formula was changed.

## Tests

Passed:

- `node --test scripts/pos-shift-isolation.test.mjs scripts/shift-report-schema.test.mjs scripts/pos-open-bill.test.mjs scripts/api-client-v2.test.mjs`
- `npm test` - 224 tests passed
- `npm run build`

## Live Verification

Migration live:

- `0049_shift_isolation_runtime_guard` applied successfully.
- Live function verification returned:
  - `create_requires_shift = true`
  - `create_locks_shift = true`
  - `shift_stores_terminal = true`
  - `close_blocks_open_bill = true`
- Live indexes exist:
  - `shifts_one_open_per_terminal`
  - `shifts_tenant_outlet_status_terminal_idx`
  - `shift_reports_tenant_outlet_ended_idx`

Deploy:

- Worker deployed: `https://nashtydeploy.zaidanberkuliah.workers.dev`
- Version ID: `1b3b6b9e-1b7a-4cc7-b054-201fc9aa8387`
- Uploaded changed assets:
  - `/pos/js/app.js`
  - `/api-client-v2.js`

Live asset checks:

- `/pos/js/app.js` contains active-shift current report logic.
- `/pos/js/app.js` contains `shift_reports` history query.
- `/pos/js/app.js` contains last seven closed settlement wording.
- `/api-client-v2.js` contains stale shift clearing and outlet-scoped open-shift loader.

## Shift A / Shift B Isolation Evidence

Automated regression checks assert:

- Current report uses `API.session.shiftId`, not today's date.
- Checkout requires an active shift.
- Session restore clears stale closed shift state.
- Recent settlement detail uses `shift_reports` snapshot values.
- Database command locks open shift before order creation.

Live read-only evidence for the last seven closed reports showed each `shift_reports.order_count` matched the current order rollup for the same `shift_id`.

## Seven Shift History Evidence

The deployed POS now queries:

```text
shift_reports
order by ended_at desc
limit 7
```

It no longer applies `started_at >= now - 7 days` on the cloud path.

Follow-up migration `0050_shift_history_read_rpc.sql` makes this rule authoritative server-side. `public.get_shift_history(limit, shift_id)` derives tenant/outlet from the authenticated terminal context, caps results at seven closed shifts, prefers immutable `shift_reports` snapshots, and labels legacy fallback rows as `report_status = 'reconstructed'`. The browser client now uses this RPC instead of direct unrestricted shift-report reads.

Live Supabase verification on 2026-07-18 confirmed migration `0050_shift_history_read_rpc` is applied.

## Risks / Follow-Up

Live read-only audit found pre-existing legacy open shifts with `terminal_device_id = null`; some contain orders and no close report. I did not auto-close or fabricate closing cash for those historical rows because that would create speculative financial snapshots. They should be reviewed and closed/repaired with owner-approved cash counts or an explicit historical repair policy.

## Deploy Status

Migration live: successful.

Cloudflare Worker deploy: successful.
