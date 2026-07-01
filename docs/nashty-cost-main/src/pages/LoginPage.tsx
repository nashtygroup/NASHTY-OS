import { useState, FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import toast from 'react-hot-toast'

export default function LoginPage() {
  const { login }   = useAuth()
  const navigate    = useNavigate()
  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [loading,  setLoading]  = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault(); setLoading(true)
    try { await login(email, password); navigate('/dashboard') }
    catch { toast.error('Email atau password salah') }
    finally { setLoading(false) }
  }

  return (
    <div className="login-screen">
      <div style={{ width:'100%', maxWidth:380 }}>
        <div style={{ textAlign:'center', marginBottom:40 }}>
          <img src="/cost/fire-nashty-icon.png" alt="Nashty" style={{ width:56, height:56, objectFit:'contain', display:'block', margin:'0 auto 18px' }}/>
          <div style={{ fontFamily:'Syne,sans-serif', fontSize:22, fontWeight:800, letterSpacing:'.1em', textTransform:'uppercase', color:'var(--text)' }}>Nashty Cost</div>
          <div style={{ fontSize:12, color:'var(--text-lt)', marginTop:5, letterSpacing:'.06em' }}>Internal Cost Management System</div>
        </div>
        <form onSubmit={handleSubmit} style={{ display:'flex', flexDirection:'column', gap:12 }}>
          <input className="login-field" type="email" placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} required/>
          <input className="login-field" type="password" placeholder="Password" value={password} onChange={e=>setPassword(e.target.value)} required/>
          <button className="login-btn" type="submit" disabled={loading} style={{ marginTop:4 }}>
            {loading ? 'Masuk...' : 'Masuk'}
          </button>
        </form>
      </div>
    </div>
  )
}
