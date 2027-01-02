import express from 'express';
import request from 'supertest';
import { get, initDatabase, run } from '../db/database';

jest.mock('nanoid', () => ({ nanoid: () => `cost-test-${Date.now()}-${Math.random()}` }));
const costsRoutes = require('./costs').default;

const app = express();
app.use(express.json());
app.use('/api/costs', costsRoutes);

const tenantId = 'demo-tenant';
const productName = '__COST_CRUD_TEST_MENU__';
const categoryName = '__COST_CRUD_TEST_CATEGORY__';
const bahanName = '__COST_CRUD_TEST_BAHAN__';
const recipeName = '__COST_CRUD_TEST_RECIPE__';
const rndName = '__COST_CRUD_TEST_RND__';
let previousCostSetting: any = null;

function cleanup() {
  run('DELETE FROM cost_riwayat_harga WHERE tenant_id = ? AND bahan_nama = ?', [tenantId, bahanName]);
  run('DELETE FROM cost_bahan WHERE tenant_id = ? AND nama = ?', [tenantId, bahanName]);
  run('DELETE FROM cost_recipes WHERE tenant_id = ? AND nama = ?', [tenantId, productName]);
  run('DELETE FROM cost_recipes WHERE tenant_id = ? AND nama = ?', [tenantId, recipeName]);
  run('DELETE FROM cost_recipes WHERE tenant_id = ? AND nama = ?', [tenantId, rndName]);
  run('DELETE FROM products WHERE tenant_id = ? AND name = ?', [tenantId, productName]);
  run('DELETE FROM categories WHERE tenant_id = ? AND name = ?', [tenantId, categoryName]);
  run("DELETE FROM settings WHERE tenant_id = ? AND key LIKE 'cost.%test%'", [tenantId]);
}

describe('Cost menu CRUD integration', () => {
  beforeAll(async () => {
    await initDatabase();
    cleanup();
  });
  afterAll(cleanup);

  it('creates a Cost menu in the shared Backoffice products table', async () => {
    const response = await request(app)
      .post('/api/costs/menu')
      .send({
        tenantId,
        nama: productName,
        kategori: categoryName,
        hargaJual: 42000,
        hppBahan: 10000,
        overhead: 2000,
        labor: 1500,
        biayaLain: 0,
        totalHpp: 13500,
        margin: 28500,
        commission: { gofood: { komisi: 8400 } },
      });

    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);

    const product = get(
      'SELECT * FROM products WHERE tenant_id = ? AND name = ? AND deleted_at IS NULL',
      [tenantId, productName],
    ) as any;
    const recipe = get(
      'SELECT * FROM cost_recipes WHERE tenant_id = ? AND nama = ? AND deleted_at IS NULL',
      [tenantId, productName],
    ) as any;

    expect(product.price).toBe(42000);
    expect(product.total_hpp).toBe(13500);
    expect(recipe.hpp_total).toBe(13500);
  });

  it('updates price without erasing existing HPP when the current Cost UI sends an empty item list', async () => {
    const product = get(
      'SELECT id FROM products WHERE tenant_id = ? AND name = ? AND deleted_at IS NULL',
      [tenantId, productName],
    ) as any;

    const response = await request(app)
      .put(`/api/costs/menu/${product.id}`)
      .send({
        tenantId,
        nama: productName,
        kategori: categoryName,
        hargaJual: 43000,
        items: [],
        hppBahan: 0,
        overhead: 0,
        labor: 0,
        biayaLain: 0,
        totalHpp: 0,
        margin: 43000,
      });

    expect(response.status).toBe(200);

    const updated = get('SELECT * FROM products WHERE id = ?', [product.id]) as any;
    expect(updated.price).toBe(43000);
    expect(updated.total_hpp).toBe(13500);
    expect(updated.margin).toBe(29500);
  });

  it('recalculates the shared product total when its final recipe ingredient cost changes', async () => {
    const recipe = get(
      'SELECT id FROM cost_recipes WHERE tenant_id = ? AND nama = ? AND deleted_at IS NULL',
      [tenantId, productName],
    ) as any;

    const response = await request(app)
      .put(`/api/costs/recipes/${recipe.id}`)
      .send({ tenantId, hppTotal: 11000 });
    expect(response.status).toBe(200);

    const product = get(
      'SELECT * FROM products WHERE tenant_id = ? AND name = ? AND deleted_at IS NULL',
      [tenantId, productName],
    ) as any;
    expect(product.hpp_bahan).toBe(11000);
    expect(product.total_hpp).toBe(14500);
    expect(product.total_hpp).toBe(product.hpp_bahan + product.overhead + product.labor + product.biaya_lain);
    expect(product.margin).toBe(product.price - product.total_hpp);
  });

  it('soft-deletes the shared product and matching Cost recipe', async () => {
    const product = get(
      'SELECT id FROM products WHERE tenant_id = ? AND name = ? AND deleted_at IS NULL',
      [tenantId, productName],
    ) as any;

    const response = await request(app)
      .delete(`/api/costs/menu/${product.id}`)
      .query({ tenantId });

    expect(response.status).toBe(200);
    expect((get('SELECT deleted_at FROM products WHERE id = ?', [product.id]) as any).deleted_at).not.toBeNull();
    expect((get('SELECT deleted_at FROM cost_recipes WHERE tenant_id = ? AND nama = ?', [tenantId, productName]) as any).deleted_at).not.toBeNull();
  });
});

describe('Cost supporting CRUD integration', () => {
  beforeAll(async () => {
    await initDatabase();
    previousCostSetting = get(
      "SELECT * FROM settings WHERE tenant_id = ? AND key = 'cost.settings' AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1",
      [tenantId],
    );
    cleanup();
  });
  afterAll(() => {
    cleanup();
    run("DELETE FROM settings WHERE tenant_id = ? AND key = 'cost.settings'", [tenantId]);
    if (previousCostSetting) {
      run(
        `INSERT INTO settings (id, tenant_id, outlet_id, key, value, type, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [previousCostSetting.id, previousCostSetting.tenant_id, previousCostSetting.outlet_id,
          previousCostSetting.key, previousCostSetting.value, previousCostSetting.type,
          previousCostSetting.created_at, previousCostSetting.updated_at, previousCostSetting.deleted_at],
      );
    }
  });

  it('creates, updates, tracks the price, and deletes a bahan', async () => {
    const created = await request(app).post('/api/costs/bahan').send({
      tenantId,
      nama: bahanName,
      kategori: 'Protein',
      satuan: 'kg',
      qtyBeli: 5,
      hargaBeli: 10000,
      yieldPct: 0.9,
      supplier: 'Test Supplier',
      stok: 2,
    });
    expect(created.status).toBe(200);
    const listedBahan = (await request(app).get('/api/costs/bahan').query({ tenantId })).body.list
      .find((item: any) => item.id === created.body.id);
    expect(listedBahan.qtyBeli).toBe(5);
    expect(listedBahan.supplier).toBe('Test Supplier');
    expect(listedBahan.hargaSatuan).toBeCloseTo(2222.222, 2);

    const updated = await request(app).put(`/api/costs/bahan/${created.body.id}`).send({
      tenantId,
      hargaBeli: 12000,
    });
    expect(updated.status).toBe(200);
    expect((get('SELECT harga_beli FROM cost_bahan WHERE id = ?', [created.body.id]) as any).harga_beli).toBe(12000);
    expect((get('SELECT delta FROM cost_riwayat_harga WHERE bahan_id = ? ORDER BY created_at DESC', [created.body.id]) as any).delta).toBe(20);

    expect((await request(app).delete(`/api/costs/bahan/${created.body.id}`).query({ tenantId })).status).toBe(200);
    expect((get('SELECT deleted_at FROM cost_bahan WHERE id = ?', [created.body.id]) as any).deleted_at).not.toBeNull();
  });

  it('persists recipe status, yield, notes, and exact ingredient composition across CRUD', async () => {
    const items = [{
      type: 'bahan', refId: 'cost-demo-bahan-ayam-paha', nama: 'Ayam Paha Fillet',
      satuan: 'kg', qty: 0.25, hargaPerUnit: 42000, subtotal: 10500,
    }];
    const created = await request(app).post('/api/costs/recipes').send({
      tenantId,
      nama: recipeName,
      kategori: 'Makanan',
      status: 'final',
      items,
      hppTotal: 10500,
      yieldTotal: 2,
      yieldSatuan: 'porsi',
      catatan: 'Test recipe note',
    });
    expect(created.status).toBe(200);

    const listed = (await request(app).get('/api/costs/recipes').query({ tenantId })).body.list
      .find((recipe: any) => recipe.id === created.body.id);
    expect(listed.status).toBe('final');
    expect(listed.yieldTotal).toBe(2);
    expect(listed.hppPerUnit).toBe(5250);
    expect(listed.items).toEqual(items);
    expect(listed.catatan).toBe('Test recipe note');

    const updated = await request(app).put(`/api/costs/recipes/${created.body.id}`).send({
      tenantId,
      hppTotal: 12000,
      yieldTotal: 3,
      items: [{ ...items[0], subtotal: 12000 }],
    });
    expect(updated.status).toBe(200);
    const updatedList = (await request(app).get('/api/costs/recipes').query({ tenantId })).body.list
      .find((recipe: any) => recipe.id === created.body.id);
    expect(updatedList.hppTotal).toBe(12000);
    expect(updatedList.hppPerUnit).toBe(4000);
    expect(updatedList.items[0].subtotal).toBe(12000);

    expect((await request(app).delete(`/api/costs/recipes/${created.body.id}`).query({ tenantId })).status).toBe(200);
  });

  it('creates, updates, promotes, and deletes an R&D recipe', async () => {
    const created = await request(app).post('/api/costs/recipes').send({
      tenantId,
      nama: rndName,
      kategori: 'Makanan',
      status: 'rnd',
      iterasi: 2,
      chefPenanggung: 'Raka',
      hppTotal: 9000,
      yieldTotal: 2,
      yieldSatuan: 'porsi',
      items: [],
      catatan: 'R&D awal',
    });
    expect(created.status).toBe(200);

    expect((await request(app).put(`/api/costs/recipes/${created.body.id}`).send({
      tenantId,
      iterasi: 3,
      catatan: 'R&D diperbarui',
    })).status).toBe(200);
    expect((await request(app).put(`/api/costs/recipes/${created.body.id}/promote`).send({ tenantId })).status).toBe(200);

    const promoted = (await request(app).get('/api/costs/recipes').query({ tenantId })).body.list
      .find((recipe: any) => recipe.id === created.body.id);
    expect(promoted.status).toBe('final');
    expect(promoted.iterasi).toBe(3);
    expect(promoted.catatan).toBe('R&D diperbarui');

    expect((await request(app).delete(`/api/costs/recipes/${created.body.id}`).query({ tenantId })).status).toBe(200);
  });

  it('persists Cost settings and category CRUD', async () => {
    const settings = {
      overhead: 17,
      labor: 21,
      biayaLain: 2,
      target: 34,
      commission: { gofood: 20, grabfood: 20, shopeefood: 20 },
      transactionFee: { gofood: 1000, grabfood: 0, shopeefood: 0 },
      paymentFee: { qris: 0.7, debitBca: 0.15, debitNonBca: 1 },
    };
    expect((await request(app).put('/api/costs/settings').send({ tenantId, settings })).status).toBe(200);
    const savedSettings = (await request(app).get('/api/costs/settings').query({ tenantId })).body.settings;
    expect(savedSettings.overhead).toBe(17);
    expect(savedSettings.commission.grabfood).toBe(20);
    expect(savedSettings.transactionFee.gofood).toBe(1000);
    expect(savedSettings.paymentFee.debitBca).toBe(0.15);

    const created = await request(app).post('/api/costs/categories').send({ tenantId, grup: 'menu-test', nama: 'Test Category' });
    expect(created.status).toBe(201);
    const listed = await request(app).get('/api/costs/categories').query({ tenantId, grup: 'menu-test' });
    expect(listed.body.list.some((item: any) => item.nama === 'Test Category')).toBe(true);

    expect((await request(app).put(`/api/costs/categories/${created.body.id}`).send({ tenantId, grup: 'menu-test', nama: 'Updated Category' })).status).toBe(200);
    expect((await request(app).delete(`/api/costs/categories/${created.body.id}`).send({ tenantId, grup: 'menu-test' })).status).toBe(200);
  });
});
