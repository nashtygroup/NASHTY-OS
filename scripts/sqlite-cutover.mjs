import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const [, , command = 'export', inputArg = 'shared/database/nashty.db', outputArg] = process.argv;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function stableUuid(scope, legacyId) {
  if (uuidPattern.test(String(legacyId))) return String(legacyId).toLowerCase();
  const hex = createHash('sha256').update(`nashty:${scope}:${legacyId}`).digest('hex');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-5${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
}
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const q = (value) => value == null ? 'null' : `'${String(value).replaceAll("'", "''")}'`;
const n = (value, fallback = 0) => Number.isFinite(Number(value)) ? Math.round(Number(value)) : fallback;
const b = (value) => value ? 'true' : 'false';
const json = (value, fallback = []) => {
  try { return typeof value === 'string' ? JSON.parse(value) : (value ?? fallback); } catch { return fallback; }
};

async function exportSqlite() {
  const input = resolve(inputArg);
  const output = resolve(outputArg || 'migration-artifacts/sqlite-export.json');
  const db = new Database(input, { readonly: true, fileMustExist: true });
  const tableNames = db.prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%' order by name").pluck().all();
  const tables = {};
  const redactions = [];
  for (const table of tableNames) {
    const safeName = String(table).replaceAll('"', '""');
    const rows = db.prepare(`select * from "${safeName}" order by rowid`).all().map((row) => {
      const copy = { ...row };
      for (const field of ['pin', 'pin_hash', 'password_hash']) {
        if (field in copy) { delete copy[field]; redactions.push(`${table}.${field}`); }
      }
      return copy;
    });
    tables[table] = { rowCount: rows.length, checksum: hash(rows), rows };
  }
  db.close();
  const artifact = {
    formatVersion: 1, source: input, exportedAt: new Date().toISOString(),
    security: { redactedFields: [...new Set(redactions)].sort(), staffPinResetRequired: true }, tables,
  };
  artifact.checksum = hash(Object.fromEntries(Object.entries(tables).map(([name, value]) => [name, value.checksum])));
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ output, checksum: artifact.checksum, tables: tableNames.length,
    rows: Object.values(tables).reduce((sum, table) => sum + table.rowCount, 0), staffPinResetRequired: true }));
}

function rows(artifact, table) { return artifact.tables[table]?.rows ?? []; }
function insert(table, columns, values, conflict = 'id') {
  return `insert into public.${table}(${columns.join(',')}) values(${values.join(',')}) on conflict (${conflict}) do nothing;`;
}

async function generateImportSql() {
  const artifact = JSON.parse(await readFile(resolve(inputArg), 'utf8'));
  const output = resolve(outputArg || 'migration-artifacts/import.sql');
  const sql = ['\\set ON_ERROR_STOP on', 'begin;', "set local statement_timeout='15min';"];
  const id = stableUuid;
  for (const r of rows(artifact,'tenants')) sql.push(insert('tenants',['id','legacy_id','name','slug','plan','status','created_at','updated_at'],[q(id('tenant',r.id)),q(r.id),q(r.name),q(r.slug),q(r.plan||'starter'),q(r.status||'active'),q(r.created_at),q(r.updated_at)]));
  const knownTenants=new Set(rows(artifact,'tenants').map((row)=>row.id));
  const referencedTenants=new Set(Object.values(artifact.tables).flatMap((table)=>table.rows.map((row)=>row.tenant_id).filter(Boolean)));
  for (const tenantId of referencedTenants) if (!knownTenants.has(tenantId)) {
    const slug=`imported-${createHash('sha256').update(String(tenantId)).digest('hex').slice(0,12)}`;
    sql.push(insert('tenants',['id','legacy_id','name','slug','plan','status'],[q(id('tenant',tenantId)),q(tenantId),q(`Imported ${tenantId}`),q(slug),q('starter'),q('active')]));
  }
  for (const r of rows(artifact,'outlets')) sql.push(insert('outlets',['id','tenant_id','legacy_id','name','slug','address','phone','status','created_at','updated_at','deleted_at'],[q(id('outlet',r.id)),q(id('tenant',r.tenant_id)),q(r.id),q(r.name),q(r.slug),q(r.address),q(r.phone),q(r.status==='maintenance'?'maintenance':r.status||'active'),q(r.created_at),q(r.updated_at),q(r.deleted_at)]));
  for (const r of rows(artifact,'users')) sql.push(`insert into public.staff_profiles(id,tenant_id,outlet_id,legacy_id,name,role,pin_hash,status,created_at,updated_at,deleted_at) values(${q(id('staff',r.id))},${q(id('tenant',r.tenant_id))},${r.outlet_id?q(id('outlet',r.outlet_id)):'null'},${q(r.id)},${q(r.name)},${q(r.role)},extensions.crypt(encode(extensions.gen_random_bytes(32),'hex'),extensions.gen_salt('bf',12)),${q(r.status==='deleted'?'deleted':r.status||'active')},${q(r.created_at)},${q(r.updated_at)},${q(r.deleted_at)}) on conflict(id) do nothing;`);
  for (const r of rows(artifact,'categories')) sql.push(insert('categories',['id','tenant_id','legacy_id','name','slug','description','display_order','status','created_at','updated_at','deleted_at'],[q(id('category',r.id)),q(id('tenant',r.tenant_id)),q(r.id),q(r.name),q(r.slug),q(r.description),n(r.display_order),q(r.status||'active'),q(r.created_at),q(r.updated_at),q(r.deleted_at)]));
  for (const r of rows(artifact,'products')) sql.push(insert('products',['id','tenant_id','category_id','legacy_id','name','slug','description','unit_price','cost_amount','sku','image_url','is_favorite','stock_tracking','stock_quantity','production_time_minutes','status','is_sold_out','created_at','updated_at','deleted_at'],[q(id('product',r.id)),q(id('tenant',r.tenant_id)),q(id('category',r.category_id)),q(r.id),q(r.name),q(r.slug),q(r.description),n(r.price),n(r.cost),q(r.sku),q(r.image_url),b(r.is_favorite),b(r.stock_tracking),Number(r.stock_qty||0),n(r.production_time,10),q(r.status==='soldout'?'active':r.status||'active'),b(r.status==='soldout'),q(r.created_at),q(r.updated_at),q(r.deleted_at)]));
  for (const r of rows(artifact,'modifier_groups')) sql.push(insert('modifier_groups',['id','tenant_id','legacy_id','name','selection_type','is_required','min_select','max_select','display_order','status','created_at','updated_at','deleted_at'],[q(id('modifier-group',r.id)),q(id('tenant',r.tenant_id)),q(r.id),q(r.name),q(r.type==='multiple'?'multiple':'single'),b(r.required),n(r.min_select),n(r.max_select,1),n(r.display_order),q(r.status||'active'),q(r.created_at),q(r.updated_at),q(r.deleted_at)]));
  const groups = new Map(rows(artifact,'modifier_groups').map((r)=>[r.id,r]));
  for (const r of rows(artifact,'modifier_options')) { const g=groups.get(r.group_id); if(!g) continue; sql.push(insert('modifier_options',['id','tenant_id','group_id','legacy_id','name','kind','unit_price','display_order','status','created_at','deleted_at'],[q(id('modifier-option',r.id)),q(id('tenant',g.tenant_id)),q(id('modifier-group',r.group_id)),q(r.id),q(r.name),q('option'),n(r.price_adjustment),n(r.display_order),q(r.status||'active'),q(r.created_at),q(r.deleted_at)])); }
  for (const r of rows(artifact,'product_modifiers')) { const g=groups.get(r.modifier_group_id); if(!g) continue; sql.push(insert('product_modifiers',['tenant_id','product_id','modifier_group_id','display_order','created_at'],[q(id('tenant',g.tenant_id)),q(id('product',r.product_id)),q(id('modifier-group',r.modifier_group_id)),n(r.display_order),q(r.created_at)],'product_id,modifier_group_id')); }
  const outlets = new Map(rows(artifact,'outlets').map((r)=>[r.id,r]));
  for (const r of rows(artifact,'shifts')) { const o=outlets.get(r.outlet_id); if(!o) continue; sql.push(insert('shifts',['id','tenant_id','outlet_id','staff_id','opening_cash','petty_cash','closing_cash','expected_cash','variance','notes','started_at','ended_at','status','created_at'],[q(id('shift',r.id)),q(id('tenant',o.tenant_id)),q(id('outlet',r.outlet_id)),q(id('staff',r.user_id)),n(r.start_cash),n(r.petty_cash),r.end_cash==null?'null':n(r.end_cash),r.expected_cash==null?'null':n(r.expected_cash),r.variance==null?'null':n(r.variance),q(r.notes),q(r.started_at),q(r.ended_at),q(r.status||'open'),q(r.created_at)])); }
  for (const r of rows(artifact,'orders')) sql.push(insert('orders',['id','tenant_id','outlet_id','shift_id','staff_id','legacy_id','idempotency_key','order_number','order_type','table_number','guest_count','customer_name','customer_phone','subtotal','discount','tax','service_charge','total','payment_status','order_status','notes','completed_at','created_at','updated_at','deleted_at'],[q(id('order',r.id)),q(id('tenant',r.tenant_id)),q(id('outlet',r.outlet_id)),r.shift_id?q(id('shift',r.shift_id)):'null',q(id('staff',r.user_id)),q(r.id),q(id('order-idempotency',r.id)),q(r.order_number),q(r.order_type),q(r.table_number),n(r.guest_count,0),q(r.customer_name),q(r.customer_phone),n(r.subtotal),n(r.discount),n(r.tax),n(r.service_charge),n(r.total),q(r.payment_status==='cancelled'?'cancelled':r.payment_status||'pending'),q(r.order_status==='pending'?'confirmed':r.order_status||'confirmed'),q(r.notes),q(r.completed_at),q(r.created_at),q(r.updated_at),q(r.deleted_at)]));
  const orders = new Map(rows(artifact,'orders').map((r)=>[r.id,r]));
  for (const r of rows(artifact,'order_items')) { const o=orders.get(r.order_id); if(!o) continue; const ks=({pending:'confirmed',served:'completed'})[r.kitchen_status]||r.kitchen_status||'confirmed'; sql.push(insert('order_items',['id','tenant_id','order_id','product_id','product_name','quantity','unit_price','subtotal','notes','kitchen_status','created_at'],[q(id('order-item',r.id)),q(id('tenant',o.tenant_id)),q(id('order',r.order_id)),q(id('product',r.product_id)),q(r.product_name),Number(r.quantity),n(r.unit_price),n(r.subtotal),q(r.notes),q(ks),q(r.created_at)])); }
  for (const r of rows(artifact,'payments')) { const o=orders.get(r.order_id); if(!o) continue; const method=({cash:'tunai',card:'debit',ewallet:'qris'})[r.method]||r.method; sql.push(insert('payments',['id','tenant_id','order_id','legacy_id','method','amount','change_amount','platform_reference','created_at'],[q(id('payment',r.id)),q(id('tenant',o.tenant_id)),q(id('order',r.order_id)),q(r.id),q(method),n(r.amount),n(r.change_amount),q(r.platform_ref),q(r.created_at)])); }
  for (const r of rows(artifact,'members')) {
    sql.push(insert('members',['id','tenant_id','legacy_id','name','phone','status','created_at','updated_at','deleted_at'],[q(id('member',r.id)),q(id('tenant',r.tenant_id)),q(r.id),q(r.name),q(r.phone),q(r.status||'active'),q(r.created_at),q(r.updated_at),q(r.deleted_at)]));
    const outlet=rows(artifact,'outlets').find((entry)=>entry.tenant_id===r.tenant_id);
    if (outlet && n(r.points)!==0) sql.push(insert('point_transactions',['id','tenant_id','outlet_id','member_id','source_type','source_id','transaction_type','points_delta','reason','occurred_at'],[q(id('member-opening-points',r.id)),q(id('tenant',r.tenant_id)),q(id('outlet',outlet.id)),q(id('member',r.id)),q('import'),q(id('member-opening-source',r.id)),q('opening_balance'),n(r.points),q('Legacy opening balance'),q(r.created_at)]));
  }
  for (const r of rows(artifact,'settings')) {
    let value=r.value;
    if(r.type==='number') value=Number(value); else if(r.type==='boolean') value=value==='true'||value==='1'||value===1;
    else if(r.type==='json') value=json(value,{});
    sql.push(insert('settings',['id','tenant_id','outlet_id','key','value','created_at','updated_at','deleted_at'],[q(id('setting',r.id)),q(id('tenant',r.tenant_id)),r.outlet_id?q(id('outlet',r.outlet_id)):'null',q(r.key),`${q(JSON.stringify(value))}::jsonb`,q(r.created_at),q(r.updated_at),q(r.deleted_at)]));
  }
  for (const r of rows(artifact,'crm_customers')) sql.push(insert('crm_customers',['id','tenant_id','legacy_id','name','phone','email','points','total_spent','visit_count','region','city','address_notes','tags','notes','spending_segment','frequency_segment','retention_segment','last_transaction_at','created_at','updated_at','deleted_at'],[q(id('crm-customer',r.id)),q(id('tenant',r.tenant_id)),q(r.id),q(r.name),q(r.phone),q(r.email),n(r.points),n(r.total_spent),n(r.visit_count),q(r.region),q(r.city),q(r.address_notes),`${q(JSON.stringify(json(r.tags_json)))}::jsonb`,q(r.notes),q(r.spending_segment),q(r.frequency_segment),q(r.retention_segment),q(r.last_transaction_at),q(r.created_at),q(r.updated_at),q(r.deleted_at)]));
  for (const r of rows(artifact,'crm_rewards')) sql.push(insert('crm_rewards',['id','tenant_id','legacy_id','title','description','points_required','is_active','is_unlimited','stock','expiry_start','expiry_end','hpp_cost','thumbnail_url','created_at','updated_at','deleted_at'],[q(id('crm-reward',r.id)),q(id('tenant',r.tenant_id)),q(r.id),q(r.title),q(r.description),n(r.points_required),b(r.is_active),b(r.is_unlimited),n(r.stock),q(r.expiry_start),q(r.expiry_end),n(r.hpp_cost),q(r.thumbnail_url),q(r.created_at),q(r.updated_at),q(r.deleted_at)]));
  const crmRewards=new Set(rows(artifact,'crm_rewards').map((row)=>row.id));
  for (const r of rows(artifact,'crm_point_transactions')) {
    const type=({earned:'earn',redeemed:'redeem'})[r.type]||r.type||'import';
    const delta=type==='redeem'?-Math.abs(n(r.points)):Math.abs(n(r.points));
    if(delta===0) continue;
    sql.push(insert('crm_point_transactions',['id','tenant_id','customer_id','reward_id','legacy_id','points_delta','transaction_type','description','reference','created_by','occurred_at','deleted_at'],[q(id('crm-point',r.id)),q(id('tenant',r.tenant_id)),q(id('crm-customer',r.customer_id)),r.reward_id&&crmRewards.has(r.reward_id)?q(id('crm-reward',r.reward_id)):'null',q(r.id),delta,q(type),q(r.description),q(r.tx_reference),q(r.created_by),q(r.created_at),q(r.deleted_at)]));
  }
  for (const r of rows(artifact,'crm_reviews')) sql.push(insert('crm_reviews',['id','tenant_id','customer_id','entries','rating','tags','comment','created_at','updated_at','deleted_at'],[q(id('crm-review',r.customer_id)),q(id('tenant',r.tenant_id)),q(id('crm-customer',r.customer_id)),`${q(JSON.stringify(json(r.entries_json)))}::jsonb`,n(r.rating),`${q(JSON.stringify(json(r.tags_json)))}::jsonb`,q(r.comment),q(r.created_at),q(r.updated_at),q(r.deleted_at)]));
  for (const r of rows(artifact,'cost_bahan')) sql.push(insert('cost_ingredients',['id','tenant_id','legacy_id','name','category','purchase_price','purchase_quantity','unit','yield_ratio','stock_quantity','minimum_stock','supplier','created_at','updated_at','deleted_at'],[q(id('cost-ingredient',r.id)),q(id('tenant',r.tenant_id)),q(r.id),q(r.nama),q(r.kategori),n(r.harga_beli),Number(r.qty_beli||1),q(r.satuan),Number(r.yield_pct||1)>1?Number(r.yield_pct)/100:Number(r.yield_pct||1),Number(r.stok||0),Number(r.stok_min||0),q(r.supplier),q(r.created_at),q(r.updated_at),q(r.deleted_at)]));
  for (const r of rows(artifact,'cost_recipes')) sql.push(insert('cost_recipes',['id','tenant_id','legacy_id','name','category','status','hpp_total','sale_price','food_cost_bps','margin','iteration','responsible_chef','items','yield_total','yield_unit','notes','created_at','updated_at','deleted_at'],[q(id('cost-recipe',r.id)),q(id('tenant',r.tenant_id)),q(r.id),q(r.nama),q(r.kategori),q(r.status||'draft'),n(r.hpp_total),n(r.harga_jual),n(Number(r.food_cost_pct||0)*100),n(r.margin),n(r.iterasi,1),q(r.chef_penanggung),`${q(JSON.stringify(json(r.items_json)))}::jsonb`,Number(r.yield_total||1),q(r.yield_satuan),q(r.catatan),q(r.created_at),q(r.updated_at),q(r.deleted_at)]));
  for (const r of rows(artifact,'cost_riwayat_harga')) sql.push(insert('cost_price_history',['id','tenant_id','ingredient_id','legacy_id','old_price','new_price','delta','created_at','deleted_at'],[q(id('cost-price-history',r.id)),q(id('tenant',r.tenant_id)),q(id('cost-ingredient',r.bahan_id)),q(r.id),n(r.harga_lama),n(r.harga_baru),n(r.delta),q(r.created_at),q(r.deleted_at)]));
  sql.push('commit;');
  await mkdir(dirname(output),{recursive:true}); await writeFile(output,`${sql.join('\n')}\n`,'utf8');
  console.log(JSON.stringify({output,statements:sql.length,sourceChecksum:artifact.checksum,staffPinResetRequired:true}));
}

if (command === 'export') await exportSqlite();
else if (command === 'import-sql') await generateImportSql();
else throw new Error('Usage: node scripts/sqlite-cutover.mjs export <db> <json> | import-sql <json> <sql>');
