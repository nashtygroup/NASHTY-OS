import Portal from '@/components/ui/Portal'
import { useEffect, useState } from 'react'
import { RecipeService, BahanService, KategoriService } from '@/lib/services'
import { useAuth } from '@/context/AuthContext'
import type { Recipe, Bahan, Kategori, ItemLine } from '@/types'
import { YIELD_SATUAN, fmtRp } from '@/types'
import toast from 'react-hot-toast'
import { useRef } from 'react'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { NASHTY_LOGO_B64 } from '@/lib/logoBase64'

interface CatatanEntry { ts: number; teks: string; author?: string }
function parseCatatan(raw: string): CatatanEntry[] {
  try { return JSON.parse(raw) } catch { return raw ? [{ ts:0, teks:raw }] : [] }
}
function fmtTs(ts: number): string {
  if (!ts) return '—'
  return new Date(ts).toLocaleString('id-ID',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
}

const DOT_BAHAN  = '#E4540C'
const DOT_RECIPE = '#378ADD'
const BADGE_BAHAN  = { background:'#E6F1FB', color:'#185FA5', border:'0.5px solid #85B7EB' }
const BADGE_RECIPE = { background:'#FAEEDA', color:'#854F0B', border:'0.5px solid #EF9F27' }

export default function RndPage() {
  const { user }              = useAuth()
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [allRecipes, setAll]  = useState<Recipe[]>([])
  const [bahan, setBahan]     = useState<Bahan[]>([])
  const [kategori, setKat]    = useState<Kategori[]>([])
  const [panel, setPanel]     = useState(false)
  const [editId, setEditId]   = useState<string|null>(null)
  const [saving, setSaving]   = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDel, setConfirmDel] = useState<string>('')
  const [expandedNotes, setExpandedNotes] = useState<Record<string,boolean>>({})
  const [noteDraft, setNoteDraft] = useState<Record<string,string>>({})
  const [savingNote, setSavingNote] = useState<string|null>(null)

  const [formNama,  setFormNama]  = useState('')
  const [formKat,   setFormKat]   = useState('')
  const [formChef,  setFormChef]  = useState('')
  const [formIter,  setFormIter]  = useState('1')
  const [formCatatan, setFormCatatan] = useState('')
  const [items,     setItems]     = useState<ItemLine[]>([])
  const [yieldStr,  setYieldStr]  = useState('1')
  const [yieldSat,  setYieldSat]  = useState<typeof YIELD_SATUAN[number]>('porsi')

  const [search, setSearch] = useState('')
  const [showDD, setShowDD] = useState(false)
  const [editIdx, setEditIdx] = useState<number|null>(null)
  const [editQty, setEditQty] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => RecipeService.subscribe(r => { setRecipes(r.filter(x=>x.status==='rnd')); setAll(r.filter(x=>x.status==='final')) }), [])
  useEffect(() => BahanService.subscribe(setBahan), [])
  useEffect(() => KategoriService.subscribeByGrup('recipe', setKat), [])

  const katList = kategori.length ? kategori.map(k=>k.nama) : ['Main Course','Appetizer','Dessert','Beverage','Sauce','Lainnya']
  const q = search.toLowerCase()
  const ddBahan   = q ? bahan.filter(b=>b.nama.toLowerCase().includes(q)) : bahan.slice(0,8)
  const ddRecipes = q ? allRecipes.filter(r=>r.nama.toLowerCase().includes(q)) : allRecipes.slice(0,8)
  const showDDContent = showDD && (ddBahan.length>0||ddRecipes.length>0)

  const hppTotal   = items.reduce((s,i)=>s+(parseFloat(String(i.subtotal))||0),0)
  const yieldVal   = parseFloat(yieldStr)||1
  const hppPerUnit = yieldVal>0 ? hppTotal/yieldVal : 0

  const resetForm = () => {
    setFormNama(''); setFormKat(katList[0]||''); setFormChef(''); setFormIter('1')
    setFormCatatan('')
    setItems([]); setYieldStr('1'); setYieldSat('porsi')
    setSearch(''); setEditId(null); setConfirmDel('')
  }

  const openEdit = (r: Recipe) => {
    setFormNama(r.nama); setFormKat(r.kategori)
    setFormChef(r.chefPenanggung||''); setFormIter(String(r.iterasi||1))
    setFormCatatan(r.catatan||'')
    setItems(r.items||[]); setYieldStr(String(r.yieldTotal||1)); setYieldSat(r.yieldSatuan||'porsi')
    setEditId(r.id); setConfirmDel(''); setPanel(true)
  }

  const addItem = (type: 'bahan'|'recipe', ref: Bahan|Recipe) => {
    const qty = 1; let line: ItemLine
    if (type==='bahan') {
      const b = ref as Bahan; const hpp = parseFloat(String(b.hargaSatuan))||0
      line = { type:'bahan', refId:b.id, nama:b.nama, satuan:b.satuan, qty, hargaPerUnit:hpp, subtotal:qty*hpp }
    } else {
      const r = ref as Recipe; const hpp = parseFloat(String(r.hppPerUnit))||0
      line = { type:'recipe', refId:r.id, nama:r.nama, satuan:r.yieldSatuan, qty, hargaPerUnit:hpp, subtotal:qty*hpp }
    }
    setItems(prev=>[...prev,line]); setSearch(''); setShowDD(false); searchRef.current?.focus()
  }

  const removeItem = (idx:number) => setItems(prev=>prev.filter((_,i)=>i!==idx))
  const startEdit  = (idx:number) => { setEditIdx(idx); setEditQty(String(items[idx].qty)) }
  const commitEdit = (idx:number) => {
    const nq = parseFloat(editQty)
    if (!isNaN(nq)&&nq>0) setItems(prev=>prev.map((it,i)=>{ if(i!==idx)return it; const hpp=parseFloat(String(it.hargaPerUnit))||0; return{...it,qty:nq,subtotal:nq*hpp} }))
    setEditIdx(null)
  }

  const handleSave = async () => {
    if (!formNama.trim()) { toast.error('Nama wajib diisi'); return }
    setSaving(true)
    try {
      const payload = {
        nama:formNama.trim(), kategori:formKat, status:'rnd' as const,
        chefPenanggung:formChef, iterasi:parseInt(formIter)||1,
        items, hppTotal, yieldTotal:yieldVal, yieldSatuan:yieldSat, hppPerUnit,
        catatan:formCatatan, createdBy:user?.email||'', updatedBy:user?.email||'',
      }
      if (editId) { await RecipeService.update(editId,payload); toast.success('R&D diperbarui') }
      else         { await RecipeService.add(payload);           toast.success('R&D disimpan') }
      setPanel(false); resetForm()
    } catch(e){ console.error(e); toast.error('Gagal menyimpan') } finally { setSaving(false) }
  }

  const handleDelete = async () => {
    if (!editId) return; setDeleting(true)
    try { await RecipeService.delete(editId); toast.success('R&D dihapus'); setPanel(false); resetForm() }
    catch { toast.error('Gagal menghapus') } finally { setDeleting(false) }
  }

  const handlePromote = async (r: Recipe) => {
    await RecipeService.promote(r.id, user?.email||'unknown'); toast.success(`${r.nama} dipromosikan ke Recipe Final`)
  }

  const handleAddNote = async (r: Recipe) => {
    const draft = (noteDraft[r.id]||'').trim(); if (!draft) return
    setSavingNote(r.id)
    try {
      const existing = parseCatatan(r.catatan||'')
      const updated  = [{ ts:Date.now(), teks:draft, author:user?.email||'unknown' }, ...existing]
      await RecipeService.update(r.id, { catatan:JSON.stringify(updated) })
      setNoteDraft(d=>({...d,[r.id]:''})); toast.success('Catatan disimpan')
    } catch { toast.error('Gagal') } finally { setSavingNote(null) }
  }

  return (
    <div className="page-enter">
      {recipes.length===0 ? (
        <div style={{textAlign:'center',padding:'60px 20px'}}>
          <div style={{fontSize:40,marginBottom:16,opacity:.3}}>🧪</div>
          <div style={{fontSize:15,fontWeight:600,color:'var(--text)',marginBottom:6}}>Belum ada R&amp;D recipe</div>
          <div style={{fontSize:13,color:'var(--text-lt)'}}>Eksperimen resep baru sebelum dijadikan recipe final</div>
        </div>
      ) : (
        <div style={{display:'flex',flexDirection:'column',gap:12}}>
          {recipes.map(r=>{
            const cats = parseCatatan(r.catatan||'')
            const isExp = !!expandedNotes[r.id]
            const isConfirm = confirmDel===r.id
            return (
              <div key={r.id} className="rnd-card">
                <div style={{padding:16,display:'flex',alignItems:'flex-start',gap:14}}>
                  <div style={{width:44,height:44,background:'var(--orange-dim)',border:'1px solid var(--orange-bd)',borderRadius:9,display:'flex',alignItems:'center',justifyContent:'center',fontFamily:'JetBrains Mono, monospace',fontSize:11,fontWeight:700,color:'var(--orange)',flexShrink:0}}>
                    {r.nama.split(' ').map((w:string)=>w[0]).join('').slice(0,2).toUpperCase()}
                  </div>
                  <div style={{flex:1}}>
                    <div style={{fontSize:14,fontWeight:600,color:'var(--text)',marginBottom:3}}>{r.nama}</div>
                    <div style={{fontSize:11.5,color:'var(--text-lt)',marginBottom:6}}>
                      {r.kategori} {r.chefPenanggung?`— Chef: ${r.chefPenanggung}`:''} — Iterasi ke-{r.iterasi||1}
                    </div>
                    <div style={{display:'flex',gap:5,flexWrap:'wrap'}}>
                      <span className="badge badge-orange">R&amp;D</span>
                      <span className="chip">{r.yieldTotal} {r.yieldSatuan}</span>
                      <span className="chip">{fmtRp(r.hppPerUnit)}/{r.yieldSatuan}</span>
                    </div>
                  </div>
                  <div style={{display:'flex',flexDirection:'column',gap:5,flexShrink:0}}>
                    <button className="btn btn-ghost btn-xs" onClick={()=>openEdit(r)}>Edit</button>
                    <button className="btn btn-success btn-xs" onClick={()=>handlePromote(r)}>Promosikan</button>
                    {isConfirm ? (
                      <div style={{display:'flex',gap:4}}>
                        <button className="btn btn-xs" style={{background:'var(--red)',color:'white',border:'none'}} onClick={()=>{ setConfirmDel(''); handleDelete() }} disabled={deleting}>{deleting?'...':'Ya'}</button>
                        <button className="btn btn-ghost btn-xs" onClick={()=>setConfirmDel('')}>Batal</button>
                      </div>
                    ) : (
                      <button className="btn btn-xs" style={{background:'var(--red-dim)',color:'var(--red)',border:'1px solid var(--red-bd)'}} onClick={()=>{ setEditId(r.id); setConfirmDel(r.id) }}>Hapus</button>
                    )}
                  </div>
                </div>

                {/* Stats */}
                <div className="rnd-costing">
                  {[
                    {val:fmtRp(r.hppTotal),lbl:'HPP Total'},
                    {val:fmtRp(r.hppPerUnit),lbl:`per ${r.yieldSatuan}`,orange:true},
                    {val:String(r.yieldTotal)+' '+r.yieldSatuan,lbl:'Yield'},
                    {val:String((r.items||[]).length)+' item',lbl:'Komposisi'},
                  ].map((s,i)=>(
                    <div className="rnd-stat" key={i}>
                      <span className="rnd-stat-val" style={s.orange?{color:'var(--orange)'}:{}}>{s.val}</span>
                      <span className="rnd-stat-lbl">{s.lbl}</span>
                    </div>
                  ))}
                </div>

                {/* Catatan toggle */}
                <div onClick={()=>setExpandedNotes(prev=>({...prev,[r.id]:!prev[r.id]}))}
                  style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'10px 16px',borderTop:'1px solid var(--border)',background:'var(--surface3)',cursor:'pointer'}}
                  onMouseOver={e=>(e.currentTarget.style.background='var(--bg-input)')}
                  onMouseOut={e=>(e.currentTarget.style.background='var(--surface3)')}
                >
                  <div style={{display:'flex',alignItems:'center',gap:8}}>
                    <span style={{fontSize:9.5,fontWeight:700,letterSpacing:'.14em',textTransform:'uppercase',color:'var(--text-lt)'}}>Catatan Iterasi</span>
                    {cats.length>0 && <span className="badge badge-orange" style={{fontSize:9,padding:'1px 6px'}}>{cats.length}</span>}
                  </div>
                  <span style={{fontSize:11,color:'var(--text-lt)'}}>{isExp?'▲':'▼'}</span>
                </div>

                {isExp && (
                  <div style={{borderTop:'1px solid var(--border)',padding:'14px 16px',background:'var(--surface2)'}}>
                    {cats.length===0 ? (
                      <p style={{fontSize:12.5,color:'var(--text-lt)',marginBottom:12}}>Belum ada catatan.</p>
                    ) : (
                      <div style={{marginBottom:14,display:'flex',flexDirection:'column',gap:10}}>
                        {cats.map((c,i)=>(
                          <div key={i} style={{display:'flex',gap:12,alignItems:'flex-start'}}>
                            <div style={{flexShrink:0,minWidth:100}}>
                              <div style={{fontSize:10.5,color:'var(--text-lt)',fontFamily:'JetBrains Mono, monospace'}}>{fmtTs(c.ts)}</div>
                              {c.author && <div style={{fontSize:10,color:'var(--orange)',marginTop:1}}>{c.author.split('@')[0]}</div>}
                            </div>
                            <span style={{fontSize:12.5,color:'var(--text)',flex:1,lineHeight:1.5}}>{c.teks}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div style={{display:'flex',gap:8}}>
                      <input className="form-input" style={{flex:1,fontSize:12.5,padding:'7px 12px'}}
                        placeholder="Tambah catatan iterasi..."
                        value={noteDraft[r.id]||''}
                        onChange={e=>setNoteDraft(d=>({...d,[r.id]:e.target.value}))}
                        onKeyDown={e=>{ if(e.key==='Enter') handleAddNote(r) }}
                      />
                      <button className="btn btn-primary btn-sm" onClick={()=>handleAddNote(r)} disabled={savingNote===r.id||!(noteDraft[r.id]||'').trim()}>
                        {savingNote===r.id?'...':'Simpan'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Bottom actions */}
                <div style={{padding:'11px 16px',borderTop:'1px solid var(--border)',display:'flex',gap:8}}>
                  <button className="btn btn-success btn-sm" onClick={()=>handlePromote(r)}>Promosikan ke Final</button>
                  <button className="btn btn-ghost btn-sm" onClick={()=>openEdit(r)}>Edit Recipe</button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* FAB */}
      <Portal>
      <button className="fab" onClick={()=>{resetForm();setPanel(true)}}>+<span className="fab-label"> Tambah R&amp;D</span></button>
      </Portal>

      {/* Add/Edit Panel */}
      <Portal>
      {panel && (
        <div className="slide-overlay" onClick={()=>{setPanel(false);resetForm()}}>
          <div className="slide-panel" style={{maxWidth:620}} onClick={e=>e.stopPropagation()}>
            <div className="slide-panel-hdr">
              <span className="slide-panel-title">{editId?'Edit R&D Recipe':'Tambah R&D Recipe'}</span>
              <div style={{display:'flex',gap:8}}>
                {editId && <button className="btn btn-ghost btn-sm" onClick={()=>{const r=recipes.find(x=>x.id===editId);if(r)exportRndPdf(r)}}>Export PDF</button>}
                <button className="slide-close" onClick={()=>{setPanel(false);resetForm()}}>✕</button>
              </div>
            </div>
            <div className="slide-panel-body">
              <div className="form-row" style={{marginBottom:14}}>
                <div><label className="form-label">Nama R&amp;D *</label><input className="form-input" placeholder="cth. Wagyu Fusion" value={formNama} onChange={e=>setFormNama(e.target.value)}/></div>
                <div><label className="form-label">Kategori</label><select className="form-select" value={formKat} onChange={e=>setFormKat(e.target.value)}>{katList.map(k=><option key={k}>{k}</option>)}</select></div>
              </div>
              <div className="form-row" style={{marginBottom:14}}>
                <div><label className="form-label">Chef PJ</label><input className="form-input" placeholder="Nama chef" value={formChef} onChange={e=>setFormChef(e.target.value)}/></div>
                <div><label className="form-label">Iterasi ke-</label><input className="form-input" type="text" inputMode="numeric" placeholder="1" value={formIter} onChange={e=>setFormIter(e.target.value)}/></div>
              </div>

              {/* Items lookup */}
              <div style={{marginBottom:14}}>
                <label className="form-label">Item (Bahan atau Recipe)</label>
                <div style={{position:'relative'}}>
                  <input ref={searchRef} className="form-input" placeholder="Cari bahan atau recipe..."
                    value={search} onChange={e=>{setSearch(e.target.value);setShowDD(true)}}
                    onFocus={()=>setShowDD(true)} onBlur={()=>setTimeout(()=>setShowDD(false),200)}
                    style={{borderColor:showDD&&search?'var(--orange)':undefined}}
                  />
                  {showDDContent && (
                    <div style={{position:'absolute',top:'calc(100% + 4px)',left:0,right:0,background:'var(--surface2)',border:'1px solid var(--border2)',borderRadius:'var(--r9)',boxShadow:'var(--shadow-lg)',zIndex:300,overflow:'hidden',maxHeight:260,overflowY:'auto'}}>
                      {ddBahan.length>0&&<><div style={{padding:'5px 12px 3px',fontSize:9,fontWeight:700,letterSpacing:'.16em',textTransform:'uppercase',color:'var(--text-lt)',background:'var(--surface3)'}}>Bahan</div>
                        {ddBahan.map(b=>(
                          <div key={b.id} onMouseDown={()=>addItem('bahan',b)} style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'9px 12px',borderBottom:'1px solid var(--border)',cursor:'pointer'}}
                            onMouseOver={e=>(e.currentTarget.style.background='var(--orange-dim)')} onMouseOut={e=>(e.currentTarget.style.background='transparent')}>
                            <div><div style={{display:'flex',alignItems:'center',gap:6}}><span style={{fontSize:12.5,fontWeight:500,color:'var(--text)'}}>{b.nama}</span><span style={{...BADGE_BAHAN,padding:'1px 6px',borderRadius:4,fontSize:9,fontWeight:600}}>Bahan</span></div><div style={{fontSize:10.5,color:'var(--text-lt)',marginTop:1}}>{fmtRp(b.hargaSatuan)}/{b.satuan}</div></div>
                          </div>
                        ))}</>}
                      {ddRecipes.length>0&&<><div style={{padding:'5px 12px 3px',fontSize:9,fontWeight:700,letterSpacing:'.16em',textTransform:'uppercase',color:'var(--text-lt)',background:'var(--surface3)'}}>Recipe Final</div>
                        {ddRecipes.map(r=>(
                          <div key={r.id} onMouseDown={()=>addItem('recipe',r)} style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'9px 12px',borderBottom:'1px solid var(--border)',cursor:'pointer'}}
                            onMouseOver={e=>(e.currentTarget.style.background='var(--orange-dim)')} onMouseOut={e=>(e.currentTarget.style.background='transparent')}>
                            <div><div style={{display:'flex',alignItems:'center',gap:6}}><span style={{fontSize:12.5,fontWeight:500,color:'var(--text)'}}>{r.nama}</span><span style={{...BADGE_RECIPE,padding:'1px 6px',borderRadius:4,fontSize:9,fontWeight:600}}>Recipe</span></div><div style={{fontSize:10.5,color:'var(--text-lt)',marginTop:1}}>HPP {fmtRp(r.hppPerUnit)}/{r.yieldSatuan}</div></div>
                          </div>
                        ))}</>}
                    </div>
                  )}
                </div>
                {items.length>0&&(
                  <div style={{border:'1px solid var(--border)',borderRadius:'var(--r9)',overflow:'hidden',marginTop:10}}>
                    <div style={{display:'grid',gridTemplateColumns:'1fr 110px 100px 24px',gap:6,padding:'6px 14px',background:'var(--surface3)'}}>
                      {['Item','Qty','Subtotal',''].map((h,i)=><span key={i} style={{fontSize:8.5,fontWeight:700,letterSpacing:'.14em',textTransform:'uppercase',color:'var(--text-lt)',textAlign:i>0?'right':'left'}}>{h}</span>)}
                    </div>
                    {items.map((it,i)=>(
                      <div key={i} style={{display:'grid',gridTemplateColumns:'1fr 110px 100px 24px',gap:6,padding:'9px 14px',borderBottom:i<items.length-1?'1px solid var(--border)':'none',alignItems:'center'}}>
                        <div>
                          <div style={{display:'flex',alignItems:'center',gap:6}}>
                            <span style={{width:6,height:6,borderRadius:'50%',background:it.type==='bahan'?DOT_BAHAN:DOT_RECIPE,flexShrink:0}}/>
                            <span style={{fontSize:12.5,fontWeight:500,color:'var(--text)'}}>{it.nama}</span>
                          </div>
                          <div style={{fontSize:10,color:'var(--text-lt)',marginTop:1,paddingLeft:12}}>{fmtRp(it.hargaPerUnit)}/{it.satuan}</div>
                        </div>
                        {editIdx===i ? (
                          <input autoFocus type="text" inputMode="decimal" value={editQty}
                            onChange={e=>setEditQty(e.target.value)} onBlur={()=>commitEdit(i)}
                            onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();commitEdit(i)}if(e.key==='Escape')setEditIdx(null)}}
                            style={{fontFamily:'JetBrains Mono, monospace',fontSize:12,textAlign:'right',width:'100%',background:'white',border:'1px solid var(--orange)',borderRadius:5,padding:'4px 8px',outline:'none',boxShadow:'0 0 0 3px rgba(228,84,12,.12)'}}/>
                        ) : (
                          <span onClick={()=>startEdit(i)} style={{fontFamily:'JetBrains Mono, monospace',fontSize:12,color:'var(--text-md)',textAlign:'right',cursor:'text',padding:'4px 8px',borderRadius:5,display:'block',border:'1px solid transparent'}}
                            onMouseOver={e=>{e.currentTarget.style.borderColor='var(--border2)';e.currentTarget.style.background='white'}}
                            onMouseOut={e=>{e.currentTarget.style.borderColor='transparent';e.currentTarget.style.background='transparent'}}
                          >{it.qty} {it.satuan}</span>
                        )}
                        <span style={{fontFamily:'JetBrains Mono, monospace',fontSize:12,fontWeight:600,textAlign:'right'}}>{fmtRp(it.subtotal)}</span>
                        <button onClick={()=>removeItem(i)} style={{background:'none',border:'none',cursor:'pointer',color:'var(--text-lt)',fontSize:13,textAlign:'center'}}>✕</button>
                      </div>
                    ))}
                    <div style={{display:'grid',gridTemplateColumns:'1fr 110px 100px 24px',gap:6,padding:'10px 14px',background:'var(--surface3)',borderTop:'2px solid var(--border2)',alignItems:'center'}}>
                      <span style={{fontSize:12,fontWeight:600,color:'var(--text-md)'}}>Total HPP</span>
                      <span/><span style={{fontFamily:'JetBrains Mono, monospace',fontSize:13,fontWeight:700,color:'var(--orange)',textAlign:'right'}}>{fmtRp(hppTotal)}</span><span/>
                    </div>
                  </div>
                )}
              </div>

              {/* Yield */}
              <div style={{background:'var(--surface3)',border:'1px solid var(--border)',borderRadius:'var(--r9)',padding:'14px 16px',marginBottom:14}}>
                <label className="form-label" style={{marginBottom:10}}>Yield &amp; Porsi</label>
                <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:hppTotal>0?10:0}}>
                  <div style={{flex:1,fontFamily:'JetBrains Mono, monospace',fontSize:14,fontWeight:600,color:'var(--text-md)',padding:'8px 12px',background:'var(--surface2)',border:'1px solid var(--border)',borderRadius:'var(--r9)'}}>
                    HPP: {fmtRp(hppTotal)}
                  </div>
                  <span style={{fontSize:18,color:'var(--text-lt)'}}>÷</span>
                  <div style={{flex:1,display:'flex',gap:6}}>
                    <input className="form-input" type="text" inputMode="decimal" placeholder="1" value={yieldStr} onChange={e=>setYieldStr(e.target.value)} style={{borderColor:'var(--orange)'}}/>
                    <select className="form-select" style={{width:90}} value={yieldSat} onChange={e=>setYieldSat(e.target.value as typeof YIELD_SATUAN[number])}>
                      {YIELD_SATUAN.map(s=><option key={s}>{s}</option>)}
                    </select>
                  </div>
                </div>
                {hppTotal>0&&yieldVal>0&&(
                  <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10}}>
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
                <label className="form-label">Catatan Iterasi</label>
                <textarea className="form-input" rows={3} placeholder="Catatan hasil eksperimen, perubahan yang perlu dicoba, dsb..."
                  value={formCatatan} onChange={e=>setFormCatatan(e.target.value)}
                  style={{resize:'vertical',minHeight:72}}
                />
              </div>

              {/* Promote zone */}
              {editId && (
                <div style={{background:'var(--green-dim)',border:'1px solid var(--green-bd)',borderRadius:'var(--r9)',padding:'14px 16px',marginBottom:14}}>
                  <p style={{fontSize:12.5,fontWeight:600,color:'var(--green)',marginBottom:4}}>Terima & Pindahkan ke Recipe</p>
                  <p style={{fontSize:12,color:'var(--text-lt)',marginBottom:10}}>Recipe ini akan dipindahkan ke halaman Recipe dan bisa dipakai di Menu.</p>
                  <button className="btn btn-success btn-sm" style={{width:'100%'}} onClick={async()=>{
                    const r = recipes.find(x=>x.id===editId)
                    if(r){ await handlePromote(r); setPanel(false); resetForm() }
                  }}>✓ Terima & Pindahkan ke Recipe Final</button>
                </div>
              )}

              {editId&&(
                <div style={{marginTop:8,paddingTop:20,borderTop:'1px solid var(--border)'}}>
                  {!confirmDel ? (
                    <button className="btn btn-sm" style={{background:'var(--red-dim)',color:'var(--red)',border:'1px solid var(--red-bd)',width:'100%'}} onClick={()=>setConfirmDel(editId||'')}>Hapus R&amp;D Ini</button>
                  ) : (
                    <div style={{background:'var(--red-dim)',border:'1px solid var(--red-bd)',borderRadius:'var(--r9)',padding:'14px 16px'}}>
                      <p style={{fontSize:13,fontWeight:600,color:'var(--red)',marginBottom:4}}>Yakin hapus "{formNama}"?</p>
                      <p style={{fontSize:12,color:'var(--text-lt)',marginBottom:12}}>Data dihapus permanen.</p>
                      <div style={{display:'flex',gap:8}}>
                        <button className="btn btn-ghost btn-sm" style={{flex:1}} onClick={()=>setConfirmDel('')}>Batal</button>
                        <button className="btn btn-sm" style={{flex:1,background:'var(--red)',color:'white',border:'none'}} onClick={handleDelete} disabled={deleting}>{deleting?'Menghapus...':'Ya, Hapus'}</button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="slide-panel-footer">
              <button className="btn btn-ghost btn-sm" onClick={()=>{setPanel(false);resetForm()}}>Batal</button>
              <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>{saving?'Menyimpan...':editId?'Simpan Perubahan':'Simpan R&D'}</button>
            </div>
          </div>
        </div>
      )}
      </Portal>
    </div>
  )
}

// ─── PDF EXPORT ──────────────────────────────────────────────
function exportRndPdf(recipe: Recipe) {
  const doc = new jsPDF()

  doc.setFillColor(12,12,12); doc.rect(0,0,210,22,'F')
  doc.addImage(NASHTY_LOGO_B64,'PNG',3,1,20,20)
  doc.setTextColor(228,84,12); doc.setFontSize(14); doc.setFont('helvetica','bold')
  doc.text('NASHTY COST SYSTEM',27,10)
  doc.setFontSize(9); doc.setFont('helvetica','normal'); doc.setTextColor(255,255,255)
  doc.text('R&D Recipe Report',27,16)
  doc.text(new Date().toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'}),155,16)

  doc.setTextColor(24,18,10); doc.setFontSize(18); doc.setFont('helvetica','bold')
  doc.text(recipe.nama,14,34)
  doc.setFontSize(10); doc.setFont('helvetica','normal'); doc.setTextColor(156,143,132)
  doc.text(`${recipe.kategori}  |  Iterasi ke-${recipe.iterasi||1}  |  Chef: ${recipe.chefPenanggung||'—'}`,14,41)

  const boxes = [
    {label:'HPP Total',    val:`Rp ${Math.round(recipe.hppTotal).toLocaleString('id-ID')}`},
    {label:'HPP/'+recipe.yieldSatuan, val:`Rp ${Math.round(recipe.hppPerUnit).toLocaleString('id-ID')}`},
    {label:'Yield',        val:`${recipe.yieldTotal} ${recipe.yieldSatuan}`},
    {label:'Jumlah Item',  val:`${(recipe.items||[]).length} item`},
  ]
  let bx=14
  boxes.forEach(b=>{
    doc.setFillColor(240,237,232); doc.roundedRect(bx,47,44,16,2,2,'F')
    doc.setFontSize(7); doc.setTextColor(156,143,132); doc.setFont('helvetica','normal')
    doc.text(b.label.toUpperCase(),bx+2,53)
    doc.setFontSize(9); doc.setFont('helvetica','bold'); doc.setTextColor(24,18,10)
    doc.text(b.val,bx+2,59); bx+=46
  })

  autoTable(doc,{
    startY:70,
    head:[['Item','Tipe','Qty','Satuan','Harga/unit','Subtotal']],
    body:(recipe.items||[]).map(i=>[
      i.nama,
      i.type==='bahan'?'Bahan':'Recipe',
      String(i.qty),i.satuan,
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

  // Catatan
  if (recipe.catatan) {
    const afterTable = (doc as jsPDF & {lastAutoTable:{finalY:number}}).lastAutoTable.finalY+8
    doc.setFontSize(10); doc.setFont('helvetica','bold'); doc.setTextColor(24,18,10)
    doc.text('Catatan Iterasi',14,afterTable)
    doc.setFontSize(9); doc.setFont('helvetica','normal'); doc.setTextColor(80,70,60)
    const lines = doc.splitTextToSize(recipe.catatan, 180)
    doc.text(lines,14,afterTable+6)
  }

  const pH=doc.internal.pageSize.height
  doc.setFillColor(240,237,232); doc.rect(0,pH-12,210,12,'F')
  doc.setFontSize(7); doc.setTextColor(156,143,132); doc.setFont('helvetica','normal')
  doc.text('Nashty Cost System — R&D Internal',14,pH-5)
  doc.text(`Dicetak: ${new Date().toLocaleString('id-ID')}`,150,pH-5)
  doc.save(`rnd-${recipe.nama.toLowerCase().replace(/\s+/g,'-')}.pdf`)
  toast.success('PDF berhasil diexport')
}
