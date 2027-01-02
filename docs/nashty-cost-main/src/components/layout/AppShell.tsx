import { useState, useEffect } from 'react'
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import toast from 'react-hot-toast'

const PAGE_TITLES: Record<string, string> = {
  '/dashboard':'Dashboard', '/menu':'Menu', '/recipe':'Recipe',
  '/rnd':'R&D Recipe', '/bahan':'Products', '/inventori':'Inventory', '/riwayat':'Price Tracker', '/settings':'Settings',
}
const MORE_ROUTES = ['/rnd', '/inventori', '/riwayat', '/settings']

function NavItem({ to, label }: { to: string; label: string }) {
  return (
    <NavLink to={to} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
      <span className="nav-dot"/>{label}
    </NavLink>
  )
}

// SVG icons
const Icons = {
  dashboard: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>,
  menu: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h4"/></svg>,
  recipe: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4l3 3"/></svg>,
  bahan: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>,
  more: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="5" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.2" fill="currentColor" stroke="none"/></svg>,
  rnd: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M9 3H5a2 2 0 00-2 2v4m6-6h10a2 2 0 012 2v4M9 3v18m0 0h10a2 2 0 002-2V9M9 21H5a2 2 0 01-2-2V9m0 0h18"/></svg>,
  riwayat: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>,
  settings: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>,
}

export default function AppShell() {
  const { user, logout } = useAuth()
  const navigate  = useNavigate()
  const location  = useLocation()
  const pageTitle = PAGE_TITLES[location.pathname] || 'Nashty Cost'
  const [moreOpen, setMoreOpen] = useState(false)
  const [isOnline, setIsOnline] = useState(navigator.onLine)

  useEffect(() => {
    const on  = () => setIsOnline(true)
    const off = () => setIsOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  const isMoreActive = MORE_ROUTES.includes(location.pathname)
  const initials = (user?.displayName || user?.email || 'U').slice(0, 2).toUpperCase()

  const handleLogout = async () => {
    await logout()
    toast.success('Berhasil logout')
    navigate('/login')
  }

  return (
    <div className="app-shell">
      {/* Desktop Sidebar */}
      <nav className="sidebar desktop-only">
        <div className="sidebar-logo">
          <img src="/cost/fire-nashty-icon.png" alt="Nashty" style={{ width:30, height:30, objectFit:'contain' }}/>
          <div><div className="sb-name">Nashty</div><div className="sb-sub">Cost System</div></div>
        </div>
        <div className="sidebar-nav">
          <div className="nav-section">Overview</div>
          <NavItem to="/dashboard" label="Dashboard"/>
          <div className="nav-section">Resep &amp; Menu</div>
          <NavItem to="/menu"      label="Menu"/>
          <NavItem to="/recipe"    label="Recipe"/>
          <div className="nav-section">R&amp;D</div>
          <NavItem to="/rnd"       label="R&D Recipe"/>
          <div className="nav-section">Supply</div>
          <NavItem to="/bahan"     label="Products"/>
          <NavItem to="/inventori" label="Inventory"/>
          <NavItem to="/riwayat"   label="Price Tracker"/>
          <div className="nav-section">System</div>
          <NavItem to="/settings"  label="Settings"/>
        </div>
        <div className="sidebar-footer">
          <div className="user-row" onClick={handleLogout} title="Logout">
            <div className="user-avatar">{initials}</div>
            <div>
              <div className="user-name">{user?.displayName || user?.email?.split('@')[0]}</div>
              <div className="user-role">Tap untuk logout</div>
            </div>
          </div>
        </div>
      </nav>

      {/* Main */}
      <div className="main-area">
        <div className="topbar">
          <div className="mobile-only" style={{ display:'flex', alignItems:'center', gap:8 }}>
            <img src="/cost/fire-nashty-icon.png" alt="" style={{ width:24, height:24, objectFit:'contain' }}/>
            <span style={{ fontFamily:'Syne,sans-serif', fontSize:12, fontWeight:700, letterSpacing:'.1em', textTransform:'uppercase', color:'var(--text)' }}>Nashty</span>
          </div>
          <span className="topbar-title">{pageTitle.toUpperCase()}</span>
          <div style={{ marginLeft:'auto', display:'flex', alignItems:'center', gap:10 }}>
            <div className={isOnline ? 'online-badge' : 'offline-badge'}>
              <span className={isOnline ? 'online-dot' : 'offline-dot'}/>
              {isOnline ? 'Online' : 'Offline'}
            </div>
            <button className="icon-btn" onClick={()=>navigate('/settings')}>
              {Icons.settings}
            </button>
          </div>
        </div>

        <div className="page-scroll"><Outlet/></div>

        {/* Mobile Bottom Nav */}
        <nav className="bottom-nav mobile-only">
          {[
            { to:'/dashboard', label:'Dashboard', icon:Icons.dashboard },
            { to:'/menu',      label:'Menu',      icon:Icons.menu },
            { to:'/recipe',    label:'Recipe',    icon:Icons.recipe },
            { to:'/bahan',     label:'Products',  icon:Icons.bahan },
          ].map(t => (
            <NavLink key={t.to} to={t.to} className={({ isActive }) => `bottom-tab${isActive ? ' active' : ''}`}>
              {({ isActive }) => (
                <>
                  <span className="bottom-tab-icon" style={{ color: isActive ? 'var(--primary)' : 'rgba(255,255,255,.3)' }}>{t.icon}</span>
                  <span className="bottom-tab-label">{t.label}</span>
                </>
              )}
            </NavLink>
          ))}
          <div className={`bottom-tab${isMoreActive || moreOpen ? ' active' : ''}`} onClick={() => setMoreOpen(o => !o)} style={{ cursor:'pointer' }}>
            <span className="bottom-tab-icon" style={{ color: isMoreActive || moreOpen ? 'var(--primary)' : 'rgba(255,255,255,.3)' }}>{Icons.more}</span>
            <span className="bottom-tab-label">More</span>
          </div>
        </nav>

        {/* More panel */}
        {moreOpen && (
          <>
            <div style={{ position:'fixed', inset:0, zIndex:900 }} onClick={() => setMoreOpen(false)}/>
            <div className="more-panel mobile-only">
              <div style={{ width:40, height:4, borderRadius:2, background:'rgba(255,255,255,.15)', margin:'0 auto 16px' }}/>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:8, marginBottom:12 }}>
                {[
                  { to:'/rnd',      label:'R&D',          icon:Icons.rnd },
                  { to:'/inventori',label:'Inventory',    icon:Icons.bahan },
                  { to:'/riwayat',  label:'Price Tracker', icon:Icons.riwayat },
                  { to:'/settings', label:'Settings',      icon:Icons.settings },
                ].map(item => (
                  <div key={item.to} onClick={() => { navigate(item.to); setMoreOpen(false) }}
                    className={`more-item${location.pathname === item.to ? ' more-item-active' : ''}`}>
                    <div className="more-item-icon">{item.icon}</div>
                    <span className="more-item-label">{item.label}</span>
                  </div>
                ))}
              </div>
              <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 12px', background:'rgba(255,255,255,.04)', borderRadius:10, cursor:'pointer' }} onClick={handleLogout}>
                <div className="user-avatar">{initials}</div>
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:12, fontWeight:600, color:'var(--text)' }}>{user?.displayName || user?.email?.split('@')[0]}</div>
                  <div style={{ fontSize:10, color:'var(--text-lt)' }}>Tap untuk logout</div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
