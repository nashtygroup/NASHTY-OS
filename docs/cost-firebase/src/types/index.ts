import { Timestamp } from 'firebase/firestore'

export interface Settings {
  overhead: number
  labor: number
  biayaLain: number
  target: number
  basis: 'hpp' | 'jual'
  commission: { gofood: number; grabfood: number; shopeefood: number }
  transactionFee: { gofood: number; grabfood: number; shopeefood: number }
  paymentFee: { qris: number; debitBca: number; debitNonBca: number }
  restaurantName: string
  restaurantAddress: string
  restaurantPhone: string
  restaurantEmail: string
}

export const DEFAULT_SETTINGS: Settings = {
  overhead: 15, labor: 20, biayaLain: 0, target: 35, basis: 'hpp',
  commission: { gofood: 20, grabfood: 20, shopeefood: 20 },
  transactionFee: { gofood: 1000, grabfood: 0, shopeefood: 0 },
  paymentFee: { qris: 0.7, debitBca: 0.15, debitNonBca: 1 },
  restaurantName: 'Nashty Restaurant', restaurantAddress: '',
  restaurantPhone: '', restaurantEmail: '',
}

export interface CostToggles {
  includeOverhead: boolean
  includeLabor: boolean
  includeBiayaLain: boolean
}

export const DEFAULT_TOGGLES: CostToggles = {
  includeOverhead: true, includeLabor: true, includeBiayaLain: false,
}

export interface Bahan {
  id: string
  nama: string
  kategori: string
  qtyBeli: number
  satuan: string
  hargaBeli: number
  yieldPct: number
  hargaSatuan: number
  supplier: string
  stok: number
  stokMin: number
  updatedAt: Timestamp
  createdAt: Timestamp
}

export interface RiwayatHarga {
  id: string
  bahanId: string
  bahanNama: string
  hargaLama: number
  hargaBaru: number
  delta: number
  catatan: string
  updatedBy: string
  createdAt: Timestamp
}

export interface InventoriLog {
  id: string
  bahanId: string
  bahanNama: string
  tipe: 'masuk' | 'keluar' | 'adjust'
  qty: number
  satuan: string
  catatan: string
  createdBy: string
  createdAt: Timestamp
}

export interface IngredientLine {
  bahanId: string
  bahanNama: string
  satuan: string
  qty: number
  hargaSatuan: number
  subtotal: number
}

// Unified item line — bisa bahan atau recipe lain
export type ItemType = 'bahan' | 'recipe'

export interface ItemLine {
  type: ItemType
  refId: string          // bahanId atau recipeId
  nama: string
  satuan: string
  qty: number
  hargaPerUnit: number   // hargaSatuan (bahan) atau hppPerUnit (recipe)
  subtotal: number       // qty * hargaPerUnit
}

// Recipe — bisa jadi standalone atau komponen dalam recipe lain / menu
export type RecipeStatus = 'final' | 'rnd'

export const YIELD_SATUAN = ['porsi','gr','kg','ml','liter','pcs'] as const
export type YieldSatuan = typeof YIELD_SATUAN[number]

export interface Recipe {
  id: string
  nama: string
  kategori: string
  status: RecipeStatus
  items: ItemLine[]         // unified: bahan + recipe lain
  hppTotal: number          // sum of all item subtotals
  yieldTotal: number        // hasil jadi
  yieldSatuan: YieldSatuan  // satuan yield
  hppPerUnit: number        // hppTotal / yieldTotal
  // R&D only
  iterasi?: number
  chefPenanggung?: string
  catatan: string
  createdBy: string
  updatedBy?: string
  updatedAt: Timestamp
  createdAt: Timestamp
}
export interface Menu {
  id: string
  nama: string
  kategori: string
  hargaJual: number
  photoURL?: string
  items: ItemLine[]
  inclOverhead: boolean
  inclLabor: boolean
  inclBiayaLain: boolean
  hppBahan: number
  overhead: number
  labor: number
  biayaLain: number
  totalHpp: number
  foodCostPct: number
  margin: number
  suggested: number
  catatan?: string
  commission: {
    gofood:     { komisi:number; nett:number; profit:number; fcEfektif:number }
    grabfood:   { komisi:number; nett:number; profit:number; fcEfektif:number }
    shopeefood: { komisi:number; nett:number; profit:number; fcEfektif:number }
  }
  createdBy: string
  updatedBy?: string
  updatedAt: Timestamp
  createdAt: Timestamp
}

export interface CommissionCalc {
  pct: number; komisi: number; nettDiterima: number
  profitNett: number; foodCostEfektif: number
}

export interface Kategori {
  id: string
  nama: string
  grup: 'bahan' | 'recipe' | 'menu'
  createdAt: Timestamp
}

// ─── Helpers ─────────────────────────────────────────────────

export function hitungHargaBersih(hargaBeli: number, qtyBeli: number, yieldPct: number): number {
  return hargaBeli / ((qtyBeli > 0 ? qtyBeli : 1) * (yieldPct > 0 ? yieldPct : 1))
}

export function calcHppWithToggles(
  hppBahan: number,
  settings: Pick<Settings, 'overhead' | 'labor' | 'biayaLain'>,
  toggles: CostToggles
) {
  const overhead  = toggles.includeOverhead  ? hppBahan * settings.overhead  / 100 : 0
  const labor     = toggles.includeLabor     ? hppBahan * settings.labor     / 100 : 0
  const biayaLain = toggles.includeBiayaLain ? hppBahan * settings.biayaLain / 100 : 0
  return { overhead, labor, biayaLain, totalHpp: hppBahan + overhead + labor + biayaLain }
}

export function calcCommission(hargaJual: number, totalHpp: number, pct: number, fixedFee = 0): CommissionCalc {
  const komisi       = hargaJual * pct / 100 + fixedFee
  const nettDiterima = hargaJual - komisi
  const profitNett   = nettDiterima - totalHpp
  const foodCostEfektif = nettDiterima > 0 ? totalHpp / nettDiterima * 100 : 0
  return { pct, komisi, nettDiterima, profitNett, foodCostEfektif }
}

export function fmtRp(n: number): string {
  return 'Rp ' + Math.round(n).toLocaleString('id-ID')
}

export function fmtPct(n: number, d = 1): string {
  return n.toFixed(d) + '%'
}
