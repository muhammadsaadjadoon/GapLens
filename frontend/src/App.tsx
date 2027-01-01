import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { api, type User } from './api'
import { SessionContext } from './session'
import Shell from './components/Shell'
import Landing from './pages/Landing'
import Auth from './pages/Auth'
import Studies from './pages/Studies'
import NewStudy from './pages/NewStudy'
import StudyPage from './pages/Study'
import Report from './pages/Report'
import Lab from './pages/Lab'
import Methods from './pages/Methods'
import CaseStudy from './pages/CaseStudy'
import Profile from './pages/Profile'

const TITLES: Record<string, string> = {
  '/login': 'Sign in', '/register': 'Create account', '/app': 'Studies', '/app/new': 'New study', '/app/lab': 'Lab', '/app/methods': 'Methods', '/app/case-study': 'Case study', '/app/profile': 'Profile',
}

/** After signing in, go back to the page the person wanted. */
function GoBack() {
  const from = (useLocation().state as { from?: string } | null)?.from
  return <Navigate to={from ?? '/app'} replace />
}

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  const [offline, setOffline] = useState('')
  const [notes, setNotes] = useState<{ id: number; text: string; bad: boolean }[]>([])
  const [studies, setStudies] = useState(0)
  const [theme, setThemeState] = useState<'dark' | 'light'>(() => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'))
  const { pathname, search } = useLocation()

  const toast = useCallback((text: string, bad = false) => {
    const id = Date.now() + Math.random()
    setNotes((n) => [...n.slice(-2), { id, text, bad }])
    setTimeout(() => setNotes((n) => n.filter((x) => x.id !== id)), bad ? 6000 : 3200)
  }, [])
  const setTheme = useCallback((t: 'dark' | 'light') => {
    document.documentElement.dataset.theme = t
    try { localStorage.setItem('gaplens-theme', t) } catch { /* storage can be blocked */ }
    setThemeState(t)
  }, [])
  const refresh = useCallback(() => { api.studies().then((a) => setStudies(a.length), () => undefined) }, [])

  useEffect(() => {
    api.me().then((r) => { setUser(r.user); setReady(true) }, (e: Error) => { setOffline(e.message); setReady(true) })
    const out = () => setUser(null)
    window.addEventListener('gaplens-signed-out', out)
    return () => window.removeEventListener('gaplens-signed-out', out)
  }, [])
  const userId = user?.id
  useEffect(() => { if (userId) refresh() }, [userId, refresh])
  useEffect(() => {
    window.scrollTo(0, 0)
    document.title = TITLES[pathname] ? `${TITLES[pathname]} | GapLens` : 'GapLens'
  }, [pathname])

  const session = useMemo(() => ({ user, setUser, toast, theme, setTheme, studies, refresh }), [user, toast, theme, setTheme, studies, refresh])
  const gate = !ready ? <p className="loading" role="status">Opening GapLens…</p> : user ? <Outlet /> : <Navigate to="/login" replace state={{ from: pathname + search }} />

  return (
    <SessionContext.Provider value={session}>
      {offline && <p className="error" role="alert">{offline}</p>}
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={ready && user && !user.guest ? <GoBack /> : <Auth key="in" mode="login" />} />
        <Route path="/register" element={ready && user && !user.guest ? <GoBack /> : <Auth key="up" mode="register" />} />
        <Route element={gate}>
          <Route path="/app/studies/:id/report" element={<Report />} />
          <Route path="/app" element={<Shell />}>
            <Route index element={<Studies />} />
            <Route path="new" element={<NewStudy />} />
            <Route path="studies/:id" element={<StudyPage />} />
            <Route path="lab" element={<Lab />} />
            <Route path="methods" element={<Methods />} />
            <Route path="case-study" element={<CaseStudy />} />
            <Route path="profile" element={<Profile />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to={user ? '/app' : '/'} replace />} />
      </Routes>
      <div className="toasts" aria-live="polite">{notes.map((n) => <p key={n.id} className={n.bad ? 'bad' : ''}>{n.text}</p>)}</div>
    </SessionContext.Provider>
  )
}
