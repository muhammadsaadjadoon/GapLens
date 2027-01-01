import { useEffect, useState } from 'react'
import { api, METHOD, metric, num, short, type Method, type Plan, type Preview, type Score, type Study } from '../api'
import { useSession } from '../session'
import { FillChart } from './charts'
import { Rail } from './Result'

const CHOICES: Method[] = ['simple', 'flag', 'label', 'knn', 'chain', 'leave', 'drop']

export default function Repair({ study, plan, setPlan, column, setColumn }: { study: Study; plan: Plan; setPlan: (p: Plan) => void; column: string; setColumn: (c: string) => void }) {
  const { toast } = useSession()
  const r = study.result!, gaps = r.gaps.filter((g) => g.name in plan), g = gaps.find((x) => x.name === column) ?? gaps[0]
  const [view, setView] = useState<Preview | null>(null)
  const [score, setScore] = useState<{ plan: string; value: Record<'linear' | 'trees', Score> } | null>(null)
  const [busy, setBusy] = useState(false)
  const name = g?.name, method = name ? plan[name] : undefined
  useEffect(() => {
    if (!name || !method) return
    const stop = new AbortController()
    api.preview(study.id, name, method, stop.signal).then(setView, (e: Error) => { if (e.name !== 'AbortError') toast(e.message, true) })
    return () => stop.abort()
  }, [study.id, name, method, toast])
  if (!g || !method) return <p className="muted">Only the target or identifiers have gaps in this table. Filling those in would invent data.</p>
  const change = (m: Method) => {
    const next = { ...plan, [g.name]: m }
    setPlan(next)
    api.changeStudy(study.id, { plan: next }).catch((e: Error) => { setPlan(plan); toast(e.message, true) })
  }
  const test = async () => { setBusy(true); try { setScore({ plan: JSON.stringify(plan), value: await api.score(study.id, plan) }) } catch (e) { toast((e as Error).message, true) } setBusy(false) }
  const fresh = view?.column === g.name && view.method === method, same = JSON.stringify(plan) === JSON.stringify(r.plan)
  const old = score && score.plan !== JSON.stringify(plan)
  return (
    <div className="with-rail"><Rail gaps={gaps} value={g.name} onChange={setColumn} extra={(x) => METHOD[plan[x.name]].name} />
      <div className="repair">
        <section aria-labelledby="r-h"><h2 id="r-h">Fill {g.name}</h2>
          <div className="choices" role="radiogroup" aria-label={`How to fill ${g.name}`}>{CHOICES.filter((m) => m !== 'label' || g.kind === 'category').map((m) => <label key={m}><input type="radio" name="method" checked={m === method} onChange={() => change(m)} /><span><b>{METHOD[m].name}{g.advice.method === m && <em>Suggested</em>}</b><small>{METHOD[m].about}</small></span></label>)}</div></section>
        <section aria-labelledby="r-p" aria-busy={!fresh}><h3 id="r-p">How the filled values sit among the real ones</h3>
          {view && view.column === g.name ? <div className={fresh ? '' : 'stale'}><FillChart data={view} />
            {view.seen && <dl className="before-after"><div><dt>Average</dt><dd>{short(view.seen.mean)}{view.after && <span>{short(view.after.mean)} after filling</span>}</dd></div><div><dt>Spread</dt><dd>{short(view.seen.sd)}{view.after && <span>{short(view.after.sd)} after filling</span>}</dd></div></dl>}</div> : <p className="loading" role="status">Filling the gaps…</p>}</section>
        {r.impact && <section className="bench" aria-labelledby="r-s"><div><h3 id="r-s">Test the whole plan</h3><p className="muted">Trains models with your choices for all {num(gaps.length)} columns.</p></div>
          {score && <dl className={old ? 'stale' : ''}>{(['trees', 'linear'] as const).filter((k) => score.value[k]).map((k) => { const s = score.value[k]; return <div key={k}><dt>{k === 'trees' ? 'Boosted trees' : 'Linear'}</dt><dd>{s.score.toFixed(3)} <small>{metric(r.impact!.metric)}</small></dd><small>{Math.abs(s.gain) < 0.0005 ? 'Same as the median' : `${Math.abs(s.gain).toFixed(3)} ${s.gain > 0 ? 'above' : 'below'} the median`}{s.p < 0.05 ? '' : ', could be chance'}</small></div> })}</dl>}
          <div className="row"><button className="btn" onClick={() => void test()} disabled={busy}>{busy ? 'Training…' : old ? 'Test again' : 'Test this plan'}</button>{!same && <button className="btn quiet" onClick={() => { setPlan(r.plan); void api.changeStudy(study.id, { plan: r.plan }) }}>Back to the suggestions</button>}</div></section>}
      </div></div>
  )
}
