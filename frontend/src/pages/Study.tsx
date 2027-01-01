import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Download, Pencil, Printer, RotateCw, Trash2 } from 'lucide-react'
import { api, num, type Answer, type Plan, type Study } from '../api'
import Field from '../components/Field'
import Repair from '../components/Repair'
import { Filling, Overview, Rail, Reason } from '../components/Result'
import { Dialog, Segmented } from '../components/ui'
import { useSession } from '../session'

const TABS = [['overview', 'Overview'], ['reasons', 'Reasons'], ['filling', 'Comparison'], ['repair', 'Repair'], ['downloads', 'Downloads']] as const

export default function StudyPage() {
  const { id = '' } = useParams()
  return <Loader key={id} id={id} />
}

function Loader({ id }: { id: string }) {
  const { refresh } = useSession()
  const [study, setStudy] = useState<Study | null>(null)
  const [error, setError] = useState('')
  const [round, setRound] = useState(0)
  useEffect(() => {
    const stop = new AbortController()
    let timer = 0, misses = 0
    const load = async () => {
      try {
        const s = await api.study(id, stop.signal)
        misses = 0; setStudy(s); setError('')
        if (s.status === 'running') timer = window.setTimeout(() => void load(), 700); else refresh()
      } catch (e) {
        if (stop.signal.aborted) return
        // A short break in the connection should not end the page.
        if (++misses < 4) timer = window.setTimeout(() => void load(), 1500); else setError((e as Error).message)
      }
    }
    void load()
    return () => { stop.abort(); clearTimeout(timer) }
  }, [id, round, refresh])
  const again = async () => { try { await api.rerun(id); setRound((n) => n + 1) } catch (e) { setError((e as Error).message) } }
  useEffect(() => { if (study) document.title = `${study.name} | GapLens` }, [study])
  if (error) return <div className="first"><p className="error" role="alert">{error}</p><Link className="btn" to="/app">Back to studies</Link></div>
  if (!study) return <p className="loading" role="status">Opening the study…</p>
  if (study.status === 'running') return <Running study={study} />
  if (study.status === 'failed') return <div className="first"><h1>This study stopped</h1><p className="lead">{study.step}</p><div className="row"><Link className="btn" to="/app/new">Start again with the file</Link><button className="btn quiet" onClick={() => void again()}>Run it once more</button></div></div>
  return <Done study={study} setStudy={setStudy} again={again} />
}

function Running({ study }: { study: Study }) {
  const { theme } = useSession()
  return <section className="running"><Field progress={study.progress / 100} home={[0.2, 0]} lens={0.18} light={theme === 'light'} /><div role="status"><p className="big-number">{study.progress}%</p><h1>{study.name}</h1><p>{study.step}</p></div></section>
}

function Done({ study, setStudy, again }: { study: Study; setStudy: (s: Study) => void; again: () => Promise<void> }) {
  const { toast, refresh } = useSession()
  const navigate = useNavigate()
  const [q, setQ] = useSearchParams()
  const r = study.result!
  const [plan, setPlan] = useState<Plan>(study.plan ?? r.plan)
  const [box, setBox] = useState<'' | 'name' | 'delete'>('')
  const [name, setName] = useState(study.name)
  const tab = TABS.find(([k]) => k === q.get('tab'))?.[0] ?? 'overview', col = r.gaps.find((g) => g.name === q.get('column')) ?? r.gaps[0]
  const go = (t: string, c?: string) => { setQ({ tab: t, ...(c ?? q.get('column') ? { column: c ?? q.get('column')! } : {}) }); if (c && t !== tab) window.scrollTo(0, 0) }
  const rename = async () => { try { const s = await api.changeStudy(study.id, { name }); setStudy({ ...study, name: s.name }); setBox('') } catch (e) { toast((e as Error).message, true) } }
  const remove = async () => { try { await api.deleteStudy(study.id); refresh(); navigate('/app'); toast('Study deleted') } catch (e) { toast((e as Error).message, true) } }
  const answer = async (a: Answer) => {
    try { await api.changeStudy(study.id, { answers: { ...study.setup.answers, [col.name]: a } }); await again() } catch (e) { toast((e as Error).message, true) }
  }
  const at = `/api/studies/${study.id}`
  return (
    <>
      <div className="head"><div><h1>{study.name}<button className="icon-btn" onClick={() => setBox('name')} aria-label="Rename study"><Pencil size={15} /></button></h1><p>{study.file}, {num(r.rows)} rows{r.target && `, predicting ${r.target}`}</p></div>
        <div className="row"><button className="icon-btn" onClick={() => void again()} aria-label="Run again" title="Run again"><RotateCw size={17} /></button><button className="icon-btn" onClick={() => setBox('delete')} aria-label="Delete study" title="Delete study"><Trash2 size={17} /></button></div></div>
      <nav className="tabs" aria-label="Parts of the study">{TABS.map(([k, t]) => <button key={k} aria-current={k === tab ? 'page' : undefined} onClick={() => go(k)}>{t}</button>)}</nav>
      <div className="study">
        {tab === 'overview' && <Overview r={r} onOpen={(n) => go('reasons', n)} />}
        {tab === 'reasons' && <div className="with-rail"><Rail gaps={r.gaps} value={col.name} onChange={(n) => go('reasons', n)} /><Reason g={col}>
          {col.verdict !== 'rule' && <div className="self"><span>Could the value itself be the reason?</span><Segmented label="Could the value itself be the reason?" value={col.answer} onChange={(a) => void answer(a)} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unsure', label: 'Not sure' }]} /><small>A new answer runs the study again.</small></div>}</Reason></div>}
        {tab === 'filling' && <Filling r={r} />}
        {tab === 'repair' && <Repair study={study} plan={plan} setPlan={setPlan} column={col.name} setColumn={(n) => go('repair', n)} />}
        {tab === 'downloads' && <ul className="downloads">
          <li><div><h2>Repaired table</h2><p>Your file with the gaps filled the way you chose under Repair. Real values are not touched.</p></div><a className="btn" href={`${at}/filled.csv`} download><Download size={18} aria-hidden />CSV</a></li>
          <li><div><h2>Python script</h2><p>Does the same repair on your computer with pandas and scikit-learn. Use it on next month’s file{r.target && ', and to test a model'}.</p></div><a className="btn" href={`${at}/fill_gaps.py`} download><Download size={18} aria-hidden />fill_gaps.py</a></li>
          <li><div><h2>Report</h2><p>All findings on a few pages. Print it or save it as a PDF.</p></div><Link className="btn" to={`/app/studies/${study.id}/report`}><Printer size={18} aria-hidden />Open report</Link></li></ul>}
      </div>
      {box === 'name' && <Dialog title="Rename study" onClose={() => setBox('')}><h2>Rename study</h2><form className="stack" onSubmit={(e) => { e.preventDefault(); void rename() }}><label className="field">Study name<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label><button className="btn" disabled={!name.trim()}>Save name</button></form></Dialog>}
      {box === 'delete' && <Dialog title="Delete study" onClose={() => setBox('')}><h2>Delete “{study.name}”?</h2><p className="muted">The study and its file are removed from this computer. This cannot be undone.</p><button className="btn danger" onClick={() => void remove()}>Delete study</button></Dialog>}
    </>
  )
}
