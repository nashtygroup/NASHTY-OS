import { useState, useEffect, useRef } from 'react'
import { useSettings } from '@/context/SettingsContext'
import { useAuth } from '@/context/AuthContext'
import { KategoriService, BahanService, RecipeService, MenuService, cascadeSettingsRecalculate } from '@/lib/services'
import type { Settings, Kategori, Bahan, Recipe, Menu } from '@/types'
import { hitungHargaBersih } from '@/types'
import toast from 'react-hot-toast'
import * as XLSX from 'xlsx'

type Tab = 'biaya' | 'platform' | 'kategori' | 'restoran' | 'impor' | 'laporan'

// ─── BAHAN IMPORT/EXPORT ─────────────────────────────────────
const BAHAN_COLS  = ['nama','kategori','satuan','qty_beli','harga_beli','yield_pct','supplier']
const BAHAN_HINTS = ['Nama Bahan','Kategori','gr/kg/ml/liter/pcs','Qty per pembelian','Harga beli (Rp)','Yield % (0-100)','Nama Supplier']

function downloadBahanTemplate() {
  const ws = XLSX.utils.aoa_to_sheet([
    BAHAN_COLS, BAHAN_HINTS,
    ['Daging Sapi Wagyu','Daging','gr',1000,250000,90,'PT Sumber Sapi'],
    ['Roti Burger','Bakery','pcs',10,15000,100,'Bakery Lokal'],
  ])
  ws['!cols'] = BAHAN_COLS.map(()=>({wch:18}))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Data Bahan')
  XLSX.writeFile(wb, 'template-data-bahan.xlsx')
  toast.success('Template bahan berhasil didownload')
}

function exportBahan(bahan: Bahan[]) {
  const rows = bahan.map(b=>({
    nama:b.nama, kategori:b.kategori, satuan:b.satuan,
    qty_beli:b.qtyBeli, harga_beli:b.hargaBeli,
    yield_pct:Math.round(b.yieldPct*100), supplier:b.supplier||'',
    harga_satuan:Math.round(b.hargaSatuan),
  }))
  const ws = XLSX.utils.json_to_sheet(rows)
  ws['!cols'] = Object.keys(rows[0]||{}).map(()=>({wch:18}))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Data Bahan')
  XLSX.writeFile(wb, `data-bahan-${new Date().toISOString().slice(0,10)}.xlsx`)
  toast.success(`${bahan.length} bahan berhasil diekspor`)
}

async function importBahan(
  file: File, existingBahan: Bahan[], userEmail: string,
  onProgress: (msg: string) => void
): Promise<{added:number;updated:number;errors:string[]}> {
  const wb   = XLSX.read(await file.arrayBuffer())
  const rows = XLSX.utils.sheet_to_json<Record<string,unknown>>(wb.Sheets[wb.SheetNames[0]], {defval:''})
  let added=0, updated=0; const errors:string[]=[]
  for (let i=0; i<rows.length; i++) {
    const row=rows[i]; const nama=String(row['nama']||'').trim()
    if (!nama||nama==='Nama Bahan') continue
    try {
      const qtyBeli=parseFloat(String(row['qty_beli']))||1
      const hargaBeli=parseFloat(String(row['harga_beli']))||0
      const yieldPct=(parseFloat(String(row['yield_pct']))||100)/100
      const payload={
        nama, kategori:String(row['kategori']||'Lainnya'), satuan:String(row['satuan']||'gr'),
        qtyBeli, hargaBeli, yieldPct, hargaSatuan:hitungHargaBersih(hargaBeli,qtyBeli,yieldPct),
        supplier:String(row['supplier']||''), stok:0, stokMin:0, createdBy:userEmail,
      }
      const ex=existingBahan.find(b=>b.nama.toLowerCase()===nama.toLowerCase())
      if (ex){await BahanService.update(ex.id,payload);updated++}
      else    {await BahanService.add(payload);         added++}
      onProgress(`${added+updated}/${rows.length-1} diproses...`)
    } catch(e){errors.push(`Baris ${i+2}: ${nama} — ${String(e)}`)}
  }
  return {added,updated,errors}
}

// ─── REPORT EXPORT ───────────────────────────────────────────
function exportReport(menus: Menu[], recipes: Recipe[], settings: Settings) {
  const wb = XLSX.utils.book_new()
  const now = new Date().toLocaleDateString('id-ID', { day:'numeric', month:'long', year:'numeric' })

  // ── Sheet 1: Menu Report ──────────────────────────────────
  const menuRows = menus.map(m => {
    const fc       = m.foodCostPct || 0
    const fcStatus = fc <= settings.target ? 'OK' : fc <= settings.target + 5 ? 'CUKUP' : 'TINGGI'
    const marginPct = m.hargaJual > 0 ? ((m.margin || 0) / m.hargaJual * 100) : 0
    const gf = m.commission?.gofood
    const gb = m.commission?.grabfood
    const sf = m.commission?.shopeefood
    return {
      'Nama Menu':           m.nama,
      'Kategori':            m.kategori,
      'Harga Jual (Rp)':     m.hargaJual,
      'HPP Bahan (Rp)':      Math.round(m.hppBahan || 0),
      'Overhead (Rp)':       Math.round(m.overhead || 0),
      'Labor (Rp)':          Math.round(m.labor || 0),
      'Biaya Lain (Rp)':     Math.round(m.biayaLain || 0),
      'Total HPP (Rp)':      Math.round(m.totalHpp || 0),
      'Margin (Rp)':         Math.round(m.margin || 0),
      'Margin %':            parseFloat(marginPct.toFixed(1)),
      'Food Cost %':         parseFloat(fc.toFixed(1)),
      'Status FC':           fcStatus,
      'Jumlah Item':         (m.items || []).length,
      'GoFood Nett (Rp)':    Math.round(gf?.nett || 0),
      'GoFood Profit (Rp)':  Math.round(gf?.profit || 0),
      'GoFood FC %':         parseFloat((gf?.fcEfektif || 0).toFixed(1)),
      'GrabFood Nett (Rp)':  Math.round(gb?.nett || 0),
      'GrabFood Profit (Rp)':Math.round(gb?.profit || 0),
      'GrabFood FC %':       parseFloat((gb?.fcEfektif || 0).toFixed(1)),
      'ShopeeFood Nett (Rp)':Math.round(sf?.nett || 0),
      'ShopeeFood Profit (Rp)':Math.round(sf?.profit || 0),
      'ShopeeFood FC %':     parseFloat((sf?.fcEfektif || 0).toFixed(1)),
    }
  })
  const wsMenu = XLSX.utils.json_to_sheet(menuRows)
  // Column widths
  wsMenu['!cols'] = [
    {wch:24},{wch:14},{wch:14},{wch:14},{wch:14},{wch:14},{wch:14},
    {wch:14},{wch:14},{wch:10},{wch:12},{wch:10},{wch:10},
    {wch:16},{wch:16},{wch:12},
    {wch:16},{wch:16},{wch:12},
    {wch:16},{wch:16},{wch:12},
  ]
  XLSX.utils.book_append_sheet(wb, wsMenu, 'Menu Report')

  // ── Sheet 2: Recipe Report ────────────────────────────────
  const recipeRows = recipes.filter(r => r.status === 'final').map(r => ({
    'Nama Recipe':     r.nama,
    'Kategori':        r.kategori,
    'Yield Total':     r.yieldTotal,
    'Satuan Yield':    r.yieldSatuan,
    'HPP Total (Rp)':  Math.round(r.hppTotal || 0),
    'HPP per Unit (Rp)': Math.round(r.hppPerUnit || 0),
    'Jumlah Item':     (r.items || []).length,
    'Bahan':           (r.items || []).filter(i => i.type === 'bahan').length,
    'Sub-Recipe':      (r.items || []).filter(i => i.type === 'recipe').length,
  }))
  const wsRecipe = XLSX.utils.json_to_sheet(recipeRows)
  wsRecipe['!cols'] = [{wch:28},{wch:14},{wch:12},{wch:12},{wch:14},{wch:16},{wch:12},{wch:8},{wch:10}]
  XLSX.utils.book_append_sheet(wb, wsRecipe, 'Recipe Report')

  // ── Sheet 3: Menu Items Breakdown ────────────────────────
  const itemRows = menus.flatMap(m =>
    (m.items || []).map(it => ({
      'Menu':           m.nama,
      'Item':           it.nama,
      'Tipe':           it.type === 'bahan' ? 'Bahan' : 'Recipe',
      'Qty':            it.qty,
      'Satuan':         it.satuan,
      'Harga/Unit (Rp)':Math.round(it.hargaPerUnit || 0),
      'Subtotal (Rp)':  Math.round(it.subtotal || 0),
      '% dari HPP':     m.hppBahan > 0 ? parseFloat(((it.subtotal / m.hppBahan) * 100).toFixed(1)) : 0,
    }))
  )
  const wsItems = XLSX.utils.json_to_sheet(itemRows)
  wsItems['!cols'] = [{wch:24},{wch:24},{wch:8},{wch:8},{wch:10},{wch:16},{wch:14},{wch:12}]
  XLSX.utils.book_append_sheet(wb, wsItems, 'Menu Items')

  // ── Sheet 4: Recipe Items Breakdown ──────────────────────
  const recipeItemRows = recipes.filter(r => r.status === 'final').flatMap(r =>
    (r.items || []).map(it => ({
      'Recipe':          r.nama,
      'Item':            it.nama,
      'Tipe':            it.type === 'bahan' ? 'Bahan' : 'Recipe',
      'Qty':             it.qty,
      'Satuan':          it.satuan,
      'Harga/Unit (Rp)': Math.round(it.hargaPerUnit || 0),
      'Subtotal (Rp)':   Math.round(it.subtotal || 0),
      '% dari HPP':      r.hppTotal > 0 ? parseFloat(((it.subtotal / r.hppTotal) * 100).toFixed(1)) : 0,
    }))
  )
  const wsRecipeItems = XLSX.utils.json_to_sheet(recipeItemRows)
  wsRecipeItems['!cols'] = [{wch:28},{wch:24},{wch:8},{wch:8},{wch:10},{wch:16},{wch:14},{wch:12}]
  XLSX.utils.book_append_sheet(wb, wsRecipeItems, 'Recipe Items')

  // ── Sheet 5: Summary ─────────────────────────────────────
  const menusWithFc    = menus.filter(m => m.hargaJual > 0 && m.totalHpp > 0)
  const avgFc          = menusWithFc.length > 0 ? menusWithFc.reduce((s,m) => s + (m.foodCostPct||0), 0) / menusWithFc.length : 0
  const avgMargin      = menusWithFc.length > 0 ? menusWithFc.reduce((s,m) => s + (m.margin||0), 0) / menusWithFc.length : 0
  const menuOK         = menus.filter(m => (m.foodCostPct||0) <= settings.target).length
  const menuCukup      = menus.filter(m => (m.foodCostPct||0) > settings.target && (m.foodCostPct||0) <= settings.target+5).length
  const menuTinggi     = menus.filter(m => (m.foodCostPct||0) > settings.target+5).length

  const summaryData = [
    ['NASHTY HOT CHICKEN — LAPORAN COST ANALYSIS', ''],
    ['Tanggal Export', now],
    ['', ''],
    ['SUMMARY MENU', ''],
    ['Total Menu', menus.length],
    ['Menu dengan Harga Jual', menusWithFc.length],
    ['Avg Food Cost %', parseFloat(avgFc.toFixed(1))],
    ['Target Food Cost %', settings.target],
    ['Avg Margin (Rp)', Math.round(avgMargin)],
    ['', ''],
    ['STATUS FOOD COST', ''],
    ['Menu Status OK (≤' + settings.target + '%)', menuOK],
    ['Menu Status CUKUP (≤' + (settings.target+5) + '%)', menuCukup],
    ['Menu Status TINGGI (>' + (settings.target+5) + '%)', menuTinggi],
    ['', ''],
    ['SUMMARY RECIPE', ''],
    ['Total Recipe Final', recipes.filter(r=>r.status==='final').length],
    ['', ''],
    ['PENGATURAN BIAYA', ''],
    ['Overhead Cost %', settings.overhead],
    ['Labor Cost %', settings.labor],
    ['Biaya Lain %', settings.biayaLain],
    ['', ''],
    ['KOMISI PLATFORM', ''],
    ['GoFood %', settings.commission.gofood],
    ['GoFood per Transaksi (Rp)', settings.transactionFee.gofood],
    ['GrabFood %', settings.commission.grabfood],
    ['ShopeeFood %', settings.commission.shopeefood],
    ['', ''],
    ['BIAYA PEMBAYARAN', ''],
    ['QRIS %', settings.paymentFee.qris],
    ['Debit BCA %', settings.paymentFee.debitBca],
    ['Debit Non-BCA %', settings.paymentFee.debitNonBca],
  ]
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryData)
  wsSummary['!cols'] = [{wch:36},{wch:20}]
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary')

  // Export
  const filename = `nashty-report-${new Date().toISOString().slice(0,10)}.xlsx`
  XLSX.writeFile(wb, filename)
  toast.success(`Report berhasil diexport: ${filename}`)
}
export default function SettingsPage() {
  const { settings, saveSettings } = useSettings()
  const { user }                   = useAuth()
  const [tab, setTab]     = useState<Tab>('biaya')
  const [form, setForm]   = useState<Settings>(settings)
  const [saving, setSaving] = useState(false)
  const [kategori, setKat]  = useState<Kategori[]>([])
  const [bahan,   setBahan]   = useState<Bahan[]>([])
  const [menus,   setMenus]   = useState<Menu[]>([])
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [newKatNama, setNewKatNama] = useState('')
  const [newKatGrup, setNewKatGrup] = useState<'bahan'|'recipe'|'menu'>('menu')
  const [editKatId,  setEditKatId]  = useState<string|null>(null)
  const [editKatNama,setEditKatNama]= useState('')

  // import bahan state
  const [importingBahan,  setImportingBahan]  = useState(false)
  const [progressBahan,   setProgressBahan]   = useState('')
  const [resultBahan,     setResultBahan]     = useState<{added:number;updated:number;errors:string[]}|null>(null)
  const fileRefBahan = useRef<HTMLInputElement>(null)

  useEffect(()=>{setForm(settings)},[settings])
  useEffect(()=>KategoriService.subscribe(setKat),[])
  useEffect(()=>BahanService.subscribe(setBahan),[])
  useEffect(()=>MenuService.subscribe(setMenus),[])
  useEffect(()=>RecipeService.subscribe(setRecipes),[])

  const handleSave = async () => {
    setSaving(true)
    try {
      // Ensure all numbers are proper numbers before saving
      const cleanForm: Settings = {
        ...form,
        overhead:  Number(form.overhead)  || 0,
        labor:     Number(form.labor)     || 0,
        biayaLain: Number(form.biayaLain) || 0,
        target:    Number(form.target)    || 35,
        commission: {
          gofood:     Number(form.commission.gofood)     || 0,
          grabfood:   Number(form.commission.grabfood)   || 0,
          shopeefood: Number(form.commission.shopeefood) || 0,
        },
        transactionFee: {
          gofood:     Number(form.transactionFee.gofood)     || 0,
          grabfood:   Number(form.transactionFee.grabfood)   || 0,
          shopeefood: Number(form.transactionFee.shopeefood) || 0,
        },
        paymentFee: {
          qris:        Number(form.paymentFee.qris)        || 0,
          debitBca:    Number(form.paymentFee.debitBca)    || 0,
          debitNonBca: Number(form.paymentFee.debitNonBca) || 0,
        },
      }
      const tid = toast.loading('Menyimpan & recalculate menu...')
      await saveSettings(cleanForm)
      // Recalculate all menus with new overhead/labor percentages
      await cascadeSettingsRecalculate({
        overhead:  cleanForm.overhead,
        labor:     cleanForm.labor,
        biayaLain: cleanForm.biayaLain,
      })
      toast.dismiss(tid)
      toast.success('Pengaturan disimpan — semua menu dihitung ulang')
    } catch(e) { console.error(e); toast.error('Gagal menyimpan') } finally { setSaving(false) }
  }

  const addKat    = async () => { if(!newKatNama.trim()) return; await KategoriService.add(newKatNama.trim(), newKatGrup); setNewKatNama(''); toast.success('Kategori ditambahkan') }
  const updateKat = async (id:string) => { if(!editKatNama.trim()) return; await KategoriService.update(id,editKatNama.trim()); setEditKatId(null); toast.success('Kategori diperbarui') }
  const deleteKat = async (id:string) => { await KategoriService.delete(id); toast.success('Kategori dihapus') }

  const userEmail = user?.email || 'unknown'

  const TABS: {id:Tab;label:string}[] = [
    {id:'biaya',   label:'Biaya & Target'},
    {id:'platform',label:'Platform Online'},
    {id:'kategori',label:'Kategori'},
    {id:'restoran',label:'Info Restoran'},
    {id:'impor',   label:'Import / Export'},
    {id:'laporan', label:'Export Report'},
  ]

  // Reusable drop zone component
  const DropZone = ({
    fileRef, importing, progress, result, onFile, label, hint
  }: {
    fileRef: React.RefObject<HTMLInputElement>
    importing: boolean; progress: string
    result: {added:number;updated:number;errors:string[]}|null
    onFile: (f:File)=>void; label: string; hint: string
  }) => (
    <div>
      <div onClick={()=>fileRef.current?.click()}
        style={{border:'2px dashed var(--border2)',borderRadius:'var(--r9)',padding:'28px 20px',textAlign:'center',cursor:'pointer',marginBottom:12,background:importing?'var(--orange-dim)':'transparent',transition:'background .15s'}}
        onMouseOver={e=>(e.currentTarget.style.background='var(--surface3)')}
        onMouseOut={e=>(e.currentTarget.style.background=importing?'var(--orange-dim)':'transparent')}
      >
        <div style={{fontSize:28,marginBottom:6,opacity:.5}}>📂</div>
        <div style={{fontSize:13,fontWeight:600,color:'var(--text)',marginBottom:3}}>{importing?progress:label}</div>
        <div style={{fontSize:11.5,color:'var(--text-lt)'}}>{hint}</div>
        <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{display:'none'}} onChange={e=>{const f=e.target.files?.[0]; if(f){onFile(f); e.target.value=''}}}/>
      </div>
      {result && (
        <div style={{background:result.errors.length===0?'var(--green-dim)':'var(--red-dim)',border:`1px solid ${result.errors.length===0?'var(--green-bd)':'var(--red-bd)'}`,borderRadius:'var(--r9)',padding:'12px 14px'}}>
          <div style={{fontSize:13,fontWeight:600,color:result.errors.length===0?'var(--green)':'var(--red)',marginBottom:6}}>
            {result.errors.length===0?'✓ Import berhasil':'⚠ Import selesai dengan error'}
          </div>
          <div style={{display:'flex',gap:14,fontSize:12.5,color:'var(--text-md)',marginBottom:result.errors.length>0?8:0}}>
            <span>✓ {result.added} ditambahkan</span>
            <span>↻ {result.updated} diperbarui</span>
          </div>
          {result.errors.length>0&&<div style={{fontSize:11.5,color:'var(--red)'}}>{result.errors.map((e,i)=><div key={i}>{e}</div>)}</div>}
        </div>
      )}
    </div>
  )

  return (
    <div className="page-enter">
      <div className="settings-layout">
        {/* Nav */}
        <div className="panel" style={{overflow:'hidden',alignSelf:'start'}}>
          {TABS.map(t=>(
            <div key={t.id} className={`settings-nav-item${tab===t.id?' active':''}`} onClick={()=>setTab(t.id)}>{t.label}</div>
          ))}
        </div>

        {/* Content */}
        <div>
          {tab==='biaya'&&(
            <div className="panel" style={{overflow:'hidden'}}>
              <div className="panel-hdr"><span className="panel-hdr-title">Biaya &amp; Target Food Cost</span></div>
              <div style={{padding:'16px 20px'}}>
                {[
                  {label:'Overhead Cost (%)',  key:'overhead'  as const, hint:'Biaya operasional tetap — listrik, sewa, dll'},
                  {label:'Labor Cost (%)',      key:'labor'     as const, hint:'Biaya tenaga kerja'},
                  {label:'Biaya Lain-lain (%)',key:'biayaLain' as const, hint:'Biaya variabel lainnya'},
                  {label:'Target Food Cost (%)',key:'target'   as const, hint:'FC di atas ini akan diberi indikasi kuning/merah'},
                ].map(row=>(
                  <div key={row.key} className="settings-row">
                    <div>
                      <div style={{fontSize:13.5,color:'var(--text)',fontWeight:450}}>{row.label}</div>
                      <div style={{fontSize:11.5,color:'var(--text-lt)',marginTop:2}}>{row.hint}</div>
                    </div>
                    <div style={{display:'flex',alignItems:'center',gap:6}}>
                      <input type="text" inputMode="decimal" className="settings-number-input"
                        value={form[row.key]}
                        onChange={e=>{
                          const v = e.target.value
                          setForm(f=>({...f,[row.key]: v===''?0 : parseFloat(v)||0}))
                        }}
                        onFocus={e=>e.target.select()}
                      />
                      <span style={{fontSize:13,color:'var(--text-lt)'}}>%</span>
                    </div>
                  </div>
                ))}
                <div style={{marginTop:20,paddingTop:16,borderTop:'1px solid var(--border)',display:'flex',justifyContent:'flex-end'}}>
                  <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>{saving?'Menyimpan...':'Simpan'}</button>
                </div>
              </div>
            </div>
          )}

          {tab==='platform'&&(
            <div className="panel" style={{overflow:'hidden'}}>
              <div className="panel-hdr"><span className="panel-hdr-title">Biaya Transaksi</span></div>
              <div style={{padding:'16px 20px'}}>
                {[
                  {label:'GoFood',    key:'gofood'     as const, cls:'gf',  color:'#EF3E45'},
                  {label:'GrabFood',  key:'grabfood'   as const, cls:'grab', color:'#00B14F'},
                  {label:'ShopeeFood',key:'shopeefood' as const, cls:'sf',  color:'#EE4D2D'},
                ].map(p=>(
                  <div key={p.key} className="platform-row">
                    <div className={`platform-icon ${p.cls}`} style={{color:'white',fontWeight:800,fontSize:8}}>{p.label.slice(0,2).toUpperCase()}</div>
                    <div style={{flex:1}}>
                      <div style={{fontSize:13.5,fontWeight:500,color:'var(--text)'}}>{p.label}</div>
                      <div style={{fontSize:11.5,color:'var(--text-lt)',marginTop:2}}>Komisi platform dan biaya per transaksi</div>
                    </div>
                    <div style={{display:'flex',alignItems:'center',gap:6,flexWrap:'wrap',justifyContent:'flex-end'}}>
                      <input type="text" inputMode="decimal" className="settings-number-input"
                        value={form.commission[p.key]} onChange={e=>setForm(f=>({...f,commission:{...f.commission,[p.key]:parseFloat(e.target.value)||0}}))}/>
                      <span style={{fontSize:13,color:'var(--text-lt)'}}>%</span>
                      <input type="text" inputMode="numeric" className="settings-number-input"
                        value={form.transactionFee[p.key]} onChange={e=>setForm(f=>({...f,transactionFee:{...f.transactionFee,[p.key]:parseFloat(e.target.value)||0}}))}/>
                      <span style={{fontSize:13,color:'var(--text-lt)'}}>Rp/txn</span>
                    </div>
                  </div>
                ))}
                {[
                  {label:'QRIS', key:'qris' as const, hint:'Biaya MDR QRIS'},
                  {label:'Debit BCA', key:'debitBca' as const, hint:'Biaya kartu debit BCA'},
                  {label:'Debit Non-BCA', key:'debitNonBca' as const, hint:'Biaya kartu debit selain BCA'},
                ].map(p=>(
                  <div key={p.key} className="platform-row">
                    <div style={{width:36,height:36,borderRadius:9,display:'flex',alignItems:'center',justifyContent:'center',background:'var(--surface3)',border:'1px solid var(--border)',fontSize:9,fontWeight:800,color:'var(--text-md)'}}>{p.label.slice(0,2).toUpperCase()}</div>
                    <div style={{flex:1}}>
                      <div style={{fontSize:13.5,fontWeight:500,color:'var(--text)'}}>{p.label}</div>
                      <div style={{fontSize:11.5,color:'var(--text-lt)',marginTop:2}}>{p.hint}</div>
                    </div>
                    <div style={{display:'flex',alignItems:'center',gap:6}}>
                      <input type="text" inputMode="decimal" className="settings-number-input"
                        value={form.paymentFee[p.key]} onChange={e=>setForm(f=>({...f,paymentFee:{...f.paymentFee,[p.key]:parseFloat(e.target.value)||0}}))}/>
                      <span style={{fontSize:13,color:'var(--text-lt)'}}>%</span>
                    </div>
                  </div>
                ))}
                <div style={{marginTop:20,paddingTop:16,borderTop:'1px solid var(--border)',display:'flex',justifyContent:'flex-end'}}>
                  <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>{saving?'Menyimpan...':'Simpan'}</button>
                </div>
              </div>
            </div>
          )}

          {tab==='kategori'&&(
            <div style={{display:'flex',flexDirection:'column',gap:14}}>

              {/* Add form */}
              <div className="panel" style={{overflow:'hidden'}}>
                <div className="panel-hdr"><span className="panel-hdr-title">Tambah Kategori</span></div>
                <div style={{padding:'14px 16px',display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
                  <select className="select-sm" style={{height:36,fontSize:13}}
                    value={newKatGrup} onChange={e=>setNewKatGrup(e.target.value as 'bahan'|'recipe'|'menu')}>
                    <option value="menu">Menu</option>
                    <option value="recipe">Recipe</option>
                    <option value="bahan">Bahan</option>
                  </select>
                  <input className="form-input" placeholder="Nama kategori baru..." value={newKatNama}
                    onChange={e=>setNewKatNama(e.target.value)}
                    onKeyDown={e=>{if(e.key==='Enter')addKat()}} style={{flex:1,minWidth:140}}/>
                  <button className="btn btn-primary btn-sm" onClick={addKat}>+ Tambah</button>
                </div>
              </div>

              {/* Unassigned — kategori lama belum punya grup */}
              {kategori.filter(k=>!k.grup).length > 0 && (
                <div className="panel" style={{overflow:'hidden',border:'1px solid var(--gold-b)'}}>
                  <div className="panel-hdr" style={{background:'var(--gold-d)'}}>
                    <span className="panel-hdr-title" style={{color:'var(--gold)'}}>⚠ Belum Diassign ({kategori.filter(k=>!k.grup).length})</span>
                    <span style={{fontSize:11,color:'var(--gold)'}}>Pilih grup untuk setiap kategori</span>
                  </div>
                  {kategori.filter(k=>!k.grup).map((k,i,arr)=>(
                    <div key={k.id} style={{display:'flex',alignItems:'center',gap:10,padding:'10px 16px',borderBottom:i<arr.length-1?'1px solid rgba(255,255,255,.05)':'none'}}>
                      <span style={{flex:1,fontSize:13.5,color:'var(--text)'}}>{k.nama}</span>
                      <select className="select-sm" style={{height:28,fontSize:12,padding:'0 8px',minWidth:90}}
                        defaultValue=""
                        onChange={async e=>{
                          if(!e.target.value) return
                          await KategoriService.updateGrup(k.id, e.target.value as 'bahan'|'recipe'|'menu')
                          toast.success(`"${k.nama}" → ${e.target.value}`)
                        }}>
                        <option value="">Pilih grup...</option>
                        <option value="menu">Menu</option>
                        <option value="recipe">Recipe</option>
                        <option value="bahan">Bahan</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
              {(['menu','recipe','bahan'] as const).map(grup=>{
                const grupLabel = grup==='menu'?'Menu':grup==='recipe'?'Recipe':'Bahan'
                const grupColor = grup==='menu'?'var(--primary)':grup==='recipe'?'var(--info)':'var(--gold)'
                const list = kategori.filter(k=>k.grup===grup || (!k.grup && grup==='menu'))
                return (
                  <div key={grup} className="panel" style={{overflow:'hidden'}}>
                    <div className="panel-hdr">
                      <span className="panel-hdr-title">Kategori {grupLabel}</span>
                      <span style={{fontFamily:'DM Mono,monospace',fontSize:11,color:grupColor,background:`rgba(${grup==='menu'?'248,90,0':grup==='recipe'?'59,178,246':'245,200,66'},.1)`,padding:'2px 8px',borderRadius:5}}>{list.length}</span>
                    </div>
                    {list.length===0
                      ? <div style={{padding:'14px 16px',fontSize:12.5,color:'var(--text-lt)'}}>Belum ada kategori {grupLabel.toLowerCase()}</div>
                      : list.map((k,i)=>(
                        <div key={k.id} style={{display:'flex',alignItems:'center',gap:10,padding:'10px 16px',borderBottom:i<list.length-1?'1px solid rgba(255,255,255,.05)':'none'}}>
                          {editKatId===k.id
                            ? <>
                                <input className="form-input" style={{flex:1}} value={editKatNama} autoFocus
                                  onChange={e=>setEditKatNama(e.target.value)}
                                  onKeyDown={e=>{if(e.key==='Enter')updateKat(k.id);if(e.key==='Escape')setEditKatId(null)}}/>
                                <button className="btn btn-primary btn-xs" onClick={()=>updateKat(k.id)}>Simpan</button>
                                <button className="btn btn-ghost btn-xs" onClick={()=>setEditKatId(null)}>Batal</button>
                              </>
                            : <>
                                <span style={{flex:1,fontSize:13.5,color:'var(--text)'}}>{k.nama}</span>
                                <button className="btn btn-ghost btn-xs" onClick={()=>{setEditKatId(k.id);setEditKatNama(k.nama)}}>Edit</button>
                                <button className="btn btn-xs" style={{background:'var(--danger-d)',color:'var(--danger)',border:'1px solid var(--danger-b)'}} onClick={()=>deleteKat(k.id)}>Hapus</button>
                              </>
                          }
                        </div>
                      ))
                    }
                  </div>
                )
              })}
            </div>
          )}

          {tab==='restoran'&&(
            <div className="panel" style={{overflow:'hidden'}}>
              <div className="panel-hdr"><span className="panel-hdr-title">Informasi Restoran</span></div>
              <div style={{padding:'16px 20px',display:'flex',flexDirection:'column',gap:14}}>
                {[
                  {label:'Nama Restoran',key:'restaurantName'    as const,placeholder:'Nashty Restaurant'},
                  {label:'Alamat',       key:'restaurantAddress' as const,placeholder:'Jl. ...'},
                  {label:'No. Telepon',  key:'restaurantPhone'   as const,placeholder:'+62...'},
                  {label:'Email',        key:'restaurantEmail'   as const,placeholder:'info@nashty.com'},
                ].map(f=>(
                  <div key={f.key}>
                    <label className="form-label">{f.label}</label>
                    <input className="form-input" placeholder={f.placeholder}
                      value={form[f.key]||''} onChange={e=>setForm(prev=>({...prev,[f.key]:e.target.value}))}/>
                  </div>
                ))}
                <div style={{display:'flex',justifyContent:'flex-end'}}>
                  <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>{saving?'Menyimpan...':'Simpan'}</button>
                </div>
              </div>
            </div>
          )}

          {tab==='impor'&&(
            <div style={{display:'flex',flexDirection:'column',gap:14}}>

              {/* ── DATA BAHAN ── */}
              <div style={{fontSize:11,fontWeight:700,letterSpacing:'.14em',textTransform:'uppercase',color:'var(--text-md)',paddingTop:4}}>Data Bahan (Products)</div>

              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}>
                {/* Template bahan */}
                <div className="panel" style={{overflow:'hidden'}}>
                  <div className="panel-hdr"><span className="panel-hdr-title">Download Template</span></div>
                  <div style={{padding:'14px 16px'}}>
                    <div style={{background:'var(--surface3)',border:'1px solid var(--border)',borderRadius:'var(--r9)',padding:'10px 12px',marginBottom:12}}>
                      {BAHAN_COLS.map((col,i)=>(
                        <div key={col} style={{display:'flex',gap:8,marginBottom:3}}>
                          <span style={{fontFamily:'JetBrains Mono, monospace',fontSize:10.5,color:'var(--orange)',width:110,flexShrink:0}}>{col}</span>
                          <span style={{fontSize:10.5,color:'var(--text-lt)'}}>{BAHAN_HINTS[i]}</span>
                        </div>
                      ))}
                    </div>
                    <button className="btn btn-primary btn-sm" onClick={downloadBahanTemplate}>↓ Download Template Bahan</button>
                  </div>
                </div>

                {/* Export bahan */}
                <div className="panel" style={{overflow:'hidden'}}>
                  <div className="panel-hdr"><span className="panel-hdr-title">Export Data Bahan</span></div>
                  <div style={{padding:'14px 16px'}}>
                    <p style={{fontSize:12.5,color:'var(--text-md)',marginBottom:12,lineHeight:1.6}}>
                      Export semua bahan ke Excel. File bisa diedit lalu di-import kembali.
                    </p>
                    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between'}}>
                      <span style={{fontSize:12,color:'var(--text-lt)'}}>{bahan.length} bahan tersimpan</span>
                      <button className="btn btn-ghost btn-sm" onClick={()=>exportBahan(bahan)} disabled={bahan.length===0}>↓ Export Excel</button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Import bahan */}
              <div className="panel" style={{overflow:'hidden'}}>
                <div className="panel-hdr"><span className="panel-hdr-title">Import Data Bahan</span></div>
                <div style={{padding:'14px 16px'}}>
                  <div className="alert alert-warning" style={{marginBottom:12}}>
                    ⚠️ Nama sama → <strong>diperbarui</strong>. Nama baru → ditambahkan. Data lama tidak dihapus.
                  </div>
                  <DropZone fileRef={fileRefBahan} importing={importingBahan} progress={progressBahan} result={resultBahan}
                    label="Klik untuk pilih file Excel" hint=".xlsx · format sesuai template bahan"
                    onFile={async f=>{
                      setImportingBahan(true); setResultBahan(null); setProgressBahan('Membaca file...')
                      try {
                        const r=await importBahan(f,bahan,userEmail,setProgressBahan)
                        setResultBahan(r)
                        if(r.errors.length===0) toast.success(`Import bahan: ${r.added} ditambah, ${r.updated} diperbarui`)
                        else toast.error(`Import selesai dengan ${r.errors.length} error`)
                      } catch(e){toast.error('Gagal: '+String(e))}
                      finally{setImportingBahan(false);setProgressBahan('')}
                    }}
                  />
                </div>
              </div>

            </div>
          )}

          {tab==='laporan'&&(
            <div style={{display:'flex',flexDirection:'column',gap:14}}>

              {/* Summary stats */}
              <div className="panel" style={{overflow:'hidden'}}>
                <div className="panel-hdr"><span className="panel-hdr-title">Ringkasan Data</span></div>
                <div style={{padding:'14px 16px',display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:12}}>
                  {[
                    {label:'Menu',val:menus.length,color:'var(--primary)'},
                    {label:'Recipe Final',val:recipes.filter(r=>r.status==='final').length,color:'var(--info)'},
                    {label:'Products',val:bahan.length,color:'var(--gold)'},
                    {label:'Items Total',val:menus.reduce((s,m)=>s+(m.items||[]).length,0)+recipes.reduce((s,r)=>s+(r.items||[]).length,0),color:'var(--success)'},
                  ].map(s=>(
                    <div key={s.label} style={{textAlign:'center',padding:'10px 0',background:'var(--surface2)',borderRadius:'var(--r9)'}}>
                      <div style={{fontFamily:'Syne,sans-serif',fontSize:22,fontWeight:700,color:s.color}}>{s.val}</div>
                      <div style={{fontSize:10.5,color:'var(--text-lt)',marginTop:4}}>{s.label}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Export button */}
              <div className="panel" style={{overflow:'hidden'}}>
                <div className="panel-hdr"><span className="panel-hdr-title">Export Report Excel</span></div>
                <div style={{padding:'16px'}}>
                  <div style={{marginBottom:14}}>
                    <div style={{fontSize:12.5,color:'var(--text-md)',lineHeight:1.7,marginBottom:10}}>
                      File Excel berisi <strong style={{color:'var(--text)'}}>5 sheet</strong>:
                    </div>
                    {[
                      {sheet:'Summary',    desc:'Ringkasan avg FC, margin, status, dan pengaturan biaya'},
                      {sheet:'Menu Report',desc:'Semua menu — HPP, margin, FC%, status, komisi platform'},
                      {sheet:'Recipe Report',desc:'Semua recipe — HPP total, HPP per unit, komposisi'},
                      {sheet:'Menu Items', desc:'Breakdown setiap item per menu dengan % kontribusi HPP'},
                      {sheet:'Recipe Items',desc:'Breakdown setiap item per recipe dengan % kontribusi HPP'},
                    ].map(r=>(
                      <div key={r.sheet} style={{display:'flex',gap:10,padding:'8px 0',borderBottom:'1px solid rgba(255,255,255,.05)'}}>
                        <span style={{fontFamily:'DM Mono,monospace',fontSize:11,color:'var(--primary)',minWidth:130,flexShrink:0}}>{r.sheet}</span>
                        <span style={{fontSize:12,color:'var(--text-lt)'}}>{r.desc}</span>
                      </div>
                    ))}
                  </div>
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:16}}>
                    <span style={{fontSize:11.5,color:'var(--text-lt)'}}>
                      {menus.length} menu · {recipes.filter(r=>r.status==='final').length} recipe · {new Date().toLocaleDateString('id-ID')}
                    </span>
                    <button className="btn btn-primary"
                      disabled={menus.length===0&&recipes.length===0}
                      onClick={()=>exportReport(menus,recipes,form)}>
                      ↓ Export Report Excel
                    </button>
                  </div>
                </div>
              </div>

            </div>
          )}
        </div>
      </div>
    </div>
  )
}
