import Portal from '@/components/ui/Portal'
import { useEffect, useState, useRef } from 'react'
import { RecipeService, BahanService, KategoriService } from '@/lib/services'
import { useAuth } from '@/context/AuthContext'
import type { Recipe, Bahan, Kategori, ItemLine } from '@/types'
import { YIELD_SATUAN, fmtRp } from '@/types'
import toast from 'react-hot-toast'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { NASHTY_LOGO_B64 } from '@/lib/logoBase64'
import { exportStandardRecipePdf } from '@/lib/pdfTemplate'

const BADGE_BAHAN  = { background:'#E6F1FB', color:'#185FA5', border:'0.5px solid #85B7EB' }
const BADGE_RECIPE = { background:'#FAEEDA', color:'#854F0B', border:'0.5px solid #EF9F27' }
const DOT_BAHAN    = '#E4540C'
const DOT_RECIPE   = '#378ADD'

export default function RecipePage() {
  const { user }             = useAuth()
  const [recipes, setRecipes]= useState<Recipe[]>([])
  const [bahan,   setBahan]  = useState<Bahan[]>([])
  const [kategori,setKat]    = useState<Kategori[]>([])
  const [tab, setTab]           = useState('all')
  const [recipeSearch, setRecipeSearch] = useState('')
  const [searchOpen, setSearchOpen]     = useState(false)
  const listSearchRef = useRef<HTMLInputElement>(null)
  const [panel, setPanel]    = useState(false)
  const [editId, setEditId]  = useState<string|null>(null)
  const [saving, setSaving]  = useState(false)
  const [deleting,setDeleting]=useState(false)
  const [confirmDel,setConfirmDel]=useState(false)
  const [detail, setDetail]  = useState<Recipe|null>(null)

  // Form state
  const [formNama,  setFormNama]  = useState('')
  const [formKat,   setFormKat]   = useState('')
  const [formCatatan, setFormCatatan] = useState('')
  const [items,     setItems]     = useState<ItemLine[]>([])
  const [yieldStr,  setYieldStr]  = useState('1')
  const [yieldSat,  setYieldSat]  = useState<typeof YIELD_SATUAN[number]>('porsi')

  // Item lookup
  const [search,   setSearch]  = useState('')
  const [showDD,   setShowDD]  = useState(false)
  const [editIdx,  setEditIdx] = useState<number|null>(null)
  const [editQty,  setEditQty] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(()=> RecipeService.subscribe(r=>setRecipes(r.filter(x=>x.status==='final'))),[])
  useEffect(()=> BahanService.subscribe(setBahan),[])
  useEffect(()=> KategoriService.subscribeByGrup('recipe', setKat),[])

  const katList = kategori.length ? kategori.map(k=>k.nama) : ['Main Course','Appetizer','Dessert','Beverage','Sauce','Lainnya']
  const categories = ['all',...Array.from(new Set(recipes.map(r=>r.kategori)))]
  const filtered = recipes
    .filter(r => tab==='all' || r.kategori===tab)
    .filter(r => !recipeSearch || r.nama.toLowerCase().includes(recipeSearch.toLowerCase()))

  // Dropdown results — bahan + recipes (exclude current edit)
  const q = search.toLowerCase()
  const ddBahan   = q ? bahan.filter(b=>b.nama.toLowerCase().includes(q)) : bahan.slice(0,8)
  const ddRecipes = q
    ? recipes.filter(r=>r.id!==editId && r.nama.toLowerCase().includes(q))
    : recipes.filter(r=>r.id!==editId).slice(0,8)
  const showDDContent = (ddBahan.length>0||ddRecipes.length>0) && showDD

  // Live calcs
  const hppTotal   = items.reduce((s,i) => s + (parseFloat(String(i.subtotal)) || 0), 0)
  const yieldVal   = parseFloat(yieldStr) || 1
  const hppPerUnit = yieldVal > 0 ? hppTotal / yieldVal : 0

  const resetForm = () => {
    setFormNama(''); setFormKat(katList[0]||''); setFormCatatan('')
    setItems([]); setYieldStr('1'); setYieldSat('porsi')
    setSearch(''); setEditId(null); setConfirmDel(false)
  }

  const openEdit = (r: Recipe) => {
    setFormNama(r.nama); setFormKat(r.kategori)
    setFormCatatan(r.catatan||'')
    setItems(r.items||[])
    setYieldStr(String(r.yieldTotal||1))
    setYieldSat(r.yieldSatuan||'porsi')
    setEditId(r.id); setConfirmDel(false); setDetail(null); setPanel(true)
  }

  const addItem = (type: 'bahan'|'recipe', ref: Bahan|Recipe) => {
    const defaultQty = 1
    let line: ItemLine
    if (type==='bahan') {
      const b = ref as Bahan
      const hpp = parseFloat(String(b.hargaSatuan)) || 0
      line = { type:'bahan', refId:b.id, nama:b.nama, satuan:b.satuan, qty:defaultQty, hargaPerUnit:hpp, subtotal:defaultQty*hpp }
    } else {
      const r = ref as Recipe
      const hpp = parseFloat(String(r.hppPerUnit)) || 0
      line = { type:'recipe', refId:r.id, nama:r.nama, satuan:r.yieldSatuan, qty:defaultQty, hargaPerUnit:hpp, subtotal:defaultQty*hpp }
    }
    setItems(prev=>[...prev, line])
    setSearch(''); setShowDD(false)
    searchRef.current?.focus()
  }

  const removeItem = (idx:number) => setItems(prev=>prev.filter((_,i)=>i!==idx))

  const startEditQty = (idx:number) => { setEditIdx(idx); setEditQty(String(items[idx].qty)) }
  const commitEditQty = (idx:number) => {
    const q = parseFloat(editQty)
    if (!isNaN(q) && q > 0) {
      setItems(prev=>prev.map((it,i) => {
        if (i !== idx) return it
        const hpp = parseFloat(String(it.hargaPerUnit)) || 0
        return { ...it, qty:q, subtotal:q*hpp }
      }))
    }
    setEditIdx(null)
  }

  const handleSave = async () => {
    if (!formNama.trim()) { toast.error('Nama recipe wajib diisi'); return }
    setSaving(true)
    try {
      const payload = {
        nama:formNama.trim(), kategori:formKat, status:'final' as const,
        items, hppTotal, yieldTotal:yieldVal, yieldSatuan:yieldSat,
        hppPerUnit, catatan:formCatatan, createdBy:user?.email||'', updatedBy:user?.email||'',
      }
      if (editId) { await RecipeService.update(editId,payload); toast.success('Recipe diperbarui') }
      else         { await RecipeService.add(payload);           toast.success('Recipe disimpan') }
      setPanel(false); resetForm()
    } catch(e){ console.error(e); toast.error('Gagal menyimpan') } finally { setSaving(false) }
  }

  const handleDelete = async () => {
    if (!editId) return
    setDeleting(true)
    try { await RecipeService.delete(editId); toast.success('Recipe dihapus'); setPanel(false); resetForm() }
    catch { toast.error('Gagal menghapus') } finally { setDeleting(false) }
  }

  const handleDuplicate = async (r: Recipe) => {
    try {
      await RecipeService.add({
        nama:`${r.nama} (Copy)`, kategori:r.kategori, status:r.status,
        items:r.items, hppTotal:r.hppTotal, yieldTotal:r.yieldTotal,
        yieldSatuan:r.yieldSatuan, hppPerUnit:r.hppPerUnit,
        catatan:r.catatan, createdBy:user?.email||'',
      })
      toast.success(`"${r.nama}" berhasil diduplikasi`)
      setDetail(null)
    } catch { toast.error('Gagal menduplikasi') }
  }

  return (
    <div className="page-enter">
      {/* Kategori pills + search button */}
      <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:16,flexWrap:'wrap'}}>
        <div style={{display:'flex',gap:6,flex:1,flexWrap:'wrap'}}>
          {categories.map(c=>(
            <button key={c} onClick={()=>{setTab(c);setRecipeSearch('')}}
              style={{padding:'5px 13px',borderRadius:20,border:'1px solid',fontSize:12,fontWeight:500,cursor:'pointer',transition:'all .12s',
                background:tab===c?'var(--primary)':'transparent',
                borderColor:tab===c?'var(--primary)':'var(--border2)',
                color:tab===c?'white':'var(--text-md)'}}>
              {c==='all'?'Semua':c}
            </button>
          ))}
        </div>
        <button onClick={()=>{setSearchOpen(true);setTimeout(()=>listSearchRef.current?.focus(),80)}}
          style={{display:'flex',alignItems:'center',gap:6,padding:'6px 14px',borderRadius:20,
            border:'1px solid',borderColor:recipeSearch?'var(--primary)':'var(--border2)',
            background:recipeSearch?'var(--primary-d)':'transparent',
            color:recipeSearch?'var(--primary)':'var(--text-md)',
            fontSize:12,fontWeight:500,cursor:'pointer',transition:'all .12s',flexShrink:0}}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
          {recipeSearch ? recipeSearch : 'Cari recipe...'}
          {recipeSearch && (
            <span onClick={e=>{e.stopPropagation();setRecipeSearch('');setTab('all')}}
              style={{marginLeft:2,opacity:.7,fontSize:14,lineHeight:1}}>✕</span>
          )}
        </button>
      </div>

      {/* Search overlay */}
      <Portal>
        {searchOpen && (
          <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,.75)',zIndex:900,display:'flex',flexDirection:'column'}}
            onClick={()=>setSearchOpen(false)}>
            <div style={{background:'var(--surface)',borderBottom:'1px solid var(--border2)',padding:'12px 16px',display:'flex',gap:10,alignItems:'center'}}
              onClick={e=>e.stopPropagation()}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-lt)" strokeWidth="2.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
              <input ref={listSearchRef}
                style={{flex:1,background:'transparent',border:'none',outline:'none',fontSize:16,color:'var(--text)',fontFamily:'DM Sans,sans-serif'}}
                placeholder="Cari nama recipe..."
                value={recipeSearch}
                onChange={e=>setRecipeSearch(e.target.value)}
                autoComplete="off"
              />
              {recipeSearch && (
                <button onClick={()=>setRecipeSearch('')}
                  style={{background:'none',border:'none',color:'var(--text-lt)',fontSize:18,cursor:'pointer',padding:'0 4px',lineHeight:1}}>✕</button>
              )}
              <button onClick={()=>setSearchOpen(false)}
                style={{background:'none',border:'none',color:'var(--primary)',fontSize:13,fontWeight:600,cursor:'pointer',flexShrink:0,fontFamily:'DM Sans,sans-serif',padding:'4px 8px'}}>
                Selesai
              </button>
            </div>
            <div style={{flex:1,overflowY:'auto',padding:'8px 0'}} onClick={e=>e.stopPropagation()}>
              {recipeSearch==='' ? (
                <div style={{padding:'12px 16px'}}>
                  <div style={{fontSize:9,fontWeight:700,letterSpacing:'.14em',textTransform:'uppercase',color:'var(--text-lt)',marginBottom:12}}>Kategori</div>
                  <div style={{display:'flex',flexWrap:'wrap',gap:8,marginBottom:20}}>
                    {categories.map(c=>(
                      <button key={c} onClick={()=>{setTab(c);setSearchOpen(false)}}
                        style={{padding:'7px 16px',borderRadius:20,border:'1px solid',fontSize:13,fontWeight:500,cursor:'pointer',
                          background:tab===c?'var(--primary)':'var(--surface2)',
                          borderColor:tab===c?'var(--primary)':'var(--border2)',
                          color:tab===c?'white':'var(--text)'}}>
                        {c==='all'?'Semua':c}
                      </button>
                    ))}
                  </div>
                  <div style={{fontSize:9,fontWeight:700,letterSpacing:'.14em',textTransform:'uppercase',color:'var(--text-lt)',marginBottom:10}}>
                    Semua Recipe ({recipes.length})
                  </div>
                  {recipes.map(r=>(
                    <div key={r.id} onClick={()=>{setRecipeSearch(r.nama);setSearchOpen(false);setDetail(r)}}
                      style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'11px 0',borderBottom:'1px solid rgba(255,255,255,.05)',cursor:'pointer'}}>
                      <div>
                        <div style={{fontSize:13.5,fontWeight:500,color:'var(--text)'}}>{r.nama}</div>
                        <div style={{fontSize:11,color:'var(--text-lt)',marginTop:1}}>{r.kategori} · yield {r.yieldTotal} {r.yieldSatuan}</div>
                      </div>
                      <div style={{textAlign:'right'}}>
                        <div style={{fontFamily:'DM Mono,monospace',fontSize:12,color:'var(--gold)'}}>{fmtRp(r.hppTotal)}</div>
                        <div style={{fontSize:10,color:'var(--text-lt)',marginTop:1}}>{fmtRp(r.hppPerUnit)}/{r.yieldSatuan}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{padding:'8px 16px'}}>
                  {recipes.filter(r=>r.nama.toLowerCase().includes(recipeSearch.toLowerCase())).length===0 ? (
                    <div style={{textAlign:'center',padding:'32px 0',color:'var(--text-lt)',fontSize:13}}>Tidak ada recipe "{recipeSearch}"</div>
                  ) : recipes.filter(r=>r.nama.toLowerCase().includes(recipeSearch.toLowerCase())).map(r=>(
                    <div key={r.id} onClick={()=>{setRecipeSearch(r.nama);setSearchOpen(false);setDetail(r)}}
                      style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'12px 0',borderBottom:'1px solid rgba(255,255,255,.05)',cursor:'pointer'}}>
                      <div>
                        <div style={{fontSize:13.5,fontWeight:500,color:'var(--text)'}}>{r.nama}</div>
                        <div style={{fontSize:11,color:'var(--text-lt)',marginTop:1}}>{r.kategori} · yield {r.yieldTotal} {r.yieldSatuan}</div>
                      </div>
                      <div style={{textAlign:'right'}}>
                        <div style={{fontFamily:'DM Mono,monospace',fontSize:12,color:'var(--gold)'}}>{fmtRp(r.hppTotal)}</div>
                        <div style={{fontSize:10,color:'var(--text-lt)',marginTop:1}}>{fmtRp(r.hppPerUnit)}/{r.yieldSatuan}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Portal>

      {filtered.length===0 ? (
        <div style={{textAlign:'center',padding:'60px 20px'}}>
          <div style={{fontSize:40,marginBottom:16,opacity:.3}}>📋</div>
          <div style={{fontSize:15,fontWeight:600,color:'var(--text)',marginBottom:6}}>
            {recipeSearch ? `Tidak ada recipe "${recipeSearch}"` : 'Belum ada recipe'}
          </div>
          {!recipeSearch && <div style={{fontSize:13,color:'var(--text-lt)'}}>Buat recipe dari bahan dan recipe lain sebagai komponen</div>}
        </div>
      ) : (
        <div className="recipe-grid">
          {filtered.map(r=><RecipeCard key={r.id} recipe={r} onClick={()=>setDetail(r)}/>)}
        </div>
      )}

      {/* FAB */}
      <Portal>
      <button className="fab" onClick={()=>{resetForm();setPanel(true)}}>+<span className="fab-label"> Tambah Recipe</span></button>
      </Portal>

      {/* Detail panel */}
      <Portal>
      {detail && !panel && (
        <div className="slide-overlay" onClick={()=>setDetail(null)}>
          <div className="slide-panel" onClick={e=>e.stopPropagation()} ref={el=>el&&el.scrollTo(0,0)}>
            <div className="slide-panel-hdr">
              <span className="slide-panel-title">{detail.nama}</span>
              <div style={{display:'flex',gap:8}}>
                <button className="btn btn-ghost btn-sm" onClick={()=>exportRecipePdf(detail)}>Export PDF</button>
                <button className="btn btn-ghost btn-sm" style={{color:'var(--success)'}} onClick={()=>exportStandardRecipe(detail)}>📋 Std Recipe</button>
                <button className="btn btn-ghost btn-sm" onClick={()=>handleDuplicate(detail)}>Duplikasi</button>
                <button className="btn btn-ghost btn-sm" onClick={()=>openEdit(detail)}>Edit</button>
                <button className="slide-close" onClick={()=>setDetail(null)}>✕</button>
              </div>
            </div>
            <div className="slide-panel-body">
              <RecipeDetail recipe={detail}/>
            </div>
          </div>
        </div>
      )}
      </Portal>

      {/* Add/Edit panel */}
      <Portal>
      {panel&&(
        <div className="slide-overlay" onClick={()=>{setPanel(false);resetForm()}}>
          <div className="slide-panel" style={{maxWidth:620}} onClick={e=>e.stopPropagation()}>
            <div className="slide-panel-hdr">
              <span className="slide-panel-title">{editId?'Edit Recipe':'Tambah Recipe'}</span>
              <button className="slide-close" onClick={()=>{setPanel(false);resetForm()}}>✕</button>
            </div>
            <div className="slide-panel-body">

              {/* Info */}
              <div className="form-row" style={{marginBottom:16}}>
                <div>
                  <label className="form-label">Nama Recipe *</label>
                  <input className="form-input" placeholder="cth. Wagyu Burger" value={formNama} onChange={e=>setFormNama(e.target.value)}/>
                </div>
                <div>
                  <label className="form-label">Kategori</label>
                  <select className="form-select" value={formKat} onChange={e=>setFormKat(e.target.value)}>
                    {katList.map(k=><option key={k}>{k}</option>)}
                  </select>
                </div>
              </div>

              {/* Unified item lookup */}
              <div style={{marginBottom:16}}>
                <label className="form-label">Item (Bahan atau Recipe)</label>
                <div style={{position:'relative'}}>
                  <input
                    ref={searchRef}
                    className="form-input"
                    placeholder="Cari bahan atau recipe..."
                    value={search}
                    onChange={e=>{setSearch(e.target.value);setShowDD(true)}}
                    onFocus={()=>setShowDD(true)}
                    onBlur={()=>setTimeout(()=>setShowDD(false),200)}
                    style={{borderColor:showDD&&search?'var(--orange)':undefined}}
                  />
                  {showDDContent&&(
                    <div style={{position:'absolute',top:'calc(100% + 4px)',left:0,right:0,background:'var(--surface2)',border:'1px solid var(--border2)',borderRadius:'var(--r9)',boxShadow:'var(--shadow-lg)',zIndex:9999,overflow:'hidden',maxHeight:280,overflowY:'auto'}}>
                      {ddBahan.length>0&&(
                        <>
                          <div style={{padding:'6px 12px 3px',fontSize:9,fontWeight:700,letterSpacing:'.16em',textTransform:'uppercase',color:'var(--text-lt)',background:'var(--surface3)'}}>Bahan</div>
                          {ddBahan.map(b=>(
                            <div key={b.id} onMouseDown={()=>addItem('bahan',b)}
                              style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'9px 12px',borderBottom:'1px solid var(--border)',cursor:'pointer'}}
                              onMouseOver={e=>(e.currentTarget.style.background='var(--orange-dim)')}
                              onMouseOut={e=>(e.currentTarget.style.background='transparent')}
                            >
                              <div>
                                <div style={{display:'flex',alignItems:'center',gap:6}}>
                                  <span style={{fontSize:12.5,fontWeight:500,color:'var(--text)'}}>{b.nama}</span>
                                  <span style={{...BADGE_BAHAN,padding:'1px 6px',borderRadius:4,fontSize:9,fontWeight:600}}>Bahan</span>
                                </div>
                                <div style={{fontSize:10.5,color:'var(--text-lt)',marginTop:1}}>{fmtRp(b.hargaSatuan)}/{b.satuan}</div>
                              </div>
                              <span style={{fontFamily:'JetBrains Mono, monospace',fontSize:11,color:'var(--text-lt)'}}>{fmtRp(b.hargaSatuan)}/{b.satuan}</span>
                            </div>
                          ))}
                        </>
                      )}
                      {ddRecipes.length>0&&(
                        <>
                          <div style={{padding:'6px 12px 3px',fontSize:9,fontWeight:700,letterSpacing:'.16em',textTransform:'uppercase',color:'var(--text-lt)',background:'var(--surface3)'}}>Recipe</div>
                          {ddRecipes.map(r=>(
                            <div key={r.id} onMouseDown={()=>addItem('recipe',r)}
                              style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'9px 12px',borderBottom:'1px solid var(--border)',cursor:'pointer'}}
                              onMouseOver={e=>(e.currentTarget.style.background='var(--orange-dim)')}
                              onMouseOut={e=>(e.currentTarget.style.background='transparent')}
                            >
                              <div>
                                <div style={{display:'flex',alignItems:'center',gap:6}}>
                                  <span style={{fontSize:12.5,fontWeight:500,color:'var(--text)'}}>{r.nama}</span>
                                  <span style={{...BADGE_RECIPE,padding:'1px 6px',borderRadius:4,fontSize:9,fontWeight:600}}>Recipe</span>
                                </div>
                                <div style={{fontSize:10.5,color:'var(--text-lt)',marginTop:1}}>HPP {fmtRp(r.hppPerUnit)}/{r.yieldSatuan}</div>
                              </div>
                              <span style={{fontFamily:'JetBrains Mono, monospace',fontSize:11,color:'var(--text-lt)'}}>{fmtRp(r.hppPerUnit)}/{r.yieldSatuan}</span>
                            </div>
                          ))}
                        </>
                      )}
                      {ddBahan.length===0&&ddRecipes.length===0&&(
                        <div style={{padding:'12px',fontSize:12.5,color:'var(--text-lt)',textAlign:'center'}}>Tidak ditemukan</div>
                      )}
                    </div>
                  )}
                </div>

                {/* Item table */}
                {items.length>0&&(
                  <div style={{border:'1px solid var(--border)',borderRadius:'var(--r9)',overflow:'hidden',marginTop:10}}>
                    <div style={{display:'grid',gridTemplateColumns:'1fr 110px 100px 24px',gap:6,padding:'6px 14px',background:'var(--surface3)'}}>
                      {['Item','Qty','Subtotal',''].map((h,i)=>(
                        <span key={i} style={{fontSize:8.5,fontWeight:700,letterSpacing:'.14em',textTransform:'uppercase',color:'var(--text-lt)',textAlign:i>0?'right':'left'}}>{h}</span>
                      ))}
                    </div>
                    {items.map((it,i)=>(
                      <div key={i} style={{display:'grid',gridTemplateColumns:'1fr 110px 100px 24px',gap:6,padding:'9px 14px',borderBottom:i<items.length-1?'1px solid var(--border)':'none',alignItems:'center'}}>
                        <div>
                          <div style={{display:'flex',alignItems:'center',gap:6}}>
                            <span style={{width:6,height:6,borderRadius:'50%',background:it.type==='bahan'?DOT_BAHAN:DOT_RECIPE,flexShrink:0,display:'inline-block'}}/>
                            <span style={{fontSize:12.5,fontWeight:500,color:'var(--text)'}}>{it.nama}</span>
                          </div>
                          <div style={{fontSize:10,color:'var(--text-lt)',marginTop:1,paddingLeft:12}}>{fmtRp(it.hargaPerUnit)}/{it.satuan}</div>
                        </div>
                        {editIdx===i ? (
                          <input autoFocus type="text" inputMode="decimal" value={editQty}
                            onChange={e=>setEditQty(e.target.value)}
                            onBlur={()=>commitEditQty(i)}
                            onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();commitEditQty(i)}if(e.key==='Escape')setEditIdx(null)}}
                            style={{fontFamily:'JetBrains Mono, monospace',fontSize:12,textAlign:'right',width:'100%',background:'white',border:'1px solid var(--orange)',borderRadius:5,padding:'4px 8px',outline:'none',boxShadow:'0 0 0 3px rgba(228,84,12,.12)'}}
                          />
                        ) : (
                          <span onClick={()=>startEditQty(i)} title="Klik untuk ubah qty"
                            style={{fontFamily:'JetBrains Mono, monospace',fontSize:12,color:'var(--text-md)',textAlign:'right',cursor:'text',padding:'4px 8px',borderRadius:5,display:'block',border:'1px solid transparent',transition:'all .1s'}}
                            onMouseOver={e=>{e.currentTarget.style.borderColor='var(--border2)';e.currentTarget.style.background='white'}}
                            onMouseOut={e=>{e.currentTarget.style.borderColor='transparent';e.currentTarget.style.background='transparent'}}
                          >
                            {it.qty} {it.satuan}
                          </span>
                        )}
                        <span style={{fontFamily:'JetBrains Mono, monospace',fontSize:12,fontWeight:600,color:'var(--text)',textAlign:'right'}}>{fmtRp(it.subtotal)}</span>
                        <button onClick={()=>removeItem(i)} style={{background:'none',border:'none',cursor:'pointer',color:'var(--text-lt)',fontSize:13,textAlign:'center'}}>✕</button>
                      </div>
                    ))}
                    <div style={{display:'grid',gridTemplateColumns:'1fr 110px 100px 24px',gap:6,padding:'10px 14px',background:'var(--surface3)',borderTop:'2px solid var(--border2)',alignItems:'center'}}>
                      <span style={{fontSize:12,fontWeight:600,color:'var(--text-md)'}}>Total HPP Bahan</span>
                      <span/><span style={{fontFamily:'JetBrains Mono, monospace',fontSize:13,fontWeight:700,color:'var(--orange)',textAlign:'right'}}>{fmtRp(hppTotal)}</span><span/>
                    </div>
                  </div>
                )}
              </div>

              {/* Yield */}
              <div style={{background:'var(--surface3)',border:'1px solid var(--border)',borderRadius:'var(--r9)',padding:'14px 16px',marginBottom:14}}>
                <label className="form-label" style={{marginBottom:10}}>Yield &amp; Porsi</label>
                <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:10}}>
                  <div style={{flex:1,fontFamily:'JetBrains Mono, monospace',fontSize:14,fontWeight:600,color:'var(--text-md)',padding:'8px 12px',background:'var(--surface2)',border:'1px solid var(--border)',borderRadius:'var(--r9)'}}>
                    Total: {fmtRp(hppTotal)}
                  </div>
                  <span style={{fontSize:18,color:'var(--text-lt)'}}>÷</span>
                  <div style={{flex:1,display:'flex',gap:6}}>
                    <input className="form-input" type="text" inputMode="decimal" placeholder="1"
                      value={yieldStr} onChange={e=>setYieldStr(e.target.value)}
                      style={{borderColor:'var(--orange)'}}
                    />
                    <select className="form-select" style={{width:90}} value={yieldSat} onChange={e=>setYieldSat(e.target.value as typeof YIELD_SATUAN[number])}>
                      {YIELD_SATUAN.map(s=><option key={s}>{s}</option>)}
                    </select>
                  </div>
                </div>
                {hppTotal>0&&yieldVal>0&&(
                  <div style={{display:'grid',gridTemplateColumns:'repeat(2,1fr)',gap:10}}>
                    <div style={{textAlign:'center',padding:'10px 0'}}>
                      <div style={{fontFamily:'JetBrains Mono, monospace',fontSize:18,fontWeight:700,color:'var(--orange)'}}>{fmtRp(hppTotal)}</div>
                      <div style={{fontSize:9,textTransform:'uppercase',letterSpacing:'.1em',color:'var(--text-lt)',marginTop:3}}>HPP Total</div>
                    </div>
                    <div style={{textAlign:'center',padding:'10px 0'}}>
                      <div style={{fontFamily:'JetBrains Mono, monospace',fontSize:18,fontWeight:700,color:'var(--orange)'}}>{fmtRp(hppPerUnit)}</div>
                      <div style={{fontSize:9,textTransform:'uppercase',letterSpacing:'.1em',color:'var(--text-lt)',marginTop:3}}>HPP per {yieldSat}</div>
                    </div>
                  </div>
                )}
              </div>

              {/* Catatan */}
              <div style={{marginBottom:14}}>
                <label className="form-label">Catatan / Instruksi</label>
                <textarea className="form-input" placeholder="Tambahkan catatan, teknik memasak, tips plating..."
                  value={formCatatan} onChange={e=>setFormCatatan(e.target.value)}
                  rows={3} style={{resize:'vertical',minHeight:72,fontFamily:'DM Sans,sans-serif'}}/>
              </div>

              {/* Delete zone */}
              {editId&&(
                <div style={{marginTop:24,paddingTop:20,borderTop:'1px solid var(--border)'}}>
                  {!confirmDel ? (
                    <button className="btn btn-sm" style={{background:'var(--red-dim)',color:'var(--red)',border:'1px solid var(--red-bd)',width:'100%'}} onClick={()=>setConfirmDel(true)}>Hapus Recipe Ini</button>
                  ) : (
                    <div style={{background:'var(--red-dim)',border:'1px solid var(--red-bd)',borderRadius:'var(--r9)',padding:'14px 16px'}}>
                      <p style={{fontSize:13,fontWeight:600,color:'var(--red)',marginBottom:4}}>Yakin hapus "{formNama}"?</p>
                      <p style={{fontSize:12,color:'var(--text-lt)',marginBottom:12}}>Data dihapus permanen.</p>
                      <div style={{display:'flex',gap:8}}>
                        <button className="btn btn-ghost btn-sm" style={{flex:1}} onClick={()=>setConfirmDel(false)}>Batal</button>
                        <button className="btn btn-sm" style={{flex:1,background:'var(--red)',color:'white',border:'none'}} onClick={handleDelete} disabled={deleting}>{deleting?'Menghapus...':'Ya, Hapus'}</button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="slide-panel-footer">
              <button className="btn btn-ghost btn-sm" onClick={()=>{setPanel(false);resetForm()}}>Batal</button>
              <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>{saving?'Menyimpan...':editId?'Simpan Perubahan':'Simpan Recipe'}</button>
            </div>
          </div>
        </div>
      )}
      </Portal>
    </div>
  )
}

function RecipeCard({ recipe, onClick }: { recipe: Recipe; onClick: ()=>void }) {
  return (
    <div className="recipe-card" onClick={onClick}>
      <div className="recipe-card-hdr">
        <div className="recipe-card-name">{recipe.nama}</div>
        <div className="recipe-card-cat">{recipe.kategori} · yield {recipe.yieldTotal} {recipe.yieldSatuan}</div>
        {(recipe.items||[]).length>0&&(
          <div style={{marginBottom:10,padding:'7px 10px',background:'var(--surface3)',borderRadius:'var(--r9)',display:'flex',flexDirection:'column',gap:4}}>
            {(recipe.items||[]).slice(0,3).map((it,i)=>(
              <div key={i} style={{display:'flex',alignItems:'center',gap:6,fontSize:11}}>
                <span style={{width:6,height:6,borderRadius:'50%',background:it.type==='bahan'?DOT_BAHAN:DOT_RECIPE,flexShrink:0,display:'inline-block'}}/>
                <span style={{flex:1,color:'var(--text)',fontWeight:450}}>{it.nama}</span>
                <span style={{fontFamily:'JetBrains Mono, monospace',fontSize:10.5,color:'var(--text-lt)'}}>{it.qty} {it.satuan}</span>
                <span style={{fontFamily:'JetBrains Mono, monospace',fontSize:10.5,color:'var(--text-md)',marginLeft:4}}>{fmtRp(it.subtotal)}</span>
              </div>
            ))}
            {(recipe.items||[]).length>3&&(
              <div style={{fontSize:10,color:'var(--text-lt)',paddingLeft:12}}>+{(recipe.items||[]).length-3} item lainnya</div>
            )}
          </div>
        )}
        <span className="badge badge-gray">Recipe</span>
      </div>
      <div className="r-stats">
        <div className="r-stat"><span className="r-stat-val">{fmtRp(recipe.hppTotal)}</span><span className="r-stat-lbl">HPP Total</span></div>
        <div className="r-stat"><span className="r-stat-val" style={{color:'var(--orange)'}}>{fmtRp(recipe.hppPerUnit)}</span><span className="r-stat-lbl">per {recipe.yieldSatuan}</span></div>
        <div className="r-stat"><span className="r-stat-val">{(recipe.items||[]).length}</span><span className="r-stat-lbl">Item</span></div>
      </div>
    </div>
  )
}

function RecipeDetail({ recipe }: { recipe: Recipe }) {
  return (
    <div>
      <div style={{display:'flex',gap:6,flexWrap:'wrap',marginBottom:16}}>
        <span className="badge badge-gray">Recipe</span>
        <span className="chip">{recipe.kategori}</span>
        <span className="chip">{recipe.yieldTotal} {recipe.yieldSatuan}</span>
        <span className="chip" style={{color:'var(--orange)',background:'var(--orange-dim)',borderColor:'var(--orange-bd)'}}>
          {fmtRp(recipe.hppPerUnit)}/{recipe.yieldSatuan}
        </span>
      </div>

      {/* Summary boxes */}
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:16}}>
        {[
          {label:'HPP Total',val:fmtRp(recipe.hppTotal)},
          {label:'HPP per '+recipe.yieldSatuan,val:fmtRp(recipe.hppPerUnit),orange:true},
        ].map(s=>(
          <div key={s.label} style={{background:'var(--surface3)',border:'1px solid var(--border)',borderRadius:'var(--r9)',padding:'12px 14px'}}>
            <div style={{fontSize:9.5,fontWeight:700,letterSpacing:'.12em',textTransform:'uppercase',color:'var(--text-lt)',marginBottom:4}}>{s.label}</div>
            <div style={{fontFamily:'JetBrains Mono, monospace',fontSize:18,fontWeight:700,color:s.orange?'var(--orange)':'var(--text)'}}>{s.val}</div>
          </div>
        ))}
      </div>

      {/* Item table */}
      <div className="panel" style={{overflow:'hidden'}}>
        <div style={{padding:'10px 16px',background:'var(--surface3)',borderBottom:'1px solid var(--border)'}}>
          <span style={{fontSize:9.5,fontWeight:700,letterSpacing:'.14em',textTransform:'uppercase',color:'var(--text-md)'}}>Komposisi Item</span>
        </div>
        <table style={{width:'100%',borderCollapse:'collapse'}}>
          <thead>
            <tr style={{background:'var(--surface3)',borderBottom:'1px solid var(--border)'}}>
              {['Item','Tipe','Qty','Harga/unit','Subtotal'].map((h,i)=>(
                <th key={h} style={{padding:'7px 16px',textAlign:i>1?'right':'left',fontSize:8,letterSpacing:'.16em',textTransform:'uppercase',color:'var(--text-lt)',fontWeight:700}}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(recipe.items||[]).map((it,i)=>(
              <tr key={i} style={{borderBottom:i<recipe.items.length-1?'1px solid var(--border)':'none'}}>
                <td style={{padding:'9px 16px',display:'flex',alignItems:'center',gap:7}}>
                  <span style={{width:7,height:7,borderRadius:'50%',background:it.type==='bahan'?DOT_BAHAN:DOT_RECIPE,flexShrink:0}}/>
                  <span style={{fontSize:12.5,fontWeight:500}}>{it.nama}</span>
                </td>
                <td style={{padding:'9px 16px'}}>
                  <span style={{...(it.type==='bahan'?BADGE_BAHAN:BADGE_RECIPE),padding:'1px 7px',borderRadius:4,fontSize:9,fontWeight:600,display:'inline-flex'}}>
                    {it.type==='bahan'?'Bahan':'Recipe'}
                  </span>
                </td>
                <td style={{padding:'9px 16px',textAlign:'right',fontFamily:'JetBrains Mono, monospace',fontSize:12,color:'var(--text-md)'}}>{it.qty} {it.satuan}</td>
                <td style={{padding:'9px 16px',textAlign:'right',fontFamily:'JetBrains Mono, monospace',fontSize:12,color:'var(--text-lt)'}}>{fmtRp(it.hargaPerUnit)}</td>
                <td style={{padding:'9px 16px',textAlign:'right',fontFamily:'JetBrains Mono, monospace',fontSize:12,fontWeight:600}}>{fmtRp(it.subtotal)}</td>
              </tr>
            ))}
            <tr style={{background:'var(--surface3)',borderTop:'2px solid var(--border2)'}}>
              <td colSpan={4} style={{padding:'10px 16px',fontSize:12,fontWeight:600,color:'var(--text-md)'}}>HPP Total</td>
              <td style={{padding:'10px 16px',textAlign:'right',fontFamily:'JetBrains Mono, monospace',fontSize:14,fontWeight:700,color:'var(--orange)'}}>{fmtRp(recipe.hppTotal)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Catatan */}
      {recipe.catatan && (
        <div style={{ marginBottom:12, marginTop:4 }}>
          <div style={{ fontSize:9.5, fontWeight:700, letterSpacing:'.14em', textTransform:'uppercase', color:'var(--text-lt)', marginBottom:8 }}>Catatan</div>
          <div style={{ background:'var(--surface2)', border:'1px solid var(--border2)', borderRadius:'var(--r9)', padding:'10px 14px', fontSize:12.5, color:'var(--text-md)', lineHeight:1.6, whiteSpace:'pre-wrap' }}>
            {recipe.catatan}
          </div>
        </div>
      )}

      {/* Audit trail */}
      <div style={{ display:'flex', gap:16, padding:'10px 0', borderTop:'1px solid var(--border)', marginTop:4 }}>
        {recipe.createdBy && (
          <div style={{ fontSize:11, color:'var(--text-lt)' }}>
            Dibuat oleh <span style={{ color:'var(--text-md)', fontWeight:500 }}>{recipe.createdBy.split('@')[0]}</span>
          </div>
        )}
        {recipe.updatedBy && recipe.updatedBy !== recipe.createdBy && (
          <div style={{ fontSize:11, color:'var(--text-lt)' }}>
            Diperbarui oleh <span style={{ color:'var(--text-md)', fontWeight:500 }}>{recipe.updatedBy.split('@')[0]}</span>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── PDF EXPORT ──────────────────────────────────────────────
function exportStandardRecipe(recipe: Recipe) {
  exportStandardRecipePdf(recipe, 'recipe')
}


function exportRecipePdf(recipe: Recipe) {
  const doc = new jsPDF()

  // Header
  doc.setFillColor(12,12,12); doc.rect(0,0,210,22,'F')
  doc.addImage(NASHTY_LOGO_B64,'PNG',3,1,20,20)
  doc.setTextColor(228,84,12); doc.setFontSize(14); doc.setFont('helvetica','bold')
  doc.text('NASHTY COST SYSTEM',27,10)
  doc.setFontSize(9); doc.setFont('helvetica','normal'); doc.setTextColor(255,255,255)
  doc.text('Recipe Cost Report',27,16)
  doc.text(new Date().toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'}),155,16)

  // Title
  doc.setTextColor(24,18,10); doc.setFontSize(18); doc.setFont('helvetica','bold')
  doc.text(recipe.nama,14,34)
  doc.setFontSize(10); doc.setFont('helvetica','normal'); doc.setTextColor(156,143,132)
  doc.text(`${recipe.kategori}  |  Yield: ${recipe.yieldTotal} ${recipe.yieldSatuan}`,14,41)

  // Summary boxes
  const boxes = [
    { label:'HPP Total',    val: `Rp ${Math.round(recipe.hppTotal).toLocaleString('id-ID')}` },
    { label:'HPP/'+recipe.yieldSatuan, val: `Rp ${Math.round(recipe.hppPerUnit).toLocaleString('id-ID')}` },
    { label:'Jumlah Item',  val: `${(recipe.items||[]).length} item` },
    { label:'Yield',        val: `${recipe.yieldTotal} ${recipe.yieldSatuan}` },
  ]
  let bx = 14
  boxes.forEach(b=>{
    doc.setFillColor(240,237,232); doc.roundedRect(bx,47,44,16,2,2,'F')
    doc.setFontSize(7); doc.setTextColor(156,143,132); doc.setFont('helvetica','normal')
    doc.text(b.label.toUpperCase(),bx+2,53)
    doc.setFontSize(9); doc.setFont('helvetica','bold'); doc.setTextColor(24,18,10)
    doc.text(b.val,bx+2,59); bx+=46
  })

  // Items table
  autoTable(doc,{
    startY:70,
    head:[['Item','Tipe','Qty','Satuan','Harga/unit','Subtotal']],
    body:(recipe.items||[]).map(i=>[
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
    foot:[['','','','','HPP Total',`Rp ${Math.round(recipe.hppTotal).toLocaleString('id-ID')}`]],
    footStyles:{fillColor:[240,237,232],textColor:[24,18,10],fontStyle:'bold'},
  })

  // Footer
  const pH = doc.internal.pageSize.height
  doc.setFillColor(240,237,232); doc.rect(0,pH-12,210,12,'F')
  doc.setFontSize(7); doc.setTextColor(156,143,132); doc.setFont('helvetica','normal')
  doc.text('Nashty Cost System — Internal Use Only',14,pH-5)
  doc.text(`Dicetak: ${new Date().toLocaleString('id-ID')}`,150,pH-5)
  doc.save(`recipe-${recipe.nama.toLowerCase().replace(/\s+/g,'-')}.pdf`)
  toast.success('PDF berhasil diexport')
}
