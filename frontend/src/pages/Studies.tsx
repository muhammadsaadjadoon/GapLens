import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Trash2 } from 'lucide-react'
import { ago, api, num, pct, plural, WHY, type Sample, type StudyCard, type Why } from '../api'
import { Dialog } from '../components/ui'
import { useSession } from '../session'

export function Samples() {
  const { toast } = useSession()
  const navigate = useNavigate()
  const [list, setList] = useState<Sample[]>([])
  const [busy, setBusy] = useState('')
  useEffect(() => { api.samples().then(setList, () => undefined) }, [])
  const use = async (s: Sample) => {
    setBusy(s.id)
    try { navigate('/app/new', { state: { dataset: await api.useSample(s.id), title: s.title } }) } catch (e) { toast((e as Error).message, true); setBusy('') }
  }
  return <ul className="samples">{list.map((s) => <li key={s.id}><button disabled={!!busy} onClick={() => void use(s)}><b>{s.title}</b><span>{s.about}</span><small>{busy === s.id ? 'Opening…' : `${s.source}.`}</small></button></li>)}</ul>
}

/** A study at a glance: one bar for each column with gaps. */
function Shares({ shares }: { shares: [string, number, Why][] }) {
  return <div className="shares" role="img" aria-label={shares.map(([n, p, w]) => `${n} ${pct(p)} empty, ${WHY[w].name}`).join('; ')}>{shares.map(([n, p, w]) => <span key={n} title={`${n}: ${pct(p)} empty`}><i className={w} style={{ height: `${Math.max(3, p)}%` }} /></span>)}</div>
}

export default function Studies() {
  const { user, refresh, toast } = useSession()
  const [list, setList] = useState<StudyCard[] | null>(null)
  const [error, setError] = useState('')
  const [find, setFind] = useState('')
  const [gone, setGone] = useState<StudyCard | null>(null)
  const running = list?.some((s) => s.status === 'running')
  useEffect(() => {
    const load = () => api.studies().then(setList, (e: Error) => setError(e.message))
    void load()
    if (!running) return
    const t = setInterval(() => void load(), 2000)
    return () => clearInterval(t)
  }, [running])
  const remove = async () => {
    const s = gone!
    setGone(null)
    try { await api.deleteStudy(s.id); setList((l) => l!.filter((x) => x.id !== s.id)); refresh(); toast('Study deleted') } catch (e) { toast((e as Error).message, true) }
  }
  const shown = list?.filter((s) => `${s.name} ${s.file}`.toLowerCase().includes(find.trim().toLowerCase())) ?? []
  if (error) return <p className="error" role="alert">{error}</p>
  if (!list) return <p className="loading" role="status">Loading your studies…</p>
  if (!list.length) return (
    <section className="first">
      <h1>{user?.guest ? 'Welcome' : `Welcome, ${user?.name.split(' ')[0]}`}</h1><p className="lead">Bring a table that has holes in it. A study takes from a few seconds to half a minute.</p><Link className="btn big" to="/app/new">Upload a table</Link>
      <h2>No file at hand? Open one of these</h2><Samples />
    </section>
  )
  return (
    <>
      <div className="head"><div><h1>Studies</h1><p>{plural(list.length, 'study', 'studies')}, {num(list.reduce((n, s) => n + (s.summary?.cells_empty ?? 0), 0))} empty cells looked at</p></div>{list.length > 3 && <input type="search" placeholder="Find a study" aria-label="Find a study" value={find} onChange={(e) => setFind(e.target.value)} />}</div>
      <ul className="studies">{shown.map((s) => (
        <li key={s.id}>
          <Link to={`/app/studies/${s.id}`}>
            {s.summary ? <Shares shares={s.summary.shares} /> : <div className={`shares ${s.status}`}>{s.status === 'running' && <i style={{ width: `${s.progress}%` }} />}</div>}
            <h2>{s.name}</h2><p className="muted">{s.file}, {ago(s.created)}</p>
            <p>{s.summary ? `${s.summary.verdict}. ${pct(s.summary.cells_pct)} of ${num(s.summary.rows * s.summary.columns)} cells are empty.` : s.status === 'running' ? `${s.step}, ${s.progress}%` : s.step}</p>
          </Link>
          <button className="icon-btn" onClick={() => setGone(s)} aria-label={`Delete ${s.name}`}><Trash2 size={16} /></button>
        </li>))}</ul>
      {!shown.length && <p className="muted">No study matches “{find}”.</p>}
      <section className="plain" aria-labelledby="s-s"><h2 id="s-s">Practise on a sample</h2><Samples /></section>
      {gone && <Dialog title="Delete study" onClose={() => setGone(null)}><h2>Delete “{gone.name}”?</h2><p className="muted">The study and its file are removed from this computer. This cannot be undone.</p><button className="btn danger" onClick={() => void remove()}>Delete study</button></Dialog>}
    </>
  )
}
