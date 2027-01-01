import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, WHY } from '../api'
import Field from '../components/Field'
import LabView from '../components/LabView'
import { WhyTag } from '../components/ui'
import { useSession } from '../session'

export function useGuest() {
  const { user, setUser, toast } = useSession()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const start = async () => {
    if (user) { navigate('/app'); return }
    setBusy(true)
    try { const r = await api.guest(); navigate('/app'); setUser(r.user) } catch (e) { toast((e as Error).message, true); setBusy(false) }
  }
  return { busy, start }
}

/** From the employee survey sample. */
const FOUND = [
  { name: 'commute_minutes', pct: 11, why: 'mcar', text: 'No other column is different where it is empty.' },
  { name: 'sleep_hours', pct: 30, why: 'mar', text: 'Older people skipped it far more often.' },
  { name: 'monthly_salary', pct: 25, why: 'mnar', text: 'High earners kept it to themselves.' },
  { name: 'team_size', pct: 85, why: 'rule', text: 'Only managers have a team.' },
] as const

export default function Landing() {
  const { user } = useSession()
  const guest = useGuest()
  return (
    <div className="landing night">
      <header className="top"><Link to="/" className="brand"><img src="/logo.svg" alt="" width="40" height="40" />GapLens</Link>
        <nav aria-label="Account">{user && !user.guest ? <Link className="btn small" to="/app">Open GapLens</Link> : <><Link to="/login">Sign in</Link><Link className="btn small" to="/register">Create account</Link></>}</nav></header>
      <section className="hero"><Field lens={0.235} home={[0.47, 0.03]} />
        <div className="hero-text"><h1>An empty cell is trying to tell you something</h1>
          <p>Upload a table. GapLens finds out why values are missing, tests five ways to fill them, and hands back data you can trust.</p>
          <div className="row"><Link className="btn big" to={user ? '/app/new' : '/register'}>{user ? 'Start a study' : 'Start for free'}</Link><button className="btn quiet big" onClick={() => void guest.start()} disabled={guest.busy}>{guest.busy ? 'Opening…' : user ? 'Go to my studies' : 'Try it without an account'}</button></div></div>
      </section>
      <main>
        <section className="band" aria-labelledby="l-f"><h2 id="l-f">Four columns, four different reasons</h2><p className="lead">The same survey, and every gap needs another answer. Filling them all with the average would be wrong three times.</p>
          <ul className="found">{FOUND.map((f) => <li key={f.name} className={f.why}><div className="cells" aria-hidden>{Array.from({ length: 40 }, (_, i) => <i key={i} className={(i * 37 + f.pct * 7) % 100 < f.pct ? 'gap' : ''} />)}</div><h3>{f.name}</h3><p>{f.text}</p><WhyTag why={f.why} /><small>{f.pct}% empty. {WHY[f.why].says}.</small></li>)}</ul>
        </section>
        <section className="band" aria-labelledby="l-l"><h2 id="l-l">See what goes wrong</h2><p className="lead">These people are invented, so the true average is known. Hide some incomes, choose a repair, and watch where the average lands.</p><LabView /></section>
        <section className="band steps" aria-labelledby="l-s"><h2 id="l-s">What you get for your own table</h2>
          <dl><div><dt>A reason for every gap</dt><dd>Little’s test for the whole table, then a test of every column against every other. Where statistics cannot know, GapLens asks you.</dd></div>
            <div><dt>A fair comparison</dt><dd>GapLens hides cells it knows, fills them back in and measures the error. Then it trains models on each version of your data.</dd></div>
            <div><dt>The repaired data</dt><dd>Your table with the gaps filled the way you chose, a Python script that does the same, and a report to print.</dd></div></dl>
          <Link className="btn big" to={user ? '/app/new' : '/register'}>{user ? 'Start a study' : 'Create your account'}</Link></section>
      </main>
      <footer><span>© 2027 Muhammad Saad Jadoon</span><nav aria-label="Author"><a href="https://github.com/muhammadsaadjadoon">GitHub</a><a href="https://www.linkedin.com/in/muhammad-saad-jadoon/">LinkedIn</a><a href="https://muhammadsaadjadoon.netlify.app">Portfolio</a></nav></footer>
    </div>
  )
}
