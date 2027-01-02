# Cost Management - Back Office Integration Audit

Tanggal audit: 2026-07-11  
Mode kerja: read-only audit repository; tidak ada perubahan kode, migration, database, deployment, atau integrasi Firebase.

## 1. Executive Summary

Cost Management yang ada saat ini tidak berdiri sendiri. Modul ini punya hard/shared dependency dengan Back Office pada entity menu/product dan HPP produk:

- Back Office, POS, dashboard, laporan produk, dan menu engineering menggunakan `products.cost`/`products.total_hpp` di SQLite atau `products.cost_amount` di Supabase sebagai sumber COGS dan margin.
- Cost Management menulis atau menyinkronkan data ke `products` melalui `CostService.addMenu/updateMenu/syncRecipeCost` di SQLite dan `public.cost_command('cost.saveMenu')` serta `public.recalculate_cost_recipes()` di Supabase.
- Inventory bahan Cost (`cost_bahan.stok` atau `cost_ingredients.stock_quantity`) tampak terpisah dari stok produk POS (`products.stock_qty` atau `products.stock_quantity`). POS tidak melakukan recipe explosion ke bahan saat order dibuat.
- Purchasing lengkap belum ditemukan. Yang ada adalah supplier sebagai field teks, harga beli bahan, price history, dan manual stock adjustment. Tidak ada purchase order, goods receipt, supplier invoice, approval purchase, atau hutang supplier yang terverifikasi.
- Firebase Cost app di `docs/cost-firebase` punya struktur dan logika costing sendiri (`bahan`, `recipes`, `menus`, `inventoriLogs`, `riwayatHarga`), tetapi belum ada bukti sinkronisasi production-grade ke SQL/Supabase `products`, `cost_ingredients`, `cost_recipes`, order reports, atau POS.

Rekomendasi tegas: jangan melakukan full replacement ke Firebase sampai mapping dan sinkronisasi dua arah terbukti. Pilihan paling aman saat ini adalah hybrid bertahap: SQL/Supabase tetap source of truth untuk product/menu, POS order, COGS report, dan stok produk; Firebase hanya boleh menjadi Cost UI/workbench atau sumber cost ingredient/recipe setelah ada worker/API sinkronisasi yang idempotent dan teruji.

## 2. Current Architecture Overview

Ada tiga implementasi Cost yang relevan:

1. SQLite/local Back Office Cost
   - Schema: `backoffice/backend/src/db/schema.sql:326-377`
   - API: `backoffice/backend/src/routes/costs.ts`
   - Service: `backoffice/backend/src/services/CostService.ts`

2. Supabase/cloud Cost
   - Base schema: `supabase/migrations/0011_crm_cost_schema.sql:44-64`
   - Cost parity and RPC: `supabase/migrations/0034_restore_cost_parity_rpc.sql`
   - Module API gateway: `supabase/functions/module-data/handler.ts:16-43`, `:67-79`

3. Firebase Cost source app
   - Firestore services: `docs/cost-firebase/src/lib/services.ts:9-13`
   - Firestore rules: `docs/cost-firebase/firestore.rules:5-12`
   - Types/formulas: `docs/cost-firebase/src/types/index.ts:37-188`

Back Office and POS source of truth for sellable menu remains SQL/Supabase `products`, not Firebase. This is reinforced by `docs/PROJECT_SOURCE_OF_TRUTH.md:178-180`, which states Cost manages HPP/margin and syncs menu cost into `products.unit_price` and `products.cost_amount`.

## 3. Cost Management Feature Inventory

| Feature | Implementasi Terverifikasi | Data/Entity | Bukti |
| --- | --- | --- | --- |
| Ingredient/bahan master | CRUD bahan | `cost_bahan`, `cost_ingredients`, Firebase `bahan` | `costs.ts:300-333`, `0034_restore_cost_parity_rpc.sql:160-186`, `services.ts:44-79` |
| Price history | Created on ingredient price change | `cost_riwayat_harga`, `cost_price_history`, Firebase `riwayatHarga` | `CostService.ts:107-116`, `0034_restore_cost_parity_rpc.sql:180-197`, `services.ts:68-78` |
| Recipe | CRUD recipe and HPP | `cost_recipes`, Firebase `recipes` | `CostService.ts:140-194`, `0034_restore_cost_parity_rpc.sql:237-267`, `services.ts:296-310` |
| Menu costing | Creates/updates sellable products | `products` plus `cost_recipes.is_menu` | `CostService.ts:213-294`, `0034_restore_cost_parity_rpc.sql:279-336` |
| Manual ingredient inventory | Manual masuk/keluar/adjust | `cost_bahan.stok`, `cost_inventory_logs`, Firebase `inventoriLogs` | `costs.ts:335-340`, `0034_restore_cost_parity_rpc.sql:205-222`, `services.ts:271-293` |
| Cost settings | JSON settings | `settings.key='cost.settings'`, Firebase `settings/global` | `costs.ts:223-240`, `0034_restore_cost_parity_rpc.sql:351-363`, `services.ts:16-40` |
| Reporting/export | Cost UI and Excel/PDF reports | Firestore/source app; SQL dashboard reads products | `SettingsPage.tsx:73-212`, `MenuPage.tsx:936-1040`, `FinancialCalculationService.ts:41-53` |

## 4. Back Office Feature Inventory Related to Cost

| Feature | Cost Relation | Bukti |
| --- | --- | --- |
| Product/menu CRUD | Stores price, cost/HPP, stock flags; may create Cost mirror in Supabase | `products.ts:151-195`, `products.ts:270-288`, `0027_backoffice_cost_product_sync.sql:14-79` |
| POS menu tree | Reads products and product cost | `menu.ts:84`, `menu.ts:195`, `menu.ts:386-388` |
| Dashboard KPI | Computes total COGS and gross profit from product cost | `dashboard.ts:98-111`, `FinancialCalculationService.ts:104-122` |
| Product report | Uses unit cost from product HPP/cost | `FinancialCalculationService.ts:279-300` |
| Menu engineering | Uses unit cost, profit margin, total profit | `FinancialCalculationService.ts:336-390`, `engineering.js:42-45`, `engineering.js:148-156` |
| POS stock | Uses product stock, not ingredient stock | `ProductService.ts:7-18`, `OrderService.ts:32-46`, `OrderService.ts:103` |
| Void/refund stock restoration | Restores product stock only | `OrderService.ts:275-279`, `0038_void_order_with_pin_command.sql:141-158` |

## 5. Feature Dependency Matrix

| Fitur | Back Office | Cost Management | Data/Entity | Source of Truth | Jenis Ketergantungan | Dampak Jika Cost Module Diganti |
| ----- | ----------- | --------------- | ----------- | --------------- | -------------------- | ------------------------------- |
| Product/menu price | CRUD product/menu, POS reads | Cost menu save can write sale price | `products.price` / `products.unit_price` | SQL/Supabase `products` | Shared data dependency | POS menu price can drift unless Firebase syncs to SQL |
| Product HPP/COGS | Reports read HPP | Cost computes and writes HPP | `products.cost`, `total_hpp`, `cost_amount` | SQL/Supabase `products`, fed by Cost | Hard dependency for accurate reports | Dashboard/report COGS and menu engineering become wrong/stale |
| Recipe item composition | Not used by POS | Cost stores recipe items | `cost_recipes.items_json` / `items` | Cost tables or Firestore | Soft dependency | Cost detail/report lost; POS still sells products |
| Ingredient master | Not used by POS | Cost owns | `cost_bahan`, `cost_ingredients`, Firebase `bahan` | Cost | No dependency for POS, hard for Cost | Cost formulas and price history unavailable |
| Ingredient stock | Not used by POS | Manual adjustment | `cost_bahan.stok`, `cost_inventory_logs`, `inventoriLogs` | Cost | Soft dependency | Ingredient inventory report lost; POS product stock unaffected |
| Product stock | POS/backoffice handles | Not recipe-based | `products.stock_qty`, `products.stock_quantity` | Back Office/POS SQL | No dependency on Cost ingredient inventory | Must retain in SQL; Firebase Cost cannot replace this alone |
| Supplier | Not modeled as entity | Text field on ingredient | `supplier` text | Cost ingredient record | Soft dependency | Supplier metadata lost unless mapped |
| Category/menu category | Back Office categories | Cost categories/settings and menu category | `categories`, `settings cost.categories.*`, Firebase `kategori` | Mixed | Duplicated responsibility | Category drift likely |
| Tax/service charge | Back Office/POS settings | Cost platform/payment fee settings only | `settings`, outlet fee fields | Back Office/POS SQL | No dependency | Cost migration should not change POS tax/SC |
| Reports/dashboard | Reads orders and products | Supplies product HPP | `orders`, `order_items`, `products` | SQL/Supabase | Hard dependency for COGS | Financial reports degrade to zero/fallback costs |

## 6. Shared Data and Source of Truth Matrix

| Entity | Dibaca Oleh | Ditulis Oleh | Lokasi Data | Tipe Data | Source of Truth | Risiko Migrasi |
| ------ | ----------- | ------------ | ----------- | --------- | --------------- | -------------- |
| Product/menu | POS, Back Office, Dashboard, Cost menu list | Back Office product CRUD, Cost menu save, Supabase trigger | `products` SQLite/Supabase | Master | SQL/Supabase | High: POS cannot rely on Firestore without API rewrite |
| Product cost/HPP | Reports, dashboard, menu engineering, Cost menu | CostService/RPC, Back Office product CRUD | `products.cost/total_hpp`, `products.cost_amount` | Calculated snapshot | SQL/Supabase product snapshot | Critical: reports break or drift |
| Cost ingredient | Cost UI/API | Cost UI/API | `cost_bahan`, `cost_ingredients`, Firebase `bahan` | Master | Cost system chosen | Medium: mapping and IDs differ |
| Recipe | Cost UI/API | Cost UI/API | `cost_recipes`, Firebase `recipes` | Calculated/master hybrid | Cost system chosen | High: nested recipe formulas must match |
| Ingredient price history | Cost UI/API | Ingredient price update | `cost_riwayat_harga`, `cost_price_history`, Firebase `riwayatHarga` | Audit log | Cost system chosen | Medium: immutability/audit metadata mismatch |
| Ingredient inventory log | Cost UI/API | Manual Cost adjustment | `cost_inventory_logs`, Firebase `inventoriLogs` | Audit log | Cost system chosen | Medium: not POS-critical but operationally useful |
| Orders/order items | POS, reports, dashboard | POS order commands | `orders`, `order_items` | Transaction | SQL/Supabase | Critical: should remain SQL |
| Refunds/voids | POS/reporting | Reverse order commands | `refunds`, `refund_items`, payments negative local | Transaction/audit | SQL/Supabase | Critical: stock/report consistency |
| Settings cost | Cost UI/API | Cost settings UI/API | `settings.cost.settings`, Firebase `settings/global` | Config | Mixed | Medium: formula differences/drift |
| Categories | POS/backoffice/cost | Back Office and Cost | `categories`, `settings cost.categories.*`, Firebase `kategori` | Master/config | Mixed | High: duplicated ownership |

## 7. Database Entity Inventory

| Entity | Fungsi | Read | Write | PK/FK | Source of Truth | SQL wajib dipertahankan? |
| --- | --- | --- | --- | --- | --- | --- |
| `products` | Sellable menu, price, HPP snapshot, product stock | POS, Back Office, Cost, reports | Back Office, Cost | PK `id`, FK category | SQL/Supabase | Ya |
| `categories` | Product/menu categories | POS, Back Office, Cost | Back Office, Cost menu/category | PK `id`, tenant | SQL/Supabase | Ya |
| `orders` | POS transaction header | POS, Back Office, reports | POS commands | PK `id`, FK outlet/staff/shift | SQL/Supabase | Ya |
| `order_items` | Sold product lines | POS, reports, COGS | POS commands | FK order/product | SQL/Supabase | Ya |
| `order_item_modifiers` | Modifier/add-on selection | POS/KDS/reports | POS commands | FK order item | SQL/Supabase | Ya |
| `payments` | Payments/refund local representation | POS/reports | POS/refund | FK order | SQL/Supabase | Ya |
| `refunds`, `refund_items` | Cloud reversal records | POS/reporting | reverse/void RPC | FK order/product | SQL/Supabase | Ya |
| `stock_movements` | Product stock audit in Supabase | POS/reversal | create/void RPC | FK product/order item | SQL/Supabase | Ya |
| `cost_bahan` | SQLite ingredient | Cost | Cost | PK only in schema | Current SQLite Cost | Optional if Supabase/Firebase replaces local Cost |
| `cost_ingredients` | Supabase ingredient | Cost RPC | Cost RPC | PK `id`, tenant | Current Supabase Cost | Needed unless Firebase becomes authoritative with sync |
| `cost_recipes` | Recipe/menu costing; menu mirror | Cost, product sync | Cost, product trigger | PK `id`, tenant | Current Supabase Cost + product mirror | Needed for SQL-based Cost/report parity |
| `cost_price_history` | Ingredient price audit | Cost | Cost price update | FK ingredient | Current Cost | Needed for audit unless migrated |
| `cost_inventory_logs` | Ingredient inventory log | Cost | Cost adjustStock | FK ingredient | Current Cost | Optional for POS, useful for operation |
| `settings` | POS, Back Office, Cost settings | All modules | Settings APIs | unique tenant/outlet/key | SQL/Supabase | Ya |
| Firestore `bahan` | Firebase ingredient | Firebase Cost | Firebase Cost | doc id only | Firebase Cost app | Belum dapat mengganti SQL tanpa mapping |
| Firestore `menus` | Firebase menu costing | Firebase Cost | Firebase Cost | doc id only | Firebase Cost app | Belum dapat mengganti `products` |
| Firestore `recipes` | Firebase recipe | Firebase Cost | Firebase Cost | doc id only | Firebase Cost app | Bisa jadi Cost source setelah sync |
| Firestore `inventoriLogs` | Firebase ingredient stock log | Firebase Cost | Firebase Cost | doc id only | Firebase Cost app | Tidak cukup untuk POS stock |

Data local/offline:

- POS menyimpan session dan menu cache di `localStorage` (`pos/frontend/js/app.js:434-467`).
- POS offline orders disimpan di IndexedDB `offline_orders` dan disinkronkan via `API.orders.create` (`pos/frontend/js/sync-manager.js:2-21`, `:118-137`).
- Back Office auth/dark mode memakai `localStorage` (`shared/auth.js`, `backoffice/frontend/js/utils.js`).

## 8. API, Service, and Data Flow Mapping

```text
Back Office Product Form
-> /api/products or cloudModule('backoffice.saveProduct')
-> products
-> trigger sync_product_cost_recipe or product cost fields
-> Cost menu mirror / reports
```

```text
Cost Menu Save
-> /api/costs/menu or module-data action cost.saveMenu
-> products + cost_recipes
-> POS menu, dashboard COGS, product report, menu engineering
```

```text
Cost Ingredient Price Update
-> /api/costs/bahan or cost.updateIngredientPrice
-> cost_bahan/cost_ingredients + price history
-> recalculate recipes/menus
-> update products cost snapshot
-> Back Office reports use updated HPP
```

```text
POS Order
-> OrderService.createOrder or create_order_command
-> orders + order_items + payments
-> decrement products stock if stock tracking
-> reports calculate COGS from products HPP snapshot
```

```mermaid
flowchart LR
  BO["Back Office Product/Menu"] --> PROD["products"]
  COST["Cost Ingredients/Recipes"] --> REC["cost_recipes"]
  REC --> PROD
  POS["POS Orders"] --> OI["order_items"]
  POS --> ORD["orders"]
  PROD --> POSMENU["POS Menu"]
  PROD --> REP["Dashboard, Product Report, Menu Engineering"]
  OI --> REP
  ING["cost_ingredients / cost_bahan"] --> REC
  ING --> ILOG["cost_inventory_logs / price history"]
  FB["Firestore Cost App"] -. no verified sync .-> PROD
```

## 9. POS Transaction Impact

POS transaction flow affects product stock and financial reports, not ingredient stock:

- SQLite local order creation checks product availability and deducts `products.stock_qty` through `ProductService.deductStock()` (`OrderService.ts:32-46`, `:103`; `ProductService.ts:24-37`).
- Supabase `create_order_command` checks `products.stock_quantity` and deducts it, then writes `stock_movements` (`0005_create_order_command.sql:210-221`, `:331-340`).
- Void restores product stock in local and cloud paths (`OrderService.ts:275-279`, `0038_void_order_with_pin_command.sql:141-158`).
- Refund in local path records negative payment and point reversal, but does not restore product stock unless full void path is used (`OrderService.ts:289-329`).
- No verified code explodes recipes into ingredient deductions when POS order is created.

Dampak jika Cost diganti:

- POS tetap bisa membuat order jika `products` tetap tersedia.
- COGS/reporting akan salah jika `products.cost/total_hpp/cost_amount` tidak disinkronkan dari sistem Cost baru.
- Ingredient inventory Cost tidak otomatis mencerminkan sales POS hari ini; migration ke Firebase tidak mengubah itu kecuali fitur recipe explosion baru dibuat nanti.

## 10. Inventory and Purchasing Impact

Inventory:

- Product stock is Back Office/POS-owned through `products.stock_qty` local or `products.stock_quantity` cloud.
- Ingredient stock is Cost-owned through manual update/adjustment: local `costs.ts:335-340`, Supabase `0034_restore_cost_parity_rpc.sql:205-222`, Firebase `services.ts:271-293`.
- There is no verified transfer antar-outlet/lokasi, stock opname workflow, waste/spoilage entity, warehouse/storage location, or recipe-based depletion.

Purchasing:

- No purchase order, purchase item, goods receipt, supplier invoice, payable, purchase approval, or supplier master table was found in audited code paths.
- Supplier exists as text field on ingredient (`schema.sql:338`, `0011_crm_cost_schema.sql:48`, Firebase `Bahan.supplier` at `types/index.ts:46`).
- Purchase price is ingredient price (`harga_beli`/`purchase_price`/`hargaBeli`) and price changes log into history.

## 11. Recipe, COGS, and Margin Calculation Analysis

Verified formulas:

- Local ingredient unit price: `hargaBeli / (qtyBeli * yieldPct)` in `costs.ts:14-22`; Firebase equivalent in `types/index.ts:168-170`.
- Supabase recipe recalculation:
  - Ingredient cost: `purchase_price / purchase_quantity / yield_ratio * qty`.
  - Nested recipe cost: `sub.hpp_total / sub.yield_total * qty`.
  - Evidence: `0034_restore_cost_parity_rpc.sql:42-50`, `:62-83`.
- Local product sync:
  - `products.total_hpp = hpp_bahan + overhead + labor + biaya_lain`
  - `products.margin = price - total_hpp`
  - Evidence: `CostService.ts:199-210`, `:257-280`.
- Supabase product sync:
  - `products.cost_amount = cost_recipes.hpp_total`
  - `products.unit_price = cost_recipes.sale_price`
  - Evidence: `0034_restore_cost_parity_rpc.sql:89-93`.
- Back Office COGS:
  - Local uses `quantity * COALESCE(NULLIF(p.total_hpp,0), NULLIF(p.cost,0),0)`.
  - Evidence: `FinancialCalculationService.ts:41-53`, `:104-122`, `:279-300`, `:336-347`.
- Cloud frontend fallback:
  - If product cost is missing, `api-client-v2.js` falls back to `45%` of price (`api-client-v2.js:598-602`, `:678`), which is a risk for reporting accuracy.

## 12. Reporting Dependencies

Reports depending on Cost/HPP:

- Dashboard KPI: `totalCogs`, `grossProfit` from product cost (`dashboard.ts:98-111`).
- Product report: product revenue, unit cost, estimated profit (`FinancialCalculationService.ts:279-300`).
- Menu engineering: unit cost, profit margin, total profit, classification (`FinancialCalculationService.ts:336-390`).
- POS daily report currently focuses sales/refund/products sold and does not calculate ingredient consumption (`pos/frontend/js/app.js:196-220`).
- Cost Firebase export/report covers menu HPP, margin, recipe HPP, item contribution, settings (`SettingsPage.tsx:73-212`).

Reports likely to break or drift if Cost is replaced without SQL sync:

- Back Office dashboard gross profit/COGS.
- Product profitability.
- Menu engineering matrix.
- Any Cost UI report depending on recipes/ingredients if old Cost tables are abandoned without migration.

## 13. Duplicate Data and Duplicate Responsibility Findings

1. High - Product/menu cost ownership is duplicated.
   - Files: `CostService.ts:213-294`, `products.ts:151-288`, `0027_backoffice_cost_product_sync.sql:14-79`.
   - Entity: `products`, `cost_recipes`.
   - Problem: Back Office product CRUD and Cost menu save can both write price/cost snapshots.
   - Impact: Product HPP can drift depending on latest writer.
   - Recommendation: Define one source of truth for menu HPP; keep `products` as POS/report snapshot.

2. High - Category ownership is mixed.
   - Files: `costs.ts:242-298`, `CostService.ts:12-30`, `0034_restore_cost_parity_rpc.sql:365-414`.
   - Entity: `categories`, `settings cost.categories.*`, Firestore `kategori`.
   - Problem: Cost category groups and Back Office product categories are not one clean model.
   - Impact: Migration can duplicate or orphan categories.
   - Recommendation: Map menu categories to SQL `categories`; keep ingredient/recipe categories separate or namespaced.

3. Medium - Firebase Cost has independent collections with no verified SQL bridge.
   - Files: `docs/cost-firebase/src/lib/services.ts:9-13`, `firestore.rules:5-12`.
   - Entity: Firestore `menus`, SQL `products`.
   - Problem: Firebase can calculate HPP but Back Office/POS do not read it.
   - Impact: Full replacement would leave POS/reporting stale.
   - Recommendation: Build and test idempotent sync worker before migration decision.

4. Medium - Local and Supabase Cost schemas differ.
   - Files: `schema.sql:326-377`, `0011_crm_cost_schema.sql:44-64`.
   - Problem: Naming and numeric semantics differ (`harga_beli` vs `purchase_price`, pct vs bps, SQLite real vs integer rupiah).
   - Impact: Migration needs explicit transformation rules.
   - Recommendation: Create mapping and reconciliation tests before data movement.

5. Low - Some docs mention `subRecipes`/`dishes`, but current Firebase services use `recipes`/`menus`.
   - Files: `README.md:92-101`, `services.ts:9-13`.
   - Problem: Documentation does not fully match current implementation.
   - Impact: Migration planning could map non-current collections.
   - Recommendation: Verify live Firestore collections before final decision.

## 14. Migration Risks

- Critical: If Firebase becomes the only Cost source without updating SQL `products.cost_amount`/`total_hpp`, Back Office financial reports will show stale, zero, or fallback COGS.
- Critical: POS cannot depend on Firestore `menus` without rewriting menu loading, order validation, product IDs, stock, modifiers, and order item FK behavior.
- High: Dual-write race conditions between Back Office product CRUD, Cost save menu, Supabase trigger, and Firebase sync can overwrite price/HPP.
- High: ID mismatch between Firestore doc ids and SQL UUID product/recipe ids can break mapping.
- High: Category duplication between SQL categories and Firebase `kategori`.
- Medium: Price history immutability differs across implementations.
- Medium: Firebase rules currently allow any authenticated user to write most Cost collections (`firestore.rules:5-12`); role/tenant isolation is not visible in rules.
- Medium: Offline POS orders sync later through SQL order API; Firebase Cost will not see those sales unless there is a transaction/event bridge.

## 15. Missing Information About the Firebase System

Belum dapat diverifikasi:

- Live Firestore collection names, document counts, indexes, and actual production data shape.
- Whether Firebase Cost doc ids match SQL product/recipe/ingredient ids.
- Whether there is any external worker already syncing Firestore Cost to Supabase `products` and `cost_*`.
- Firebase Auth roles/tenant isolation beyond `request.auth != null`.
- Handling of modifiers, bundled products, products without recipe, outlet-specific prices, and product stock.
- Whether Firebase has purchase order, goods receipt, waste, stock opname, or supplier invoice modules not present in this repo.
- Reconciliation strategy for current SQL `products.cost_amount` and Firebase `menus.totalHpp`.

## 16. Scenario Comparison

### Scenario A - Keep Current System

Kelebihan:

- Back Office/POS/reporting already consume SQL product cost snapshots.
- Cost recalculation in Supabase is server-side and updates `products`.
- No new consistency boundary.

Kekurangan/technical debt:

- Duplicate ownership remains between Back Office product CRUD and Cost menu.
- Purchasing and true ingredient depletion are incomplete.
- Local SQLite and Supabase Cost implementations differ.

Risiko operasional:

- HPP can drift if operators update product cost directly in Back Office and recipe in Cost separately.

### Scenario B - Replace With Firebase Cost

Yang bisa langsung digunakan:

- Firebase ingredient, recipe, menu costing, settings, price history, inventory logs, and reports in the source app.

Yang perlu transformasi:

- `bahan` -> `cost_ingredients`
- `recipes` -> `cost_recipes` non-menu
- `menus` -> `products` + `cost_recipes.is_menu`
- `riwayatHarga` -> `cost_price_history`
- `inventoriLogs` -> `cost_inventory_logs`

Risiko:

- Firebase cannot be concluded as full replacement from repo evidence alone.
- POS and reports need SQL snapshots or rewritten API.
- No verified Firebase handling of POS stock, modifiers, refunds, or order-driven COGS.
- No verified consistency guard against data drift.

### Scenario C - Hybrid

Recommended direction:

- Firebase can be Cost workbench/source for ingredient/recipe calculations only after sync is built.
- SQL/Supabase keeps `products`, `orders`, `order_items`, stock, reports, and product HPP snapshots required by POS/Back Office.
- Sync path should write `products.cost_amount`, `products.unit_price`, and `cost_recipes` snapshots from Firebase with idempotency and audit events.

Keuntungan:

- POS and reports remain stable.
- Firebase Cost UX can be used without forcing immediate backend replacement.

Kompleksitas:

- Requires mapping tables, sync worker, reconciliation jobs, conflict rules, and monitoring for drift.

## 17. Recommendation

Do not replace the current Cost Management module fully yet.

The safest path is:

1. Keep SQL/Supabase `products` as the source of truth for POS-visible menu, selling price, product stock, and reportable COGS snapshot.
2. Keep current Cost module active until Firebase data shape and sync behavior are verified.
3. If Firebase is desired, use hybrid first: Firebase may own ingredient/recipe authoring, but every approved menu cost must sync into SQL `products.cost_amount` and `cost_recipes`.
4. Do not move POS order, product stock, refunds, or Back Office reports to Firebase in this phase.

Data/features that must not be lost:

- Product/menu IDs used by POS orders.
- `products.cost_amount` / `products.total_hpp` historical meaning for reports.
- `orders`, `order_items`, `payments`, `refunds`, `stock_movements`.
- Existing recipe item compositions and price history.
- Product stock and modifier relationships.

## 18. Required Next Steps Before Final Decision

1. Export live Firestore schema and sample documents for `bahan`, `recipes`, `menus`, `kategori`, `riwayatHarga`, `inventoriLogs`, and `settings/global`.
2. Build an entity mapping document: Firestore doc id -> SQL UUID for product, ingredient, recipe, and category.
3. Reconcile HPP for a sample of menus between Firebase `menus.totalHpp`, Supabase `products.cost_amount`, and `cost_recipes.hpp_total`.
4. Decide conflict ownership: who wins when Back Office product price/cost and Firebase menu HPP differ.
5. Add a read-only sync dry-run that reports drift without writing.
6. Verify role/tenant isolation in Firebase rules before allowing production writes.
7. Define rollback: SQL snapshots must remain enough for POS/reporting if Firebase is unavailable.
8. Only after the above, consider write integration or migration.
