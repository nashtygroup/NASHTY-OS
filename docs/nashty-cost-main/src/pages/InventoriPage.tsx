import { useEffect, useMemo, useState } from 'react'
import { BahanService, InventoriService } from '@/lib/services'
import type { Bahan, InventoriLog } from '@/types'
import toast from 'react-hot-toast'

type StockAction = 'masuk' | 'keluar' | 'adjust'

export default function InventoriPage() {
  const [bahan, setBahan] = useState<Bahan[]>([])
  const [logs, setLogs] = useState<InventoriLog[]>([])
  const [bahanId, setBahanId] = useState('')
  const [action, setAction] = useState<StockAction>('masuk')
  const [quantity, setQuantity] = useState('')
  const [notes, setNotes] = useState('')
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => BahanService.subscribe(setBahan), [])
  useEffect(() => InventoriService.subscribe(setLogs), [])

  const selected = bahan.find(item => item.id === bahanId)
  const lowStock = bahan.filter(item => item.stokMin > 0 && item.stok <= item.stokMin).length
  const filteredLogs = useMemo(() => {
    const query = search.trim().toLowerCase()
    return query ? logs.filter(log => log.bahanNama.toLowerCase().includes(query)) : logs
  }, [logs, search])

  const resetForm = () => {
    setQuantity('')
    setNotes('')
  }

  const submit = async () => {
    const qty = Number(quantity)
    if (!selected) {
      toast.error('Pilih bahan terlebih dahulu')
      return
    }
    if (!quantity.trim() || !Number.isFinite(qty) || qty < 0 || (action !== 'adjust' && qty === 0)) {
      toast.error(action === 'adjust' ? 'Stok baru tidak valid' : 'Jumlah harus lebih dari nol')
      return
    }
    if (action === 'keluar' && qty > selected.stok) {
      toast.error(`Stok ${selected.nama} hanya ${selected.stok} ${selected.satuan}`)
      return
    }

    setSaving(true)
    try {
      if (action === 'masuk') {
        await InventoriService.logMasuk(selected.id, selected.nama, qty, selected.satuan, notes)
      } else if (action === 'keluar') {
        await InventoriService.logKeluar(selected.id, selected.nama, qty, selected.satuan, notes)
      } else {
        await InventoriService.logAdjust(selected.id, selected.nama, qty, selected.satuan, notes)
      }
      toast.success('Stok berhasil diperbarui')
      resetForm()
    } catch (error) {
      console.error(error)
      toast.error('Gagal memperbarui stok')
    } finally {
      setSaving(false)
    }
  }

  const formatDate = (log: InventoriLog) =>
    log.createdAt.toDate?.().toLocaleString('id-ID', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }) ?? '—'

  return (
    <div className="page-enter" style={{display:'flex',flexDirection:'column',gap:16}}>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(170px,1fr))',gap:12}}>
        <div className="panel" style={{padding:16}}>
          <div style={{fontSize:11,color:'var(--text-lt)',textTransform:'uppercase',letterSpacing:'.08em'}}>Total Products</div>
          <div style={{fontSize:28,fontWeight:700,marginTop:5}}>{bahan.length}</div>
        </div>
        <div className="panel" style={{padding:16}}>
          <div style={{fontSize:11,color:'var(--text-lt)',textTransform:'uppercase',letterSpacing:'.08em'}}>Stok Rendah</div>
          <div style={{fontSize:28,fontWeight:700,marginTop:5,color:lowStock?'var(--danger)':'var(--green)'}}>{lowStock}</div>
        </div>
        <div className="panel" style={{padding:16}}>
          <div style={{fontSize:11,color:'var(--text-lt)',textTransform:'uppercase',letterSpacing:'.08em'}}>Pergerakan Stok</div>
          <div style={{fontSize:28,fontWeight:700,marginTop:5}}>{logs.length}</div>
        </div>
      </div>

      <div className="panel" style={{overflow:'hidden'}}>
        <div className="panel-hdr"><span className="panel-hdr-title">Catat Pergerakan Stok</span></div>
        <div style={{padding:16,display:'flex',flexWrap:'wrap',gap:10}}>
          <select className="form-input" value={bahanId} onChange={event=>setBahanId(event.target.value)} style={{flex:'2 1 220px'}}>
            <option value="">Pilih bahan...</option>
            {bahan.map(item => <option key={item.id} value={item.id}>{item.nama} — {item.stok} {item.satuan}</option>)}
          </select>
          <select className="form-input" value={action} onChange={event=>setAction(event.target.value as StockAction)} style={{flex:'1 1 150px'}}>
            <option value="masuk">Stok Masuk</option>
            <option value="keluar">Stok Keluar</option>
            <option value="adjust">Sesuaikan Stok</option>
          </select>
          <input
            className="form-input"
            type="number"
            min="0"
            step="any"
            placeholder={action === 'adjust' ? 'Stok baru' : 'Jumlah'}
            value={quantity}
            onChange={event=>setQuantity(event.target.value)}
            style={{flex:'1 1 140px'}}
          />
          <input
            className="form-input"
            placeholder="Catatan (opsional)"
            value={notes}
            onChange={event=>setNotes(event.target.value)}
            style={{flex:'2 1 280px'}}
          />
          <button className="btn btn-primary" onClick={submit} disabled={saving} style={{flex:'1 1 180px'}}>
            {saving ? 'Menyimpan...' : 'Simpan Pergerakan'}
          </button>
        </div>
        {selected && (
          <div style={{padding:'0 16px 16px',fontSize:12,color:'var(--text-lt)'}}>
            Stok saat ini: <strong style={{color:'var(--text)'}}>{selected.stok} {selected.satuan}</strong>
          </div>
        )}
      </div>

      <div className="table-card">
        <div className="table-toolbar">
          <input className="search-input" placeholder="Cari bahan..." value={search} onChange={event=>setSearch(event.target.value)}/>
          <span style={{fontSize:12,color:'var(--text-lt)',whiteSpace:'nowrap'}}>{filteredLogs.length} log</span>
        </div>
        {filteredLogs.length === 0 ? (
          <div style={{textAlign:'center',padding:'48px 20px'}}>
            <div style={{fontSize:14,fontWeight:600,marginBottom:6}}>Belum ada pergerakan stok</div>
            <div style={{fontSize:12,color:'var(--text-lt)'}}>Catat stok masuk, keluar, atau penyesuaian di atas.</div>
          </div>
        ) : (
          <table>
            <thead><tr><th>Bahan</th><th>Tipe</th><th style={{textAlign:'right'}}>Jumlah</th><th>Catatan</th><th>Oleh</th><th>Waktu</th></tr></thead>
            <tbody>
              {filteredLogs.map(log => (
                <tr key={log.id}>
                  <td style={{fontWeight:500}}>{log.bahanNama}</td>
                  <td><span className={`badge badge-${log.tipe === 'masuk' ? 'ok' : log.tipe === 'keluar' ? 'danger' : 'warn'}`}>{log.tipe.toUpperCase()}</span></td>
                  <td style={{textAlign:'right',fontFamily:'JetBrains Mono,monospace'}}>{log.qty} {log.satuan}</td>
                  <td style={{color:'var(--text-lt)'}}>{log.catatan || '—'}</td>
                  <td style={{color:'var(--text-lt)'}}>{log.createdBy || '—'}</td>
                  <td style={{fontSize:11,color:'var(--text-lt)'}}>{formatDate(log)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
