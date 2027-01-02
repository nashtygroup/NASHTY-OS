# NASHTY Financial and Operational Formulas

Last updated: 2026-07-18

This document is the reference for every calculation that affects POS, KDS, Backoffice, CRM, and Cost. Supabase/PostgreSQL is the production source of truth. SQLite/Express mirrors these formulas for local development and rollback.

Money is stored as integer rupiah in Supabase (`bigint`). Rates in order creation use basis points in Supabase (`1100` = 11%). UI percentages are display/input only.

## Definitions

| Term | Formula | Source Variables | Stored In | Used By |
|---|---:|---|---|---|
| Item subtotal | `round(product_unit_price * quantity)` | `products.unit_price`, cart item `quantity` | `order_items.subtotal` | POS, KDS ticket display, Backoffice product reports |
| Modifier subtotal | `round(modifier_unit_price * modifier_quantity)` | `modifier_options.unit_price`, modifier `quantity` | `order_item_modifiers.unit_price`, implicit subtotal | POS order creation, order detail |
| Order gross sales / subtotal | `sum(item_subtotal + modifier_subtotal)` | `order_items`, `order_item_modifiers` | `orders.subtotal` | POS receipt, dashboard Gross Sales, reports |
| Discount | `min(requested_discount, subtotal)` | POS discount input, `orders.subtotal` | `orders.discount` | POS receipt, Net Sales, reports |
| Tax | `round((subtotal - discount) * tax_rate_bps / 10000)` | `outlets.tax_rate_bps`, `outlets.tax_enabled` | `orders.tax` | POS receipt, shift report, dashboard |
| Service charge | `round((subtotal - discount) * service_charge_rate_bps / 10000)` | `outlets.service_charge_rate_bps`, `outlets.service_charge_enabled` | `orders.service_charge` | POS receipt, shift report, dashboard |
| Order total / booked sales | `subtotal - discount + tax + service_charge` | `orders.subtotal`, `orders.discount`, `orders.tax`, `orders.service_charge` | `orders.total` | POS payment validation, receipt, Backoffice revenue, CRM spending |
| Payment net amount | `payment.amount - payment.change_amount` | POS payment tender and change | `payments.amount`, `payments.change_amount` | Shift payment breakdown, expected cash |
| Payment status | `paid if sum(payment_net_amount) == order.total` | `payments`, `orders.total` | `orders.payment_status` | POS history, reports, CRM sync |

## POS Checkout

Authoritative path: `public.create_order_command` in `supabase/migrations/0005_create_order_command.sql`.

Local fallback path: `backoffice/backend/src/services/OrderService.ts`.

1. The browser sends product IDs, modifier option IDs, quantities, discount, customer info, and payments.
2. The server ignores client totals and recomputes from database prices.
3. Payment total must equal the recomputed order total:

```text
payment_total = sum(payment.amount - payment.change_amount)
payment_total must equal order.total
```

Variable sources:

| Variable | Source | Notes |
|---|---|---|
| `product_unit_price` | `products.unit_price` in Supabase; `products.price` in SQLite | Product price at order time |
| `modifier_unit_price` | `modifier_options.unit_price` in Supabase; `price_adjustment` locally | Modifier price at order time |
| `quantity` | POS cart item input | Supabase allows up to 3 decimals |
| `tax_rate_bps` | `outlets.tax_rate_bps` | Zero when tax disabled |
| `service_charge_rate_bps` | `outlets.service_charge_rate_bps` | Zero when service charge disabled |
| `discount` | POS discount input | Capped at subtotal |

Feature consumers:

- POS receipt and order history.
- KDS item queue and order number display.
- Backoffice dashboard and reports.
- CRM customer total spent and points.
- Shift reports and payment reconciliation.

## Refunds and Voids

Authoritative paths:

- Refund/void ledgers: `public.refunds`, `public.refund_payments`, `public.refund_items`.
- Net order helper: `public.pos_order_net_total`.
- CRM refund sync trigger: `public.sync_crm_customer_on_pos_refund`.

| Term | Formula | Source Variables | Used By |
|---|---:|---|---|
| Order net after refund | `max(order.total - sum(refunds.amount), 0)` | `orders.total`, `refunds.amount` | CRM projected spending, refund-aware reports |
| Payment refund allocation | `sum(refund_payments.amount) == refunds.amount` | `refund_payments`, `refunds` | Payment reconciliation |
| Full refund | `total_refunded >= order.total` | `refunds.amount`, `orders.total` | Order payment status, CRM points reversal |
| Proportional point reversal | `floor(original_points * total_refunded / order.total)` | Original earn points, total refunds | CRM points ledger |
| Void stock return | `quantity_delta = +order_item.quantity` | `order_items.quantity` | Inventory/stock movements |

Void sales are excluded from revenue reports when `order_status in ('voided', 'cancelled')`.

## Shift and Z Report

Authoritative paths: `public.manage_shift_command`, `public.shift_reports`, and the outlet-scoped `public.get_shift_history` read RPC.

Every cloud POS order must reference an open shift for the same tenant, outlet, staff, and—when the shift is terminal-bound—terminal device. Order creation locks that shift row before inserting the order. Current reports are always scoped by `orders.shift_id`; they must never fall back to all orders from the same calendar day.

| Term | Formula | Source Variables | Stored In | Used By |
|---|---:|---|---|---|
| Shift gross sales | `sum(orders.subtotal)` for non-void orders in shift | `orders.subtotal`, `orders.shift_id` | `shift_reports.gross_sales` | POS close report, Backoffice Z report |
| Total discount | `sum(orders.discount)` | `orders.discount` | `shift_reports.total_discount` | Z report |
| Total tax | `sum(orders.tax)` | `orders.tax` | `shift_reports.total_tax` | Z report |
| Total service charge | `sum(orders.service_charge)` | `orders.service_charge` | `shift_reports.total_service_charge` | Z report |
| Booked sales | `sum(orders.total)` for non-void orders | `orders.total` | `shift_reports.booked_sales` | Z report |
| Refund total | `sum(refunds.amount where kind = 'refund')` | `refunds` linked to shift orders | `shift_reports.refund_total` | Z report |
| Void total | `sum(refunds.amount where kind = 'void')` | `refunds` linked to shift orders | `shift_reports.void_total` | Z report |
| Payment breakdown | `sum((payment.amount - payment.change_amount) - refund_payment.amount) by method` | `payments`, `refund_payments` | `shift_reports.payment_breakdown` | POS close modal, Backoffice |
| Net collected | `sum(payment_breakdown values)` | `payment_breakdown` | `shift_reports.net_collected` | Z report |
| Cash collected | `payment_breakdown['tunai']` | `payment_breakdown` | derived | Expected cash |
| Expected cash | `opening_cash + cash_collected + remaining_petty_cash` | `shifts.opening_cash`, payment breakdown, `shifts.petty_cash` | `shift_reports.expected_cash`, `shifts.expected_cash` | Cash close variance |
| Variance | `closing_cash - expected_cash` | Cash count input, expected cash | `shift_reports.variance`, `shifts.variance` | POS close report |

Important: `petty_cash` is remaining cash-change float at close. If cash is removed during the shift through `adjustPettyCash`, the shift stores the remaining amount, not the original amount.

Closed-shift history returns at most the latest seven shifts. It uses immutable `shift_reports` values when a close snapshot exists; legacy closed shifts without a snapshot are labeled `report_status = 'reconstructed'` and derive operational totals from rows tied to the same `shift_id`.

## Backoffice Dashboard and Reports

Local service: `FinancialCalculationService`.

Cloud read model: `api-client-v2.js` derives equivalent summaries from Supabase reads.

| Metric | Formula | Source Variables | Feature |
|---|---:|---|---|
| Gross Sales | `sum(orders.subtotal)` | Paid, non-void orders | Dashboard KPI, Sales report |
| Net Sales | `sum(orders.subtotal - orders.discount)` for sales-analysis reports | Paid, non-void orders | Backoffice KPI growth, sales by order type |
| Total Collected | `sum(orders.total)` or refund-adjusted payment net where available | Paid, non-void orders/payments | Dashboard, POS report |
| Average Order Value | `avg(orders.subtotal - orders.discount)` | Paid, non-void orders | Dashboard KPI |
| Growth | `((today_net_sales - yesterday_net_sales) / yesterday_net_sales) * 100` | Current and prior date summaries | Dashboard KPI |
| Payment distribution % | `method_total / all_method_total * 100` | Payment method totals | Dashboard payment chart |
| Top product revenue | `sum(order_items.subtotal)` | `order_items` joined to paid orders | Dashboard top products |
| Hourly sales | `sum(orders.total) group by local hour` | `orders.created_at`, `orders.total` | Hourly chart |

Use `orders.total` when the metric means money charged/collected including tax and service. Use `orders.subtotal - orders.discount` when the metric means pre-tax net merchandise sales.

## COGS, HPP, and Profit

Production Cost source: `cost_ingredients`, `cost_recipes`, `products.cost_amount`.

SQLite/local Cost source: `cost_bahan`, `cost_recipes`, `products.total_hpp`.

| Term | Formula | Source Variables | Used By |
|---|---:|---|---|
| Ingredient unit cost | `purchase_price / max(purchase_quantity, 0.001) / max(yield_ratio, 0.001)` | `cost_ingredients` | Recipe HPP |
| Recipe component from ingredient | `ingredient_unit_cost * quantity` | Recipe item quantity | Recipe HPP |
| Recipe component from recipe | `(recipe.hpp_total / max(recipe.yield_total, 0.001)) * quantity` | Nested recipe item | Recipe HPP |
| Recipe HPP total | `round(sum(recipe components))` | Recipe items | `cost_recipes.hpp_total` |
| Recipe HPP per unit | `hpp_total / max(yield_total, 0.001)` | `cost_recipes` | Cost UI recipe details |
| Food cost bps | `round(hpp_total * 10000 / sale_price)` | `cost_recipes.hpp_total`, `sale_price` | Cost list, menu risk |
| Food cost % | `food_cost_bps / 100` | `cost_recipes.food_cost_bps` | Cost UI display |
| Menu margin | `sale_price - hpp_total` | Cost menu save | `cost_recipes.margin`, `products.unit_price - cost_amount` |
| Product COGS | `quantity_sold * product_cost` | `order_items.quantity`, `products.cost_amount` or local `total_hpp/cost` | Backoffice COGS/profit reports |
| Gross profit | `net_sales - total_cogs` | Backoffice summary | Dashboard/report KPI |

Cost menu sync:

```text
products.unit_price = cost_recipes.sale_price
products.cost_amount = cost_recipes.hpp_total
```

Local fallback sync:

```text
products.total_hpp = hpp_bahan + overhead + labor + biaya_lain
products.margin = products.price - products.total_hpp
```

## Cost Module Settings and Platform Profit

Cost UI preview formulas live in `docs/nashty-cost-main/src/pages/MenuPage.tsx`; setting defaults and Supabase mapping live in `docs/nashty-cost-main/src/lib/services.ts`. `cost/frontend/assets/` is generated deploy output.

| Term | Formula | Source Variables | Used By |
|---|---:|---|---|
| HPP bahan | `sum(builder_item.subtotal)` | Cost recipe/menu editor items | Cost menu editor |
| Overhead amount | `hpp_bahan * overhead_percent / 100` | `cost.settings.overhead` | Cost menu editor |
| Labor amount | `hpp_bahan * labor_percent / 100` | `cost.settings.labor` | Cost menu editor |
| Other cost amount | `hpp_bahan * other_cost_percent / 100` | `cost.settings.biayaLain` | Cost menu editor |
| Total HPP | `hpp_bahan + included_overhead + included_labor + included_other_cost` | Toggle states and settings | Cost menu save |
| Platform commission | `sale_price * commission_percent / 100 + fixed_transaction_fee` | Cost settings platform commission and transaction fee | Platform profitability preview |
| Platform net | `sale_price - commission` | Sale price, commission | Platform preview |
| Platform profit | `platform_net - total_hpp` | Platform net, total HPP | Platform preview |
| Effective food cost | `total_hpp / platform_net * 100` | Total HPP, platform net | Platform risk display |

Current transaction fee settings:

| Method | Fee |
|---|---:|
| GrabFood | `20%` |
| ShopeeFood | `20%` |
| GoFood | `20% + Rp 1,000 per transaction` |
| QRIS | `0.7%` |
| Debit BCA | `0.15%` |
| Debit Non-BCA | `1%` |

## CRM and Loyalty

Authoritative command: `public.crm_cost_command`.

POS customer sync is in `public.create_order_command`; refund correction is in `public.sync_crm_customer_on_pos_refund`.

| Metric | Formula | Source Variables | Used By |
|---|---:|---|---|
| POS CRM points earned | `floor(order.total / 20000) * 2` | `orders.total` | CRM customer points |
| Manual CRM transaction points | `floor(amount / 20000) * 2` | CRM transaction amount | CRM point ledger |
| Customer total spent | POS net order totals + manual CRM transactions | `orders`, `refunds`, `crm_transactions` | CRM dashboard/list |
| Customer visit count | POS order count + manual transaction count | `orders`, `crm_transactions` | CRM segmentation |
| Reward redeem points | Negative `points_delta` | Reward redemption input | CRM points ledger |
| Reward stock after redeem | `stock - 1` unless unlimited | `crm_rewards.stock`, `is_unlimited` | CRM rewards |
| Point balance | `sum(crm_point_transactions.points_delta)` or maintained customer `points` | Point ledger | CRM customer card |

CRM projected spending should use `pos_order_net_total(...)` so refunds do not leave customer spending inflated.

## KDS Calculations

KDS does not own financial totals. It consumes paid/confirmed orders and item state.

| Metric | Formula | Source Variables | Used By |
|---|---:|---|---|
| Active orders | Count orders/items with kitchen status `pending` or `preparing` and non-void order status | `orders`, `order_items` | KDS queue KPI |
| Completed today | Count orders/items with ready/completed state for current local date | `orders.completed_at`, statuses | KDS KPI |
| Urgent count | Count active orders older than threshold, currently > 20 minutes locally | `orders.created_at` | KDS urgency UI |
| Warning count | Count active orders between warning thresholds, currently 10-20 minutes locally | `orders.created_at` | KDS urgency UI |
| Average completion minutes | `avg(completed_at - created_at)` in minutes | `orders.completed_at`, `orders.created_at` | KDS analytics |

KDS status transitions affect operational timing and item readiness, not revenue recognition. Revenue comes from POS order/payment state.

## Stock Movements

| Movement | Formula | Source Variables | Stored In | Used By |
|---|---:|---|---|---|
| Sale stock deduction | `quantity_delta = -order_item.quantity` | Order item quantity | `stock_movements`, `products.stock_quantity` | Product availability |
| Refund return | `quantity_delta = +refund_item.quantity` when `restock = true` | Refund item quantity | `stock_movements` | Inventory |
| Void return | `quantity_delta = +order_item.quantity` | Voided order items | `stock_movements` | Inventory |
| Cost ingredient stock value | `round(stock_quantity * purchase_price / max(purchase_quantity, 0.001))` | `cost_ingredients` | Cost dashboard |
| Low stock count | `count(stock_quantity <= minimum_stock)` | `cost_ingredients` | Cost dashboard |

## Order Status Filters

Use these filters consistently:

| Calculation | Include | Exclude |
|---|---|---|
| Sales/revenue | `payment_status in ('paid', 'partially_refunded')` where applicable | `order_status in ('voided', 'cancelled')`, `deleted_at is not null` |
| KDS active queue | Kitchen/item status `pending`, `preparing` | Void/cancelled orders |
| CRM POS spending | Paid/partially refunded orders after `pos_order_net_total` | Void/cancelled orders |
| Shift close | Orders for the same `shift_id` and outlet | Void/cancelled from gross/booked sales; counted separately |

## Integration Map

```mermaid
flowchart TD
  POS["POS cart and payments"] --> CO["create_order_command"]
  CO --> ORD["orders, order_items, modifiers, payments"]
  CO --> STK["stock_movements"]
  CO --> CRM["crm_customers and crm_point_transactions"]
  ORD --> KDS["KDS queue and timing"]
  ORD --> BO["Backoffice dashboard and reports"]
  ORD --> SH["shift_reports close snapshot"]
  REF["refund/void command"] --> RLED["refunds, refund_payments, refund_items"]
  RLED --> CRMNET["pos_order_net_total and CRM refund sync"]
  RLED --> SH
  COST["Cost ingredient and recipe commands"] --> REC["cost_recipes"]
  REC --> PROD["products cost_amount / total_hpp"]
  PROD --> CO
  PROD --> BO
```

## Invariants to Test

- `orders.total = orders.subtotal - orders.discount + orders.tax + orders.service_charge`.
- `orders.subtotal = sum(order_items.subtotal) + sum(order_item_modifiers.unit_price * quantity)`.
- `sum(payments.amount - payments.change_amount) = orders.total` at order creation.
- `shift_reports.net_collected = sum(payment_breakdown values)`.
- `shift_reports.expected_cash = opening_cash + payment_breakdown['tunai'] + petty_cash`.
- Every POS order has a valid active `shift_id`; current and historical reports never mix orders from another shift.
- `crm_customers.total_spent` and CRM projected spending must use refund-adjusted POS net totals.
- `products.cost_amount` must match the active menu recipe HPP when Cost owns the menu.
- Local SQLite schema must include Cost HPP columns used by reports.
