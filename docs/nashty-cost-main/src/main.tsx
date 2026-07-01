import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import App from './App'
import { AuthProvider } from './context/AuthContext'
import { SettingsProvider } from './context/SettingsContext'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter basename="/cost">
      <AuthProvider>
        <SettingsProvider>
          <App />
          <Toaster position="bottom-right" toastOptions={{ style: { background:'#111', color:'#F2F2F2', border:'1px solid rgba(255,255,255,.1)', borderLeft:'3px solid #E4540C', fontFamily:'Inter,sans-serif', fontSize:'13px' }, success:{ iconTheme:{primary:'#1A7A35',secondary:'#fff'} }, error:{ iconTheme:{primary:'#C0392B',secondary:'#fff'} } }} />
        </SettingsProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
)
