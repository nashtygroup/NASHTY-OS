import { useState, useRef } from 'react'
import type { Bahan, IngredientLine } from '@/types'
import { fmtRp } from '@/types'

interface Props {
  bahan: Bahan[]
  ingredients: IngredientLine[]
  onChange: (list: IngredientLine[]) => void
}

export default function IngredientBuilder({ bahan, ingredients, onChange }: Props) {
  const [search, setSearch]         = useState('')
  const [qtyStr, setQtyStr]         = useState('1')
  const [showDD, setShowDD]         = useState(false)
  const [selected, setSelected]     = useState<Bahan | null>(null)
  const [editIdx, setEditIdx]       = useState<number | null>(null)
  const [editQtyStr, setEditQtyStr] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const qty = parseFloat(qtyStr) || 0
  const filtered = search.trim()
    ? bahan.filter(b => b.nama.toLowerCase().includes(search.toLowerCase()))
    : bahan.slice(0, 8)

  const add = () => {
    if (!selected || qty <= 0) return
    onChange([...ingredients, {
      bahanId: selected.id, bahanNama: selected.nama, satuan: selected.satuan,
      qty, hargaSatuan: selected.hargaSatuan, subtotal: qty * selected.hargaSatuan,
    }])
    setSelected(null); setSearch(''); setQtyStr('1')
    inputRef.current?.focus()
  }

  const remove = (idx: number) => {
    if (editIdx === idx) setEditIdx(null)
    onChange(ingredients.filter((_, i) => i !== idx))
  }

  const startEdit = (idx: number) => { setEditIdx(idx); setEditQtyStr(String(ingredients[idx].qty)) }
  const commitEdit = (idx: number) => {
    const newQty = parseFloat(editQtyStr)
    if (!isNaN(newQty) && newQty > 0)
      onChange(ingredients.map((ing, i) => i === idx ? { ...ing, qty: newQty, subtotal: newQty * ing.hargaSatuan } : ing))
    setEditIdx(null)
  }

  const total = ingredients.reduce((s, i) => s + i.subtotal, 0)

  return (
    <div>
      <div className="ingredient-add-row" style={{ display:'flex', gap:8, marginBottom:12, alignItems:'flex-end' }}>
        <div style={{ flex:1, position:'relative' }}>
          <label className="form-label">Nama Bahan</label>
          <input ref={inputRef} className="form-input" placeholder="Ketik nama bahan..."
            value={selected ? selected.nama : search}
            onChange={e => { setSearch(e.target.value); setSelected(null); setShowDD(true) }}
            onFocus={() => setShowDD(true)}
            onBlur={() => setTimeout(() => setShowDD(false), 180)}
          />
          {showDD && filtered.length > 0 && (
            <div className="autosuggest-dropdown">
              {filtered.map(b => (
                <div key={b.id} className="autosuggest-item" onMouseDown={() => { setSelected(b); setSearch(''); setShowDD(false) }}>
                  <span style={{ fontWeight:500 }}>{b.nama}</span>
                  <span className="autosuggest-item-price">{fmtRp(b.hargaSatuan)}/{b.satuan}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ width:90 }}>
          <label className="form-label">Qty ({selected?.satuan||'—'})</label>
          <input className="form-input" type="text" inputMode="decimal" placeholder="0" value={qtyStr}
            onChange={e => setQtyStr(e.target.value)} onKeyDown={e => { if (e.key==='Enter') add() }}/>
        </div>
        <div style={{ width:110 }}>
          <label className="form-label">Subtotal</label>
          <div className="form-input" style={{ background:'var(--bg-alt)', color:'var(--orange)', fontFamily:'JetBrains Mono, monospace', fontSize:12, fontWeight:600 }}>
            {selected ? fmtRp(qty * selected.hargaSatuan) : '—'}
          </div>
        </div>
        <button className="btn btn-primary btn-sm" style={{ flexShrink:0 }} onClick={add} disabled={!selected||qty<=0}>+ Tambah</button>
      </div>

      {ingredients.length > 0 && (
        <div style={{ border:'1px solid var(--border)', borderRadius:'var(--r-sm)', overflow:'hidden' }}>
          <div style={{ background:'var(--bg-alt)', padding:'7px 14px', display:'grid', gridTemplateColumns:'1fr 130px 100px 28px', gap:8 }}>
            {['Bahan','Qty','Subtotal',''].map((h,i) => (
              <span key={i} style={{ fontSize:8.5, fontWeight:700, letterSpacing:'.15em', textTransform:'uppercase', color:'var(--text-lt)', textAlign:i>0?'right':'left' }}>{h}</span>
            ))}
          </div>
          {ingredients.map((ing, i) => (
            <div key={i} style={{ display:'grid', gridTemplateColumns:'1fr 130px 100px 28px', alignItems:'center', gap:8, padding:'8px 14px', borderBottom:i<ingredients.length-1?'1px solid var(--border)':'none' }}>
              <span style={{ fontSize:12.5, color:'var(--text)', fontWeight:450 }}>{ing.bahanNama}</span>
              {editIdx === i ? (
                <input autoFocus type="text" inputMode="decimal" value={editQtyStr}
                  onChange={e => setEditQtyStr(e.target.value)}
                  onBlur={() => commitEdit(i)}
                  onKeyDown={e => { if (e.key==='Enter'){e.preventDefault();commitEdit(i)} if(e.key==='Escape')setEditIdx(null) }}
                  style={{ fontFamily:'JetBrains Mono, monospace', fontSize:12, textAlign:'right', width:'100%', background:'white', border:'1px solid var(--orange)', borderRadius:5, padding:'4px 8px', outline:'none', boxShadow:'0 0 0 3px rgba(228,84,12,.12)', color:'var(--text)' }}
                />
              ) : (
                <span onClick={() => startEdit(i)} title="Klik untuk ubah qty"
                  style={{ fontFamily:'JetBrains Mono, monospace', fontSize:12, color:'var(--text-md)', textAlign:'right', cursor:'text', padding:'4px 8px', borderRadius:5, display:'block', border:'1px solid transparent', transition:'all .1s' }}
                  onMouseOver={e => { e.currentTarget.style.borderColor='var(--border-md)'; e.currentTarget.style.background='white' }}
                  onMouseOut={e  => { e.currentTarget.style.borderColor='transparent';     e.currentTarget.style.background='transparent' }}
                >
                  {ing.qty} {ing.satuan}
                </span>
              )}
              <span style={{ fontFamily:'JetBrains Mono, monospace', fontSize:12, fontWeight:600, color:'var(--text)', textAlign:'right' }}>{fmtRp(ing.subtotal)}</span>
              <button onClick={() => remove(i)} style={{ background:'none', border:'none', cursor:'pointer', color:'var(--text-lt)', fontSize:13, padding:'0 4px', textAlign:'center' }}>✕</button>
            </div>
          ))}
          <div style={{ padding:'10px 14px', background:'var(--bg-alt)', display:'grid', gridTemplateColumns:'1fr 130px 100px 28px', gap:8, borderTop:'2px solid var(--border-md)', alignItems:'center' }}>
            <span style={{ fontSize:12, fontWeight:600, color:'var(--text-md)' }}>Total HPP Bahan</span>
            <span/><span style={{ fontFamily:'JetBrains Mono, monospace', fontSize:13, fontWeight:700, color:'var(--orange)', textAlign:'right' }}>{fmtRp(total)}</span><span/>
          </div>
        </div>
      )}
    </div>
  )
}
