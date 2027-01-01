import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, METHOD, metric, num, pct, VERSION, WHY, type Study } from '../api'
import { judge, summary } from '../components/Result'
import { useSession } from '../session'

export default function Report() {
  const { id = '' } = useParams()
  const { user } = useSession()
  const [s, setS] = useState<Study | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api.study(id).then(setS, (e: Error) => setError(e.message)) }, [id])
  if (error) return <p className="error" role="alert">{error}</p>
  if (!s) return <p className="loading" role="status">Writing the report…</p>
  const r = s.result
  if (!r) return <p className="error">This study is not finished.</p>
  const plan = s.plan ?? r.plan, m = r.impact
  return (
    <div className="paper-page">
      <div className="paper-bar"><Link to={`/app/studies/${id}?tab=downloads`} className="btn quiet small">Back to the study</Link><button className="btn small" onClick={() => window.print()}>Print or save as PDF</button></div>
      <article className="paper">
        <header><img src="/logo.svg" alt="" width="44" height="44" /><div><h1>{s.name}</h1><p>{s.file}, studied on {new Date(s.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}{user && !user.guest && ` by ${user.name}`}</p></div></header>
        <h2>{r.verdict}</h2><p>{summary(r)}</p>
        <p>{num(r.cells_empty)} of {num(r.rows * r.columns)} cells are empty ({pct(r.cells_pct)}). {pct(r.complete_pct)} of the rows have no gap.{r.whole && ` Little’s test: χ² = ${r.whole.statistic.toFixed(1)}, ${r.whole.df} degrees of freedom, p ${r.whole.p < 0.001 ? '< 0.001' : `= ${r.whole.p.toFixed(3)}`}.`}</p>
        <h2>Columns with gaps</h2>
        <table><thead><tr><th>Column</th><th>Empty</th><th>Reason</th><th>What points to it</th><th>Filled with</th></tr></thead><tbody>{r.gaps.map((g) => <tr key={g.name}><th>{g.name}</th><td>{pct(g.pct)}</td><td>{WHY[g.verdict].name} ({WHY[g.verdict].short})</td><td>{g.reason}</td><td>{METHOD[plan[g.name] ?? 'leave'].name}</td></tr>)}</tbody></table>
        {m && <><h2>Effect on a model</h2>{(['trees', 'linear'] as const).map((k) => <div key={k}><h3>{k === 'trees' ? 'Boosted trees' : 'Linear model'}</h3><p>{judge(m.rows.filter((x) => x.model === k), m.metric)}</p></div>)}
          <table><thead><tr><th>Version of the data</th><th>Trees, {metric(m.metric)}</th><th>Linear, {metric(m.metric)}</th></tr></thead><tbody>{[...new Set(m.rows.map((x) => x.method))].map((v) => <tr key={v}><th>{VERSION[v]}</th>{(['trees', 'linear'] as const).map((k) => { const x = m.rows.find((y) => y.method === v && y.model === k); return <td key={k}>{x ? `${x.score.toFixed(3)} (${x.low.toFixed(3)} to ${x.high.toFixed(3)})` : 'Not possible'}</td> })}</tr>)}</tbody></table></>}
        <h2>Limits</h2><p>A table alone cannot show whether a value is missing because of itself. That verdict rests on the answers given before the study. Model scores come from five-fold cross-validation with standard settings on {m ? num(m.rows_used) : 'up to 6,000'} rows.</p>
      </article>
    </div>
  )
}
