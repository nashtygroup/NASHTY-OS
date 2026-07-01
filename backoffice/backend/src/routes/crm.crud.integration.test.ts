import express from 'express';
import request from 'supertest';
import { get, initDatabase, run } from '../db/database';

jest.mock('nanoid', () => ({ nanoid: () => `crm-test-${Date.now()}-${Math.random()}` }));
const crmRoutes = require('./crm').default;

const app = express();
app.use(express.json());
app.use('/api/crm', crmRoutes);

const tenantId = 'demo-tenant';
const customerName = '__CRM CRUD TEST__';
const phone = '628199990001';
const orderId = '__CRM_POS_ORDER_TEST__';

function cleanup() {
  run('DELETE FROM crm_reviews WHERE tenant_id = ? AND customer_id IN (SELECT id FROM crm_customers WHERE name = ?)', [tenantId, customerName]);
  run('DELETE FROM crm_point_transactions WHERE tenant_id = ? AND customer_id IN (SELECT id FROM crm_customers WHERE name = ?)', [tenantId, customerName]);
  run("DELETE FROM crm_transactions WHERE tenant_id = ? AND receipt_number LIKE '__CRM_TEST_%'", [tenantId]);
  run('DELETE FROM orders WHERE id = ?', [orderId]);
  run('DELETE FROM crm_customers WHERE tenant_id = ? AND name = ?', [tenantId, customerName]);
  run("DELETE FROM crm_rewards WHERE tenant_id = ? AND title LIKE '__CRM_TEST_%'", [tenantId]);
}

describe('CRM shared-database CRUD integration', () => {
  beforeAll(async () => {
    await initDatabase();
    cleanup();
  });
  afterAll(cleanup);

  it('persists complete customer fields through create, read, update, and delete', async () => {
    const created = await request(app).post('/api/crm/customers').send({
      tenantId,
      full_name: customerName,
      whatsapp_number: phone,
      email: 'crm-test@nashty.local',
      region: 'Bekasi',
      city: 'Galaxy',
      address_notes: 'Dekat outlet',
      tags: ['VIP', 'Ayam'],
      notes: 'Customer test',
    });
    expect(created.status).toBe(201);

    const detail = await request(app).get(`/api/crm/customers/${created.body.id}`).query({ tenantId });
    expect(detail.status).toBe(200);
    expect(detail.body.customer.region).toBe('Bekasi');
    expect(detail.body.customer.tags).toEqual(['VIP', 'Ayam']);

    expect((await request(app).put(`/api/crm/customers/${created.body.id}`).send({
      tenantId,
      full_name: customerName,
      whatsapp_number: phone,
      city: 'Harapan Indah',
      spending_segment: 'VIP',
    })).status).toBe(200);

    expect((await request(app).get(`/api/crm/customers/${created.body.id}`).query({ tenantId })).body.customer.city).toBe('Harapan Indah');
    expect((await request(app).delete(`/api/crm/customers/${created.body.id}`).query({ tenantId })).status).toBe(200);
  });

  it('projects paid POS orders into CRM customer totals and transactions', async () => {
    const customer = await request(app).post('/api/crm/customers').send({ tenantId, full_name: customerName, whatsapp_number: phone });
    const outlet = get('SELECT id FROM outlets WHERE tenant_id = ? AND deleted_at IS NULL LIMIT 1', [tenantId]) as any;
    const user = get('SELECT id FROM users WHERE tenant_id = ? AND deleted_at IS NULL LIMIT 1', [tenantId]) as any;
    run(`INSERT INTO orders
      (id, tenant_id, outlet_id, user_id, order_number, order_type, customer_name, customer_phone,
       subtotal, discount, tax, service_charge, total, payment_status, order_status, kitchen_status)
      VALUES (?, ?, ?, ?, ?, 'dine-in', ?, ?, 50000, 0, 0, 0, 50000, 'paid', 'completed', 'served')`,
      [orderId, tenantId, outlet.id, user.id, '__CRM_TEST_POS__', customerName, phone]);

    const detail = await request(app).get(`/api/crm/customers/${customer.body.id}`).query({ tenantId });
    expect(detail.body.customer.total_spending).toBe(50000);
    expect(detail.body.customer.total_transactions).toBe(1);

    const transactions = await request(app).get('/api/crm/transactions').query({ tenantId, customerId: customer.body.id });
    expect(transactions.status).toBe(200);
    expect(transactions.body.list.some((tx: any) => tx.order_id === orderId && tx.source === 'pos')).toBe(true);
  });

  it('supports safe manual transaction CRUD and point balance recalculation', async () => {
    const customer = get('SELECT id FROM crm_customers WHERE tenant_id = ? AND name = ? AND deleted_at IS NULL', [tenantId, customerName]) as any;
    const created = await request(app).post('/api/crm/transactions').send({
      tenantId,
      customerId: customer.id,
      amount: 30000,
      receiptNumber: '__CRM_TEST_MANUAL__',
      outlet: 'Galaxy Bekasi',
      notes: 'Manual CRM',
    });
    expect(created.status).toBe(201);
    expect((get('SELECT points FROM crm_customers WHERE id = ?', [customer.id]) as any).points).toBe(2);

    expect((await request(app).put(`/api/crm/transactions/${created.body.id}`).send({ tenantId, amount: 35000, notes: 'Updated' })).status).toBe(200);
    expect((get('SELECT amount FROM crm_transactions WHERE id = ?', [created.body.id]) as any).amount).toBe(35000);
    expect((get('SELECT points FROM crm_customers WHERE id = ?', [customer.id]) as any).points).toBe(2);

    expect((await request(app).delete(`/api/crm/transactions/${created.body.id}`).query({ tenantId })).status).toBe(200);
    expect((get('SELECT deleted_at FROM crm_transactions WHERE id = ?', [created.body.id]) as any).deleted_at).not.toBeNull();
    expect((get('SELECT points FROM crm_customers WHERE id = ?', [customer.id]) as any).points).toBe(0);
  });

  it('persists extended reward fields through CRUD', async () => {
    const created = await request(app).post('/api/crm/rewards').send({
      tenantId,
      name: '__CRM_TEST_REWARD__',
      pointsRequired: 25,
      description: 'Reward test',
      isActive: true,
      stock: 10,
      isUnlimited: false,
      hpp_cost: 12000,
    });
    expect(created.status).toBe(201);
    const reward = (await request(app).get('/api/crm/rewards').query({ tenantId })).body.list
      .find((item: any) => item.id === created.body.id);
    expect(reward.stock).toBe(10);
    expect(reward.hpp_cost).toBe(12000);

    expect((await request(app).put(`/api/crm/rewards/${created.body.id}`).send({ tenantId, stock: 8 })).status).toBe(200);
    expect((await request(app).delete(`/api/crm/rewards/${created.body.id}`).query({ tenantId })).status).toBe(200);
  });
});
