import Portal from '@/components/ui/Portal'
import { useEffect, useState } from 'react'
import { BahanService, RiwayatService } from '@/lib/services'
import { useAuth } from '@/context/AuthContext'
import type { Bahan, RiwayatHarga } from '@/types'
import { fmtRp } from '@/types'
import toast from 'react-hot-toast'

export default function RiwayatPage() {
  const { user }               = useAuth()
  const [bahan, setBahan]      = useState<Bahan[]>([])
  const [riwayat, setRiwayat]  = useState<RiwayatHarga[]>([])
  const [search, setSearch]    = useState('')
  const [showModal, setShowModal] = useState(false)
  const [updating, setUpdating]   = useState(false)

  const [formBahanId,  setFormBahanId]  = useState('')
  const [formHargaBaru, setFormHargaBaru] = useState('')
  const [formCatatan,  setFormCatatan]  = useState('')
  const [showBahanDD,  setShowBahanDD]  = useState(false)
  const [bahanSearch,  setBahanSearch]  = useState('')

  useEffect(() => BahanService.subscribe(setBahan), [])
  useEffect(() => RiwayatService.subscribe(setRiwayat), [])

  const filtered = search
    ? riwayat.filter(r => r.bahanNama.toLowerCase().includes(search.toLowerCase()))
    : riwayat

  const selectedBahan = bahan.find(b => b.id === formBahanId)
  const ddBahan = bahanSearch
    ? bahan.filter(b => b.nama.toLowerCase().includes(bahanSearch.toLowerCase()))
    : bahan.slice(0, 15)

  const resetModal = () => {
    setFormBahanId(''); setFormHargaBaru(''); setFormCatatan('')
    setBahanSearch(''); setShowBahanDD(false)
  }

  const handleUpdate = async () => {
    if (!formBahanId || !formHargaBaru) { toast.error('Pilih bahan dan masukkan harga baru'); return }
    if (!selectedBahan) return
    setUpdating(true)
    try {
      const tid = toast.loading('Memperbarui harga & recalculate HPP...')
      await BahanService.updateHarga(
        formBahanId, selectedBahan.nama,
        selectedBahan.hargaBeli,
        parseFloat(formHargaBaru.replace(/[^0-9.]/g,'')) || 0,
        formCatatan,
        user?.displayName || user?.email || 'unknown'
      )
      toast.dismiss(tid)
      toast.success('Harga diperbarui — semua HPP dihitung ulang')
      setShowModal(false); resetModal()
    } catch(e) { console.error(e); toast.error('Gagal update harga') } finally { setUpdating(false) }
  }

  const fmtDate = (ts: { toDate?: ()=>Date } | undefined) => {
    if (!ts?.toDate) return '—'
    return ts.toDate().toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})
  }

  return (
    <div className="page-enter">
      <Portal>
      <button className="fab" onClick={()=>{resetModal();setShowModal(true)}}>+<span className="fab-label"> Update Harga</span></button>
      </Portal>

      <div className="table-card">
        <div className="table-toolbar">
          <input className="search-input" placeholder="Cari nama bahan..." value={search} onChange={e=>setSearch(e.target.value)}/>
          <span style={{fontSize:12,color:'var(--text-lt)',whiteSpace:'nowrap'}}>{filtered.length} log</span>
        </div>

        {filtered.length===0 ? (
          <div style={{textAlign:'center',padding:'48px 20px'}}>
            <div style={{fontSize:36,marginBottom:12,opacity:.3}}>📈</div>
            <div style={{fontSize:14,fontWeight:600,color:'var(--text)',marginBottom:6}}>Belum ada riwayat perubahan harga</div>
            <div style={{fontSize:12,color:'var(--text-lt)'}}>Update harga bahan untuk mulai mencatat riwayat</div>
          </div>
        ) : (
          <table>
            <thead><tr>
              <th>Bahan</th>
              <th style={{textAlign:'right'}}>Harga Lama</th>
              <th style={{textAlign:'right'}}>Harga Baru</th>
              <th style={{textAlign:'right'}}>Delta</th>
              <th>Catatan</th>
              <th>Diupdate oleh</th>
              <th>Waktu</th>
            </tr></thead>
            <tbody>
              {filtered.map(r=>{
                const naik = r.delta >= 0
                return (
                  <tr key={r.id} style={{cursor:'default'}}>
                    <td style={{fontWeight:500}}>{r.bahanNama}</td>
                    <td style={{textAlign:'right',fontFamily:'JetBrains Mono, monospace',fontSize:12,color:'var(--text-lt)'}}>{fmtRp(r.hargaLama)}</td>
                    <td style={{textAlign:'right',fontFamily:'JetBrains Mono, monospace',fontSize:12,fontWeight:600}}>{fmtRp(r.hargaBaru)}</td>
                    <td style={{textAlign:'right'}}>
                      <span style={{fontFamily:'JetBrains Mono, monospace',fontSize:12,fontWeight:600,color:naik?'var(--red)':'var(--green)'}}>
                        {naik?'+':''}{r.delta.toFixed(1)}%
                      </span>
                    </td>
                    <td style={{color:'var(--text-lt)',fontSize:12}}>{r.catatan||'—'}</td>
                    <td style={{color:'var(--text-lt)',fontSize:12}}>{r.updatedBy||'—'}</td>
                    <td style={{color:'var(--text-lt)',fontSize:11,fontFamily:'JetBrains Mono, monospace'}}>{fmtDate(r.createdAt as { toDate?: ()=>Date })}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Update Harga Modal */}
      <Portal>
      {showModal && (
        <div className="slide-overlay" onClick={()=>{setShowModal(false);resetModal()}}>
          <div className="slide-panel" style={{maxWidth:480}} onClick={e=>e.stopPropagation()}>
            <div className="slide-panel-hdr">
              <span className="slide-panel-title">Update Harga Bahan</span>
              <button className="slide-close" onClick={()=>{setShowModal(false);resetModal()}}>✕</button>
            </div>
            <div className="slide-panel-body">
              {/* Bahan picker */}
              <div style={{marginBottom:14}}>
                <label className="form-label">Pilih Bahan</label>
                <div style={{position:'relative'}}>
                  <input className="form-input" placeholder="Cari bahan..."
                    value={selectedBahan ? selectedBahan.nama : bahanSearch}
                    onChange={e=>{setBahanSearch(e.target.value);setFormBahanId('');setShowBahanDD(true)}}
                    onFocus={()=>setShowBahanDD(true)}
                    onBlur={()=>setTimeout(()=>setShowBahanDD(false),250)}
                    style={{borderColor:formBahanId?'var(--orange)':undefined}}
                  />
                  {showBahanDD && ddBahan.length > 0 && (
                    <div style={{position:'absolute',top:'calc(100% + 4px)',left:0,right:0,background:'var(--surface2)',border:'1px solid var(--border2)',borderRadius:'var(--r9)',boxShadow:'var(--shadow-lg)',zIndex:300,overflow:'hidden',maxHeight:220,overflowY:'auto'}}>
                      {ddBahan.map(b=>(
                        <div key={b.id} onMouseDown={()=>{setFormBahanId(b.id);setBahanSearch('');setShowBahanDD(false)}}
                          style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'9px 12px',borderBottom:'1px solid var(--border)',cursor:'pointer'}}
                          onMouseOver={e=>(e.currentTarget.style.background='var(--orange-dim)')}
                          onMouseOut={e=>(e.currentTarget.style.background='transparent')}
                        >
                          <span style={{fontSize:12.5,fontWeight:500}}>{b.nama}</span>
                          <span style={{fontFamily:'JetBrains Mono, monospace',fontSize:11,color:'var(--text-lt)'}}>{fmtRp(b.hargaBeli)}</span>
                        </div>
                      ))}
                      {ddBahan.length===0 && <div style={{padding:'10px 12px',fontSize:12.5,color:'var(--text-lt)'}}>Tidak ditemukan</div>}
                    </div>
                  )}
                </div>
              </div>

              {/* Harga info */}
              {selectedBahan && (
                <div style={{background:'var(--surface3)',border:'1px solid var(--border)',borderRadius:'var(--r9)',padding:'12px 14px',marginBottom:14}}>
                  <div style={{display:'flex',justifyContent:'space-between',fontSize:12.5,marginBottom:4}}>
                    <span style={{color:'var(--text-md)'}}>Harga beli saat ini</span>
                    <span style={{fontFamily:'JetBrains Mono, monospace',fontWeight:600}}>{fmtRp(selectedBahan.hargaBeli)}</span>
                  </div>
                  <div style={{display:'flex',justifyContent:'space-between',fontSize:12.5,marginBottom:4}}>
                    <span style={{color:'var(--text-md)'}}>Qty beli</span>
                    <span style={{fontFamily:'JetBrains Mono, monospace'}}>{selectedBahan.qtyBeli} {selectedBahan.satuan}</span>
                  </div>
                  <div style={{display:'flex',justifyContent:'space-between',fontSize:12.5}}>
                    <span style={{color:'var(--text-md)'}}>Harga bersih saat ini</span>
                    <span style={{fontFamily:'JetBrains Mono, monospace',fontWeight:600,color:'var(--orange)'}}>{fmtRp(selectedBahan.hargaSatuan)}/{selectedBahan.satuan}</span>
                  </div>
                </div>
              )}

              <div style={{marginBottom:14}}>
                <label className="form-label">Harga Beli Baru (Rp)</label>
                <input className="form-input" type="text" inputMode="numeric" placeholder="0"
                  value={formHargaBaru} onChange={e=>setFormHargaBaru(e.target.value.replace(/[^0-9]/g,''))}
                  style={{fontFamily:'JetBrains Mono, monospace',fontSize:15,fontWeight:600}}
                />
                {selectedBahan && formHargaBaru && (
                  <div style={{marginTop:6,fontSize:11.5}}>
                    {(() => {
                      const baru = parseFloat(formHargaBaru)||0
                      const lama = selectedBahan.hargaBeli
                      const delta = lama > 0 ? ((baru-lama)/lama*100) : 0
                      const naik  = delta >= 0
                      return <span style={{color:naik?'var(--red)':'var(--green)'}}>
                        {naik?'▲ Naik':'▼ Turun'} {Math.abs(delta).toFixed(1)}% dari {fmtRp(lama)}
                      </span>
                    })()}
                  </div>
                )}
              </div>

              <div style={{marginBottom:0}}>
                <label className="form-label">Catatan (opsional)</label>
                <input className="form-input" placeholder="cth. Kenaikan harga supplier Mei 2026" value={formCatatan} onChange={e=>setFormCatatan(e.target.value)}/>
              </div>

              <div className="alert alert-warning" style={{marginTop:14}}>
                ⚠️ Update ini akan otomatis menghitung ulang HPP semua recipe yang menggunakan bahan ini.
              </div>
            </div>
            <div className="slide-panel-footer">
              <button className="btn btn-ghost btn-sm" onClick={()=>{setShowModal(false);resetModal()}}>Batal</button>
              <button className="btn btn-primary btn-sm" onClick={handleUpdate} disabled={updating||!formBahanId||!formHargaBaru}>
                {updating?'Memperbarui...':'Update & Recalculate'}
              </button>
            </div>
          </div>
        </div>
      )}
      </Portal>
    </div>
  )
}
