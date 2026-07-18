# Cost Firestore to Supabase Migration Report

Status: `SUCCESS`

Tanggal eksekusi: `2026-07-11`

## Scope

- Firebase source project: `nashty-cost`
- Firestore database: `(default)`
- Supabase target tenant: `062b7464-1fa0-520d-a58b-85b96ae18674`
- Firebase mode: read-only. Tidak ada create, update, delete, rules/index/configuration change, Auth mutation, atau deploy Firebase.
- Supabase mode: dry-run default; write hanya dilakukan setelah explicit `--execute`.

## Credential Separation

Credential lokal yang terdeteksi:

| Purpose | Path | Project ID | Client email |
| --- | --- | --- | --- |
| CRM | `C:\Users\zaidu\OneDrive\Documents\nashtydeploy\nashty-crm-firebase-adminsdk-fbsvc-0b95cf1ee2.json` | `nashty-crm` | `firebase-adminsdk-fbsvc@nashty-crm.iam.gserviceaccount.com` |
| Cost | `C:\Users\zaidu\OneDrive\Documents\nashtydeploy\nashty-cost-firebase-adminsdk-fbsvc-7434feeca6.json` | `nashty-cost` | `firebase-adminsdk-fbsvc@nashty-cost.iam.gserviceaccount.com` |

Sebelumnya `scripts/migrate-cost-firestore-to-supabase.mjs` memakai generic `FIREBASE_SERVICE_ACCOUNT_PATH`, dan `.env` lokal mengarahkannya ke credential CRM. Itu membuat salah-project menjadi akar masalah yang masuk akal untuk error 429, karena Cost migration berpotensi mengambil project CRM yang kuotanya sudah exceeded.

Perbaikan:

- `.env.example` menambahkan placeholder eksplisit `FIREBASE_CRM_CREDENTIALS_PATH`, `FIREBASE_COST_CREDENTIALS_PATH`, `FIREBASE_CRM_PROJECT_ID`, dan `FIREBASE_COST_PROJECT_ID`.
- Cost migration hanya memakai `FIREBASE_COST_CREDENTIALS_PATH` dan `FIREBASE_COST_PROJECT_ID`.
- Tidak ada fallback ke `GOOGLE_APPLICATION_CREDENTIALS`, `applicationDefault()`, atau default Firebase app.
- Firebase Admin diinisialisasi dengan named app `cost-firestore-migration`.
- Sebelum Firestore dibaca, script memvalidasi `serviceAccount.project_id === FIREBASE_COST_PROJECT_ID`.

Script/worker credential usage audit:

| File | Credential/project variables | Purpose |
| --- | --- | --- |
| `scripts/migrate-cost-firestore-to-supabase.mjs` | `FIREBASE_COST_CREDENTIALS_PATH`, `FIREBASE_COST_PROJECT_ID` | Cost Firestore migration only |
| `scripts/audit-firestore-database.ts` | `FIREBASE_SERVICE_ACCOUNT_PATH` | Legacy/manual Firestore audit tooling |
| `scripts/crm-transaction-auto-sync.ts` | `FIREBASE_SERVICE_ACCOUNT_PATH` | CRM transaction sync tooling |
| `scripts/firebase-transaction-sync-poc.ts` | `FIREBASE_SERVICE_ACCOUNT_PATH` | CRM transaction sync POC |
| `scripts/sync-firebase-customers-to-supabase.ts` | `FIREBASE_SERVICE_ACCOUNT_PATH` | Firebase customer to Supabase CRM/member sync |
| `supabase/functions/crm-transaction-sync-worker/*` | `FIREBASE_PROJECT_ID` | CRM transaction sync worker |
| `supabase/functions/firebase-customers-sync-worker/*` | `FIREBASE_PROJECT_ID` | Firebase customer sync worker |
| `docs/cost-firebase/src/lib/firebase.ts`, `docs/nashty-cost-main/src/lib/firebase.ts` | `VITE_FIREBASE_PROJECT_ID` | Frontend Firebase client config examples |

The CRM/generic configurations above were left intact. Only the Cost migration script was isolated to explicit Cost variables.

## Firebase Source Counts

Smoke test read-only berhasil membaca maksimal 1 dokumen dari `settings`:

- Credential path: `C:\Users\zaidu\OneDrive\Documents\nashtydeploy\nashty-cost-firebase-adminsdk-fbsvc-7434feeca6.json`
- Project ID aktual: `nashty-cost`
- Service account email: `firebase-adminsdk-fbsvc@nashty-cost.iam.gserviceaccount.com`
- Firebase app: `cost-firestore-migration`
- Docs read: 1, sample id `global`

Full source read:

| Collection | Count |
| --- | ---: |
| `bahan` | 120 |
| `kategori` | 27 |
| `menus` | 71 |
| `recipes` | 40 |
| `riwayatHarga` | 1 |
| `settings` | 1 |
| `users` | 3 |

Firebase MCP audit attempt was blocked by HTTP 403 `serviceusage.services.use`; source reads were performed by the explicit Cost Admin SDK credential above.

## Supabase Changes

Applied migrations:

- `supabase/migrations/0051_cost_firestore_migration_safety.sql`
- `supabase/migrations/0052_cost_product_sync_numeric_precision.sql`

Main schema additions/changes:

- Cost numeric precision columns for HPP/internal fields.
- `cost_recipes.commission_breakdown jsonb`.
- `cost_price_history.delta_percent numeric`.
- `products.cost_amount numeric`.
- New audit/control tables: `migration_runs`, `raw_firebase_documents`, `firebase_id_mappings`, `cleanup_audit`, `cost_recipe_products`.
- Product cost sync trigger updated to preserve numeric HPP precision.

## Migration Result

Actual command executed with `--execute` after successful smoke test and dry-run.

- Migration run id: `aa6d01f4-f2c3-4c38-81ef-958b7f3ce182`
- Supabase `migration_runs.status`: `success`
- Source project recorded: `nashty-cost`
- Target tenant recorded: `062b7464-1fa0-520d-a58b-85b96ae18674`
- CRM checksum unchanged: `true`

Migrated/reconciled counts:

| Artifact | Count |
| --- | ---: |
| Raw Firebase archive docs | 263 |
| Firebase ID mappings | 303 |
| `cost_ingredients` mappings | 120 |
| `cost_recipes` mappings | 111 |
| `products` mappings | 71 |
| `cost_price_history` mappings | 1 |
| `cost_recipe_products` links | 71 |
| Unresolved recipe/product references | 0 |

Cleanup was tenant-scoped soft-delete only:

| Table | Soft-deleted dummy rows |
| --- | ---: |
| `products` | 5 |
| `categories` | 1 |
| `cost_recipes` | 23 |

CRM/Firebase-derived data was preserved. CRM tables checked: `crm_customers`, `crm_transactions`, `crm_rewards`, `crm_point_transactions`, `crm_reviews`, `crm_transaction_sync`, and Firebase-derived `members`.

Precision verification sample:

- `Aren Coffee` legacy id `17eD5nDgh0H0K4ADqcsX`
- `cost_recipes.hpp_total`: `5929.5760`
- `products.cost_amount`: `5929.5760`

## Dry-Run And Warnings

Final dry-run without `--execute` still works and performs no Supabase writes. It reports `PARTIAL_SUCCESS` only because 3 Firebase `users` documents are archived as raw documents and intentionally not converted into Supabase Auth users.

Warnings:

- `3 Firebase users archived only; Supabase Auth users are not created.`

## Validation

Passed:

```bash
npm test
npm run build
FIREBASE_READ_ONLY=true node scripts/migrate-cost-firestore-to-supabase.mjs --smoke-test
FIREBASE_READ_ONLY=true node scripts/migrate-cost-firestore-to-supabase.mjs
```

Results:

- `npm test`: 229 passed, 0 failed.
- `npm run build`: static site assembled at `C:\Users\zaidu\OneDrive\Documents\nashtydeploy\deploy`.
- Smoke test: `SUCCESS`, read-only, project `nashty-cost`.
- Final dry-run: no writes, project `nashty-cost`, warning only for archived Firebase users.

## Rollback

Rollback artifact is generated at:

- `migration-artifacts/cost-firestore-supabase/rollback.sql`

Rollback only targets Supabase migration rows/soft-deletes using audit data. It does not write to Firebase.
