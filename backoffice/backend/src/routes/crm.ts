import express from 'express';
import db from '../db/database';
import { nanoid } from 'nanoid';
import { MemberService } from '../services/MemberService';
import { transaction } from '../db/database';

const router = express.Router();
const DEFAULT_TENANT_ID = 'demo-tenant';

function tenantIdFrom(req: express.Request) {
  return (req.query.tenantId || req.body?.tenantId || DEFAULT_TENANT_ID) as string;
}

function mapCustomer(row: any) {
  let tags: string[] = [];
  try { tags = JSON.parse(row.tags_json || '[]'); } catch { tags = []; }
  return {
    ...row,
    full_name: row.name,
    whatsapp_number: row.phone,
    formatted_whatsapp_number: row.phone,
    total_spending: row.total_spent,
    total_transactions: row.visit_count,
    tags,
    address_notes: row.address_notes || '',
    notes: row.notes || '',
    spending_segment: row.spending_segment || 'Casual',
    frequency_segment: row.frequency_segment || 'One Time',
    retention_segment: row.retention_segment || 'Active',
    last_transaction_date: row.last_transaction_at,
  };
}

function mapReward(row: any) {
  return {
    ...row,
    name: row.title,
    pointsRequired: row.points_required,
    isActive: row.is_active === 1,
    isUnlimited: row.is_unlimited === 1,
    hasExpiry: row.has_expiry === 1,
    points_required: row.points_required,
  };
}

const CUSTOMER_SELECT = `
  SELECT c.*,
    CASE WHEN (
      (SELECT COUNT(*) FROM orders o WHERE o.tenant_id = c.tenant_id AND o.customer_phone = c.phone
       AND o.deleted_at IS NULL AND o.payment_status = 'paid' AND o.order_status != 'cancelled') +
      (SELECT COUNT(*) FROM crm_transactions t WHERE t.tenant_id = c.tenant_id AND t.customer_id = c.id AND t.deleted_at IS NULL)
    ) > 0 THEN
      COALESCE((SELECT SUM(o.total) FROM orders o WHERE o.tenant_id = c.tenant_id AND o.customer_phone = c.phone
       AND o.deleted_at IS NULL AND o.payment_status = 'paid' AND o.order_status != 'cancelled'), 0) +
      COALESCE((SELECT SUM(t.amount) FROM crm_transactions t WHERE t.tenant_id = c.tenant_id AND t.customer_id = c.id AND t.deleted_at IS NULL), 0)
    ELSE c.total_spent END AS total_spent,
    CASE WHEN (
      (SELECT COUNT(*) FROM orders o WHERE o.tenant_id = c.tenant_id AND o.customer_phone = c.phone
       AND o.deleted_at IS NULL AND o.payment_status = 'paid' AND o.order_status != 'cancelled') +
      (SELECT COUNT(*) FROM crm_transactions t WHERE t.tenant_id = c.tenant_id AND t.customer_id = c.id AND t.deleted_at IS NULL)
    ) > 0 THEN
      (SELECT COUNT(*) FROM orders o WHERE o.tenant_id = c.tenant_id AND o.customer_phone = c.phone
       AND o.deleted_at IS NULL AND o.payment_status = 'paid' AND o.order_status != 'cancelled') +
      (SELECT COUNT(*) FROM crm_transactions t WHERE t.tenant_id = c.tenant_id AND t.customer_id = c.id AND t.deleted_at IS NULL)
    ELSE c.visit_count END AS visit_count,
    COALESCE(
      (SELECT MAX(value) FROM (
        SELECT MAX(o.created_at) AS value FROM orders o WHERE o.tenant_id = c.tenant_id AND o.customer_phone = c.phone AND o.deleted_at IS NULL
        UNION ALL
        SELECT MAX(t.transaction_date) AS value FROM crm_transactions t WHERE t.tenant_id = c.tenant_id AND t.customer_id = c.id AND t.deleted_at IS NULL
      )), c.last_transaction_at
    ) AS last_transaction_at
  FROM crm_customers c`;

function stringField(value: any) {
  return { stringValue: value == null ? '' : String(value) };
}

function integerField(value: any) {
  return { integerValue: String(Number(value || 0)) };
}

function timestampField(value: any) {
  const date = value ? new Date(value) : new Date();
  return { timestampValue: Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString() };
}

function arrayStringField(values: any[] = []) {
  return { arrayValue: { values: values.map(value => stringField(value)) } };
}

function reviewEntryToFirestore(entry: any) {
  return {
    mapValue: {
      fields: {
        rating: integerField(entry.rating),
        tags: arrayStringField(entry.tags || []),
        comment: stringField(entry.comment),
        created_at: stringField(entry.created_at || new Date().toISOString()),
      },
    },
  };
}

function reviewDocument(customerId: string) {
  const row = db.get('SELECT * FROM crm_reviews WHERE customer_id = ? AND deleted_at IS NULL', [customerId]) as any;
  if (!row) return null;

  const entries = JSON.parse(row.entries_json || '[]');
  return {
    name: `projects/local/databases/(default)/documents/reviews/${customerId}`,
    fields: {
      customer_id: stringField(row.customer_id),
      rating: integerField(row.rating),
      tags: arrayStringField(JSON.parse(row.tags_json || '[]')),
      comment: stringField(row.comment),
      created_at: stringField(row.created_at),
      entries: {
        arrayValue: {
          values: entries.map(reviewEntryToFirestore),
        },
      },
    },
  };
}

function customerDocument(row: any) {
  return {
    name: `projects/local/databases/(default)/documents/customers/${row.id}`,
    fields: {
      full_name: stringField(row.name),
      whatsapp_number: stringField(row.phone),
      formatted_whatsapp_number: stringField(row.phone),
      region: stringField(row.region),
      city: stringField(row.city),
      total_transactions: integerField(row.visit_count),
      total_spending: integerField(row.total_spent),
      points: integerField(row.points),
      created_at: timestampField(row.created_at),
    },
  };
}

function pointTransactionDocument(row: any) {
  return {
    name: `projects/local/databases/(default)/documents/point_transactions/${row.id}`,
    fields: {
      customer_id: stringField(row.customer_id),
      customer_name: stringField(row.customer_name),
      type: stringField(row.type),
      points: integerField(row.points),
      description: stringField(row.description),
      tx_reference: stringField(row.tx_reference),
      reward_name: stringField(row.reward_name),
      created_by: stringField(row.created_by),
      created_at: timestampField(row.created_at),
    },
  };
}

function normalizePhone(value: string) {
  const digits = (value || '').replace(/\D/g, '');
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return digits ? `62${digits}` : '';
}

function firestoreFilterValue(req: express.Request) {
  return req.body?.structuredQuery?.where?.fieldFilter?.value?.stringValue || '';
}

// Compatibility endpoints for the legacy CRM bundle that previously called Firestore directly.
// These endpoints return Firestore-shaped JSON but read/write the shared SQLite database.
router.post(/^\/firestore\/documents:runQuery$/, (req, res) => {
  const collectionId = req.body?.structuredQuery?.from?.[0]?.collectionId;
  const filterValue = firestoreFilterValue(req);
  const tenantId = tenantIdFrom(req);

  if (collectionId === 'customers') {
    const formattedPhone = normalizePhone(filterValue);
    const customers = db.query('SELECT * FROM crm_customers WHERE tenant_id = ? AND deleted_at IS NULL', [tenantId]) as any[];
    const customer = customers.find(row => normalizePhone(row.phone) === formattedPhone);
    return res.json(customer ? [{ document: customerDocument(customer) }] : []);
  }

  if (collectionId === 'point_transactions') {
    const list = db.query(
      'SELECT * FROM crm_point_transactions WHERE tenant_id = ? AND customer_id = ? AND deleted_at IS NULL ORDER BY created_at DESC',
      [tenantId, filterValue]
    ) as any[];
    return res.json(list.map(row => ({ document: pointTransactionDocument(row) })));
  }

  res.json([]);
});

router.get('/firestore/documents/reviews/:id', (req, res) => {
  const doc = reviewDocument(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Review not found' });
  res.json(doc);
});

router.patch('/firestore/documents/reviews/:id', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const values = req.body?.fields?.entries?.arrayValue?.values || [];
  const entries = values.map((value: any) => {
    const fields = value?.mapValue?.fields || {};
    return {
      rating: Number(fields.rating?.integerValue || 0),
      tags: (fields.tags?.arrayValue?.values || []).map((tag: any) => tag.stringValue || ''),
      comment: fields.comment?.stringValue || '',
      created_at: fields.created_at?.stringValue || new Date().toISOString(),
    };
  });
  const latest = entries[entries.length - 1] || {
    rating: Number(req.body?.fields?.rating?.integerValue || 0),
    tags: (req.body?.fields?.tags?.arrayValue?.values || []).map((tag: any) => tag.stringValue || ''),
    comment: req.body?.fields?.comment?.stringValue || '',
    created_at: new Date().toISOString(),
  };

  db.run(
    `INSERT INTO crm_reviews (customer_id, tenant_id, entries_json, rating, tags_json, comment, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(customer_id) DO UPDATE SET
       tenant_id = excluded.tenant_id,
       entries_json = excluded.entries_json,
       rating = excluded.rating,
       tags_json = excluded.tags_json,
       comment = excluded.comment,
       updated_at = CURRENT_TIMESTAMP,
       deleted_at = NULL`,
    [
      req.params.id,
      tenantId,
      JSON.stringify(entries),
      latest.rating || 0,
      JSON.stringify(latest.tags || []),
      latest.comment || '',
      latest.created_at || new Date().toISOString(),
    ]
  );

  res.json(reviewDocument(req.params.id));
});

// --- CUSTOMERS ---

router.get('/customers', (req, res) => {
  const tenantId = tenantIdFrom(req);
  if (!tenantId) return res.status(400).json({ error: 'tenantId is required' });
  const list = db.query(`${CUSTOMER_SELECT} WHERE c.tenant_id = ? AND c.deleted_at IS NULL ORDER BY c.created_at DESC`, [tenantId]).map(mapCustomer);
  res.json({ success: true, list });
});

router.get('/customers/:id', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const row = db.get(`${CUSTOMER_SELECT} WHERE c.id = ? AND c.tenant_id = ? AND c.deleted_at IS NULL`, [req.params.id, tenantId]);
  if (!row) return res.status(404).json({ success: false, error: 'Customer not found' });
  res.json({ success: true, customer: mapCustomer(row) });
});

router.post('/customers', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const name = req.body.name || req.body.full_name;
  const phone = req.body.phone || req.body.whatsapp_number || req.body.formatted_whatsapp_number;
  const { email, points, region, city, address_notes, notes } = req.body;
  const tags = Array.isArray(req.body.tags) ? req.body.tags : String(req.body.tags || '').split(',').map((tag: string) => tag.trim()).filter(Boolean);
  const total_spent = req.body.total_spent ?? req.body.totalSpent ?? req.body.total_spending ?? 0;
  const visit_count = req.body.visit_count ?? req.body.visits ?? req.body.total_transactions ?? 0;
  if (!tenantId || !name) return res.status(400).json({ error: 'tenantId and name are required' });
  if (phone && db.get('SELECT id FROM crm_customers WHERE tenant_id = ? AND phone = ? AND deleted_at IS NULL', [tenantId, phone])) {
    return res.status(409).json({ success: false, error: 'Nomor WhatsApp sudah terdaftar' });
  }
  const id = nanoid();
  db.run(`INSERT INTO crm_customers
          (id, tenant_id, name, phone, email, points, total_spent, visit_count, region, city, address_notes,
           tags_json, notes, spending_segment, frequency_segment, retention_segment)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, tenantId, name, phone, email, points || 0, total_spent || 0, visit_count || 0, region || '', city || '',
           address_notes || '', JSON.stringify(tags), notes || '', req.body.spending_segment || 'Casual',
           req.body.frequency_segment || 'One Time', req.body.retention_segment || 'Active']);
  res.status(201).json({ success: true, message: 'Customer added', id });
});

router.put('/customers/:id', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const name = req.body.name || req.body.full_name;
  const phone = req.body.phone || req.body.whatsapp_number || req.body.formatted_whatsapp_number;
  const { email, points, region, city, address_notes, notes, spending_segment, frequency_segment, retention_segment } = req.body;
  const tags = req.body.tags === undefined ? undefined : (Array.isArray(req.body.tags) ? req.body.tags : String(req.body.tags).split(',').map((tag: string) => tag.trim()).filter(Boolean));
  const total_spent = req.body.total_spent ?? req.body.totalSpent ?? req.body.total_spending;
  const visit_count = req.body.visit_count ?? req.body.visits ?? req.body.total_transactions;
  const { id } = req.params;
  db.run(`UPDATE crm_customers SET 
          name = COALESCE(?, name), 
          phone = COALESCE(?, phone), 
          email = COALESCE(?, email), 
          points = COALESCE(?, points), 
          total_spent = COALESCE(?, total_spent), 
          visit_count = COALESCE(?, visit_count),
          region = COALESCE(?, region),
          city = COALESCE(?, city),
          address_notes = COALESCE(?, address_notes),
          tags_json = COALESCE(?, tags_json),
          notes = COALESCE(?, notes),
          spending_segment = COALESCE(?, spending_segment),
          frequency_segment = COALESCE(?, frequency_segment),
          retention_segment = COALESCE(?, retention_segment),
          updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND tenant_id = ?`, 
          [name, phone, email, points, total_spent, visit_count, region, city, address_notes,
           tags === undefined ? undefined : JSON.stringify(tags), notes, spending_segment, frequency_segment,
           retention_segment, id, tenantId]);
  res.json({ success: true, message: 'Customer updated' });
});

router.delete('/customers/:id', (req, res) => {
  const tId = tenantIdFrom(req);
  db.run('UPDATE crm_customers SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?', [req.params.id, tId]);
  res.json({ success: true, message: 'Customer deleted' });
});

// --- TRANSACTIONS ---

function mapPosTransaction(row: any) {
  return {
    id: `pos:${row.id}`,
    order_id: row.id,
    customer_id: row.customer_id,
    customer_name: row.customer_name,
    total_bill: row.total,
    amount: row.total,
    receipt_number: row.order_number,
    outlet: row.outlet_name || 'POS',
    notes: row.notes || '',
    transaction_date: row.created_at,
    created_at: row.created_at,
    source: 'pos',
  };
}

function mapManualTransaction(row: any) {
  return {
    ...row,
    total_bill: row.amount,
    source: 'crm',
  };
}

router.get('/transactions', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const customerId = String(req.query.customerId || req.query.customer_id || '');
  const customerParams: any[] = [tenantId];
  let customerFilter = '';
  if (customerId) {
    customerFilter = ' AND c.id = ?';
    customerParams.push(customerId);
  }
  const pos = db.query(`
    SELECT o.*, c.id AS customer_id, c.name AS crm_customer_name, COALESCE(o.customer_name, c.name) AS customer_name,
           out.name AS outlet_name
    FROM orders o
    JOIN crm_customers c ON c.tenant_id = o.tenant_id AND c.phone = o.customer_phone AND c.deleted_at IS NULL
    LEFT JOIN outlets out ON out.id = o.outlet_id
    WHERE o.tenant_id = ? AND o.deleted_at IS NULL AND o.payment_status = 'paid' AND o.order_status != 'cancelled'
    ${customerFilter}
  `, customerParams).map(mapPosTransaction);
  const manualParams: any[] = [tenantId];
  let manualFilter = '';
  if (customerId) {
    manualFilter = ' AND customer_id = ?';
    manualParams.push(customerId);
  }
  const manual = db.query(`SELECT * FROM crm_transactions WHERE tenant_id = ? AND deleted_at IS NULL ${manualFilter}`, manualParams).map(mapManualTransaction);
  const limit = Math.max(1, Math.min(Number(req.query.limit || 500), 1000));
  const list = [...pos, ...manual]
    .sort((a: any, b: any) => new Date(b.transaction_date).getTime() - new Date(a.transaction_date).getTime())
    .slice(0, limit);
  res.json({ success: true, list });
});

router.post('/transactions', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const customerId = req.body.customerId || req.body.customer_id;
  const amount = Number(req.body.amount ?? req.body.total_bill ?? 0);
  const receiptNumber = req.body.receiptNumber || req.body.receipt_number;
  const customer = db.get('SELECT * FROM crm_customers WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL', [customerId, tenantId]) as any;
  if (!customer || amount <= 0 || !receiptNumber) return res.status(400).json({ success: false, error: 'Customer, amount, dan receipt number wajib valid' });
  const id = nanoid();
  const points = Math.floor(amount / 20000) * 2;
  transaction(() => {
    db.run(`INSERT INTO crm_transactions
      (id, tenant_id, customer_id, customer_name, amount, receipt_number, outlet, notes, transaction_date, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'crm')`,
      [id, tenantId, customerId, customer.name, amount, receiptNumber, req.body.outlet || '', req.body.notes || '', req.body.transactionDate || new Date().toISOString()]);
    db.run(`UPDATE crm_customers SET total_spent = total_spent + ?, visit_count = visit_count + 1,
      points = points + ?, last_transaction_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`,
      [amount, points, customerId, tenantId]);
    db.run(`INSERT INTO crm_point_transactions
      (id, tenant_id, customer_id, customer_name, points, type, description, tx_reference, created_by)
      VALUES (?, ?, ?, ?, ?, 'earn', ?, ?, ?)`,
      [nanoid(), tenantId, customerId, customer.name, points, `Poin transaksi ${receiptNumber}`, `crm:${id}`, req.body.createdBy || 'CRM']);
  })();
  res.status(201).json({ success: true, id });
});

router.put('/transactions/:id', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const current = db.get('SELECT * FROM crm_transactions WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL', [req.params.id, tenantId]) as any;
  if (!current) return res.status(409).json({ success: false, error: 'Transaksi POS bersifat read-only atau transaksi tidak ditemukan' });
  const amount = Number(req.body.amount ?? req.body.total_bill ?? current.amount);
  const difference = amount - Number(current.amount);
  const oldPoints = Math.floor(Number(current.amount) / 20000) * 2;
  const newPoints = Math.floor(amount / 20000) * 2;
  transaction(() => {
    db.run(`UPDATE crm_transactions SET amount = ?, receipt_number = COALESCE(?, receipt_number), outlet = COALESCE(?, outlet),
      notes = COALESCE(?, notes), updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`,
      [amount, req.body.receiptNumber || req.body.receipt_number, req.body.outlet, req.body.notes, req.params.id, tenantId]);
    db.run('UPDATE crm_customers SET total_spent = MAX(0, total_spent + ?), points = MAX(0, points + ?), updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?',
      [difference, newPoints - oldPoints, current.customer_id, tenantId]);
    db.run('UPDATE crm_point_transactions SET points = ?, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND tx_reference = ? AND deleted_at IS NULL',
      [newPoints, tenantId, `crm:${req.params.id}`]);
  })();
  res.json({ success: true });
});

router.delete('/transactions/:id', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const current = db.get('SELECT * FROM crm_transactions WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL', [req.params.id, tenantId]) as any;
  if (!current) return res.status(409).json({ success: false, error: 'Transaksi POS bersifat read-only atau transaksi tidak ditemukan' });
  const points = Math.floor(Number(current.amount) / 20000) * 2;
  transaction(() => {
    db.run('UPDATE crm_transactions SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [req.params.id]);
    db.run(`UPDATE crm_customers SET total_spent = MAX(0, total_spent - ?), visit_count = MAX(0, visit_count - 1),
      points = MAX(0, points - ?), updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`,
      [current.amount, points, current.customer_id, tenantId]);
    db.run('UPDATE crm_point_transactions SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND tx_reference = ?',
      [tenantId, `crm:${req.params.id}`]);
  })();
  res.json({ success: true });
});


// --- REWARDS ---

router.get('/rewards', (req, res) => {
  const tenantId = tenantIdFrom(req);
  if (!tenantId) return res.status(400).json({ error: 'tenantId is required' });
  const list = db.query('SELECT * FROM crm_rewards WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at DESC', [tenantId]).map(mapReward);
  res.json({ success: true, list });
});

router.post('/rewards', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const title = req.body.title || req.body.name;
  const points_required = req.body.points_required ?? req.body.pointsRequired ?? 0;
  const { description } = req.body;
  const is_active = req.body.is_active ?? req.body.isActive;
  if (!tenantId || !title) return res.status(400).json({ error: 'tenantId and title are required' });
  const id = nanoid();
  db.run(`INSERT INTO crm_rewards
          (id, tenant_id, title, points_required, description, is_active, is_unlimited, stock, has_expiry,
           expiry_start, expiry_end, hpp_cost, thumbnail_url)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, tenantId, title, points_required || 0, description, is_active !== undefined ? Number(Boolean(is_active)) : 1,
           Number(Boolean(req.body.is_unlimited ?? req.body.isUnlimited ?? true)), Number(req.body.stock || 0),
           Number(Boolean(req.body.has_expiry ?? req.body.hasExpiry ?? false)), req.body.expiry_start ?? req.body.expiryStart ?? null,
           req.body.expiry_end ?? req.body.expiryEnd ?? null, Number(req.body.hpp_cost || 0), req.body.thumbnail_url ?? req.body.thumbnailUrl ?? null]);
  res.status(201).json({ success: true, message: 'Reward added', id });
});

router.put('/rewards/:id', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const title = req.body.title || req.body.name;
  const points_required = req.body.points_required ?? req.body.pointsRequired;
  const { description } = req.body;
  const is_active = req.body.is_active ?? req.body.isActive;
  const { id } = req.params;
  db.run(`UPDATE crm_rewards SET 
          title = COALESCE(?, title), 
          points_required = COALESCE(?, points_required), 
          description = COALESCE(?, description), 
          is_active = COALESCE(?, is_active),
          is_unlimited = COALESCE(?, is_unlimited),
          stock = COALESCE(?, stock),
          has_expiry = COALESCE(?, has_expiry),
          expiry_start = COALESCE(?, expiry_start),
          expiry_end = COALESCE(?, expiry_end),
          hpp_cost = COALESCE(?, hpp_cost),
          thumbnail_url = COALESCE(?, thumbnail_url),
          updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND tenant_id = ?`, 
          [title, points_required, description, is_active === undefined ? undefined : Number(Boolean(is_active)),
           req.body.is_unlimited === undefined && req.body.isUnlimited === undefined ? undefined : Number(Boolean(req.body.is_unlimited ?? req.body.isUnlimited)),
           req.body.stock, req.body.has_expiry === undefined && req.body.hasExpiry === undefined ? undefined : Number(Boolean(req.body.has_expiry ?? req.body.hasExpiry)),
           req.body.expiry_start ?? req.body.expiryStart, req.body.expiry_end ?? req.body.expiryEnd,
           req.body.hpp_cost, req.body.thumbnail_url ?? req.body.thumbnailUrl, id, tenantId]);
  res.json({ success: true, message: 'Reward updated' });
});

router.delete('/rewards/:id', (req, res) => {
  const tId = tenantIdFrom(req);
  db.run('UPDATE crm_rewards SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?', [req.params.id, tId]);
  res.json({ success: true, message: 'Reward deleted' });
});


// --- POINT TRANSACTIONS ---

router.get('/point-transactions', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const customerId = req.query.customerId || req.query.customer_id;
  if (!tenantId) return res.status(400).json({ error: 'tenantId is required' });
  
  let list;
  if (customerId) {
      list = db.query('SELECT * FROM crm_point_transactions WHERE tenant_id = ? AND customer_id = ? AND deleted_at IS NULL ORDER BY created_at DESC', [tenantId, customerId]);
  } else {
      list = db.query('SELECT * FROM crm_point_transactions WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at DESC', [tenantId]);
  }
  
  res.json({ success: true, list });
});

router.post('/point-transactions', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const customerId = req.body.customerId || req.body.customer_id;
  const { points, type, description } = req.body;
  if (!tenantId || !customerId) return res.status(400).json({ error: 'tenantId and customerId are required' });
  
  const id = MemberService.handlePointTransaction(tenantId, customerId, points, type, description, {
    txReference: req.body.tx_reference || req.body.txReference,
    rewardId: req.body.reward_id || req.body.rewardId,
    rewardName: req.body.reward_name || req.body.rewardName,
    createdBy: req.body.created_by || req.body.createdBy,
  });
  const rewardId = req.body.reward_id || req.body.rewardId;
  if (type === 'redeem' && rewardId) {
    db.run(`UPDATE crm_rewards SET stock = CASE WHEN is_unlimited = 1 THEN stock ELSE MAX(0, stock - 1) END,
      updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`, [rewardId, tenantId]);
  }
  
  res.json({ success: true, message: 'Point transaction added', id });
});

router.delete('/point-transactions/:id', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const row = db.get('SELECT * FROM crm_point_transactions WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL', [req.params.id, tenantId]) as any;
  if (!row) return res.status(404).json({ success: false, error: 'Point transaction not found' });
  transaction(() => {
    const delta = row.type === 'redeem' ? Number(row.points) : -Number(row.points);
    db.run('UPDATE crm_customers SET points = MAX(0, points + ?), updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?',
      [delta, row.customer_id, tenantId]);
    db.run('UPDATE crm_point_transactions SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [row.id]);
    if (row.type === 'redeem' && row.reward_id) {
      db.run(`UPDATE crm_rewards SET stock = CASE WHEN is_unlimited = 1 THEN stock ELSE stock + 1 END,
        updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`, [row.reward_id, tenantId]);
    }
  })();
  res.json({ success: true });
});

export default router;
