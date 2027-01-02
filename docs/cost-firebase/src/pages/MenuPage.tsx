import { useEffect, useState, useRef } from 'react'
import Portal from '@/components/ui/Portal'
import { MenuService, RecipeService, BahanService, KategoriService } from '@/lib/services'
import { useAuth } from '@/context/AuthContext'
import { useSettings } from '@/context/SettingsContext'
import type { Menu, Recipe, Bahan, Kategori, ItemLine } from '@/types'
import { fmtRp, fmtPct } from '@/types'
import toast from 'react-hot-toast'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { NASHTY_LOGO_B64 } from '@/lib/logoBase64'
import { storage } from '@/lib/firebase'
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage'
import { useLocation } from 'react-router-dom'
import { exportStandardRecipePdf } from '@/lib/pdfTemplate'

const DOT_BAHAN  = '#E4540C'
const DOT_RECIPE = '#378ADD'
const BADGE_BAHAN  = { background:'#E6F1FB', color:'#185FA5', border:'0.5px solid #85B7EB' }
const BADGE_RECIPE = { background:'#FAEEDA', color:'#854F0B', border:'0.5px solid #EF9F27' }

// FC color + animation based on target
function fcStyle(fc: number, target: number): { color: string; animation: string; dotColor: string } {
  if (fc <= target)            return { color:'#1A7A35', animation:'shine 2.5s ease infinite',    dotColor:'#2ECC71' }
  if (fc <= target + 5)        return { color:'#BA7517', animation:'pulseFc 1.8s ease infinite',  dotColor:'#EF9F27' }
  return                              { color:'#C0392B', animation:'pulseFcH 0.9s ease infinite', dotColor:'#E74C3C' }
}

function FcIndicator({ fc, target }: { fc: number; target: number }) {
  const s = fcStyle(fc, target)
  return (
    <div style={{ textAlign:'right' }}>
      <div style={{ fontSize:10, color:'var(--text-lt)', textTransform:'uppercase', letterSpacing:'.1em', marginBottom:2 }}>Food Cost</div>
      <div style={{ display:'flex', alignItems:'center', gap:6, justifyContent:'flex-end' }}>
        <span style={{ width:8, height:8, borderRadius:'50%', background:s.dotColor, flexShrink:0, animation:s.animation, display:'inline-block' }}/>
        <span style={{ fontFamily:'JetBrains Mono, monospace', fontSize:20, fontWeight:600, color:s.color, animation:s.animation }}>{fmtPct(fc)}</span>
      </div>
    </div>
  )
}

export default function MenuPage() {
  const { user }              = useAuth()
  const { settings }          = useSettings()
  const location              = useLocation()
  const [menus, setMenus]     = useState<Menu[]>([])
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [bahan, setBahan]     = useState<Bahan[]>([])
  const [kategori, setKat]    = useState<Kategori[]>([])
  const [panel, setPanel]     = useState(false)
  const [editId, setEditId]   = useState<string|null>(null)
  const [saving, setSaving]   = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [detail, setDetail]   = useState<Menu|null>(null)

  // Form
  const [formNama,  setFormNama]  = useState('')
  const [formKat,   setFormKat]   = useState('')
  const [formHarga, setFormHarga] = useState('')
  const [formCatatan, setFormCatatan] = useState('')
  const [items,     setItems]     = useState<ItemLine[]>([])
  const [inclOverhead,  setInclOverhead]  = useState(true)
  const [inclLabor,     setInclLabor]     = useState(true)
  const [inclBiayaLain, setInclBiayaLain] = useState(false)

  // Lookup
  const [search,  setSearch]  = useState('')
  const [showDD,  setShowDD]  = useState(false)
  const [editIdx, setEditIdx] = useState<number|null>(null)
  const [editQty, setEditQty] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => MenuService.subscribe(setMenus), [])
  useEffect(() => RecipeService.subscribe(r => setRecipes(r.filter(x => x.status === 'final'))), [])
  useEffect(() => BahanService.subscribe(setBahan), [])
  useEffect(() => KategoriService.subscribeByGrup('menu', setKat), [])

  // Handle navigation from dashboard — auto search + open card
  useEffect(() => {
    const state = location.state as { searchMenu?: string } | null
    if (state?.searchMenu && menus.length > 0) {
      setMenuSearch(state.searchMenu)
      const found = menus.find(m => m.nama === state.searchMenu)
      if (found) setDetail(found)
      // Clear state so back navigation doesn't re-trigger
      window.history.replaceState({}, '')
    }
  }, [location.state, menus])

  const [menuSearch, setMenuSearch] = useState('')
  const [menuSuggest, setMenuSuggest] = useState<Menu[]>([])
  const [showMenuDD, setShowMenuDD] = useState(false)
  const [tabKat, setTabKat] = useState('all')
  const [searchOpen, setSearchOpen] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [uploadingPhoto, setUploadingPhoto] = useState<string|null>(null) // menuId being uploaded
  const photoInputRef = useRef<HTMLInputElement>(null)
  const [photoTargetId, setPhotoTargetId] = useState<string|null>(null)

  const katList = kategori.length ? kategori.map(k=>k.nama) : ['Main Course','Appetizer','Dessert','Beverage','Paket','Lainnya']

  const q = search.toLowerCase()
  const ddBahan   = q ? bahan.filter(b=>b.nama.toLowerCase().includes(q)) : bahan.slice(0,8)
  const ddRecipes = q ? recipes.filter(r=>r.nama.toLowerCase().includes(q)) : recipes.slice(0,8)
  const showDDContent = showDD && (ddBahan.length > 0 || ddRecipes.length > 0)

  // Menu search autosuggest
  const handleMenuSearch = (val: string) => {
    setMenuSearch(val)
    if (val.trim()) {
      const matches = menus.filter(m => m.nama.toLowerCase().includes(val.toLowerCase())).slice(0,6)
      setMenuSuggest(matches)
      setShowMenuDD(matches.length > 0)
    } else {
      setMenuSuggest([])
      setShowMenuDD(false)
    }
  }

  // Photo upload
  const handlePhotoUpload = async (file: File, menuId: string) => {
    if (!file) return
    const compressed = await compressImage(file)
    setUploadingPhoto(menuId)
    try {
      const sRef = storageRef(storage, `menu-photos/${menuId}.jpg`)
      await uploadBytes(sRef, compressed, { contentType:'image/jpeg' })
      const url = await getDownloadURL(sRef)
      await MenuService.update(menuId, { photoURL: url })
      toast.success('Foto berhasil diupload')
    } catch(e) { toast.error('Gagal upload foto: '+String(e)) }
    finally { setUploadingPhoto(null) }
  }

  async function compressImage(file: File): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const img = new Image()
      const url = URL.createObjectURL(file)
      img.onload = () => {
        const canvas = document.createElement('canvas')
        const MAX = 800
        let w = img.width, h = img.height
        if (w > MAX) { h = h * MAX / w; w = MAX }
        canvas.width = w; canvas.height = h
        canvas.getContext('2d')!.drawImage(img, 0, 0, w, h)
        URL.revokeObjectURL(url)
        canvas.toBlob(b => b ? resolve(b) : reject('compress failed'), 'image/jpeg', 0.8)
      }
      img.onerror = reject
      img.src = url
    })
  }

  // Live calcs
  const hppBahan  = items.reduce((s,i) => s + (parseFloat(String(i.subtotal))||0), 0)
  const overhead  = inclOverhead  ? hppBahan * settings.overhead  / 100 : 0
  const labor     = inclLabor     ? hppBahan * settings.labor     / 100 : 0
  const biayaLain = inclBiayaLain ? hppBahan * settings.biayaLain / 100 : 0
  const totalHpp  = hppBahan + overhead + labor + biayaLain
  const hargaJual = parseFloat(formHarga.replace(/\./g,'').replace(',','.')) || 0
  const fc        = hargaJual > 0 ? totalHpp / hargaJual * 100 : 0
  const margin    = hargaJual - totalHpp
  const suggested = totalHpp > 0 ? totalHpp / (settings.target / 100) : 0

  const resetForm = () => {
    setFormNama(''); setFormKat(katList[0]||''); setFormHarga(''); setFormCatatan('')
    setItems([]); setInclOverhead(true); setInclLabor(true); setInclBiayaLain(false)
    setSearch(''); setEditId(null); setConfirmDel(false)
  }

  const openEdit = (m: Menu) => {
    setFormNama(m.nama); setFormKat(m.kategori)
    setFormHarga(String(m.hargaJual||''))
    setFormCatatan(m.catatan||'')
    setItems(m.items||[])
    setInclOverhead(m.inclOverhead ?? true)
    setInclLabor(m.inclLabor ?? true)
    setInclBiayaLain(m.inclBiayaLain ?? false)
    setEditId(m.id); setConfirmDel(false); setDetail(null); setPanel(true)
  }

  const addItem = (type: 'bahan'|'recipe', ref: Bahan|Recipe) => {
    const qty = 1
    let line: ItemLine
    if (type === 'bahan') {
      const b = ref as Bahan
      const hpp = parseFloat(String(b.hargaSatuan))||0
      line = { type:'bahan', refId:b.id, nama:b.nama, satuan:b.satuan, qty, hargaPerUnit:hpp, subtotal:qty*hpp }
    } else {
      const r = ref as Recipe
      const hpp = parseFloat(String(r.hppPerUnit))||0
      line = { type:'recipe', refId:r.id, nama:r.nama, satuan:r.yieldSatuan, qty, hargaPerUnit:hpp, subtotal:qty*hpp }
    }
    setItems(prev=>[...prev, line])
    setSearch(''); setShowDD(false)
    searchRef.current?.focus()
  }

  const removeItem = (idx: number) => setItems(prev=>prev.filter((_,i)=>i!==idx))

  const startEdit = (idx: number) => { setEditIdx(idx); setEditQty(String(items[idx].qty)) }
  const commitEdit = (idx: number) => {
    const newQty = parseFloat(editQty)
    if (!isNaN(newQty) && newQty > 0) {
      setItems(prev=>prev.map((it,i) => {
        if (i !== idx) return it
        const hpp = parseFloat(String(it.hargaPerUnit))||0
        return { ...it, qty:newQty, subtotal:newQty*hpp }
      }))
    }
    setEditIdx(null)
  }

  const handleSave = async () => {
    if (!formNama.trim()) { toast.error('Nama menu wajib diisi'); return }
    setSaving(true)
    try {
      // Commission calcs
      const gofood     = calcPlatform(hargaJual, totalHpp, settings.commission.gofood, settings.transactionFee.gofood)
      const grabfood   = calcPlatform(hargaJual, totalHpp, settings.commission.grabfood, settings.transactionFee.grabfood)
      const shopeefood = calcPlatform(hargaJual, totalHpp, settings.commission.shopeefood, settings.transactionFee.shopeefood)
      const payload = {
        nama: formNama.trim(), kategori: formKat, hargaJual,
        items, inclOverhead, inclLabor, inclBiayaLain,
        hppBahan, overhead, labor, biayaLain, totalHpp,
        foodCostPct: fc, margin, suggested, catatan: formCatatan,
        commission: { gofood, grabfood, shopeefood }, updatedBy:user?.email||'',
        createdBy: user?.email||'',
      }
      if (editId) { await MenuService.update(editId, payload); toast.success('Menu diperbarui') }
      else         { await MenuService.add(payload);            toast.success('Menu disimpan') }
      setPanel(false); resetForm()
    } catch(e){ console.error(e); toast.error('Gagal menyimpan') } finally { setSaving(false) }
  }

  const handleDelete = async () => {
    if (!editId) return
    setDeleting(true)
    try { await MenuService.delete(editId); toast.success('Menu dihapus'); setPanel(false); resetForm() }
    catch { toast.error('Gagal menghapus') } finally { setDeleting(false) }
  }

  const handleDuplicate = async (m: Menu) => {
    try {
      await MenuService.add({
        nama:`${m.nama} (Copy)`, kategori:m.kategori, hargaJual:m.hargaJual,
        items:m.items, inclOverhead:m.inclOverhead, inclLabor:m.inclLabor, inclBiayaLain:m.inclBiayaLain,
        hppBahan:m.hppBahan, overhead:m.overhead, labor:m.labor, biayaLain:m.biayaLain,
        totalHpp:m.totalHpp, foodCostPct:m.foodCostPct, margin:m.margin, suggested:m.suggested,
        commission:m.commission, createdBy:user?.email||'',
      })
      toast.success(`"${m.nama}" berhasil diduplikasi`)
      setDetail(null)
    } catch { toast.error('Gagal menduplikasi') }
  }

  const categories = ['all', ...Array.from(new Set(menus.map(m => m.kategori)))]
  const filteredMenus = menus
    .filter(m => tabKat === 'all' || m.kategori === tabKat)
    .filter(m => !menuSearch || m.nama.toLowerCase().includes(menuSearch.toLowerCase()))

  return (
    <div className="page-enter">
      {/* FC animations */}
      <style>{`
        @keyframes shine {
          0%,100%{opacity:1} 50%{opacity:.7}
        }
        @keyframes pulseFc {
          0%,100%{opacity:1;transform:scale(1)} 50%{opacity:.6;transform:scale(1.04)}
        }
        @keyframes pulseFcH {
          0%,100%{opacity:1;transform:scale(1)} 50%{opacity:.4;transform:scale(1.08)}
        }
      `}</style>

      {/* Kategori filter + search FAB trigger */}
      <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:16,flexWrap:'wrap'}}>
        <div style={{display:'flex',gap:6,flex:1,flexWrap:'wrap'}}>
          {categories.map(c=>(
            <button key={c} onClick={()=>{setTabKat(c);setMenuSearch('')}}
              style={{padding:'5px 13px',borderRadius:20,border:'1px solid',fontSize:12,fontWeight:500,cursor:'pointer',transition:'all .12s',
                background:tabKat===c?'var(--primary)':'transparent',
                borderColor:tabKat===c?'var(--primary)':'var(--border2)',
                color:tabKat===c?'white':'var(--text-md)'}}>
              {c==='all'?'Semua':c}
            </button>
          ))}
        </div>
        {/* Search trigger button */}
        <button onClick={()=>{setSearchOpen(true);setTimeout(()=>searchInputRef.current?.focus(),80)}}
          style={{display:'flex',alignItems:'center',gap:6,padding:'6px 14px',borderRadius:20,
            border:'1px solid',borderColor:menuSearch?'var(--primary)':'var(--border2)',
            background:menuSearch?'var(--primary-d)':'transparent',
            color:menuSearch?'var(--primary)':'var(--text-md)',
            fontSize:12,fontWeight:500,cursor:'pointer',transition:'all .12s',flexShrink:0}}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
          {menuSearch ? menuSearch : 'Cari menu...'}
          {menuSearch && (
            <span onClick={e=>{e.stopPropagation();setMenuSearch('');setTabKat('all')}}
              style={{marginLeft:2,opacity:.7,fontSize:14,lineHeight:1}}>✕</span>
          )}
        </button>
      </div>

      {/* Search overlay */}
      <Portal>
        {searchOpen && (
          <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,.75)',zIndex:900,display:'flex',flexDirection:'column',alignItems:'stretch',padding:'0'}}
            onClick={()=>setSearchOpen(false)}>
            {/* Search bar at top */}
            <div style={{background:'var(--surface)',borderBottom:'1px solid var(--border2)',padding:'12px 16px',display:'flex',gap:10,alignItems:'center'}}
              onClick={e=>e.stopPropagation()}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-lt)" strokeWidth="2.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
              <input ref={searchInputRef}
                style={{flex:1,background:'transparent',border:'none',outline:'none',fontSize:16,color:'var(--text)',fontFamily:'DM Sans,sans-serif'}}
                placeholder="Cari nama menu..."
                value={menuSearch}
                onChange={e=>handleMenuSearch(e.target.value)}
                autoComplete="off"
              />
              {menuSearch && (
                <button onClick={()=>{setMenuSearch('');setMenuSuggest([])}}
                  style={{background:'none',border:'none',color:'var(--text-lt)',fontSize:18,cursor:'pointer',padding:'0 4px',lineHeight:1}}>✕</button>
              )}
              <button onClick={()=>setSearchOpen(false)}
                style={{background:'none',border:'none',color:'var(--primary)',fontSize:13,fontWeight:600,cursor:'pointer',flexShrink:0,fontFamily:'DM Sans,sans-serif',padding:'4px 8px'}}>
                Selesai
              </button>
            </div>

            {/* Results */}
            <div style={{flex:1,overflowY:'auto',padding:'8px 0'}} onClick={e=>e.stopPropagation()}>
              {menuSearch==='' ? (
                // Show all categories as quick filter
                <div style={{padding:'12px 16px'}}>
                  <div style={{fontSize:9,fontWeight:700,letterSpacing:'.14em',textTransform:'uppercase',color:'var(--text-lt)',marginBottom:12}}>Kategori</div>
                  <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
                    {categories.map(c=>(
                      <button key={c} onClick={()=>{setTabKat(c);setSearchOpen(false)}}
                        style={{padding:'7px 16px',borderRadius:20,border:'1px solid',fontSize:13,fontWeight:500,cursor:'pointer',
                          background:tabKat===c?'var(--primary)':'var(--surface2)',
                          borderColor:tabKat===c?'var(--primary)':'var(--border2)',
                          color:tabKat===c?'white':'var(--text)'}}>
                        {c==='all'?'Semua':c}
                      </button>
                    ))}
                  </div>
                  <div style={{fontSize:9,fontWeight:700,letterSpacing:'.14em',textTransform:'uppercase',color:'var(--text-lt)',marginBottom:10,marginTop:20}}>
                    Semua Menu ({menus.length})
                  </div>
                  {menus.map(m=>(
                    <div key={m.id} onClick={()=>{setMenuSearch(m.nama);setSearchOpen(false);setDetail(m)}}
                      style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'11px 0',borderBottom:'1px solid rgba(255,255,255,.05)',cursor:'pointer'}}>
                      <div>
                        <div style={{fontSize:13.5,fontWeight:500,color:'var(--text)'}}>{m.nama}</div>
                        <div style={{fontSize:11,color:'var(--text-lt)',marginTop:1}}>{m.kategori}</div>
                      </div>
                      <div style={{textAlign:'right'}}>
                        <div style={{fontFamily:'DM Mono,monospace',fontSize:12,color:'var(--text)'}}>{fmtRp(m.hargaJual)}</div>
                        <div style={{fontFamily:'DM Mono,monospace',fontSize:11,color:(m.foodCostPct||0)<=settings.target?'var(--success)':(m.foodCostPct||0)<=settings.target+5?'var(--gold)':'var(--danger)'}}>
                          {(m.foodCostPct||0).toFixed(1)}%
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{padding:'8px 16px'}}>
                  {menuSuggest.length === 0 ? (
                    <div style={{textAlign:'center',padding:'32px 0',color:'var(--text-lt)',fontSize:13}}>Tidak ada menu "{menuSearch}"</div>
                  ) : menuSuggest.map(m=>(
                    <div key={m.id} onClick={()=>{setMenuSearch(m.nama);setSearchOpen(false);setDetail(m)}}
                      style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'12px 0',borderBottom:'1px solid rgba(255,255,255,.05)',cursor:'pointer'}}>
                      <div>
                        <div style={{fontSize:13.5,fontWeight:500,color:'var(--text)'}}>{m.nama}</div>
                        <div style={{fontSize:11,color:'var(--text-lt)',marginTop:1}}>{m.kategori}</div>
                      </div>
                      <div style={{textAlign:'right'}}>
                        <div style={{fontFamily:'DM Mono,monospace',fontSize:12,color:'var(--text)'}}>{fmtRp(m.hargaJual)}</div>
                        <div style={{fontFamily:'DM Mono,monospace',fontSize:11,color:(m.foodCostPct||0)<=settings.target?'var(--success)':(m.foodCostPct||0)<=settings.target+5?'var(--gold)':'var(--danger)'}}>
                          {(m.foodCostPct||0).toFixed(1)}%
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Portal>

      {/* Hidden photo input */}
      <input ref={photoInputRef} type="file" accept="image/*" style={{display:'none'}}
        onChange={e=>{
          const f=e.target.files?.[0]
          if(f&&photoTargetId) handlePhotoUpload(f,photoTargetId)
          e.target.value=''
        }}
      />

      {filteredMenus.length === 0 ? (
        <div style={{ textAlign:'center', padding:'60px 20px' }}>
          <div style={{ fontSize:40, marginBottom:16, opacity:.3 }}>🍽️</div>
          <div style={{ fontSize:15, fontWeight:600, color:'var(--text)', marginBottom:6 }}>
            {menuSearch||tabKat!=='all' ? 'Tidak ada menu yang cocok' : 'Belum ada menu'}
          </div>
          {!menuSearch && tabKat==='all' && <div style={{ fontSize:13, color:'var(--text-lt)' }}>Buat menu dari recipe dan bahan</div>}
        </div>
      ) : (
        <div className="menu-grid">
          {filteredMenus.map(m => {
            // fc handled via class
            const fcOverlayClass = (m.foodCostPct||0) <= settings.target ? 'fc-green-o'
              : (m.foodCostPct||0) <= settings.target+5 ? 'fc-yellow-o' : 'fc-red-o'
            const b = { cls:(m.foodCostPct||0)<=settings.target?'badge-ok':(m.foodCostPct||0)<=settings.target+5?'badge-warn':'badge-danger', label:(m.foodCostPct||0)<=settings.target?'OK':(m.foodCostPct||0)<=settings.target+5?'CUKUP':'TINGGI' }
            return (
              <div key={m.id} className="menu-card" onClick={()=>setDetail(m)}>
                {/* Thumbnail */}
                <div className="card-thumb">
                  {m.photoURL
                    ? <img src={m.photoURL} alt={m.nama} style={{width:'100%',height:'100%',objectFit:'cover'}}/>
                    : (
                      <div className="card-thumb-placeholder">
                        <span className="thumb-emoji">📷</span>
                        <span style={{fontSize:11,color:'var(--text-lt)'}}>Belum ada foto</span>
                      </div>
                    )
                  }
                  <div className={`fc-overlay ${fcOverlayClass}`}>{fmtPct(m.foodCostPct||0)}</div>
                </div>
                <div className="card-body">
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
                    <div>
                      <div className="card-name">{m.nama}</div>
                      <div className="card-meta">
                        <span className="chip" style={{ fontSize:10 }}>{m.kategori}</span>
                        <span className="card-price">{fmtRp(m.hargaJual)}</span>
                      </div>
                    </div>
                  </div>
                  <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                    <span className={`badge ${b.cls}`}>{b.label}</span>
                    <button className="btn-xs btn-ghost-xs" onClick={e=>{e.stopPropagation();openEdit(m)}}>Edit</button>
                    <button className="btn-xs btn-ghost-xs" onClick={e=>{e.stopPropagation();handleDuplicate(m)}}>Duplikasi</button>
                  </div>
                </div>
                <div className="card-stats">
                  <div className="cs"><span className="cs-val">{fmtRp(m.totalHpp||0)}</span><span className="cs-lbl">Total HPP</span></div>
                  <div className="cs"><span className="cs-val" style={{ color:'var(--success)' }}>{fmtRp(m.margin||0)}</span><span className="cs-lbl">Margin</span></div>
                  <div className="cs"><span className="cs-val">{fmtRp(m.hargaJual||0)}</span><span className="cs-lbl">Harga Jual</span></div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* FAB + Panels — rendered via Portal to escape overflow stacking context */}
      <Portal>
        <button className="fab" onClick={()=>{ resetForm(); setPanel(true) }}>+<span className="fab-label"> Tambah Menu</span></button>

        {/* Detail panel */}
        {detail && !panel && (
          <div className="slide-overlay" onClick={()=>setDetail(null)}>
            <div className="slide-panel" onClick={e=>e.stopPropagation()} ref={el=>el&&el.scrollTo(0,0)}>
              <div className="slide-panel-hdr">
                <span className="slide-panel-title">{detail.nama}</span>
                <div style={{ display:'flex', gap:8 }}>
                  <button className="btn btn-ghost btn-sm" onClick={()=>exportMenuPdf(detail, settings)}>Export PDF</button>
                  <button className="btn btn-ghost btn-sm" style={{color:'var(--success)'}} onClick={()=>exportStandardRecipe(detail,'menu')}>📋 Std Recipe</button>
                  <button className="btn btn-ghost btn-sm" onClick={()=>handleDuplicate(detail)}>Duplikasi</button>
                  <button className="btn btn-ghost btn-sm" onClick={()=>openEdit(detail)}>Edit</button>
                  <button className="slide-close" onClick={()=>setDetail(null)}>✕</button>
                </div>
              </div>
              <div className="slide-panel-body">
                <MenuDetail menu={detail} settings={settings}/>
              </div>
            </div>
          </div>
        )}
      </Portal>

      {/* Add/Edit panel — also in Portal */}
      <Portal>
        {panel && (
          <div className="slide-overlay" onClick={()=>{ setPanel(false); resetForm() }}>
            <div className="slide-panel" style={{ maxWidth:640 }} onClick={e=>e.stopPropagation()} ref={el=>el&&el.scrollTo(0,0)}>
            <div className="slide-panel-hdr">
              <span className="slide-panel-title">{editId?'Edit Menu':'Tambah Menu'}</span>
              <button className="slide-close" onClick={()=>{ setPanel(false); resetForm() }}>✕</button>
            </div>
            <div className="slide-panel-body">
              <div className="form-row" style={{ marginBottom:14 }}>
                <div><label className="form-label">Nama Menu *</label><input className="form-input" placeholder="cth. Wagyu Burger Set" value={formNama} onChange={e=>setFormNama(e.target.value)}/></div>
                <div><label className="form-label">Kategori</label>
                  <select className="form-select" value={formKat} onChange={e=>setFormKat(e.target.value)}>
                    {katList.map(k=><option key={k}>{k}</option>)}
                  </select>
                </div>
              </div>

              {/* Item lookup */}
              <div style={{ marginBottom:14 }}>
                <label className="form-label">Item (Bahan atau Recipe)</label>
                <div style={{ position:'relative' }}>
                  <input ref={searchRef} className="form-input" placeholder="Cari bahan atau recipe..."
                    value={search} onChange={e=>{ setSearch(e.target.value); setShowDD(true) }}
                    onFocus={()=>setShowDD(true)} onBlur={()=>setTimeout(()=>setShowDD(false),200)}
                    style={{ borderColor:showDD&&search?'var(--orange)':undefined }}
                  />
                  {showDDContent && (
                    <div style={{ position:'absolute', top:'calc(100% + 4px)', left:0, right:0, background:'var(--surface2)', border:'1px solid var(--border2)', borderRadius:'var(--r9)', boxShadow:'var(--shadow-lg)', zIndex:9999, overflow:'hidden', maxHeight:260, overflowY:'auto' }}>
                      {ddBahan.length > 0 && <>
                        <div style={{ padding:'5px 12px 3px', fontSize:9, fontWeight:700, letterSpacing:'.16em', textTransform:'uppercase', color:'var(--text-lt)', background:'var(--surface3)' }}>Bahan</div>
                        {ddBahan.map(b=>(
                          <div key={b.id} onMouseDown={()=>addItem('bahan',b)}
                            style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'9px 12px', borderBottom:'1px solid var(--border)', cursor:'pointer' }}
                            onMouseOver={e=>(e.currentTarget.style.background='var(--orange-dim)')}
                            onMouseOut={e=>(e.currentTarget.style.background='transparent')}
                          >
                            <div>
                              <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                                <span style={{ fontSize:12.5, fontWeight:500, color:'var(--text)' }}>{b.nama}</span>
                                <span style={{ ...BADGE_BAHAN, padding:'1px 6px', borderRadius:4, fontSize:9, fontWeight:600 }}>Bahan</span>
                              </div>
                              <div style={{ fontSize:10.5, color:'var(--text-lt)', marginTop:1 }}>{fmtRp(b.hargaSatuan)}/{b.satuan}</div>
                            </div>
                          </div>
                        ))}
                      </>}
                      {ddRecipes.length > 0 && <>
                        <div style={{ padding:'5px 12px 3px', fontSize:9, fontWeight:700, letterSpacing:'.16em', textTransform:'uppercase', color:'var(--text-lt)', background:'var(--surface3)' }}>Recipe</div>
                        {ddRecipes.map(r=>(
                          <div key={r.id} onMouseDown={()=>addItem('recipe',r)}
                            style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'9px 12px', borderBottom:'1px solid var(--border)', cursor:'pointer' }}
                            onMouseOver={e=>(e.currentTarget.style.background='var(--orange-dim)')}
                            onMouseOut={e=>(e.currentTarget.style.background='transparent')}
                          >
                            <div>
                              <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                                <span style={{ fontSize:12.5, fontWeight:500, color:'var(--text)' }}>{r.nama}</span>
                                <span style={{ ...BADGE_RECIPE, padding:'1px 6px', borderRadius:4, fontSize:9, fontWeight:600 }}>Recipe</span>
                              </div>
                              <div style={{ fontSize:10.5, color:'var(--text-lt)', marginTop:1 }}>HPP {fmtRp(r.hppPerUnit)}/{r.yieldSatuan}</div>
                            </div>
                          </div>
                        ))}
                      </>}
                    </div>
                  )}
                </div>

                {items.length > 0 && (
                  <div style={{ border:'1px solid var(--border)', borderRadius:'var(--r9)', overflow:'hidden', marginTop:10 }}>
                    <div style={{ display:'grid', gridTemplateColumns:'1fr 110px 100px 24px', gap:6, padding:'6px 14px', background:'var(--surface3)' }}>
                      {['Item','Qty','Subtotal',''].map((h,i)=>(
                        <span key={i} style={{ fontSize:8.5, fontWeight:700, letterSpacing:'.14em', textTransform:'uppercase', color:'var(--text-lt)', textAlign:i>0?'right':'left' }}>{h}</span>
                      ))}
                    </div>
                    {items.map((it,i)=>(
                      <div key={i} style={{ display:'grid', gridTemplateColumns:'1fr 110px 100px 24px', gap:6, padding:'9px 14px', borderBottom:i<items.length-1?'1px solid var(--border)':'none', alignItems:'center' }}>
                        <div>
                          <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                            <span style={{ width:6, height:6, borderRadius:'50%', background:it.type==='bahan'?DOT_BAHAN:DOT_RECIPE, flexShrink:0 }}/>
                            <span style={{ fontSize:12.5, fontWeight:500, color:'var(--text)' }}>{it.nama}</span>
                          </div>
                          <div style={{ fontSize:10, color:'var(--text-lt)', marginTop:1, paddingLeft:12 }}>{fmtRp(it.hargaPerUnit)}/{it.satuan}</div>
                        </div>
                        {editIdx === i ? (
                          <input autoFocus type="text" inputMode="decimal" value={editQty}
                            onChange={e=>setEditQty(e.target.value)}
                            onBlur={()=>commitEdit(i)}
                            onKeyDown={e=>{ if(e.key==='Enter'){e.preventDefault();commitEdit(i)} if(e.key==='Escape')setEditIdx(null) }}
                            style={{ fontFamily:'JetBrains Mono, monospace', fontSize:12, textAlign:'right', width:'100%', background:'white', border:'1px solid var(--orange)', borderRadius:5, padding:'4px 8px', outline:'none', boxShadow:'0 0 0 3px rgba(228,84,12,.12)' }}
                          />
                        ) : (
                          <span onClick={()=>startEdit(i)} style={{ fontFamily:'JetBrains Mono, monospace', fontSize:12, color:'var(--text-md)', textAlign:'right', cursor:'text', padding:'4px 8px', borderRadius:5, display:'block', border:'1px solid transparent' }}
                            onMouseOver={e=>{ e.currentTarget.style.borderColor='var(--border2)'; e.currentTarget.style.background='white' }}
                            onMouseOut={e=>{ e.currentTarget.style.borderColor='transparent'; e.currentTarget.style.background='transparent' }}
                          >{it.qty} {it.satuan}</span>
                        )}
                        <span style={{ fontFamily:'JetBrains Mono, monospace', fontSize:12, fontWeight:600, textAlign:'right' }}>{fmtRp(it.subtotal)}</span>
                        <button onClick={()=>removeItem(i)} style={{ background:'none', border:'none', cursor:'pointer', color:'var(--text-lt)', fontSize:13, textAlign:'center' }}>✕</button>
                      </div>
                    ))}
                    <div style={{ display:'grid', gridTemplateColumns:'1fr 110px 100px 24px', gap:6, padding:'10px 14px', background:'var(--surface3)', borderTop:'2px solid var(--border2)', alignItems:'center' }}>
                      <span style={{ fontSize:12, fontWeight:600, color:'var(--text-md)' }}>Total HPP Bahan</span>
                      <span/><span style={{ fontFamily:'JetBrains Mono, monospace', fontSize:13, fontWeight:700, color:'var(--orange)', textAlign:'right' }}>{fmtRp(hppBahan)}</span><span/>
                    </div>
                  </div>
                )}
              </div>

              {/* Toggles + Total HPP + FC */}
              <div style={{ background:'var(--surface3)', border:'1px solid var(--border)', borderRadius:'var(--r9)', overflow:'hidden', marginBottom:14 }}>
                <div style={{ padding:'8px 14px', fontSize:9.5, fontWeight:700, letterSpacing:'.14em', textTransform:'uppercase', color:'var(--text-lt)', background:'var(--surface3)', borderBottom:'1px solid var(--border)' }}>Biaya Tambahan</div>
                {[
                  { label:`Overhead (${settings.overhead}%)`,  val:overhead,  checked:inclOverhead,  set:setInclOverhead },
                  { label:`Labor Cost (${settings.labor}%)`,   val:labor,     checked:inclLabor,     set:setInclLabor },
                  { label:`Biaya Lainnya (${settings.biayaLain}%)`, val:biayaLain, checked:inclBiayaLain, set:setInclBiayaLain },
                ].map(row=>(
                  <div key={row.label} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 14px', borderBottom:'1px solid var(--border)' }}>
                    <div>
                      <div style={{ fontSize:13, color:'var(--text)' }}>{row.label}</div>
                      <div style={{ fontSize:10.5, color:'var(--text-lt)' }}>{row.checked ? `+ ${fmtRp(row.val)}` : 'Dinonaktifkan'}</div>
                    </div>
                    <label className="toggle-track">
                      <input type="checkbox" checked={row.checked} onChange={e=>row.set(e.target.checked)}/>
                      <span className="toggle-bg"/><span className="toggle-thumb"/>
                    </label>
                  </div>
                ))}
                {/* Total HPP + FC sejajar */}
                <div style={{ padding:'12px 14px', background:'var(--surface2)', borderTop:'1px solid var(--border)' }}>
                  <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
                    <div>
                      <div style={{ fontSize:9.5, color:'var(--text-lt)', textTransform:'uppercase', letterSpacing:'.1em', marginBottom:2 }}>Total HPP</div>
                      <div style={{ fontFamily:'JetBrains Mono, monospace', fontSize:20, fontWeight:700, color:'var(--orange)' }}>{fmtRp(totalHpp)}</div>
                    </div>
                    <FcIndicator fc={fc} target={settings.target}/>
                  </div>
                  {/* FC bar */}
                  <div style={{ height:5, borderRadius:3, background:'rgba(28,18,8,.08)', overflow:'hidden' }}>
                    <div style={{ height:'100%', width:`${Math.min(fc,100)}%`, borderRadius:3, background: fc<=settings.target?'#1A7A35':fc<=settings.target+5?'#BA7517':'#C0392B', transition:'width .4s' }}/>
                  </div>
                  <div style={{ display:'flex', justifyContent:'space-between', marginTop:3, fontSize:10, color:'var(--text-lt)' }}>
                    <span>0%</span><span>Target ≤{settings.target}%</span><span>100%</span>
                  </div>
                </div>
              </div>

              {/* Harga jual */}
              <div style={{ marginBottom:14 }}>
                <label className="form-label">Harga Jual per Porsi (Rp)</label>
                <input className="form-input" type="text" inputMode="numeric" placeholder="0"
                  value={formHarga} onChange={e=>setFormHarga(e.target.value.replace(/[^0-9]/g,''))}
                  style={{ fontFamily:'JetBrains Mono, monospace', fontSize:15, fontWeight:600 }}
                />
                {hargaJual > 0 && totalHpp > 0 && (
                  <div style={{ marginTop:6, fontSize:11.5, color: hargaJual >= suggested ? '#1A7A35' : '#C0392B' }}>
                    {hargaJual >= suggested
                      ? `✓ Di atas minimum — margin ${fmtRp(margin)} (${fmtPct(margin/hargaJual*100)})`
                      : `⚠ Di bawah suggested price ${fmtRp(Math.round(suggested))} untuk FC ${settings.target}%`
                    }
                  </div>
                )}
                {totalHpp > 0 && (
                  <div style={{ marginTop:4, fontSize:11, color:'var(--text-lt)' }}>
                    Suggested minimum: {fmtRp(Math.round(suggested))} (FC = {settings.target}%)
                  </div>
                )}
              </div>

              {/* Catatan */}
              <div style={{ marginBottom:14 }}>
                <label className="form-label">Catatan / Instruksi Plating</label>
                <textarea className="form-input" placeholder="Tambahkan catatan, instruksi plating, tips penyajian..."
                  value={formCatatan} onChange={e=>setFormCatatan(e.target.value)}
                  rows={3} style={{ resize:'vertical', minHeight:72, fontFamily:'DM Sans,sans-serif' }}/>
              </div>

              {/* Foto Produk — only in edit mode */}
              {editId && (
                <div style={{ marginBottom:14 }}>
                  <label className="form-label">Foto Produk</label>
                  <div style={{ display:'flex', gap:12, alignItems:'flex-start' }}>
                    {/* Preview */}
                    <div style={{
                      width:100, height:68, borderRadius:'var(--r9)',
                      background:'var(--surface2)', border:'1px solid var(--border2)',
                      overflow:'hidden', flexShrink:0,
                      display:'flex', alignItems:'center', justifyContent:'center',
                    }}>
                      {menus.find(m=>m.id===editId)?.photoURL
                        ? <img src={menus.find(m=>m.id===editId)!.photoURL} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }}/>
                        : <span style={{ fontSize:22, opacity:.3 }}>📷</span>
                      }
                    </div>
                    {/* Actions */}
                    <div style={{ display:'flex', flexDirection:'column', gap:7, flex:1 }}>
                      <button className="btn btn-ghost btn-sm" style={{ justifyContent:'flex-start', gap:6 }}
                        disabled={uploadingPhoto===editId}
                        onClick={()=>{ setPhotoTargetId(editId); photoInputRef.current?.click() }}>
                        {uploadingPhoto===editId ? '⏳ Mengupload...' : '📷 Upload Foto'}
                      </button>
                      {menus.find(m=>m.id===editId)?.photoURL && (
                        <button className="btn btn-sm" style={{ background:'var(--danger-d)', color:'var(--danger)', border:'1px solid var(--danger-b)', justifyContent:'flex-start', gap:6 }}
                          onClick={async()=>{
                            try {
                              await MenuService.update(editId, { photoURL:'' })
                              toast.success('Foto dihapus')
                            } catch { toast.error('Gagal hapus foto') }
                          }}>
                          ✕ Hapus Foto
                        </button>
                      )}
                      <div style={{ fontSize:10.5, color:'var(--text-lt)', lineHeight:1.4 }}>
                        Format: JPG/PNG · Max 5MB<br/>Otomatis dikompres ke 800px
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Platform */}
              {hargaJual > 0 && (
                <div style={{ marginBottom:14 }}>
                  <label className="form-label">Suggested Price Platform Online</label>
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:8 }}>
                    {[
                      { name:'GoFood',     pct:settings.commission.gofood,     fixedFee:settings.transactionFee.gofood,     color:'#EF3E45' },
                      { name:'GrabFood',   pct:settings.commission.grabfood,   fixedFee:settings.transactionFee.grabfood,   color:'#00B14F' },
                      { name:'ShopeeFood', pct:settings.commission.shopeefood, fixedFee:settings.transactionFee.shopeefood, color:'#EE4D2D' },
                    ].map(p=>{
                      const c = calcPlatform(hargaJual, totalHpp, p.pct, p.fixedFee)
                      return (
                        <div key={p.name} style={{ background:'var(--surface3)', border:'1px solid var(--border)', borderRadius:'var(--r9)', padding:'10px 12px' }}>
                          <div style={{ fontSize:10, fontWeight:700, color:p.color, marginBottom:8 }}>{p.name} <span style={{ color:'var(--text-lt)', fontWeight:400 }}>{p.pct}%{p.fixedFee ? ` + ${fmtRp(p.fixedFee)}` : ''}</span></div>
                          {[
                            ['Komisi', fmtRp(c.komisi), '#C0392B'],
                            ['Nett', fmtRp(c.nett), ''],
                            ['Profit', fmtRp(c.profit), c.profit>0?'#1A7A35':'#C0392B'],
                            ['FC efektif', fmtPct(c.fcEfektif), c.fcEfektif<=settings.target?'#1A7A35':c.fcEfektif<=settings.target+5?'#BA7517':'#C0392B'],
                          ].map(([k,v,co])=>(
                            <div key={String(k)} style={{ display:'flex', justifyContent:'space-between', fontSize:11, padding:'2px 0' }}>
                              <span style={{ color:'var(--text-lt)' }}>{k}</span>
                              <span style={{ fontFamily:'JetBrains Mono, monospace', fontWeight:600, color:String(co)||'var(--text)', fontSize:11 }}>{v}</span>
                            </div>
                          ))}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Delete zone */}
              {editId && (
                <div style={{ marginTop:24, paddingTop:20, borderTop:'1px solid var(--border)' }}>
                  {!confirmDel ? (
                    <button className="btn btn-sm" style={{ background:'var(--red-dim)', color:'var(--red)', border:'1px solid var(--red-bd)', width:'100%' }} onClick={()=>setConfirmDel(true)}>Hapus Menu Ini</button>
                  ) : (
                    <div style={{ background:'var(--red-dim)', border:'1px solid var(--red-bd)', borderRadius:'var(--r9)', padding:'14px 16px' }}>
                      <p style={{ fontSize:13, fontWeight:600, color:'var(--red)', marginBottom:4 }}>Yakin hapus "{formNama}"?</p>
                      <p style={{ fontSize:12, color:'var(--text-lt)', marginBottom:12 }}>Data dihapus permanen.</p>
                      <div style={{ display:'flex', gap:8 }}>
                        <button className="btn btn-ghost btn-sm" style={{ flex:1 }} onClick={()=>setConfirmDel(false)}>Batal</button>
                        <button className="btn btn-sm" style={{ flex:1, background:'var(--red)', color:'white', border:'none' }} onClick={handleDelete} disabled={deleting}>{deleting?'Menghapus...':'Ya, Hapus'}</button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="slide-panel-footer">
              <button className="btn btn-ghost btn-sm" onClick={()=>{ setPanel(false); resetForm() }}>Batal</button>
              <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>{saving?'Menyimpan...':editId?'Simpan Perubahan':'Simpan Menu'}</button>
            </div>
          </div>
        </div>
      )}
      </Portal>
    </div>
  )
}

function calcPlatform(hargaJual: number, totalHpp: number, pct: number, fixedFee = 0) {
  const komisi   = hargaJual * pct / 100 + fixedFee
  const nett     = hargaJual - komisi
  const profit   = nett - totalHpp
  const fcEfektif = nett > 0 ? totalHpp / nett * 100 : 0
  return { komisi, nett, profit, fcEfektif }
}

function MenuDetail({ menu, settings }: { menu: Menu; settings: { target: number; overhead: number; labor: number; biayaLain: number; commission: { gofood: number; grabfood: number; shopeefood: number }; transactionFee: { gofood: number; grabfood: number; shopeefood: number } } }) {
  const s = fcStyle(menu.foodCostPct||0, settings.target)
  const hargaJual = menu.hargaJual || 0
  const totalHpp  = menu.totalHpp  || 0
  return (
    <div>
      <div style={{ display:'flex', gap:6, flexWrap:'wrap', marginBottom:16 }}>
        <span className="badge badge-gray">Menu</span>
        <span className="chip">{menu.kategori}</span>
        <span className="chip">{fmtRp(hargaJual)}</span>
      </div>

      {/* Items table */}
      {(menu.items||[]).length > 0 && (
        <div className="panel" style={{ overflow:'hidden', marginBottom:14 }}>
          <div style={{ padding:'10px 16px', background:'var(--surface3)', borderBottom:'1px solid var(--border)' }}>
            <span style={{ fontSize:9.5, fontWeight:700, letterSpacing:'.14em', textTransform:'uppercase', color:'var(--text-md)' }}>Komposisi</span>
          </div>
          <table style={{ width:'100%', borderCollapse:'collapse' }}>
            <thead><tr style={{ background:'var(--surface3)', borderBottom:'1px solid var(--border)' }}>
              {['Item','Tipe','Qty','Harga/unit','Subtotal'].map((h,i)=>(
                <th key={h} style={{ padding:'7px 16px', textAlign:i>1?'right':'left', fontSize:8, letterSpacing:'.16em', textTransform:'uppercase', color:'var(--text-lt)', fontWeight:700 }}>{h}</th>
              ))}
            </tr></thead>
            <tbody>
              {menu.items.map((it,i)=>(
                <tr key={i} style={{ borderBottom:i<menu.items.length-1?'1px solid var(--border)':'none' }}>
                  <td style={{ padding:'9px 16px', display:'flex', alignItems:'center', gap:7 }}>
                    <span style={{ width:7, height:7, borderRadius:'50%', background:it.type==='bahan'?DOT_BAHAN:DOT_RECIPE, flexShrink:0 }}/>
                    <span style={{ fontSize:12.5, fontWeight:500 }}>{it.nama}</span>
                  </td>
                  <td style={{ padding:'9px 16px' }}>
                    <span style={{ ...(it.type==='bahan'?BADGE_BAHAN:BADGE_RECIPE), padding:'1px 7px', borderRadius:4, fontSize:9, fontWeight:600, display:'inline-flex' }}>
                      {it.type==='bahan'?'Bahan':'Recipe'}
                    </span>
                  </td>
                  <td style={{ padding:'9px 16px', textAlign:'right', fontFamily:'JetBrains Mono, monospace', fontSize:12, color:'var(--text-md)' }}>{it.qty} {it.satuan}</td>
                  <td style={{ padding:'9px 16px', textAlign:'right', fontFamily:'JetBrains Mono, monospace', fontSize:12, color:'var(--text-lt)' }}>{fmtRp(it.hargaPerUnit)}</td>
                  <td style={{ padding:'9px 16px', textAlign:'right', fontFamily:'JetBrains Mono, monospace', fontSize:12, fontWeight:600 }}>{fmtRp(it.subtotal)}</td>
                </tr>
              ))}
              <tr style={{ background:'var(--surface3)', borderTop:'2px solid var(--border2)' }}>
                <td colSpan={4} style={{ padding:'10px 16px', fontSize:12, fontWeight:600, color:'var(--text-md)' }}>HPP Bahan</td>
                <td style={{ padding:'10px 16px', textAlign:'right', fontFamily:'JetBrains Mono, monospace', fontSize:13, fontWeight:700, color:'var(--orange)' }}>{fmtRp(menu.hppBahan||0)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* HPP + FC */}
      <div style={{ background:'var(--surface3)', border:'1px solid var(--border)', borderRadius:'var(--r9)', padding:'14px 16px', marginBottom:14 }}>
        {[
          ['HPP Bahan', fmtRp(menu.hppBahan||0)],
          ...(menu.inclOverhead  ? [[`Overhead (${settings.overhead}%)`,   '+ '+fmtRp(menu.overhead||0)]] : []) as [string,string][],
          ...(menu.inclLabor     ? [[`Labor (${settings.labor}%)`,         '+ '+fmtRp(menu.labor||0)]]    : []) as [string,string][],
          ...(menu.inclBiayaLain ? [[`Biaya Lainnya (${settings.biayaLain}%)`, '+ '+fmtRp(menu.biayaLain||0)]] : []) as [string,string][],
        ].map(([k,v])=>(
          <div key={k} style={{ display:'flex', justifyContent:'space-between', fontSize:12.5, padding:'4px 0' }}>
            <span style={{ color:'var(--text-md)' }}>{k}</span>
            <span style={{ fontFamily:'JetBrains Mono, monospace', fontWeight:600 }}>{v}</span>
          </div>
        ))}
        <div style={{ marginTop:10, paddingTop:10, borderTop:'2px solid var(--border2)', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <div>
            <div style={{ fontSize:9.5, color:'var(--text-lt)', textTransform:'uppercase', letterSpacing:'.1em', marginBottom:2 }}>Total HPP</div>
            <div style={{ fontFamily:'JetBrains Mono, monospace', fontSize:20, fontWeight:700, color:'var(--orange)' }}>{fmtRp(totalHpp)}</div>
          </div>
          <FcIndicator fc={menu.foodCostPct||0} target={settings.target}/>
        </div>
        <div style={{ height:5, borderRadius:3, background:'rgba(28,18,8,.08)', overflow:'hidden', marginTop:8 }}>
          <div style={{ height:'100%', width:`${Math.min(menu.foodCostPct||0,100)}%`, borderRadius:3, background:s.color }}/>
        </div>
      </div>

      {/* Pricing summary */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:10, marginBottom:14 }}>
        {[
          { label:'Harga Jual',   val:fmtRp(hargaJual) },
          { label:'Margin',       val:fmtRp(menu.margin||0),   color:'#1A7A35' },
          { label:'Suggested',    val:fmtRp(Math.round(menu.suggested||0)), color:'var(--text-lt)' },
        ].map(x=>(
          <div key={x.label} style={{ background:'var(--surface3)', border:'1px solid var(--border)', borderRadius:'var(--r9)', padding:'10px 14px' }}>
            <div style={{ fontSize:9.5, fontWeight:700, letterSpacing:'.12em', textTransform:'uppercase', color:'var(--text-lt)', marginBottom:4 }}>{x.label}</div>
            <div style={{ fontFamily:'JetBrains Mono, monospace', fontSize:15, fontWeight:700, color:x.color||'var(--text)' }}>{x.val}</div>
          </div>
        ))}
      </div>

      {/* Catatan */}
      {menu.catatan && (
        <div style={{ marginBottom:16 }}>
          <div style={{ fontSize:9.5, fontWeight:700, letterSpacing:'.14em', textTransform:'uppercase', color:'var(--text-lt)', marginBottom:8 }}>Catatan</div>
          <div style={{ background:'var(--surface2)', border:'1px solid var(--border2)', borderRadius:'var(--r9)', padding:'10px 14px', fontSize:12.5, color:'var(--text-md)', lineHeight:1.6, whiteSpace:'pre-wrap' }}>
            {menu.catatan}
          </div>
        </div>
      )}

      {/* Audit trail */}
      {(menu.createdBy || menu.updatedBy) && (
        <div style={{ display:'flex', gap:16, padding:'10px 0', borderTop:'1px solid var(--border)', marginTop:4 }}>
          {menu.createdBy && (
            <div style={{ fontSize:11, color:'var(--text-lt)' }}>
              Dibuat oleh <span style={{ color:'var(--text-md)', fontWeight:500 }}>{menu.createdBy.split('@')[0]}</span>
            </div>
          )}
          {menu.updatedBy && menu.updatedBy !== menu.createdBy && (
            <div style={{ fontSize:11, color:'var(--text-lt)' }}>
              Diperbarui oleh <span style={{ color:'var(--text-md)', fontWeight:500 }}>{menu.updatedBy.split('@')[0]}</span>
            </div>
          )}
        </div>
      )}

      {/* Platform */}
      {hargaJual > 0 && (
        <>
          <div style={{ fontSize:9.5, fontWeight:700, letterSpacing:'.14em', textTransform:'uppercase', color:'var(--text-lt)', marginBottom:8 }}>Platform Online</div>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:8 }}>
            {[
              { name:'GoFood',     pct:settings.commission.gofood,     fixedFee:settings.transactionFee.gofood,     color:'#EF3E45' },
              { name:'GrabFood',   pct:settings.commission.grabfood,   fixedFee:settings.transactionFee.grabfood,   color:'#00B14F' },
              { name:'ShopeeFood', pct:settings.commission.shopeefood, fixedFee:settings.transactionFee.shopeefood, color:'#EE4D2D' },
            ].map(p=>{
              const c = calcPlatform(hargaJual, totalHpp, p.pct, p.fixedFee)
              const fcs = fcStyle(c.fcEfektif, settings.target)
              return (
                <div key={p.name} style={{ background:'var(--surface3)', border:'1px solid var(--border)', borderRadius:'var(--r9)', padding:'10px 12px' }}>
                  <div style={{ fontSize:10, fontWeight:700, color:p.color, marginBottom:8 }}>{p.name} <span style={{ color:'var(--text-lt)', fontWeight:400 }}>{p.pct}%{p.fixedFee ? ` + ${fmtRp(p.fixedFee)}` : ''}</span></div>
                  {[
                    ['Komisi', fmtRp(c.komisi), '#C0392B'],
                    ['Nett', fmtRp(c.nett), ''],
                    ['Profit', fmtRp(c.profit), c.profit>0?'#1A7A35':'#C0392B'],
                    ['FC efektif', fmtPct(c.fcEfektif), fcs.color],
                  ].map(([k,v,co])=>(
                    <div key={String(k)} style={{ display:'flex', justifyContent:'space-between', fontSize:11, padding:'2px 0' }}>
                      <span style={{ color:'var(--text-lt)' }}>{k}</span>
                      <span style={{ fontFamily:'JetBrains Mono, monospace', fontWeight:600, color:String(co)||'var(--text)' }}>{v}</span>
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

// ─── PDF EXPORT ──────────────────────────────────────────────
function exportStandardRecipe(item: Menu | Recipe, type: 'menu' | 'recipe') {
  exportStandardRecipePdf(item, type)
}


function exportMenuPdf(menu: Menu, settings: { target:number; overhead:number; labor:number; biayaLain:number; commission:{gofood:number;grabfood:number;shopeefood:number}; transactionFee:{gofood:number;grabfood:number;shopeefood:number} }) {
  const doc = new jsPDF()
  const hargaJual = menu.hargaJual || 0
  const totalHpp  = menu.totalHpp  || 0
  const fc        = hargaJual > 0 ? totalHpp / hargaJual * 100 : 0
  const margin    = hargaJual - totalHpp

  // Header
  doc.setFillColor(12,12,12); doc.rect(0,0,210,22,'F')
  doc.addImage(NASHTY_LOGO_B64,'PNG',3,1,20,20)
  doc.setTextColor(228,84,12); doc.setFontSize(14); doc.setFont('helvetica','bold')
  doc.text('NASHTY COST SYSTEM',27,10)
  doc.setFontSize(9); doc.setFont('helvetica','normal'); doc.setTextColor(255,255,255)
  doc.text('Menu Cost Report',27,16)
  doc.text(new Date().toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'}),155,16)

  // Title
  doc.setTextColor(24,18,10); doc.setFontSize(18); doc.setFont('helvetica','bold')
  doc.text(menu.nama,14,34)
  doc.setFontSize(10); doc.setFont('helvetica','normal'); doc.setTextColor(156,143,132)
  doc.text(`${menu.kategori}  |  Harga Jual: Rp ${Math.round(hargaJual).toLocaleString('id-ID')}`,14,41)

  // Summary boxes
  const fcColor: [number,number,number] = fc <= settings.target ? [26,122,53] : fc <= settings.target+5 ? [186,117,23] : [192,57,43]
  const boxes = [
    { label:'HPP Total',  val:`Rp ${Math.round(totalHpp).toLocaleString('id-ID')}` },
    { label:'Harga Jual', val:`Rp ${Math.round(hargaJual).toLocaleString('id-ID')}` },
    { label:'Margin',     val:`Rp ${Math.round(margin).toLocaleString('id-ID')}` },
    { label:'Food Cost',  val:`${fc.toFixed(1)}%` },
  ]
  let bx = 14
  boxes.forEach((b,idx)=>{
    doc.setFillColor(240,237,232); doc.roundedRect(bx,47,44,16,2,2,'F')
    doc.setFontSize(7); doc.setTextColor(156,143,132); doc.setFont('helvetica','normal')
    doc.text(b.label.toUpperCase(),bx+2,53)
    doc.setFontSize(9); doc.setFont('helvetica','bold')
    if (idx===3) doc.setTextColor(...fcColor)
    else doc.setTextColor(24,18,10)
    doc.text(b.val,bx+2,59); bx+=46
  })

  // Items table
  autoTable(doc,{
    startY:70,
    head:[['Item','Tipe','Qty','Satuan','Harga/unit','Subtotal']],
    body:(menu.items||[]).map(i=>[
      i.nama,
      i.type==='bahan'?'Bahan':'Recipe',
      String(i.qty),
      i.satuan,
      `Rp ${Math.round(i.hargaPerUnit).toLocaleString('id-ID')}`,
      `Rp ${Math.round(i.subtotal).toLocaleString('id-ID')}`,
    ]),
    headStyles:{fillColor:[228,84,12],textColor:255,fontSize:8,fontStyle:'bold'},
    bodyStyles:{fontSize:9},
    alternateRowStyles:{fillColor:[250,250,248]},
    columnStyles:{2:{halign:'right'},4:{halign:'right'},5:{halign:'right',fontStyle:'bold'}},
  })

  // HPP breakdown
  const afterItems = (doc as jsPDF & {lastAutoTable:{finalY:number}}).lastAutoTable.finalY + 6
  autoTable(doc,{
    startY:afterItems,
    head:[['Komponen Biaya','Nilai']],
    body:[
      ['HPP Bahan',`Rp ${Math.round(menu.hppBahan||0).toLocaleString('id-ID')}`],
      ...(menu.inclOverhead  ? [[`Overhead (${settings.overhead}%)`, `+ Rp ${Math.round(menu.overhead||0).toLocaleString('id-ID')}`]] : []) as string[][],
      ...(menu.inclLabor     ? [[`Labor (${settings.labor}%)`,       `+ Rp ${Math.round(menu.labor||0).toLocaleString('id-ID')}`]]    : []) as string[][],
      ...(menu.inclBiayaLain ? [[`Biaya Lainnya (${settings.biayaLain}%)`, `+ Rp ${Math.round(menu.biayaLain||0).toLocaleString('id-ID')}`]] : []) as string[][],
      ['Total HPP', `Rp ${Math.round(totalHpp).toLocaleString('id-ID')}`],
      ['Harga Jual', `Rp ${Math.round(hargaJual).toLocaleString('id-ID')}`],
      ['Margin', `Rp ${Math.round(margin).toLocaleString('id-ID')}`],
      ['Food Cost %', `${fc.toFixed(1)}%`],
      ['Suggested Price (FC '+settings.target+'%)', `Rp ${Math.round(menu.suggested||0).toLocaleString('id-ID')}`],
    ],
    headStyles:{fillColor:[89,57,43],textColor:255,fontSize:8,fontStyle:'bold'},
    bodyStyles:{fontSize:9},
    columnStyles:{1:{halign:'right',fontStyle:'bold'}},
    alternateRowStyles:{fillColor:[250,250,248]},
  })

  // Platform table
  const afterHpp = (doc as jsPDF & {lastAutoTable:{finalY:number}}).lastAutoTable.finalY + 8
  doc.setFontSize(10); doc.setFont('helvetica','bold'); doc.setTextColor(24,18,10)
  doc.text('Platform Online',14,afterHpp)
  autoTable(doc,{
    startY:afterHpp+4,
    head:[['Platform','Komisi %','Potongan','Nett','Profit Nett','FC Efektif']],
    body:[
      ['GoFood',     `${settings.commission.gofood}% + Rp ${Math.round(settings.transactionFee.gofood).toLocaleString('id-ID')}`, ...platformRow(hargaJual,totalHpp,settings.commission.gofood,settings.transactionFee.gofood)],
      ['GrabFood',   `${settings.commission.grabfood}%`,   ...platformRow(hargaJual,totalHpp,settings.commission.grabfood,settings.transactionFee.grabfood)],
      ['ShopeeFood', `${settings.commission.shopeefood}%`, ...platformRow(hargaJual,totalHpp,settings.commission.shopeefood,settings.transactionFee.shopeefood)],
    ],
    headStyles:{fillColor:[26,122,53],textColor:255,fontSize:8,fontStyle:'bold'},
    bodyStyles:{fontSize:8.5},
    alternateRowStyles:{fillColor:[250,250,248]},
    columnStyles:{1:{halign:'center'},2:{halign:'right'},3:{halign:'right'},4:{halign:'right'},5:{halign:'right'}},
  })

  const pH = doc.internal.pageSize.height
  doc.setFillColor(240,237,232); doc.rect(0,pH-12,210,12,'F')
  doc.setFontSize(7); doc.setTextColor(156,143,132); doc.setFont('helvetica','normal')
  doc.text('Nashty Cost System — Internal Use Only',14,pH-5)
  doc.text(`Dicetak: ${new Date().toLocaleString('id-ID')}`,150,pH-5)
  doc.save(`menu-${menu.nama.toLowerCase().replace(/\s+/g,'-')}.pdf`)
  toast.success('PDF berhasil diexport')
}

function platformRow(hargaJual: number, totalHpp: number, pct: number, fixedFee = 0): string[] {
  const komisi = hargaJual * pct / 100 + fixedFee
  const nett   = hargaJual - komisi
  const profit = nett - totalHpp
  const fc     = nett > 0 ? totalHpp / nett * 100 : 0
  const r = (n: number) => `Rp ${Math.round(n).toLocaleString('id-ID')}`
  return [r(komisi), r(nett), r(profit), `${fc.toFixed(1)}%`]
}
