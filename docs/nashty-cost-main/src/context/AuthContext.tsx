import { createContext, useContext, useEffect, useState, ReactNode } from 'react'

interface CostUser { email: string; displayName?: string }
interface AuthCtx { user: CostUser | null; loading: boolean; login(e:string,p:string):Promise<void>; logout():Promise<void> }
const AuthContext = createContext<AuthCtx>({} as AuthCtx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser]       = useState<CostUser | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    const start = async () => {
      try {
        const role = await window.NashtyModuleRuntime?.requireStaff({ roles: ['manager', 'owner'] })
        if (active) setUser({ email: `${String(role || 'staff')}@nashty.local`, displayName: String(role || 'Staff') })
      } finally {
        if (active) setLoading(false)
      }
    }
    start().catch(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  return (
    <AuthContext.Provider value={{
      user, loading,
      login: async () => {
        const role = await window.NashtyModuleRuntime?.requireStaff({ roles: ['manager', 'owner'] })
        setUser({ email: `${String(role || 'staff')}@nashty.local`, displayName: String(role || 'Staff') })
      },
      logout: async () => {
        sessionStorage.removeItem('nashty_staff_session')
        sessionStorage.removeItem('nashty_staff_role')
        setUser(null)
      },
    }}>
      {children}
    </AuthContext.Provider>
  )
}
export const useAuth = () => useContext(AuthContext)
