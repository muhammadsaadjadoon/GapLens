import { useEffect, useState } from 'react'
import { api, num, pct, WHY, type CaseStudy as Data } from '../api'
import { RateBars } from '../components/charts'
import { Filling, Overview } from '../components/Result'
import { WhyTag } from '../components/ui'

const NAMES = { rows: 'Delete rows', simple: 'Median', knn: 'Similar rows', chain: 'MICE' } as const

/** How far the average moved, in hundredths of a standard deviation. Zero is the truth. */
function Shift({ data }: { data: Data['bias'] }) {
  const top = 0.3
  return <div className="shift">{(['mcar', 'mar', 'mnar'] as const).map((t) => <div key={t}><h3><WhyTag why={t} /></h3>{(['rows', 'simple', 'knn', 'chain'] as const).map((m) => { const b = data.find((x) => x.truth === t && x.method === m)!; return (
    <div className="shift-row" key={m} title={`${NAMES[m]}: ${(b.shift * 100).toFixed(1)}% of a standard deviation, spread ${Math.round(b.spread * 100)}%`}><span>{NAMES[m]}</span><span className="track"><em /><i className={Math.abs(b.shift) < 0.02 ? 'good' : ''} style={{ left: `${100 - (Math.min(top, Math.max(0, -b.shift)) / top) * 92 - 6}%`, width: `${(Math.min(top, Math.abs(b.shift)) / top) * 92}%`, ...(b.shift > 0 ? { left: '94%' } : {}) }} /></span><b>{b.shift > 0 ? '+' : b.shift < -0.0005 ? '−' : ''}{Math.abs(b.shift * 100).toFixed(1)}%</b></div>) })}</div>)}</div>
}

export default function CaseStudy() {
  const [d, setD] = useState<Data | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api.caseStudy().then(setD, (e: Error) => setError(e.message)) }, [])
  if (error) return <p className="error" role="alert">{error}</p>
  if (!d) return <p className="loading" role="status">Opening the case study…</p>
  const r = d.result, words = r.gaps.find((g) => g.name === 'narrative_words')!, date = (s: string) => new Date(s).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  return (
    <>
      <div className="head"><div><h1>150,000 bank complaints</h1><p>Real complaints to the US Consumer Financial Protection Bureau, {date(d.start)} to {date(d.end)}</p></div></div>
      <div className="study">
        <section className="halves story"><div><h2>Half of the stories are missing, and it is no accident</h2>
          <p>{pct(words.pct)} of the complaints have no written story. Every complaint that came by phone, post or referral is among them, because only the website asks for one. On the website {pct(d.channels[0].rate * 100)} are empty too, because a story is published only when the customer agrees.</p>
          <p>Whoever deletes the empty rows keeps only web users, and {num(r.rows - r.complete_rows)} complaints are gone.</p></div>
          <RateBars chart={{ by: 'channel', bars: d.channels.filter((c) => c.rows >= 100) }} average={words.pct} why="mar" /></section>
        <Overview r={r} />
        <Filling r={r} />
        <section aria-labelledby="c-b"><h2 id="c-b">Does the repair find the true average?</h2><p className="muted">We took company_hist_relief_rate, which is almost complete, hid 30% of it in three ways and repaired it, 30 times over. The bar shows how far the average moved, as a share of the standard deviation. No bar means it found the truth.</p><Shift data={d.bias} />
          <p>When the gaps follow other columns, MICE lands within 1% while the median is {Math.abs(d.bias.find((b) => b.truth === 'mar' && b.method === 'simple')!.shift * 100).toFixed(0)}% off. When values hide themselves, every method misses by a wide margin.</p></section>
        <section aria-labelledby="c-a"><h2 id="c-a">How often is GapLens right?</h2><p className="muted">Invented tables where we decided why the cells are empty. {d.accuracy[0].repeats} tables for each line, and GapLens got no hint about the reason.</p>
          <div className="table-wrap"><table className="grid nums"><thead><tr><th scope="col">True reason</th><th scope="col">Rows</th><th scope="col">Empty</th><th scope="col">Said “by chance”</th><th scope="col">Said “follows other columns”</th></tr></thead><tbody>{d.accuracy.map((a) => <tr key={`${a.truth}${a.rows}${a.share}`}><th scope="row">{WHY[a.truth].name}</th><td>{num(a.rows)}</td><td>{a.share * 100}%</td><td className={a.truth === 'mcar' ? 'best' : ''}>{a.mcar}</td><td className={a.truth === 'mar' ? 'best' : ''}>{a.mar}</td></tr>)}</tbody></table></div>
          <p>Values that hide themselves were never named as such. They cannot be found in the data, and so GapLens asks the person who knows the table.</p></section>
        <p className="muted small">The bureau stopped publishing written stories in August 2026. You can see it as the last step in “Gaps over time”.</p>
      </div>
    </>
  )
}
