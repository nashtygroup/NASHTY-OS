import type { Bahan, Recipe, Menu, Kategori, RiwayatHarga, Settings, InventoriLog, ItemLine } from '@/types'
import { DEFAULT_SETTINGS, hitungHargaBersih } from '@/types'

type Runtime = {
  requireStaff(options?: { roles?: string[] }): Promise<unknown>
  action<T = unknown>(name: string, payload?: Record<string, unknown>): Promise<T>
}

declare global {
  interface Window {
    NashtyModuleRuntime?: Runtime
  }
}

const R = () => {
  if (!window.NashtyModuleRuntime) throw new Error('Nashty module runtime belum siap')
  return window.NashtyModuleRuntime
}

const stamp = (value?: string) => ({ toDate: () => value ? new Date(value) : new Date() })
const num = (value: unknown, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback

type ResourceKey = 'ingredients' | 'recipes' | 'menus' | 'settings' | 'priceHistory' | 'inventory' | 'categories'
const resourceSubscribers = new Map<ResourceKey, Set<() => Promise<void>>>()

function subscribe<T>(key: ResourceKey, load: () => Promise<T>, cb: (value: T) => void) {
  let active = true
  const reload = async () => {
    try {
      const value = await load()
      if (active) cb(value)
    } catch (error) {
      console.error(error)
    }
  }
  const subscribers = resourceSubscribers.get(key) ?? new Set()
  subscribers.add(reload)
  resourceSubscribers.set(key, subscribers)
  void reload()
  return () => {
    active = false
    subscribers.delete(reload)
    if (subscribers.size === 0) resourceSubscribers.delete(key)
  }
}

async function refreshResources(...keys: ResourceKey[]) {
  const reloads = [...new Set(keys)].flatMap(key => [...(resourceSubscribers.get(key) ?? [])])
  await Promise.allSettled(reloads.map(reload => reload()))
}

function line(item: Record<string, unknown>): ItemLine {
  const type = item.type === 'recipe' ? 'recipe' : 'bahan'
  const qty = num(item.qty ?? item.quantity, 1)
  const hargaPerUnit = num(item.hargaPerUnit)
  return {
    type,
    refId: String(item.refId ?? item.ingredientId ?? ''),
    nama: String(item.nama ?? item.name ?? ''),
    satuan: String(item.satuan ?? item.unit ?? ''),
    qty,
    hargaPerUnit,
    subtotal: num(item.subtotal, qty * hargaPerUnit),
  }
}

function bahan(row: Record<string, unknown>): Bahan {
  const qtyBeli = num(row.purchase_quantity, 1)
  const hargaBeli = num(row.purchase_price)
  const yieldPct = num(row.yield_ratio, 1)
  return {
    id: String(row.id),
    nama: String(row.name ?? ''),
    kategori: String(row.category ?? ''),
    qtyBeli,
    satuan: String(row.unit ?? 'gr'),
    hargaBeli,
    yieldPct,
    hargaSatuan: hitungHargaBersih(hargaBeli, qtyBeli, yieldPct),
    supplier: String(row.supplier ?? ''),
    stok: num(row.stock_quantity),
    stokMin: num(row.minimum_stock),
    updatedAt: stamp(String(row.updated_at ?? '')),
    createdAt: stamp(String(row.created_at ?? row.updated_at ?? '')),
  }
}

function recipe(row: Record<string, unknown>): Recipe {
  const hppTotal = num(row.hpp_total)
  const yieldTotal = num(row.yield_total, 1)
  return {
    id: String(row.id),
    nama: String(row.name ?? ''),
    kategori: String(row.category ?? ''),
    status: row.status === 'active' ? 'final' : 'rnd',
    items: Array.isArray(row.items) ? row.items.map(item => line(item as Record<string, unknown>)) : [],
    hppTotal,
    yieldTotal,
    yieldSatuan: (row.yield_unit || 'porsi') as Recipe['yieldSatuan'],
    hppPerUnit: hppTotal / Math.max(yieldTotal, 0.001),
    iterasi: num(row.iteration, 1),
    chefPenanggung: String(row.responsible_chef ?? ''),
    catatan: String(row.notes ?? ''),
    createdBy: '',
    updatedBy: '',
    updatedAt: stamp(String(row.updated_at ?? '')),
    createdAt: stamp(String(row.created_at ?? row.updated_at ?? '')),
  }
}

function menu(row: Record<string, unknown>, settings: Settings): Menu {
  const hargaJual = num(row.sale_price)
  const totalHpp = num(row.hpp_total)
  const hppBahan = num(row.hpp_ingredients, totalHpp)
  const overhead = num(row.overhead_amount)
  const labor = num(row.labor_amount)
  const biayaLain = num(row.other_cost_amount)
  const foodCostPct = hargaJual > 0 ? totalHpp / hargaJual * 100 : 0
  const commission = settings.commission
  const transactionFee = settings.transactionFee
  const platform = (pct: number, fixedFee = 0) => {
    const komisi = hargaJual * pct / 100 + fixedFee
    const nett = hargaJual - komisi
    return { komisi, nett, profit: nett - totalHpp, fcEfektif: nett > 0 ? totalHpp / nett * 100 : 0 }
  }
  return {
    id: String(row.id),
    nama: String(row.name ?? ''),
    kategori: String(row.category ?? ''),
    hargaJual,
    photoURL: String(row.image_url ?? ''),
    items: Array.isArray(row.items) ? row.items.map(item => line(item as Record<string, unknown>)) : [],
    inclOverhead: row.include_overhead !== false,
    inclLabor: row.include_labor !== false,
    inclBiayaLain: row.include_other_cost === true,
    hppBahan,
    overhead,
    labor,
    biayaLain,
    totalHpp,
    foodCostPct,
    margin: num(row.margin, hargaJual - totalHpp),
    suggested: num(row.suggested_price),
    catatan: String(row.notes ?? ''),
    commission: {
      gofood: platform(commission.gofood, transactionFee.gofood),
      grabfood: platform(commission.grabfood, transactionFee.grabfood),
      shopeefood: platform(commission.shopeefood, transactionFee.shopeefood),
    },
    createdBy: '',
    updatedBy: '',
    updatedAt: stamp(String(row.updated_at ?? '')),
    createdAt: stamp(String(row.created_at ?? row.updated_at ?? '')),
  }
}

function category(row: Record<string, unknown>): Kategori {
  return {
    id: String(row.id),
    nama: String(row.name ?? ''),
    grup: (row.group === 'ingredient' ? 'bahan' : row.group || 'menu') as Kategori['grup'],
    createdAt: stamp(String(row.created_at ?? '')),
  }
}

const itemPayload = (items: ItemLine[] = []) => items.map(item => ({
  type: item.type,
  refId: item.refId,
  ingredientId: item.type === 'bahan' ? item.refId : undefined,
  quantity: num(item.qty, 1),
  qty: num(item.qty, 1),
  nama: item.nama,
  satuan: item.satuan,
  hargaPerUnit: num(item.hargaPerUnit),
  subtotal: num(item.subtotal),
}))

const ingredientPayload = (data: Partial<Bahan>) => {
  const payload: Record<string, unknown> = {
    name: data.nama,
    category: data.kategori,
    purchasePrice: num(data.hargaBeli),
    purchaseQuantity: num(data.qtyBeli, 1),
    unit: data.satuan,
    yieldRatio: num(data.yieldPct, 1),
    supplier: data.supplier,
  }
  if (data.stok !== undefined) payload.stockQuantity = num(data.stok)
  if (data.stokMin !== undefined) payload.minimumStock = num(data.stokMin)
  return payload
}

const recipePayload = (data: Partial<Recipe>) => ({
  name: data.nama,
  category: data.kategori,
  status: data.status === 'final' ? 'active' : 'draft',
  salePrice: 0,
  yieldTotal: num(data.yieldTotal, 1),
  yieldUnit: data.yieldSatuan,
  responsibleChef: data.chefPenanggung,
  iteration: num(data.iterasi, 1),
  notes: data.catatan,
  items: itemPayload(data.items),
})

const menuPayload = (data: Partial<Menu>, target: number) => ({
  name: data.nama,
  category: data.kategori,
  salePrice: num(data.hargaJual),
  hppBahan: num(data.hppBahan),
  overhead: num(data.overhead),
  labor: num(data.labor),
  biayaLain: num(data.biayaLain),
  includeOverhead: data.inclOverhead !== false,
  includeLabor: data.inclLabor !== false,
  includeBiayaLain: data.inclBiayaLain === true,
  totalHpp: num(data.totalHpp),
  target,
  imageUrl: data.photoURL,
  notes: data.catatan,
  items: itemPayload(data.items),
})

export const SettingsService = {
  async get(): Promise<Settings> {
    const res = await R().action<{ settings?: Partial<Settings> }>('cost.getSettings')
    return {
      ...DEFAULT_SETTINGS,
      ...(res.settings || {}),
      commission: { ...DEFAULT_SETTINGS.commission, ...(res.settings?.commission || {}) },
      transactionFee: { ...DEFAULT_SETTINGS.transactionFee, ...(res.settings?.transactionFee || {}) },
      paymentFee: { ...DEFAULT_SETTINGS.paymentFee, ...(res.settings?.paymentFee || {}) },
    }
  },
  subscribe(cb: (s: Settings) => void) {
    return subscribe('settings', () => SettingsService.get(), cb)
  },
  async save(settings: Settings) {
    const result = await R().action('cost.saveSettings', { settings })
    await refreshResources('settings','menus')
    return result
  },
}

const loadIngredients = async () =>
  (await R().action<{ items: Record<string, unknown>[] }>('cost.listIngredients')).items.map(bahan)

export const BahanService = {
  subscribe(cb: (list: Bahan[]) => void) {
    return subscribe('ingredients', loadIngredients, cb)
  },
  async add(data: Omit<Bahan, 'id' | 'createdAt' | 'updatedAt'>) {
    const result = await R().action('cost.saveIngredient', ingredientPayload(data))
    await refreshResources('ingredients','recipes','menus')
    return result
  },
  async update(id: string, data: Partial<Omit<Bahan, 'id' | 'createdAt'>>) {
    const current = (await loadIngredients()).find(item => item.id === id)
    if (!current) throw new Error('Bahan tidak ditemukan')
    const result = await R().action('cost.saveIngredient', { id, ...ingredientPayload({ ...current, ...data }) })
    await refreshResources('ingredients','recipes','menus')
    return result
  },
  async delete(id: string) {
    const result = await R().action('cost.deleteIngredient', { id })
    await refreshResources('ingredients','recipes','menus')
    return result
  },
  async updateStok(id: string, stok: number) {
    const result = await R().action('cost.adjustStock', { id, type: 'adjust', stockQuantity: stok })
    await refreshResources('inventory','ingredients')
    return result
  },
  async updateHarga(bahanId: string, _bahanNama: string, _hargaLama: number, hargaBaru: number, catatan: string, _updatedBy?: string) {
    const result = await R().action('cost.updateIngredientPrice', { id: bahanId, purchasePrice: hargaBaru, notes: catatan })
    await refreshResources('priceHistory','ingredients','recipes','menus')
    return result
  },
}

export const RiwayatService = {
  subscribe(cb: (list: RiwayatHarga[]) => void) {
    return subscribe('priceHistory', async () => {
      const res = await R().action<{ items: Record<string, unknown>[] }>('cost.listPriceHistory')
      return res.items.map(row => ({
        id: String(row.id),
        bahanId: String(row.ingredient_id),
        bahanNama: String(row.ingredient_name ?? ''),
        hargaLama: num(row.old_price),
        hargaBaru: num(row.new_price),
        delta: num(row.old_price) > 0 ? (num(row.new_price) - num(row.old_price)) / num(row.old_price) * 100 : 0,
        catatan: String(row.notes ?? ''),
        updatedBy: String(row.updated_by ?? ''),
        createdAt: stamp(String(row.created_at ?? '')),
      }))
    }, cb)
  },
}

export const InventoriService = {
  subscribe(cb: (list: InventoriLog[]) => void) {
    return subscribe('inventory', async () => {
      const res = await R().action<{ items: Record<string, unknown>[] }>('cost.listInventoryLogs')
      return res.items.map(row => ({
        id: String(row.id),
        bahanId: String(row.ingredient_id),
        bahanNama: String(row.ingredient_name ?? ''),
        tipe: (row.log_type || 'adjust') as InventoriLog['tipe'],
        qty: num(row.quantity),
        satuan: String(row.unit ?? ''),
        catatan: String(row.notes ?? ''),
        createdBy: String(row.created_by ?? ''),
        createdAt: stamp(String(row.created_at ?? '')),
      }))
    }, cb)
  },
  async logMasuk(bahanId: string, _bahanNama: string, qty: number, _satuan: string, catatan: string) {
    const result = await R().action('cost.adjustStock', { id: bahanId, type: 'masuk', quantity: qty, notes: catatan })
    await refreshResources('inventory','ingredients')
    return result
  },
  async logKeluar(bahanId: string, _bahanNama: string, qty: number, _satuan: string, catatan: string) {
    const result = await R().action('cost.adjustStock', { id: bahanId, type: 'keluar', quantity: qty, notes: catatan })
    await refreshResources('inventory','ingredients')
    return result
  },
  async logAdjust(bahanId: string, _bahanNama: string, stokBaru: number, _satuan: string, catatan: string) {
    const result = await R().action('cost.adjustStock', { id: bahanId, type: 'adjust', stockQuantity: stokBaru, notes: catatan })
    await refreshResources('inventory','ingredients')
    return result
  },
}

export const RecipeService = {
  subscribe(cb: (list: Recipe[]) => void) {
    return subscribe('recipes', async () => (await R().action<{ items: Record<string, unknown>[] }>('cost.listRecipes')).items.map(recipe), cb)
  },
  async add(data: Omit<Recipe, 'id' | 'createdAt' | 'updatedAt'>) {
    const result = await R().action('cost.saveRecipe', recipePayload(data))
    await refreshResources('recipes','menus')
    return result
  },
  async update(id: string, data: Partial<Omit<Recipe, 'id' | 'createdAt'>>) {
    const result = await R().action('cost.saveRecipe', { id, ...recipePayload(data) })
    await refreshResources('recipes','menus')
    return result
  },
  async promote(id: string, _updatedBy?: string) {
    const result = await R().action('cost.promoteRecipe', { id })
    await refreshResources('recipes','menus')
    return result
  },
  async delete(id: string) {
    const result = await R().action('cost.deleteRecipe', { id })
    await refreshResources('recipes','menus')
    return result
  },
}

const loadMenus = async (settings: Settings) =>
  (await R().action<{ items: Record<string, unknown>[] }>('cost.listMenus')).items.map(row => menu(row, settings))

export const MenuService = {
  subscribe(cb: (list: Menu[]) => void) {
    return subscribe('menus', async () => {
      const settings = await SettingsService.get()
      return loadMenus(settings)
    }, cb)
  },
  async add(data: Omit<Menu, 'id' | 'createdAt' | 'updatedAt'>) {
    const settings = await SettingsService.get()
    const result = await R().action('cost.saveMenu', menuPayload(data, settings.target))
    await refreshResources('menus')
    return result
  },
  async update(id: string, data: Partial<Omit<Menu, 'id' | 'createdAt'>>) {
    const settings = await SettingsService.get()
    const current = (await loadMenus(settings)).find(item => item.id === id)
    if (!current) throw new Error('Menu tidak ditemukan')
    const result = await R().action('cost.saveMenu', { id, ...menuPayload({ ...current, ...data }, settings.target) })
    await refreshResources('menus')
    return result
  },
  async delete(id: string) {
    const result = await R().action('cost.deleteMenu', { id })
    await refreshResources('menus')
    return result
  },
}

export const KategoriService = {
  subscribe(cb: (list: Kategori[]) => void) {
    return subscribe('categories', async () => {
      const groups = await Promise.all(['menu', 'ingredient', 'recipe'].map(group => R().action<{ items: Record<string, unknown>[] }>('cost.listCategories', { group })))
      return groups.flatMap(group => group.items.map(category))
    }, cb)
  },
  subscribeByGrup(grup: 'bahan'|'recipe'|'menu', cb: (list: Kategori[]) => void) {
    const group = grup === 'bahan' ? 'ingredient' : grup
    return subscribe('categories', async () => (await R().action<{ items: Record<string, unknown>[] }>('cost.listCategories', { group })).items.map(category), cb)
  },
  async add(nama: string, grup: 'bahan'|'recipe'|'menu') {
    const result = await R().action('cost.saveCategory', { name: nama, group: grup === 'bahan' ? 'ingredient' : grup })
    await refreshResources('categories')
    return result
  },
  async update(id: string, nama: string, grup: 'bahan'|'recipe'|'menu') {
    const result = await R().action('cost.saveCategory', { id, name: nama, group: grup === 'bahan' ? 'ingredient' : grup })
    await refreshResources('categories')
    return result
  },
  async updateGrup(id: string, nama: string, grup: 'bahan'|'recipe'|'menu') {
    const result = await R().action('cost.saveCategory', { id, name: nama, group: grup === 'bahan' ? 'ingredient' : grup })
    await refreshResources('categories')
    return result
  },
  async delete(id: string, grup: 'bahan'|'recipe'|'menu') {
    const result = await R().action('cost.deleteCategory', { id, group: grup === 'bahan' ? 'ingredient' : grup })
    await refreshResources('categories')
    return result
  },
}
