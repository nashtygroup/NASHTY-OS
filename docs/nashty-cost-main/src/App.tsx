import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import AppShell      from '@/components/layout/AppShell'
import LoginPage     from '@/pages/LoginPage'
import DashboardPage from '@/pages/DashboardPage'
import RecipePage    from '@/pages/RecipePage'
import RndPage       from '@/pages/RndPage'
import MenuPage      from '@/pages/MenuPage'
import BahanPage     from '@/pages/BahanPage'
import InventoriPage from '@/pages/InventoriPage'
import RiwayatPage   from '@/pages/RiwayatPage'
import SettingsPage  from '@/pages/SettingsPage'

function RequireAuth({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth()
  if (loading) return <div style={{ minHeight:'100vh',background:'#0C0C0C',display:'flex',alignItems:'center',justifyContent:'center' }}><div style={{ color:'rgba(242,242,242,.4)',fontSize:'11px',letterSpacing:'.2em',textTransform:'uppercase' }}>Memuat...</div></div>
  if (!user) return <Navigate to="/login" replace />
  return children
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<RequireAuth><AppShell /></RequireAuth>}>
        <Route index           element={<Navigate to="/dashboard" replace />} />
        <Route path="dashboard"  element={<DashboardPage />} />
        <Route path="menu"       element={<MenuPage />} />
        <Route path="recipe"     element={<RecipePage />} />
        <Route path="rnd"        element={<RndPage />} />
        <Route path="bahan"      element={<BahanPage />} />
        <Route path="inventori"  element={<InventoriPage />} />
        <Route path="riwayat"    element={<RiwayatPage />} />
        <Route path="settings"   element={<SettingsPage />} />
        <Route path="*"          element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  )
}
