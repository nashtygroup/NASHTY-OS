import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';

const [, , exportPath, databaseUrl, reportPath] = process.argv;
if (!exportPath || !databaseUrl) throw new Error('Usage: node scripts/reconcile-cutover.mjs <export.json> <postgres-url> [report.json]');
const artifact=JSON.parse(await readFile(resolve(exportPath),'utf8'));
const rows=(table)=>artifact.tables[table]?.rows??[];
const sum=(values)=>values.reduce((total,value)=>total+Math.round(Number(value)||0),0);
const tenantRefs=new Set(Object.values(artifact.tables).flatMap((table)=>table.rows.map((row)=>row.tenant_id).filter(Boolean)));
const source={
  tenants:new Set([...rows('tenants').map((r)=>r.id),...tenantRefs]).size,
  outlets:rows('outlets').length, staff:rows('users').length, categories:rows('categories').length,
  products:rows('products').length, orders:rows('orders').length, orderItems:rows('order_items').length,
  payments:rows('payments').length, shifts:rows('shifts').length, settings:rows('settings').length,
  modifierGroups:rows('modifier_groups').length, modifierOptions:rows('modifier_options').length,
  productModifiers:rows('product_modifiers').length, members:rows('members').length,
  crmCustomers:rows('crm_customers').length, crmRewards:rows('crm_rewards').length,
  crmPoints:rows('crm_point_transactions').filter((r)=>Number(r.points)!==0).length, crmReviews:rows('crm_reviews').length,
  costIngredients:rows('cost_bahan').length, costRecipes:rows('cost_recipes').length, costPriceHistory:rows('cost_riwayat_harga').length,
  orderSubtotal:sum(rows('orders').map((r)=>r.subtotal)), orderDiscount:sum(rows('orders').map((r)=>r.discount)),
  orderTax:sum(rows('orders').map((r)=>r.tax)), orderService:sum(rows('orders').map((r)=>r.service_charge)),
  orderTotal:sum(rows('orders').map((r)=>r.total)), paymentAmount:sum(rows('payments').map((r)=>r.amount)),
  paymentChange:sum(rows('payments').map((r)=>r.change_amount)), crmTotalSpent:sum(rows('crm_customers').map((r)=>r.total_spent)),
  costPurchaseValue:sum(rows('cost_bahan').map((r)=>r.harga_beli)), costRecipeHpp:sum(rows('cost_recipes').map((r)=>r.hpp_total)),
};
const client=new pg.Client({connectionString:databaseUrl}); await client.connect();
const query=await client.query(`select
 (select count(*) from public.tenants)::bigint tenants,
 (select count(*) from public.outlets)::bigint outlets,
 (select count(*) from public.staff_profiles)::bigint staff,
 (select count(*) from public.categories)::bigint categories,
 (select count(*) from public.products)::bigint products,
 (select count(*) from public.orders)::bigint orders,
 (select count(*) from public.order_items)::bigint "orderItems",
 (select count(*) from public.payments)::bigint payments,
 (select count(*) from public.shifts)::bigint shifts,
 (select count(*) from public.settings)::bigint settings,
 (select count(*) from public.modifier_groups)::bigint "modifierGroups",
 (select count(*) from public.modifier_options)::bigint "modifierOptions",
 (select count(*) from public.product_modifiers)::bigint "productModifiers",
 (select count(*) from public.members)::bigint members,
 (select count(*) from public.crm_customers)::bigint "crmCustomers",
 (select count(*) from public.crm_rewards)::bigint "crmRewards",
 (select count(*) from public.crm_point_transactions)::bigint "crmPoints",
 (select count(*) from public.crm_reviews)::bigint "crmReviews",
 (select count(*) from public.cost_ingredients)::bigint "costIngredients",
 (select count(*) from public.cost_recipes)::bigint "costRecipes",
 (select count(*) from public.cost_price_history)::bigint "costPriceHistory",
 (select coalesce(sum(subtotal),0) from public.orders)::bigint "orderSubtotal",
 (select coalesce(sum(discount),0) from public.orders)::bigint "orderDiscount",
 (select coalesce(sum(tax),0) from public.orders)::bigint "orderTax",
 (select coalesce(sum(service_charge),0) from public.orders)::bigint "orderService",
 (select coalesce(sum(total),0) from public.orders)::bigint "orderTotal",
 (select coalesce(sum(amount),0) from public.payments)::bigint "paymentAmount",
 (select coalesce(sum(change_amount),0) from public.payments)::bigint "paymentChange",
 (select coalesce(sum(total_spent),0) from public.crm_customers)::bigint "crmTotalSpent",
 (select coalesce(sum(purchase_price),0) from public.cost_ingredients)::bigint "costPurchaseValue",
 (select coalesce(sum(hpp_total),0) from public.cost_recipes)::bigint "costRecipeHpp"`);
await client.end();
const target=Object.fromEntries(Object.entries(query.rows[0]).map(([key,value])=>[key,Number(value)]));
const variances=Object.fromEntries(Object.keys(source).map((key)=>[key,target[key]-source[key]]));
const failures=Object.entries(variances).filter(([,value])=>value!==0).map(([metric,variance])=>({metric,source:source[metric],target:target[metric],variance}));
const report={status:failures.length?'FAILED':'RECONCILED',sourceChecksum:artifact.checksum,generatedAt:new Date().toISOString(),source,target,variances,failures};
if(reportPath) await writeFile(resolve(reportPath),`${JSON.stringify(report,null,2)}\n`,'utf8');
console.log(JSON.stringify(report));
if(failures.length) process.exitCode=2;
