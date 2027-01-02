import {
  collection, doc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, orderBy, serverTimestamp, getDoc, setDoc, getDocs
} from 'firebase/firestore'
import { db } from '@/lib/firebase'
import type { Bahan, Recipe, Menu, Kategori, RiwayatHarga, Settings, InventoriLog } from '@/types'
import { DEFAULT_SETTINGS, hitungHargaBersih } from '@/types'

const C = {
  bahan: 'bahan', subRecipes: 'subRecipes', recipes: 'recipes',
  menus: 'menus', kategori: 'kategori', riwayatHarga: 'riwayatHarga',
  inventori: 'inventoriLogs', settings: 'settings',
}

// ─── SETTINGS ────────────────────────────────────────────────
export const SettingsService = {
  async get(): Promise<Settings> {
    const snap = await getDoc(doc(db, C.settings, 'global'))
    const stored = snap.exists() ? (snap.data() as Partial<Settings>) : {}
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      commission: { ...DEFAULT_SETTINGS.commission, ...(stored.commission || {}) },
      transactionFee: { ...DEFAULT_SETTINGS.transactionFee, ...(stored.transactionFee || {}) },
      paymentFee: { ...DEFAULT_SETTINGS.paymentFee, ...(stored.paymentFee || {}) },
    }
  },
  subscribe(cb: (s: Settings) => void) {
    return onSnapshot(doc(db, C.settings, 'global'), snap => {
      const stored = snap.exists() ? (snap.data() as Partial<Settings>) : {}
      cb({
        ...DEFAULT_SETTINGS,
        ...stored,
        commission: { ...DEFAULT_SETTINGS.commission, ...(stored.commission || {}) },
        transactionFee: { ...DEFAULT_SETTINGS.transactionFee, ...(stored.transactionFee || {}) },
        paymentFee: { ...DEFAULT_SETTINGS.paymentFee, ...(stored.paymentFee || {}) },
      })
    })
  },
  async save(s: Settings) { await setDoc(doc(db, C.settings, 'global'), s) },
}

// ─── BAHAN ───────────────────────────────────────────────────
export const BahanService = {
  subscribe(cb: (list: Bahan[]) => void) {
    return onSnapshot(query(collection(db, C.bahan), orderBy('nama')),
      snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Bahan)))
  },
  async add(data: Omit<Bahan, 'id' | 'createdAt' | 'updatedAt'>) {
    const hargaSatuan = hitungHargaBersih(data.hargaBeli, data.qtyBeli, data.yieldPct)
    return addDoc(collection(db, C.bahan), { ...data, hargaSatuan, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
  },
  async update(id: string, data: Partial<Omit<Bahan, 'id' | 'createdAt'>>) {
    const existing = (await getDoc(doc(db, C.bahan, id))).data() as Bahan
    const hargaSatuan = hitungHargaBersih(
      data.hargaBeli ?? existing.hargaBeli,
      data.qtyBeli   ?? existing.qtyBeli,
      data.yieldPct  ?? existing.yieldPct
    )
    await updateDoc(doc(db, C.bahan, id), { ...data, hargaSatuan, updatedAt: serverTimestamp() })
    // Always cascade — harga bahan berubah → semua recipe & menu harus update
    await cascadeRecalculate(id, hargaSatuan)
  },
  async delete(id: string) { await deleteDoc(doc(db, C.bahan, id)) },
  async updateStok(id: string, stok: number) {
    await updateDoc(doc(db, C.bahan, id), { stok, updatedAt: serverTimestamp() })
  },
  async updateHarga(bahanId: string, bahanNama: string, hargaLama: number, hargaBaru: number, catatan: string, updatedBy: string) {
    const existing = (await getDoc(doc(db, C.bahan, bahanId))).data() as Bahan
    const hargaSatuan = hitungHargaBersih(hargaBaru, existing.qtyBeli, existing.yieldPct)
    await updateDoc(doc(db, C.bahan, bahanId), { hargaBeli: hargaBaru, hargaSatuan, updatedAt: serverTimestamp() })
    await addDoc(collection(db, C.riwayatHarga), {
      bahanId, bahanNama, hargaLama, hargaBaru,
      delta: hargaLama > 0 ? ((hargaBaru - hargaLama) / hargaLama) * 100 : 0,
      catatan, updatedBy, createdAt: serverTimestamp(),
    })
    await cascadeRecalculate(bahanId, hargaSatuan)
  },
}

// ─── CASCADE RECALCULATE (RECURSIVE) ────────────────────────
// Handles arbitrarily nested recipes:
// Bahan → Recipe L1 → Recipe L2 → ... → Menu
async function cascadeRecalculate(bahanId: string, newHargaSatuan: number) {
  // Fetch all recipes once
  const recipeSnap = await getDocs(collection(db, C.recipes))
  const allRecipes = recipeSnap.docs.map(d => ({ id: d.id, ...d.data() }) as Recipe)

  // Map: recipeId → current hppPerUnit (will be updated as we go)
  const hppPerUnitMap = new Map<string, number>(
    allRecipes.map(r => [r.id, r.hppPerUnit || 0])
  )

  // Track which recipes had their items updated (for Firestore writes)
  const updatedRecipeItems = new Map<string, unknown[]>()

  // ── Step 1: Update recipes that directly use this bahan ──
  for (const r of allRecipes) {
    const its = (r.items || []) as Array<{type:string;refId:string;qty:number;hargaPerUnit:number;subtotal:number}>
    if (!its.some(it => it.type === 'bahan' && it.refId === bahanId)) continue

    const updatedItems = its.map(it =>
      it.type === 'bahan' && it.refId === bahanId
        ? { ...it, hargaPerUnit: newHargaSatuan, subtotal: it.qty * newHargaSatuan }
        : it
    )
    const hppTotal   = updatedItems.reduce((s, it) => s + it.subtotal, 0)
    const hppPerUnit = r.yieldTotal > 0 ? hppTotal / r.yieldTotal : 0

    hppPerUnitMap.set(r.id, hppPerUnit)
    updatedRecipeItems.set(r.id, updatedItems)

    await updateDoc(doc(db, C.recipes, r.id), {
      items: updatedItems, hppTotal, hppPerUnit, updatedAt: serverTimestamp()
    })
  }

  // ── Step 2: Propagate through nested recipes (multi-level) ──
  // Keep looping until no more changes propagate
  let changed = true
  const visited = new Set<string>()

  while (changed) {
    changed = false
    for (const r of allRecipes) {
      if (visited.has(r.id)) continue // already fully resolved this recipe

      const its = (r.items || []) as Array<{type:string;refId:string;qty:number;hargaPerUnit:number;subtotal:number}>
      if (!its.some(it => it.type === 'recipe')) continue

      // Check if any sub-recipe this uses has an updated hppPerUnit
      const needsUpdate = its.some(it =>
        it.type === 'recipe' &&
        hppPerUnitMap.has(it.refId) &&
        Math.abs((hppPerUnitMap.get(it.refId)! - it.hargaPerUnit)) > 0.001
      )
      if (!needsUpdate) continue

      const updatedItems = its.map(it => {
        if (it.type === 'recipe' && hppPerUnitMap.has(it.refId)) {
          const newHpp = hppPerUnitMap.get(it.refId)!
          return { ...it, hargaPerUnit: newHpp, subtotal: it.qty * newHpp }
        }
        return it
      })

      const hppTotal   = updatedItems.reduce((s, it) => s + it.subtotal, 0)
      const hppPerUnit = r.yieldTotal > 0 ? hppTotal / r.yieldTotal : 0

      hppPerUnitMap.set(r.id, hppPerUnit)
      updatedRecipeItems.set(r.id, updatedItems)

      await updateDoc(doc(db, C.recipes, r.id), {
        items: updatedItems, hppTotal, hppPerUnit, updatedAt: serverTimestamp()
      })

      changed = true
      visited.add(r.id)
    }
  }

  // ── Step 3: Update all menus that use any affected recipe or bahan ──
  const menuSnap = await getDocs(collection(db, C.menus))

  for (const mDoc of menuSnap.docs) {
    const m = { id: mDoc.id, ...mDoc.data() } as Menu
    const its = (m.items || []) as Array<{type:string;refId:string;qty:number;hargaPerUnit:number;subtotal:number}>

    const usesBahan  = its.some(it => it.type === 'bahan'  && it.refId === bahanId)
    const usesRecipe = its.some(it => it.type === 'recipe' && updatedRecipeItems.has(it.refId))
    if (!usesBahan && !usesRecipe) continue

    const updatedItems = its.map(it => {
      if (it.type === 'bahan' && it.refId === bahanId)
        return { ...it, hargaPerUnit: newHargaSatuan, subtotal: it.qty * newHargaSatuan }
      if (it.type === 'recipe' && hppPerUnitMap.has(it.refId)) {
        const newHpp = hppPerUnitMap.get(it.refId)!
        return { ...it, hargaPerUnit: newHpp, subtotal: it.qty * newHpp }
      }
      return it
    })

    const hppBahan      = updatedItems.reduce((s, it) => s + it.subtotal, 0)
    const storedHppBahan = m.hppBahan || 1
    const ovPct  = m.inclOverhead  ? (m.overhead  || 0) / storedHppBahan : 0
    const lbPct  = m.inclLabor     ? (m.labor     || 0) / storedHppBahan : 0
    const blPct  = m.inclBiayaLain ? (m.biayaLain || 0) / storedHppBahan : 0

    const newOverhead  = m.inclOverhead  ? hppBahan * ovPct : 0
    const newLabor     = m.inclLabor     ? hppBahan * lbPct : 0
    const newBiayaLain = m.inclBiayaLain ? hppBahan * blPct : 0
    const totalHpp     = hppBahan + newOverhead + newLabor + newBiayaLain
    const hj           = m.hargaJual || 0
    const foodCostPct  = hj > 0 ? totalHpp / hj * 100 : 0
    const margin       = hj - totalHpp

    const gofoodPct     = DEFAULT_SETTINGS.commission.gofood
    const grabfoodPct   = DEFAULT_SETTINGS.commission.grabfood
    const shopeefoodPct = DEFAULT_SETTINGS.commission.shopeefood

    const mkComm = (pct: number, fixedFee = 0) => {
      const komisi = hj * pct / 100 + fixedFee
      const nett   = hj - komisi
      const profit = nett - totalHpp
      return { komisi, nett, profit, fcEfektif: nett > 0 ? totalHpp / nett * 100 : 0 }
    }

    await updateDoc(doc(db, C.menus, m.id), {
      items: updatedItems,
      hppBahan, overhead: newOverhead, labor: newLabor, biayaLain: newBiayaLain,
      totalHpp, foodCostPct, margin, suggested: m.suggested || 0,
      commission: {
        gofood:     mkComm(gofoodPct, DEFAULT_SETTINGS.transactionFee.gofood),
        grabfood:   mkComm(grabfoodPct, DEFAULT_SETTINGS.transactionFee.grabfood),
        shopeefood: mkComm(shopeefoodPct, DEFAULT_SETTINGS.transactionFee.shopeefood),
      },
      updatedAt: serverTimestamp(),
    })
  }
}

// ─── CASCADE SETTINGS RECALCULATE ───────────────────────────
// Called when overhead/labor/biayaLain percentages change in settings.
// Recalculates all menus that have those toggles enabled.
export async function cascadeSettingsRecalculate(settings: { overhead:number; labor:number; biayaLain:number }) {
  const menuSnap = await getDocs(collection(db, C.menus))
  for (const mDoc of menuSnap.docs) {
    const m = { id: mDoc.id, ...mDoc.data() } as Menu
    const hppBahan = m.hppBahan || 0
    if (hppBahan === 0) continue

    const newOverhead  = m.inclOverhead  ? hppBahan * settings.overhead  / 100 : 0
    const newLabor     = m.inclLabor     ? hppBahan * settings.labor     / 100 : 0
    const newBiayaLain = m.inclBiayaLain ? hppBahan * settings.biayaLain / 100 : 0
    const totalHpp     = hppBahan + newOverhead + newLabor + newBiayaLain
    const hj           = m.hargaJual || 0
    const foodCostPct  = hj > 0 ? totalHpp / hj * 100 : 0
    const margin       = hj - totalHpp
    const suggested    = m.suggested || 0

    const gofoodPct     = DEFAULT_SETTINGS.commission.gofood
    const grabfoodPct   = DEFAULT_SETTINGS.commission.grabfood
    const shopeefoodPct = DEFAULT_SETTINGS.commission.shopeefood

    const mkComm = (pct: number, fixedFee = 0) => {
      const komisi = hj * pct / 100 + fixedFee
      const nett   = hj - komisi
      const profit = nett - totalHpp
      return { komisi, nett, profit, fcEfektif: nett > 0 ? totalHpp / nett * 100 : 0 }
    }

    await updateDoc(doc(db, C.menus, m.id), {
      overhead: newOverhead, labor: newLabor, biayaLain: newBiayaLain,
      totalHpp, foodCostPct, margin, suggested,
      commission: {
        gofood:     mkComm(gofoodPct, DEFAULT_SETTINGS.transactionFee.gofood),
        grabfood:   mkComm(grabfoodPct, DEFAULT_SETTINGS.transactionFee.grabfood),
        shopeefood: mkComm(shopeefoodPct, DEFAULT_SETTINGS.transactionFee.shopeefood),
      },
      updatedAt: serverTimestamp(),
    })
  }
}
export const RiwayatService = {
  subscribe(cb: (list: RiwayatHarga[]) => void) {
    return onSnapshot(query(collection(db, C.riwayatHarga), orderBy('createdAt', 'desc')),
      snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }) as RiwayatHarga)))
  },
}

// ─── INVENTORI ───────────────────────────────────────────────
export const InventoriService = {
  subscribe(cb: (list: InventoriLog[]) => void) {
    return onSnapshot(query(collection(db, C.inventori), orderBy('createdAt', 'desc')),
      snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }) as InventoriLog)))
  },
  async logMasuk(bahanId: string, bahanNama: string, qty: number, satuan: string, catatan: string, createdBy: string) {
    await addDoc(collection(db, C.inventori), { bahanId, bahanNama, tipe: 'masuk', qty, satuan, catatan, createdBy, createdAt: serverTimestamp() })
    const snap = await getDoc(doc(db, C.bahan, bahanId))
    if (snap.exists()) await BahanService.updateStok(bahanId, ((snap.data() as Bahan).stok || 0) + qty)
  },
  async logKeluar(bahanId: string, bahanNama: string, qty: number, satuan: string, catatan: string, createdBy: string) {
    await addDoc(collection(db, C.inventori), { bahanId, bahanNama, tipe: 'keluar', qty, satuan, catatan, createdBy, createdAt: serverTimestamp() })
    const snap = await getDoc(doc(db, C.bahan, bahanId))
    if (snap.exists()) await BahanService.updateStok(bahanId, Math.max(0, ((snap.data() as Bahan).stok || 0) - qty))
  },
  async logAdjust(bahanId: string, bahanNama: string, stokBaru: number, satuan: string, catatan: string, createdBy: string) {
    const snap = await getDoc(doc(db, C.bahan, bahanId))
    const stokLama = snap.exists() ? (snap.data() as Bahan).stok || 0 : 0
    await addDoc(collection(db, C.inventori), { bahanId, bahanNama, tipe: 'adjust', qty: stokBaru - stokLama, satuan, catatan, createdBy, createdAt: serverTimestamp() })
    await BahanService.updateStok(bahanId, stokBaru)
  },
}

// ─── RECIPES ─────────────────────────────────────────────────
export const RecipeService = {
  subscribe(cb: (list: Recipe[]) => void) {
    return onSnapshot(query(collection(db, C.recipes), orderBy('nama')),
      snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Recipe)))
  },
  async add(data: Omit<Recipe, 'id' | 'createdAt' | 'updatedAt'>) {
    return addDoc(collection(db, C.recipes), { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
  },
  async update(id: string, data: Partial<Omit<Recipe, 'id' | 'createdAt'>>) {
    await updateDoc(doc(db, C.recipes, id), { ...data, updatedAt: serverTimestamp() })
  },
  async promote(id: string, updatedBy: string) {
    await updateDoc(doc(db, C.recipes, id), { status: 'final', updatedBy, updatedAt: serverTimestamp() })
  },
  async delete(id: string) { await deleteDoc(doc(db, C.recipes, id)) },
}

// ─── MENUS ───────────────────────────────────────────────────
export const MenuService = {
  subscribe(cb: (list: Menu[]) => void) {
    return onSnapshot(query(collection(db, C.menus), orderBy('nama')),
      snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Menu)))
  },
  async add(data: Omit<Menu, 'id' | 'createdAt' | 'updatedAt'>) {
    return addDoc(collection(db, C.menus), { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
  },
  async update(id: string, data: Partial<Omit<Menu, 'id' | 'createdAt'>>) {
    await updateDoc(doc(db, C.menus, id), { ...data, updatedAt: serverTimestamp() })
  },
  async delete(id: string) { await deleteDoc(doc(db, C.menus, id)) },
}

// ─── KATEGORI ────────────────────────────────────────────────
export const KategoriService = {
  subscribe(cb: (list: Kategori[]) => void) {
    return onSnapshot(query(collection(db, C.kategori), orderBy('nama')),
      snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Kategori)))
  },
  subscribeByGrup(grup: 'bahan'|'recipe'|'menu', cb: (list: Kategori[]) => void) {
    return onSnapshot(
      query(collection(db, C.kategori), orderBy('nama')),
      snap => cb(snap.docs
        .map(d => ({ id: d.id, ...d.data() }) as Kategori)
        .filter(k => k.grup === grup)
      )
    )
  },
  async add(nama: string, grup: 'bahan'|'recipe'|'menu') {
    return addDoc(collection(db, C.kategori), { nama, grup, createdAt: serverTimestamp() })
  },
  async update(id: string, nama: string) { await updateDoc(doc(db, C.kategori, id), { nama }) },
  async updateGrup(id: string, grup: 'bahan'|'recipe'|'menu') { await updateDoc(doc(db, C.kategori, id), { grup }) },
  async delete(id: string) { await deleteDoc(doc(db, C.kategori, id)) },
}
