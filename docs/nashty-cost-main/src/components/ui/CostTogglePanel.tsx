import type { CostToggles, Settings } from '@/types'

interface Props {
  toggles: CostToggles
  settings: Pick<Settings, 'overhead' | 'labor' | 'biayaLain'>
  onChange: (t: CostToggles) => void
}

export default function CostTogglePanel({ toggles, settings, onChange }: Props) {
  const set = (key: keyof CostToggles, val: boolean) => onChange({ ...toggles, [key]: val })
  return (
    <div style={{ background:'var(--bg-alt)', border:'1px solid var(--border)', borderRadius:'var(--r-sm)', padding:'12px 16px', marginBottom:14 }}>
      <div style={{ fontSize:9.5, fontWeight:700, letterSpacing:'.14em', textTransform:'uppercase', color:'var(--text-lt)', marginBottom:10 }}>Biaya Tambahan</div>
      {[
        { key:'includeOverhead' as const,  label:`Include Overhead Cost (${settings.overhead}%)`,  val:toggles.includeOverhead },
        { key:'includeLabor'    as const,  label:`Include Labor Cost (${settings.labor}%)`,         val:toggles.includeLabor },
        { key:'includeBiayaLain' as const, label:`Include Biaya Lain-lain (${settings.biayaLain}%)`,val:toggles.includeBiayaLain },
      ].map(row => (
        <div key={row.key} className="toggle-row">
          <span style={{ fontSize:13, color:'var(--text-md)' }}>{row.label}</span>
          <label className="toggle-track">
            <input type="checkbox" checked={row.val} onChange={e => set(row.key, e.target.checked)} />
            <span className="toggle-bg"/>
            <span className="toggle-thumb"/>
          </label>
        </div>
      ))}
    </div>
  )
}
