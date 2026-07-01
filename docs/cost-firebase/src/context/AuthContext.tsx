import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, User } from 'firebase/auth'
import { auth } from '@/lib/firebase'

interface AuthCtx { user: User | null; loading: boolean; login(e:string,p:string):Promise<void>; logout():Promise<void> }
const AuthContext = createContext<AuthCtx>({} as AuthCtx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser]       = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => onAuthStateChanged(auth, u => { setUser(u); setLoading(false) }), [])
  return (
    <AuthContext.Provider value={{
      user, loading,
      login:  (e, p) => signInWithEmailAndPassword(auth, e, p).then(() => undefined),
      logout: ()     => signOut(auth),
    }}>
      {children}
    </AuthContext.Provider>
  )
}
export const useAuth = () => useContext(AuthContext)
