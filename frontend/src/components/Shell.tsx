import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { LogOut, Menu, Moon, Plus, Sun, X } from 'lucide-react'
import { api } from '../api'
import { useSession } from '../session'
import { Avatar } from './ui'

export default function Shell() {
  const { user, setUser, theme, setTheme, studies, toast } = useSession()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [openAt, setOpenAt] = useState('')
  const open = openAt === pathname  // the menu closes by itself on every new page
  if (!user) return null
  const leave = async () => {
    if (user.guest && studies > 0 && !window.confirm('You are a guest. If you leave now, your studies are lost. Create an account to keep them. Leave anyway?')) return
    try { await api.logout() } catch (e) { toast((e as Error).message, true); return }
    navigate('/')
    setUser(null)
  }
  const inStudy = pathname.startsWith('/app/studies')
  return (
    <div className="app">
      <a className="skip" href="#main">Skip to content</a>
      <header className={`bar ${open ? 'open' : ''}`}>
        <Link to="/app" className="brand"><img src="/logo.svg" alt="" width="34" height="34" />GapLens</Link>
        <nav aria-label="Main">
          <NavLink to="/app" end className={inStudy ? 'active' : undefined}>Studies</NavLink><NavLink to="/app/lab">Lab</NavLink><NavLink to="/app/methods">Methods</NavLink><NavLink to="/app/case-study">Case study</NavLink>
        </nav>
        <div className="bar-end">
          <Link to="/app/new" className="btn small"><Plus size={17} aria-hidden />New study</Link>
          <button className="icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
          <Link to="/app/profile" className="me" aria-label="Profile"><Avatar user={user} /><span>{user.name}<small>{user.guest ? 'Guest' : user.role || user.email}</small></span></Link>
          <button className="icon-btn" onClick={() => void leave()} aria-label="Sign out"><LogOut size={17} /></button>
        </div>
        <button className="icon-btn menu-btn" onClick={() => setOpenAt(open ? '' : pathname)} aria-expanded={open} aria-label={open ? 'Close menu' : 'Open menu'}>{open ? <X size={19} /> : <Menu size={19} />}</button>
      </header>
      <main id="main" tabIndex={-1}>
        {user.guest && <div className="guest"><span>You are working as a guest. Your studies are deleted after three days.</span><Link to="/register">Create an account to keep them</Link></div>}
        <Outlet />
      </main>
    </div>
  )
}
