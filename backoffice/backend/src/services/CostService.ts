import { get, run, transaction } from '../db/database';
import { nanoid } from 'nanoid';

export class CostService {
  private static slug(value: string) {
    return String(value || 'menu')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'menu';
  }

  private static ensureCategory(tenantId: string, category: string) {
    const requested = String(category || 'Lainnya').trim() || 'Lainnya';
    const existing = get(
      `SELECT id FROM categories
       WHERE tenant_id = ? AND deleted_at IS NULL
         AND (id = ? OR LOWER(name) = LOWER(?))
       LIMIT 1`,
      [tenantId, requested, requested],
    ) as any;
    if (existing) return existing.id;

    const id = nanoid();
    run(
      `INSERT INTO categories (id, tenant_id, name, slug, status)
       VALUES (?, ?, ?, ?, 'active')`,
      [id, tenantId, requested, `${this.slug(requested)}-${nanoid(6)}`],
    );
    return id;
  }

  private static menuNumbers(data: any, existing?: any) {
    const hasItems = Array.isArray(data.items) && data.items.length > 0;
    const requestedTotal = data.totalHpp ?? data.total_hpp;
    const shouldReplaceHpp = requestedTotal !== undefined
      && (Number(requestedTotal) > 0 || Number(existing?.total_hpp || 0) === 0 || hasItems);
    const totalHpp = shouldReplaceHpp ? Number(requestedTotal || 0) : Number(existing?.total_hpp || 0);
    const price = Number(data.salePrice ?? data.hargaJual ?? data.price ?? existing?.price ?? 0);

    return {
      price,
      hppBahan: shouldReplaceHpp ? Number(data.hppBahan ?? data.hpp_bahan ?? totalHpp) : Number(existing?.hpp_bahan || 0),
      overhead: shouldReplaceHpp ? Number(data.overhead || 0) : Number(existing?.overhead || 0),
      labor: shouldReplaceHpp ? Number(data.labor || 0) : Number(existing?.labor || 0),
      biayaLain: shouldReplaceHpp ? Number(data.biayaLain ?? data.biaya_lain ?? 0) : Number(existing?.biaya_lain || 0),
      totalHpp,
      margin: price - totalHpp,
    };
  }

  private static normalizeBahan(data: any) {
    return {
      tenantId: data.tenantId || data.tenant_id || 'demo-tenant',
      nama: data.nama || data.name,
      kategori: data.kategori || data.category,
      harga_beli: data.harga_beli ?? data.hargaBeli ?? data.price,
      satuan: data.satuan || data.unit,
      qty_beli: data.qty_beli ?? data.qtyBeli,
      yield_pct: data.yield_pct ?? data.yieldPct,
      stok: data.stok ?? data.stock,
      stok_min: data.stok_min ?? data.stokMin,
      supplier: data.supplier,
    };
  }

  private static normalizeRecipe(data: any) {
    return {
      tenantId: data.tenantId || data.tenant_id || 'demo-tenant',
      nama: data.nama || data.name,
      kategori: data.kategori || data.category,
      hpp_total: data.hpp_total ?? data.hppTotal,
      harga_jual: data.harga_jual ?? data.hargaJual,
      food_cost_pct: data.food_cost_pct ?? data.foodCostPct,
      margin: data.margin,
      chef_penanggung: data.chef_penanggung ?? data.chefPenanggung,
      status: data.status,
      iterasi: data.iterasi,
      items_json: data.items !== undefined ? JSON.stringify(data.items) : undefined,
      yield_total: data.yield_total ?? data.yieldTotal,
      yield_satuan: data.yield_satuan ?? data.yieldSatuan,
      catatan: data.catatan,
    };
  }

  /**
   * Add new ingredient (Bahan)
   */
  static addBahan(data: any) {
    const bahan = this.normalizeBahan(data);
    const id = nanoid();
    run(`INSERT INTO cost_bahan
          (id, tenant_id, nama, kategori, harga_beli, satuan, qty_beli, yield_pct, stok, stok_min, supplier)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
         [id, bahan.tenantId, bahan.nama, bahan.kategori, bahan.harga_beli ?? 0, bahan.satuan,
          bahan.qty_beli ?? 1, bahan.yield_pct ?? 1, bahan.stok ?? 0, bahan.stok_min ?? 0, bahan.supplier || null]);
    return id;
  }

  /**
   * Update ingredient and record price history if changed
   */
  static updateBahan(id: string, tenantId: string, data: any) {
    const bahan = this.normalizeBahan({ ...data, tenantId });
    const oldBahan = get('SELECT * FROM cost_bahan WHERE id = ? AND tenant_id = ?', [id, tenantId]) as any;
    if (!oldBahan) throw new Error('Bahan not found');

    const doTransaction = transaction(() => {
      // Record price history if price changed
      if (bahan.harga_beli !== undefined && bahan.harga_beli !== oldBahan.harga_beli) {
        const deltaPct = oldBahan.harga_beli > 0
          ? ((bahan.harga_beli - oldBahan.harga_beli) / oldBahan.harga_beli) * 100
          : 0;
        run(`INSERT INTO cost_riwayat_harga (id, tenant_id, bahan_id, bahan_nama, harga_lama, harga_baru, delta)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
             [nanoid(), tenantId, id, oldBahan.nama, oldBahan.harga_beli, bahan.harga_beli, deltaPct]);
      }

      run(`UPDATE cost_bahan SET 
             nama = COALESCE(?, nama), 
             kategori = COALESCE(?, kategori), 
             harga_beli = COALESCE(?, harga_beli), 
             satuan = COALESCE(?, satuan), 
             qty_beli = COALESCE(?, qty_beli),
             yield_pct = COALESCE(?, yield_pct), 
             stok = COALESCE(?, stok),
             stok_min = COALESCE(?, stok_min),
             supplier = COALESCE(?, supplier),
             updated_at = CURRENT_TIMESTAMP
             WHERE id = ? AND tenant_id = ?`, 
             [bahan.nama, bahan.kategori, bahan.harga_beli, bahan.satuan, bahan.qty_beli, bahan.yield_pct,
              bahan.stok, bahan.stok_min, bahan.supplier, id, tenantId]);
    });
    
    doTransaction();
  }

  /**
   * Add new recipe
   */
  static addRecipe(data: any) {
    const recipe = this.normalizeRecipe(data);
    const id = nanoid();
    const doTransaction = transaction(() => {
      run(`INSERT INTO cost_recipes
            (id, tenant_id, nama, kategori, status, hpp_total, harga_jual, food_cost_pct, margin,
             iterasi, chef_penanggung, items_json, yield_total, yield_satuan, catatan)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
           [id, recipe.tenantId, recipe.nama, recipe.kategori, recipe.status || 'rnd', recipe.hpp_total ?? 0,
            recipe.harga_jual ?? 0, recipe.food_cost_pct ?? 0, recipe.margin ?? 0, recipe.iterasi ?? 1,
            recipe.chef_penanggung, recipe.items_json ?? '[]', recipe.yield_total ?? 1,
            recipe.yield_satuan || 'porsi', recipe.catatan || '']);
      
      this.syncRecipeCost(recipe.tenantId, recipe.nama, recipe.hpp_total ?? 0);
    });
    doTransaction();
    return id;
  }

  /**
   * Update recipe and sync its cost to products table
   */
  static updateRecipe(id: string, tenantId: string, data: any) {
    const recipeData = this.normalizeRecipe({ ...data, tenantId });
    const doTransaction = transaction(() => {
      run(`UPDATE cost_recipes SET 
             nama = COALESCE(?, nama), 
             kategori = COALESCE(?, kategori), 
             hpp_total = COALESCE(?, hpp_total), 
             harga_jual = COALESCE(?, harga_jual), 
             food_cost_pct = COALESCE(?, food_cost_pct), 
             margin = COALESCE(?, margin),
             chef_penanggung = COALESCE(?, chef_penanggung),
             status = COALESCE(?, status),
             iterasi = COALESCE(?, iterasi),
             items_json = COALESCE(?, items_json),
             yield_total = COALESCE(?, yield_total),
             yield_satuan = COALESCE(?, yield_satuan),
             catatan = COALESCE(?, catatan),
             updated_at = CURRENT_TIMESTAMP
             WHERE id = ? AND tenant_id = ?`, 
             [recipeData.nama, recipeData.kategori, recipeData.hpp_total, recipeData.harga_jual, recipeData.food_cost_pct,
              recipeData.margin, recipeData.chef_penanggung, recipeData.status, recipeData.iterasi,
              recipeData.items_json, recipeData.yield_total, recipeData.yield_satuan, recipeData.catatan, id, tenantId]);

      if (recipeData.hpp_total !== undefined) {
        // Find the recipe name to sync
        const recipe = get('SELECT nama FROM cost_recipes WHERE id = ? AND tenant_id = ?', [id, tenantId]) as any;
        if (recipe) {
          this.syncRecipeCost(tenantId, recipe.nama, recipeData.hpp_total);
        }
      }
    });
    doTransaction();
  }

  /**
   * Synchronize Recipe Cost to Product Cost (Wave 5 Integration)
   */
  static syncRecipeCost(tenantId: string, recipeName: string, hppTotal: number) {
    // We assume recipe nama matches product name. Keep all product cost columns
    // aligned so POS/Backoffice/Menu Engineering read the same HPP source.
    run(`
      UPDATE products
      SET cost = ? + COALESCE(overhead, 0) + COALESCE(labor, 0) + COALESCE(biaya_lain, 0),
          hpp_bahan = ?,
          total_hpp = ? + COALESCE(overhead, 0) + COALESCE(labor, 0) + COALESCE(biaya_lain, 0),
          margin = price - (? + COALESCE(overhead, 0) + COALESCE(labor, 0) + COALESCE(biaya_lain, 0)),
          updated_at = CURRENT_TIMESTAMP
      WHERE name = ? AND tenant_id = ? AND deleted_at IS NULL
    `, [hppTotal, hppTotal, hppTotal, hppTotal, recipeName, tenantId]);
  }

  static addMenu(data: any) {
    const tenantId = data.tenantId || data.tenant_id || 'demo-tenant';
    const name = String(data.nama || data.name || '').trim();
    if (!name) throw new Error('Nama menu wajib diisi');
    const id = nanoid();
    const categoryId = this.ensureCategory(tenantId, data.kategori || data.category || data.categoryId);
    const values = this.menuNumbers(data);

    transaction(() => {
      run(
        `INSERT INTO products
          (id, tenant_id, category_id, name, slug, description, price, cost, hpp_bahan, overhead, labor,
           biaya_lain, total_hpp, margin, commission_info, image_url, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
        [id, tenantId, categoryId, name, `${this.slug(name)}-${nanoid(6)}`, data.catatan || null,
          values.price, values.totalHpp, values.hppBahan, values.overhead, values.labor, values.biayaLain,
          values.totalHpp, values.margin, JSON.stringify(data.commission || {}), data.photoURL || null],
      );
      run(
        `INSERT INTO cost_recipes
          (id, tenant_id, nama, kategori, status, hpp_total, harga_jual, food_cost_pct, margin,
           chef_penanggung, items_json, yield_total, yield_satuan, catatan)
         VALUES (?, ?, ?, ?, 'final', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [nanoid(), tenantId, name, data.kategori || data.category || '', values.totalHpp, values.price,
          values.price > 0 ? (values.totalHpp / values.price) * 100 : 0, values.margin,
          data.updatedBy || data.createdBy || null, JSON.stringify(data.items || []), 1, 'porsi', data.catatan || ''],
      );
    })();
    return id;
  }

  static updateMenu(id: string, tenantId: string, data: any) {
    const existing = get(
      'SELECT * FROM products WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL',
      [id, tenantId],
    ) as any;
    if (!existing) throw new Error('Menu not found');

    const name = String(data.nama ?? data.name ?? existing.name).trim();
    const categoryId = data.kategori !== undefined || data.category !== undefined || data.categoryId !== undefined
      ? this.ensureCategory(tenantId, data.kategori || data.category || data.categoryId)
      : existing.category_id;
    const values = this.menuNumbers(data, existing);

    transaction(() => {
      run(
        `UPDATE products SET category_id = ?, name = ?, slug = ?, description = ?, price = ?, cost = ?,
           hpp_bahan = ?, overhead = ?, labor = ?, biaya_lain = ?, total_hpp = ?, margin = ?,
           commission_info = ?, image_url = COALESCE(?, image_url), updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`,
        [categoryId, name, existing.slug, data.catatan ?? existing.description, values.price, values.totalHpp,
          values.hppBahan, values.overhead, values.labor, values.biayaLain, values.totalHpp, values.margin,
          data.commission !== undefined ? JSON.stringify(data.commission) : existing.commission_info,
          data.photoURL, id, tenantId],
      );

      const recipe = get(
        'SELECT id FROM cost_recipes WHERE tenant_id = ? AND nama = ? AND deleted_at IS NULL LIMIT 1',
        [tenantId, existing.name],
      ) as any;
      if (recipe) {
        run(
          `UPDATE cost_recipes SET nama = ?, kategori = ?, status = 'final', hpp_total = ?, harga_jual = ?,
             food_cost_pct = ?, margin = ?, items_json = COALESCE(?, items_json), catatan = COALESCE(?, catatan),
             updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [name, data.kategori || data.category || '', values.totalHpp, values.price,
            values.price > 0 ? (values.totalHpp / values.price) * 100 : 0, values.margin,
            data.items !== undefined ? JSON.stringify(data.items) : null, data.catatan, recipe.id],
        );
      } else {
        run(
          `INSERT INTO cost_recipes
            (id, tenant_id, nama, kategori, status, hpp_total, harga_jual, food_cost_pct, margin,
             items_json, yield_total, yield_satuan, catatan)
           VALUES (?, ?, ?, ?, 'final', ?, ?, ?, ?, ?, 1, 'porsi', ?)`,
          [nanoid(), tenantId, name, data.kategori || data.category || '', values.totalHpp, values.price,
            values.price > 0 ? (values.totalHpp / values.price) * 100 : 0, values.margin,
            JSON.stringify(data.items || []), data.catatan || ''],
        );
      }
    })();
  }

  static deleteMenu(id: string, tenantId: string) {
    const existing = get(
      'SELECT name FROM products WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL',
      [id, tenantId],
    ) as any;
    if (!existing) throw new Error('Menu not found');
    transaction(() => {
      run('UPDATE products SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?', [id, tenantId]);
      run('UPDATE cost_recipes SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE tenant_id = ? AND nama = ? AND deleted_at IS NULL', [tenantId, existing.name]);
    })();
  }
}
