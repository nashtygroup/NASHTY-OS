import Portal from '@/components/ui/Portal'
import { useEffect, useState } from 'react'
import { BahanService, KategoriService } from '@/lib/services'
import { useAuth } from '@/context/AuthContext'
import type { Bahan, Kategori } from '@/types'
import { fmtRp, hitungHargaBersih } from '@/types'
import toast from 'react-hot-toast'

const SATUAN_LIST = ['gr','kg','ml','liter','pcs','sdm','sdt','slice']

export default function BahanPage() {
  const { user }               = useAuth()
  const [bahan, setBahan]      = useState<Bahan[]>([])
  const [kategori, setKat]     = useState<Kategori[]>([])
  const [search, setSearch]    = useState('')
  const [tab, setTab]          = useState('all')
  const [panel, setPanel]      = useState(false)
  const [editId, setEditId]    = useState<string | null>(null)
  const [saving, setSaving]    = useState(false)
  const [deleting, setDeleting]= useState(false)
  const [confirmDel, setConfirmDel] = useState(false)

  const [form, setForm] = useState({
    nama:'', kategori:'', satuan:'gr',
    qtyBeli:'1', hargaBeli:'', yieldPct:'100',
    supplier:'',
  })

  useEffect(() => BahanService.subscribe(setBahan), [])
  useEffect(() => KategoriService.subscribeByGrup('bahan', setKat), [])

  const katList = kategori.length ? kategori.map(k=>k.nama) : ['Daging','Sayuran','Bumbu','Dairy','Seafood','Lainnya']
  const categories = ['all',...Array.from(new Set(bahan.map(b=>b.kategori)))]
  const hargaBeli   = parseFloat(form.hargaBeli)  || 0
  const qtyBeli     = parseFloat(form.qtyBeli)    || 1
  const yieldPct    = parseFloat(form.yieldPct)   || 100
  const hargaBersih = hitungHargaBersih(hargaBeli, qtyBeli, yieldPct/100)

  const resetForm = () => {
    setForm({ nama:'', kategori:katList[0]||'', satuan:'gr', qtyBeli:'1', hargaBeli:'', yieldPct:'100', supplier:'' })
    setEditId(null); setConfirmDel(false)
  }

  const openEdit = (b: Bahan) => {
    setForm({
      nama:b.nama, kategori:b.kategori, satuan:b.satuan,
      qtyBeli:String(b.qtyBeli), hargaBeli:String(b.hargaBeli),
      yieldPct:String(Math.round(b.yieldPct*100)),
      supplier:b.supplier||'',
    })
    setEditId(b.id); setConfirmDel(false); setPanel(true)
  }

  const handleSave = async () => {
    if (!form.nama.trim()) { toast.error('Nama bahan wajib diisi'); return }
    setSaving(true)
    try {
      const payload = {
        nama:form.nama.trim(), kategori:form.kategori, satuan:form.satuan,
        qtyBeli:parseFloat(form.qtyBeli)||1,
        hargaBeli:parseFloat(form.hargaBeli)||0,
        yieldPct:(parseFloat(form.yieldPct)||100)/100,
        supplier:form.supplier,
        hargaSatuan:hargaBersih,
        createdBy:user?.email||'',
      }
      if (editId) {
        const tid = toast.loading('Menyimpan & recalculate HPP...')
        await BahanService.update(editId, payload)
        toast.dismiss(tid)
        toast.success('Bahan diperbarui — semua HPP dihitung ulang')
      } else {
        await BahanService.add({ ...payload, stok: 0, stokMin: 0 })
        toast.success('Bahan disimpan')
      }
      setPanel(false); resetForm()
    } catch(e){ console.error(e); toast.error('Gagal menyimpan') } finally{ setSaving(false) }
  }

  const handleDelete = async () => {
    if (!editId) return
    setDeleting(true)
    try { await BahanService.delete(editId); toast.success('Bahan dihapus'); setPanel(false); resetForm() }
    catch{ toast.error('Gagal menghapus') } finally{ setDeleting(false) }
  }


  const [sortBy, setSortBy]     = useState<'nama'|'hargaSatuan'|'hargaBeli'|'yieldPct'>('nama')
  const [sortDir, setSortDir]   = useState<'asc'|'desc'>('asc')


  const filteredAndSorted = bahan
    .filter(b => tab==='all' || b.kategori===tab)
    .filter(b => !search || b.nama.toLowerCase().includes(search.toLowerCase()) || (b.supplier||'').toLowerCase().includes(search.toLowerCase()))
    .sort((a,b) => {
      let va: number|string = a[sortBy]
      let vb: number|string = b[sortBy]
      if (sortBy==='nama') { va=String(va).toLowerCase(); vb=String(vb).toLowerCase() }
      const dir = sortDir==='asc' ? 1 : -1
      return va < vb ? -dir : va > vb ? dir : 0
    })



  return (
    <div className="page-enter">
      <div className="table-card">
        <div className="table-toolbar">
          <input className="search-input" placeholder="Cari bahan..." value={search} onChange={e=>setSearch(e.target.value)} style={{flex:1,minWidth:0}}/>
          <div style={{display:'flex',alignItems:'center',gap:5,flexShrink:0}}>
            <span style={{fontSize:11,color:'var(--text-lt)',whiteSpace:'nowrap'}}>Kat.</span>
            <select className="select-sm" style={{height:32,padding:'0 8px',fontSize:12,minWidth:80,maxWidth:110}}
              value={tab} onChange={e=>setTab(e.target.value)}>
              {categories.map(c=><option key={c} value={c}>{c==='all'?'Semua':c}</option>)}
            </select>
          </div>
          <div style={{display:'flex',alignItems:'center',gap:5,flexShrink:0}}>
            <span style={{fontSize:11,color:'var(--text-lt)',whiteSpace:'nowrap'}}>Sort</span>
            <select className="select-sm" style={{height:32,padding:'0 8px',fontSize:12,minWidth:90,maxWidth:130}}
              value={`${sortBy}-${sortDir}`}
              onChange={e=>{
                const [col,dir] = e.target.value.split('-')
                setSortBy(col as typeof sortBy)
                setSortDir(dir as 'asc'|'desc')
              }}>
              <option value="nama-asc">Nama A–Z</option>
              <option value="nama-desc">Nama Z–A</option>
              <option value="hargaSatuan-desc">Harga ↓</option>
              <option value="hargaSatuan-asc">Harga ↑</option>
              <option value="hargaBeli-desc">Beli ↓</option>
              <option value="hargaBeli-asc">Beli ↑</option>
              <option value="yieldPct-asc">Yield ↓</option>
              <option value="yieldPct-desc">Yield ↑</option>
            </select>
          </div>
        </div>

        {filteredAndSorted.length===0 ? (
          <div style={{textAlign:'center',padding:'48px 20px'}}>
            <div style={{fontSize:36,marginBottom:12,opacity:.3}}>🗃</div>
            <div style={{fontSize:14,fontWeight:600,color:'var(--text)',marginBottom:6}}>
              {search?'Tidak ada bahan yang cocok': 'Belum ada bahan'}
            </div>
            {!search && <button className="btn btn-primary btn-sm" style={{marginTop:12}} onClick={()=>{resetForm();setPanel(true)}}>+ Tambah Bahan</button>}
          </div>
        ) : (
          <>
            <table>
              <thead><tr>
                <th>Nama Bahan</th>
                <th>Kategori</th>
                <th style={{textAlign:'right'}}>Harga Beli</th>
                <th style={{textAlign:'right'}}>Qty Beli</th>
                <th style={{textAlign:'right'}}>Yield</th>
                <th style={{textAlign:'right'}}>Harga/unit</th>
              </tr></thead>
              <tbody>
                {filteredAndSorted.map(b=>(
                  <tr key={b.id} onClick={()=>openEdit(b)}>
                    <td style={{fontWeight:500}}>
                      {b.nama}
                      {b.supplier && <div style={{fontSize:10.5,color:'var(--text-lt)',marginTop:1}}>{b.supplier}</div>}
                    </td>
                    <td style={{color:'var(--text-lt)'}}>{b.kategori}</td>
                    <td style={{textAlign:'right',fontFamily:'JetBrains Mono, monospace',fontSize:12}}>{fmtRp(b.hargaBeli)}</td>
                    <td style={{textAlign:'right',fontFamily:'JetBrains Mono, monospace',fontSize:12,color:'var(--text-md)'}}>{b.qtyBeli} {b.satuan}</td>
                    <td style={{textAlign:'right',fontFamily:'JetBrains Mono, monospace',fontSize:12,color:b.yieldPct<1?'var(--orange)':'var(--text-lt)'}}>{Math.round(b.yieldPct*100)}%</td>
                    <td style={{textAlign:'right',fontFamily:'JetBrains Mono, monospace',fontSize:12,fontWeight:600,color:'var(--orange)'}}>
                      {fmtRp(b.hargaSatuan)}<span style={{fontSize:9,color:'var(--text-lt)',fontWeight:400}}>/{b.satuan}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {/* Footer info */}
            <div style={{padding:'9px 16px',background:'var(--surface3)',borderTop:'1px solid var(--border)',display:'flex',justifyContent:'space-between',alignItems:'center'}}>
              <span style={{fontSize:11.5,color:'var(--text-lt)'}}>{filteredAndSorted.length} dari {bahan.length} bahan{tab!=='all'?` · ${tab}`:''}</span>
              <span style={{fontSize:11,color:'var(--text-lt)'}}>
                {sortBy==='nama'?`Nama ${sortDir==='asc'?'A–Z':'Z–A'}`:sortBy==='hargaSatuan'?`Harga/unit ${sortDir==='desc'?'Tertinggi':'Terendah'}`:sortBy==='hargaBeli'?`Harga Beli ${sortDir==='desc'?'Tertinggi':'Terendah'}`:`Yield ${sortDir==='desc'?'Tertinggi':'Terendah'}`}
              </span>
            </div>
          </>
        )}
      </div>

      <Portal>
        <button className="fab" onClick={()=>{resetForm();setPanel(true)}}>+<span className="fab-label"> Tambah Bahan</span></button>
      </Portal>

      <Portal>
      {panel && (
        <div className="slide-overlay" onClick={()=>{setPanel(false);resetForm()}}>
          <div className="slide-panel" style={{maxWidth:580}} onClick={e=>e.stopPropagation()}>
            <div className="slide-panel-hdr">
              <span className="slide-panel-title">{editId?'Edit Bahan':'Tambah Bahan Baru'}</span>
              <button className="slide-close" onClick={()=>{setPanel(false);resetForm()}}>✕</button>
            </div>
            <div className="slide-panel-body">
              <div className="form-row" style={{marginBottom:14}}>
                <div><label className="form-label">Nama Bahan *</label><input className="form-input" placeholder="cth. Daging Wagyu" value={form.nama} onChange={e=>setForm(f=>({...f,nama:e.target.value}))}/></div>
                <div><label className="form-label">Kategori</label>
                  <select className="form-select" value={form.kategori} onChange={e=>setForm(f=>({...f,kategori:e.target.value}))}>
                    {katList.map(k=><option key={k}>{k}</option>)}
                  </select>
                </div>
              </div>
              <div className="form-row" style={{marginBottom:14}}>
                <div><label className="form-label">Satuan</label>
                  <select className="form-select" value={form.satuan} onChange={e=>setForm(f=>({...f,satuan:e.target.value}))}>
                    {SATUAN_LIST.map(s=><option key={s}>{s}</option>)}
                  </select>
                </div>
                <div><label className="form-label">Supplier</label><input className="form-input" placeholder="Nama supplier" value={form.supplier} onChange={e=>setForm(f=>({...f,supplier:e.target.value}))}/></div>
              </div>

              {/* Harga & Yield box */}
              <div style={{background:'var(--surface3)',border:'1px solid var(--border)',borderRadius:'var(--r9)',padding:'14px 16px',marginBottom:14}}>
                <div style={{fontSize:9.5,fontWeight:700,letterSpacing:'.14em',textTransform:'uppercase',color:'var(--text-lt)',marginBottom:12}}>Harga &amp; Yield</div>
                <div className="form-row-3" style={{marginBottom:12}}>
                  <div><label className="form-label">Harga Beli (Rp)</label><input className="form-input" type="text" inputMode="numeric" placeholder="0" value={form.hargaBeli} onChange={e=>setForm(f=>({...f,hargaBeli:e.target.value.replace(/[^0-9.]/g,'')}))} /></div>
                  <div><label className="form-label">Qty Beli ({form.satuan})</label><input className="form-input" type="text" inputMode="decimal" placeholder="1" value={form.qtyBeli} onChange={e=>setForm(f=>({...f,qtyBeli:e.target.value}))}/></div>
                  <div>
                    <label className="form-label">Yield / Usable (%)</label>
                    <input className="form-input" type="text" inputMode="numeric" placeholder="100" value={form.yieldPct} onChange={e=>setForm(f=>({...f,yieldPct:e.target.value}))}/>
                    <div className="form-hint">100% = tidak ada susut</div>
                  </div>
                </div>
                {/* Preview */}
                <div style={{background:'var(--surface2)',border:'1px solid var(--orange-bd)',borderRadius:'var(--r9)',padding:'10px 14px',display:'flex',alignItems:'center',justifyContent:'space-between'}}>
                  <div>
                    <div style={{fontSize:9.5,fontWeight:700,letterSpacing:'.12em',textTransform:'uppercase',color:'var(--text-lt)',marginBottom:2}}>Harga Bersih / {form.satuan}</div>
                    <div style={{fontSize:10,color:'var(--text-lt)'}}>{fmtRp(hargaBeli)} ÷ {qtyBeli} {form.satuan} × {yieldPct}% yield</div>
                  </div>
                  <div style={{fontFamily:'JetBrains Mono, monospace',fontSize:20,fontWeight:700,color:'var(--orange)'}}>{fmtRp(hargaBersih)}</div>
                </div>
              </div>


              {editId && (
                <div style={{marginTop:24,paddingTop:20,borderTop:'1px solid var(--border)'}}>
                  {!confirmDel ? (
                    <button className="btn btn-sm" style={{background:'var(--red-dim)',color:'var(--red)',border:'1px solid var(--red-bd)',width:'100%'}} onClick={()=>setConfirmDel(true)}>Hapus Bahan Ini</button>
                  ) : (
                    <div style={{background:'var(--red-dim)',border:'1px solid var(--red-bd)',borderRadius:'var(--r9)',padding:'14px 16px'}}>
                      <p style={{fontSize:13,fontWeight:600,color:'var(--red)',marginBottom:4}}>Yakin hapus "{form.nama}"?</p>
                      <p style={{fontSize:12,color:'var(--text-lt)',marginBottom:12}}>Recipe yang menggunakannya tidak ikut terhapus.</p>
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
              <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>{saving?'Menyimpan...':editId?'Simpan Perubahan':'Simpan Bahan'}</button>
            </div>
          </div>
        </div>
      )}
      </Portal>
    </div>
  )
}
