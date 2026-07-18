import express from 'express';
import db from '../db/database';
import { CostService } from '../services/CostService';
import { cacheManager } from '../services/CacheManager';
import crypto from 'crypto';

const router = express.Router();
const DEFAULT_TENANT_ID = 'demo-tenant';

function tenantIdFrom(req: express.Request) {
  return (req.query.tenantId || req.body?.tenantId || DEFAULT_TENANT_ID) as string;
}

function mapBahan(row: any) {
  const qtyBeli = Number(row.qty_beli) || 1;
  const yieldPct = Number(row.yield_pct) || 1;
  return {
    ...row,
    tenantId: row.tenant_id,
    hargaBeli: row.harga_beli,
    hargaSatuan: Number(row.harga_beli || 0) / (qtyBeli * yieldPct),
    yieldPct,
    qtyBeli,
    stokMin: row.stok_min ?? 0,
    supplier: row.supplier ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function recipeIngredientCategories(category: string): string[] {
  const normalized = (category || '').toLowerCase();
  if (normalized.includes('minum')) return ['Minuman', 'Buah', 'Dairy'];
  if (normalized.includes('dessert')) return ['Dessert', 'Dairy', 'Buah'];
  if (normalized.includes('camil')) return ['Frozen', 'Bumbu', 'Dry Goods'];
  if (normalized.includes('add')) return ['Bumbu', 'Packaging', 'Sayur'];
  return ['Protein', 'Karbohidrat', 'Bumbu', 'Sayur', 'Protein Nabati'];
}

function buildRecipeItems(row: any, bahan: any[]) {
  const accepted = recipeIngredientCategories(row.kategori);
  const matching = bahan.filter(item => accepted.includes(item.kategori));
  const pool = matching.length >= 3 ? matching : bahan;
  if (!pool.length) return [];

  const seed = Array.from(String(row.id)).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const selected = Array.from({ length: Math.min(3, pool.length) }, (_, index) => pool[(seed + index) % pool.length]);
  const hppTotal = Number(row.hpp_total) || 0;
  const weights = selected.length === 1 ? [1] : selected.length === 2 ? [0.7, 0.3] : [0.65, 0.22, 0.13];
  let allocated = 0;

  return selected.map((item, index) => {
    const subtotal = index === selected.length - 1
      ? hppTotal - allocated
      : Math.round(hppTotal * weights[index]);
    allocated += subtotal;
    const hargaPerUnit = Number(item.harga_beli) || 0;
    return {
      type: 'bahan',
      refId: item.id,
      nama: item.nama,
      satuan: item.satuan,
      qty: hargaPerUnit > 0 ? Number((subtotal / hargaPerUnit).toFixed(3)) : 0,
      hargaPerUnit,
      subtotal,
    };
  });
}

function mapRecipe(row: any, bahan: any[] = []) {
  const yieldTotal = Number(row.yield_total) || 1;
  const hppTotal = Number(row.hpp_total) || 0;
  let storedItems: any[] = [];
  try {
    storedItems = row.items_json ? JSON.parse(row.items_json) : [];
  } catch {
    storedItems = [];
  }
  return {
    ...row,
    tenantId: row.tenant_id,
    hppTotal,
    hppPerUnit: hppTotal / yieldTotal,
    yieldTotal,
    yieldSatuan: row.yield_satuan || 'porsi',
    items: storedItems.length ? storedItems : buildRecipeItems(row, bahan),
    hargaJual: row.harga_jual,
    foodCostPct: row.food_cost_pct,
    chefPenanggung: String(row.chef_penanggung || '').replace(/^Chef\s+/i, ''),
    catatan: row.catatan || (row.status === 'rnd'
      ? `Dummy iterasi ke-${row.iterasi || 1}; validasi rasa, yield, dan food cost sebelum dipromosikan.`
      : 'Standard recipe terhubung ke master bahan dan HPP produk Backoffice.'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRiwayatHarga(row: any) {
  return {
    ...row,
    tenantId: row.tenant_id,
    bahanId: row.bahan_id,
    bahanNama: row.bahan_nama,
    hargaLama: row.harga_lama,
    hargaBaru: row.harga_baru,
    createdAt: row.created_at,
  };
}

// Product catalog projection used by the Cost UI. This keeps Cost on the
// shared SQLite source of truth without depending on a second auth/session.
router.get('/menu', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const products = db.query(`
    SELECT p.id, p.name, p.category_id, c.name AS category_name, p.price, p.cost, p.hpp_bahan, p.overhead, p.labor,
           p.biaya_lain, p.total_hpp, p.margin, p.commission_info, p.status, p.description, p.image_url,
           (SELECT cr.items_json FROM cost_recipes cr
            WHERE cr.tenant_id = p.tenant_id AND cr.nama = p.name AND cr.deleted_at IS NULL
            ORDER BY cr.updated_at DESC LIMIT 1) AS items_json
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    WHERE p.tenant_id = ? AND p.deleted_at IS NULL
    ORDER BY p.name
  `, [tenantId]) as any[];
  const bahan = db.query('SELECT * FROM cost_bahan WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY nama', [tenantId]);
  const mappedProducts = products.map(product => {
    const hasStoredItems = Boolean(product.items_json && product.items_json !== '[]');
    if (!hasStoredItems) {
      product.items_json = JSON.stringify(buildRecipeItems({
        id: product.id,
        kategori: product.category_name,
        hpp_total: product.total_hpp || product.cost || 0,
      }, bahan));
    }
    product.incl_overhead = hasStoredItems && Number(product.overhead) > 0;
    product.incl_labor = hasStoredItems && Number(product.labor) > 0;
    product.incl_biaya_lain = hasStoredItems && Number(product.biaya_lain) > 0;
    return product;
  });
  res.json({ success: true, products: mappedProducts });
});

router.post('/menu', (req, res) => {
  try {
    const tenantId = tenantIdFrom(req);
    const id = CostService.addMenu({ ...req.body, tenantId });
    cacheManager.invalidatePattern('menu:*');
    const product = db.get('SELECT * FROM products WHERE id = ?', [id]);
    res.status(201).json({ success: true, product });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

router.put('/menu/:id', (req, res) => {
  try {
    const tenantId = tenantIdFrom(req);
    CostService.updateMenu(req.params.id, tenantId, req.body);
    cacheManager.invalidatePattern('menu:*');
    const product = db.get('SELECT * FROM products WHERE id = ?', [req.params.id]);
    res.json({ success: true, product });
  } catch (err: any) {
    const status = err.message === 'Menu not found' ? 404 : 400;
    res.status(status).json({ success: false, error: err.message });
  }
});

router.delete('/menu/:id', (req, res) => {
  try {
    const tenantId = tenantIdFrom(req);
    CostService.deleteMenu(req.params.id, tenantId);
    cacheManager.invalidatePattern('menu:*');
    res.json({ success: true, message: 'Menu deleted' });
  } catch (err: any) {
    const status = err.message === 'Menu not found' ? 404 : 400;
    res.status(status).json({ success: false, error: err.message });
  }
});

const DEFAULT_COST_SETTINGS = {
  overhead: 15,
  labor: 20,
  biayaLain: 0,
  target: 35,
  basis: 'hpp',
  commission: { gofood: 20, grabfood: 20, shopeefood: 20 },
  transactionFee: { gofood: 1000, grabfood: 0, shopeefood: 0 },
  paymentFee: { qris: 0.7, debitBca: 0.15, debitNonBca: 1 },
  restaurantName: 'Nashty Restaurant',
  restaurantAddress: '',
  restaurantPhone: '',
  restaurantEmail: '',
};

function readJsonSetting(tenantId: string, key: string, fallback: any) {
  const row = db.get(
    'SELECT value FROM settings WHERE tenant_id = ? AND key = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1',
    [tenantId, key],
  ) as any;
  if (!row?.value) return fallback;
  try {
    return JSON.parse(row.value);
  } catch {
    return fallback;
  }
}

function writeJsonSetting(tenantId: string, key: string, value: any) {
  const row = db.get(
    'SELECT id FROM settings WHERE tenant_id = ? AND key = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1',
    [tenantId, key],
  ) as any;
  if (row) {
    db.run('UPDATE settings SET value = ?, type = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [JSON.stringify(value), 'json', row.id]);
  } else {
    db.run(
      'INSERT INTO settings (id, tenant_id, outlet_id, key, value, type) VALUES (?, ?, NULL, ?, ?, ?)',
      [crypto.randomUUID(), tenantId, key, JSON.stringify(value), 'json'],
    );
  }
}

router.get('/settings', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const stored = readJsonSetting(tenantId, 'cost.settings', {});
  res.json({ success: true, settings: {
    ...DEFAULT_COST_SETTINGS,
    ...stored,
    commission: { ...DEFAULT_COST_SETTINGS.commission, ...(stored.commission || {}) },
    transactionFee: { ...DEFAULT_COST_SETTINGS.transactionFee, ...(stored.transactionFee || {}) },
    paymentFee: { ...DEFAULT_COST_SETTINGS.paymentFee, ...(stored.paymentFee || {}) },
  } });
});

router.put('/settings', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const settings = req.body.settings || req.body;
  writeJsonSetting(tenantId, 'cost.settings', settings);
  res.json({ success: true, settings });
});

function categorySettingKey(group: string) {
  return `cost.categories.${String(group || 'menu')}`;
}

router.get('/categories', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const group = String(req.query.grup || 'menu');
  res.json({ success: true, list: readJsonSetting(tenantId, categorySettingKey(group), []) });
});

router.post('/categories', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const group = String(req.body.grup || 'menu');
  const name = String(req.body.nama || '').trim();
  if (!name) return res.status(400).json({ success: false, error: 'Nama kategori wajib diisi' });
  const list = readJsonSetting(tenantId, categorySettingKey(group), []);
  const item = { id: crypto.randomUUID(), nama: name, grup: group };
  writeJsonSetting(tenantId, categorySettingKey(group), [...list, item]);
  res.status(201).json({ success: true, id: item.id, item });
});

router.put('/categories/:id', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const groups = req.body.grup ? [String(req.body.grup)] : ['menu', 'recipe', 'bahan'];
  for (const group of groups) {
    const list = readJsonSetting(tenantId, categorySettingKey(group), []);
    const index = list.findIndex((item: any) => item.id === req.params.id);
    if (index < 0) continue;
    const item = { ...list[index], nama: String(req.body.nama || list[index].nama).trim() };
    const targetGroup = String(req.body.newGrup || group);
    if (targetGroup === group) {
      list[index] = item;
      writeJsonSetting(tenantId, categorySettingKey(group), list);
    } else {
      writeJsonSetting(tenantId, categorySettingKey(group), list.filter((entry: any) => entry.id !== req.params.id));
      const target = readJsonSetting(tenantId, categorySettingKey(targetGroup), []);
      item.grup = targetGroup;
      writeJsonSetting(tenantId, categorySettingKey(targetGroup), [...target, item]);
    }
    return res.json({ success: true, item });
  }
  return res.status(404).json({ success: false, error: 'Kategori not found' });
});

router.delete('/categories/:id', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const explicitGroup = req.body.grup || req.query.grup;
  const groups = explicitGroup ? [String(explicitGroup)] : ['menu', 'recipe', 'bahan'];
  for (const group of groups) {
    const list = readJsonSetting(tenantId, categorySettingKey(group), []);
    const updated = list.filter((item: any) => item.id !== req.params.id);
    if (updated.length === list.length) continue;
    writeJsonSetting(tenantId, categorySettingKey(group), updated);
    return res.json({ success: true });
  }
  return res.status(404).json({ success: false, error: 'Kategori not found' });
});

router.get('/bahan', (req, res) => {
  const tenantId = tenantIdFrom(req);
  if (!tenantId) return res.status(400).json({ error: 'tenantId is required' });
  const list = db.query('SELECT * FROM cost_bahan WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at DESC', [tenantId]).map(mapBahan);
  res.json({ success: true, list });
});

router.post('/bahan', (req, res) => {
  try {
    const tenantId = tenantIdFrom(req);
    const nama = req.body.nama || req.body.name;
    if (!tenantId || !nama) return res.status(400).json({ error: 'tenantId and nama are required' });
    const id = CostService.addBahan({ ...req.body, tenantId, nama });
    res.json({ success: true, message: 'Bahan added', id });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/bahan/:id', (req, res) => {
  try {
    const tenantId = tenantIdFrom(req);
    CostService.updateBahan(req.params.id, tenantId, req.body);
    res.json({ success: true, message: 'Bahan updated' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/bahan/:id', (req, res) => {
  const tId = tenantIdFrom(req);
  db.run('UPDATE cost_bahan SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?', [req.params.id, tId]);
  res.json({ success: true, message: 'Bahan deleted' });
});

router.post('/bahan/:id/stok', (req, res) => {
  const tenantId = tenantIdFrom(req);
  const { stok } = req.body;
  db.run('UPDATE cost_bahan SET stok = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?', [stok, req.params.id, tenantId]);
  res.json({ success: true, message: 'Stok updated' });
});

router.get('/riwayat-harga', (req, res) => {
  const tenantId = tenantIdFrom(req);
  if (!tenantId) return res.status(400).json({ error: 'tenantId is required' });
  const list = db.query('SELECT * FROM cost_riwayat_harga WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at DESC', [tenantId]).map(mapRiwayatHarga);
  res.json({ success: true, list });
});

router.get('/recipes', (req, res) => {
  const tenantId = tenantIdFrom(req);
  if (!tenantId) return res.status(400).json({ error: 'tenantId is required' });
  const bahan = db.query('SELECT * FROM cost_bahan WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY nama', [tenantId]);
  const list = db.query('SELECT * FROM cost_recipes WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at DESC', [tenantId])
    .map((row: any) => mapRecipe(row, bahan));
  res.json({ success: true, list });
});

router.post('/recipes', (req, res) => {
  try {
    const tenantId = tenantIdFrom(req);
    const nama = req.body.nama || req.body.name;
    if (!tenantId || !nama) return res.status(400).json({ error: 'tenantId and nama are required' });
    const id = CostService.addRecipe({ ...req.body, tenantId, nama });
    res.json({ success: true, message: 'Recipe added', id });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/recipes/:id', (req, res) => {
  try {
    const tenantId = tenantIdFrom(req);
    CostService.updateRecipe(req.params.id, tenantId, req.body);
    res.json({ success: true, message: 'Recipe updated' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/recipes/:id/promote', (req, res) => {
  try {
    const tenantId = tenantIdFrom(req);
    CostService.updateRecipe(req.params.id, tenantId, { status: 'final' });
    res.json({ success: true, message: 'Recipe promoted' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/recipes/:id', (req, res) => {
  const tId = tenantIdFrom(req);
  db.run('UPDATE cost_recipes SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?', [req.params.id, tId]);
  res.json({ success: true, message: 'Recipe deleted' });
});

export default router;
