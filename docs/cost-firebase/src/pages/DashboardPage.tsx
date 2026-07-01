import { useEffect, useState } from 'react'
import { RecipeService, BahanService, MenuService, RiwayatService } from '@/lib/services'
import { useSettings } from '@/context/SettingsContext'
import { useNavigate } from 'react-router-dom'
import type { Recipe, Bahan, Menu, RiwayatHarga } from '@/types'
import { fmtRp, fmtPct } from '@/types'

function fcColor(fc: number, target: number) {
  if (fc <= target) return 'var(--success)'
  if (fc <= target + 5) return 'var(--gold)'
  return 'var(--danger)'
}
function fcBadge(fc: number, target: number) {
  if (fc <= target) return { cls:'badge-ok', label:'OK' }
  if (fc <= target + 5) return { cls:'badge-warn', label:'CUKUP' }
  return { cls:'badge-danger', label:'TINGGI' }
}

export default function DashboardPage() {
  const { settings } = useSettings()
  const navigate = useNavigate()
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [rnd, setRnd] = useState<Recipe[]>([])
  const [bahan, setBahan] = useState<Bahan[]>([])
  const [menus, setMenus] = useState<Menu[]>([])
  const [riwayat, setRiwayat] = useState<RiwayatHarga[]>([])

  useEffect(() => RecipeService.subscribe(all => {
    setRecipes(all.filter(r => r.status === 'final'))
    setRnd(all.filter(r => r.status === 'rnd'))
  }), [])
  useEffect(() => BahanService.subscribe(setBahan), [])
  useEffect(() => MenuService.subscribe(setMenus), [])
  useEffect(() => RiwayatService.subscribe(setRiwayat), [])

  const menusWithFc = menus.filter(m => m.hargaJual > 0 && m.totalHpp > 0)
  const avgFc = menusWithFc.length > 0
    ? menusWithFc.reduce((s, m) => s + (m.foodCostPct || 0), 0) / menusWithFc.length : 0
  const avgMargin = menusWithFc.length > 0
    ? menusWithFc.reduce((s, m) => s + (m.margin || 0), 0) / menusWithFc.length : 0
  const avgMarginPct = menusWithFc.length > 0
    ? menusWithFc.reduce((s, m) => s + ((m.margin || 0) / (m.hargaJual || 1) * 100), 0) / menusWithFc.length : 0
  const menuOverTarget = menus.filter(m => (m.foodCostPct || 0) > settings.target)

  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000
  const recentChanges = riwayat.filter(r => {
    const ts = r.createdAt?.toDate?.()?.getTime?.() || 0
    return ts > thirtyDaysAgo
  })
  const priceUps = recentChanges.filter(r => r.delta > 0).slice(0, 3)
  const uniqueChanged = new Set(recentChanges.map(r => r.bahanId)).size

  const menusByFc = [...menus].filter(m => m.hargaJual > 0)
    .sort((a, b) => (b.foodCostPct || 0) - (a.foodCostPct || 0)).slice(0, 6)

  const topBahan = [...bahan].sort((a, b) => b.hargaSatuan - a.hargaSatuan).slice(0, 3)

  const fcFillColor = avgFc <= settings.target ? 'var(--success)'
    : avgFc <= settings.target + 5 ? 'var(--gold)' : 'var(--danger)'

  return (
    <div className="page-enter">
      <div className="live-badge" style={{ marginBottom:20 }}>
        <span className="live-dot"/>
        Nashty Cost System — {new Date().toLocaleDateString('id-ID', { weekday:'long', day:'numeric', month:'long', year:'numeric' })}
      </div>

      {/* KPI — stat-card with icon + bottom gradient */}
      <div className="stat-grid">
        <div className="stat-card has-icon" data-icon="🍽️">
          <div className="stat-label">Total Menu</div>
          <div className="stat-val">{menus.length}</div>
          <div className="stat-sub">{Array.from(new Set(menus.map(m => m.kategori))).length} kategori aktif</div>
        </div>
        <div className="stat-card has-icon" data-icon="📋">
          <div className="stat-label">Total Recipe</div>
          <div className="stat-val">{recipes.length}</div>
          <div className="stat-sub">{rnd.length} dalam R&D</div>
        </div>
        <div className="stat-card has-icon" data-icon="📊">
          <div className="stat-label">Avg Food Cost</div>
          <div className={`stat-val${avgFc > settings.target ? ' danger' : avgFc > settings.target - 5 ? ' gold' : ''}`}>
            {menusWithFc.length > 0 ? fmtPct(avgFc) : '—'}
          </div>
          <div className="stat-sub">target ≤{settings.target}%</div>
        </div>
        <div className="stat-card has-icon" data-icon="⚠️">
          <div className="stat-label">Menu FC Melebihi Target</div>
          <div className={`stat-val${menuOverTarget.length > 0 ? ' danger' : ''}`}>{menuOverTarget.length}</div>
          <div className="stat-sub">{menuOverTarget.length > 0 ? 'perlu review' : 'semua dalam target'}</div>
        </div>
      </div>

      {/* Alert harga naik */}
      {priceUps.length > 0 && (
        <div className="alert-bar alert-danger" style={{ marginBottom:16, cursor:'pointer' }} onClick={() => navigate('/riwayat')}>
          <span>⚠️</span>
          <span>
            <strong>Harga bahan naik:</strong>{' '}
            {priceUps.map(r => `${r.bahanNama} (+${r.delta.toFixed(1)}%)`).join(', ')}.{' '}
            <span style={{ textDecoration:'underline' }}>Lihat Price Tracker →</span>
          </span>
        </div>
      )}

      <div className="dash-body">
        <div className="dash-left">

          {/* FC Table */}
          <div className="panel">
            <div className="panel-hdr">
              <span className="panel-hdr-title">Food Cost per Menu</span>
              <span style={{ fontSize:11, color:'var(--text-lt)' }}>{menusByFc.length} menu · sortir FC tertinggi</span>
            </div>
            {menusByFc.length === 0 ? (
              <div style={{ padding:'32px', textAlign:'center', color:'var(--text-lt)', fontSize:12.5 }}>
                Belum ada menu dengan harga jual
              </div>
            ) : (
              <div className="fc-table-wrap">
                <table className="fc-table">
                  <thead>
                    <tr>
                      <th>Menu</th>
                      <th>Kat.</th>
                      <th style={{ textAlign:'right' }}>HPP</th>
                      <th style={{ textAlign:'right' }}>Harga Jual</th>
                      <th style={{ textAlign:'right' }}>FC%</th>
                      <th style={{ textAlign:'center' }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {menusByFc.map(m => {
                      const b = fcBadge(m.foodCostPct || 0, settings.target)
                      return (
                        <tr key={m.id} style={{ cursor:'pointer' }} onClick={() => navigate('/menu', { state:{ searchMenu: m.nama } })}>
                          <td style={{ fontWeight:500, maxWidth:100, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{m.nama}</td>
                          <td><span className="chip" style={{ fontSize:9.5, padding:'2px 6px' }}>{m.kategori}</span></td>
                          <td style={{ textAlign:'right', fontFamily:'DM Mono,monospace', fontSize:11 }}>{fmtRp(m.totalHpp || 0)}</td>
                          <td style={{ textAlign:'right', fontFamily:'DM Mono,monospace', fontSize:11 }}>{fmtRp(m.hargaJual)}</td>
                          <td style={{ textAlign:'right' }}>
                            <span style={{ fontFamily:'DM Mono,monospace', fontSize:12, fontWeight:600, color:fcColor(m.foodCostPct || 0, settings.target) }}>
                              {fmtPct(m.foodCostPct || 0)}
                            </span>
                          </td>
                          <td style={{ textAlign:'center' }}>
                            <span className={`badge ${b.cls}`}>{b.label}</span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* R&D Aktif */}
          {rnd.length > 0 && (
            <div className="panel">
              <div className="panel-hdr">
                <span className="panel-hdr-title">R&amp;D Aktif</span>
                <span className="badge badge-rnd">{rnd.length} iterasi</span>
              </div>
              {rnd.slice(0, 3).map((r) => (
                <div key={r.id} className="mini-list-item" style={{ cursor:'pointer' }} onClick={() => navigate('/rnd')}>
                  <div style={{ flex:1 }}>
                    <div style={{ fontWeight:500, fontSize:12.5 }}>{r.nama}</div>
                    <div style={{ fontSize:11, color:'var(--text-lt)', marginTop:1 }}>
                      {r.chefPenanggung ? `Chef ${r.chefPenanggung} · ` : ''}Iterasi ke-{r.iterasi || 1}
                    </div>
                  </div>
                  <span style={{ fontFamily:'DM Mono,monospace', fontSize:12, color:'var(--gold)' }}>
                    {fmtRp(r.hppTotal)} HPP
                  </span>
                  <span className="badge badge-rnd" style={{ marginLeft:8 }}>R&amp;D</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right column */}
        <div className="dash-right">

          {/* Avg Food Cost gauge */}
          <div className="panel" style={{ overflow:'hidden' }}>
            <div className="panel-hdr"><span className="panel-hdr-title">Avg Food Cost</span></div>
            <div className="fc-gauge" style={{ marginBottom:0 }}>
              <div className="gauge-val" style={{ color:fcFillColor }}>{menusWithFc.length > 0 ? fmtPct(avgFc) : '—'}</div>
              <div className="gauge-track">
                <div className="gauge-fill" style={{ width:`${Math.min(avgFc, 100)}%`, background:fcFillColor }}/>
              </div>
              <div className="gauge-meta">Target ≤{settings.target}% · {menuOverTarget.length} melebihi</div>
            </div>
          </div>

          {/* Avg Margin */}
          <div className="panel" style={{ overflow:'hidden' }}>
            <div className="panel-hdr"><span className="panel-hdr-title">Avg Margin</span></div>
            <div style={{ padding:'14px 16px', textAlign:'center' }}>
              <div style={{ fontFamily:'Syne,sans-serif', fontSize:22, fontWeight:700, color:'var(--success)', lineHeight:1 }}>
                {menusWithFc.length > 0 ? fmtRp(avgMargin) : '—'}
              </div>
              <div style={{ fontSize:11, color:'var(--text-lt)', marginTop:6 }}>rata-rata per menu</div>
              {menusWithFc.length > 0 && (
                <div style={{ fontFamily:'DM Mono,monospace', fontSize:12, color:'var(--success)', marginTop:4 }}>
                  {fmtPct(avgMarginPct)} margin %
                </div>
              )}
            </div>
          </div>

          {/* Price Changes */}
          <div className="panel" style={{ overflow:'hidden', cursor:'pointer' }} onClick={() => navigate('/riwayat')}>
            <div className="panel-hdr">
              <span className="panel-hdr-title">Price Changes</span>
              <span style={{ fontSize:10, color:'var(--text-lt)' }}>30 hari</span>
            </div>
            <div style={{ padding:'14px 16px', textAlign:'center' }}>
              <div style={{ fontFamily:'Syne,sans-serif', fontSize:32, fontWeight:700, color:uniqueChanged > 0 ? 'var(--primary)' : 'var(--text)', lineHeight:1 }}>
                {uniqueChanged}
              </div>
              <div style={{ fontSize:11, color:'var(--text-lt)', marginTop:6 }}>bahan berubah harga</div>
              {uniqueChanged > 0 && (
                <button className="btn btn-ghost btn-sm" style={{ marginTop:10, fontSize:11 }}>
                  Lihat Price Tracker →
                </button>
              )}
            </div>
          </div>

          {/* Ringkasan */}
          <div className="panel" style={{ overflow:'hidden' }}>
            <div className="panel-hdr"><span className="panel-hdr-title">Ringkasan</span></div>
            {[
              { label:'Recipe Final', val:recipes.length },
              { label:'Menu',         val:menus.length },
              { label:'R&D Recipe',   val:rnd.length, color:rnd.length > 0 ? 'var(--rnd)' : undefined },
              { label:'Products',     val:bahan.length },
            ].map((item) => (
              <div key={item.label} className="mini-list-item" style={{ borderBottom:["Recipe Final","Menu","R&D Recipe"].includes(item.label) ? '1px solid rgba(255,255,255,.04)' : 'none' }}>
                <span style={{ color:'var(--text-md)' }}>{item.label}</span>
                <span style={{ fontFamily:'DM Mono,monospace', fontSize:13, fontWeight:600, color:item.color || 'var(--text)' }}>{item.val}</span>
              </div>
            ))}
          </div>

          {/* Top bahan mahal */}
          {topBahan.length > 0 && (
            <div className="panel" style={{ overflow:'hidden' }}>
              <div className="panel-hdr"><span className="panel-hdr-title">Bahan Paling Mahal</span></div>
              {topBahan.map((b, i) => (
                <div key={b.id} className="mini-list-item" style={{ borderBottom:i < topBahan.length - 1 ? '1px solid rgba(255,255,255,.04)' : 'none', alignItems:'flex-start' }}>
                  <div style={{ flex:1 }}>
                    <div style={{ fontSize:12.5, fontWeight:500 }}>{b.nama}</div>
                    <div style={{ fontSize:10.5, color:'var(--text-lt)', marginTop:1 }}>per {b.satuan} · yield {Math.round(b.yieldPct * 100)}%</div>
                  </div>
                  <span className="gold-val" style={{ fontSize:12, whiteSpace:'nowrap' }}>{fmtRp(b.hargaSatuan)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
