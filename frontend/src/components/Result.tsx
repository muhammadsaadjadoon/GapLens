import { useState } from 'react'
import { METHOD, num, pct, pText, plural, short, VERSION, WHY, type Gap, type Result, type VersionScore } from '../api'
import { Patterns, RateBars, Recovery, Scores, Timeline } from './charts'
import GapMap from './GapMap'
import { Segmented, WhyTag } from './ui'

const list = (v: string[]) => (v.length < 2 ? v.join('') : `${v.slice(0, -1).join(', ')} and ${v.at(-1)}`)

/** One or two sentences under the headline. */
export function summary(r: Result): string {
  const by = (w: string) => r.gaps.filter((g) => g.verdict === w).map((g) => g.name)
  const parts = []
  if (by('mar').length) parts.push(`In ${list(by('mar').slice(0, 4))}${by('mar').length > 4 ? ` and ${by('mar').length - 4} more` : ''}, other columns show who has the gap.`)
  if (by('mnar').length) parts.push(`You said that ${list(by('mnar'))} can be missing because of its own value, so treat its average with care.`)
  if (by('rule').length) parts.push(`${list(by('rule'))} ${by('rule').length === 1 ? 'is' : 'are'} empty on purpose.`)
  if (by('mcar').length) parts.push(`${list(by('mcar'))} ${by('mcar').length === 1 ? 'looks' : 'look'} like plain chance.`)
  return parts.join(' ') || 'None of the columns has enough gaps to test.'
}

export function Overview({ r, onOpen }: { r: Result; onOpen?: (name: string) => void }) {
  const w = r.whole
  return (
    <>
      <div className="answer"><div><h2>{r.verdict}</h2><p>{summary(r)}</p></div>
        <dl className="figures"><div><dt>Cells empty</dt><dd>{pct(r.cells_pct)}</dd><small>{num(r.cells_empty)}{r.hidden_found > 0 && `, ${num(r.hidden_found)} behind a code`}</small></div><div><dt>Rows without a gap</dt><dd>{pct(r.complete_pct)}</dd><small>{num(r.complete_rows)} of {num(r.rows)}</small></div><div><dt>Columns with gaps</dt><dd>{r.gaps.length}</dd><small>of {r.columns}</small></div></dl></div>
      <section aria-labelledby="o-m"><h2 id="o-m">Gap map</h2><GapMap map={r.map} gaps={r.gaps} onOpen={onOpen} /></section>
      <section aria-labelledby="o-c"><h2 id="o-c">What to do with each column</h2>
        <div className="table-wrap"><table className="grid advice"><thead><tr><th scope="col">Column</th><th scope="col">Empty</th><th scope="col">Reason</th><th scope="col">Suggested</th><th scope="col">Why</th></tr></thead>
          <tbody>{r.gaps.map((g) => <tr key={g.name}><th scope="row">{onOpen ? <button className="link" onClick={() => onOpen(g.name)}>{g.name}</button> : g.name}</th><td>{pct(g.pct)}</td><td><WhyTag why={g.verdict} /></td><td>{METHOD[g.advice.method].name}</td><td className="muted">{g.advice.why}</td></tr>)}</tbody></table></div></section>
      {r.timeline && <section aria-labelledby="o-t"><h2 id="o-t">Gaps over time</h2><p className="muted">A sudden step usually means that a form, a system or a rule changed.</p><Timeline data={r.timeline} gaps={r.gaps} /></section>}
      <div className="halves">
        {r.gaps.length > 1 && <section aria-labelledby="o-p"><h2 id="o-p">Which cells are empty together</h2><p className="muted">Each line is one kind of row. Empty cells are gold.</p><Patterns rows={r.patterns} names={r.gaps.map((g) => g.name)} />
          {r.together[0] && r.together[0].link > 0.3 && <p>{r.together.filter((t) => t.link > 0.3).slice(0, 2).map((t) => t.link > 0.99 ? `${t.a} and ${t.b} are always empty together. ` : `${t.a} and ${t.b} are often empty together, in ${plural(t.both, 'row')}. `)}</p>}</section>}
        <section aria-labelledby="o-w"><h2 id="o-w">Test of the whole table</h2>
          {w ? <><p className="p-value"><b>{w.p < 0.001 ? '<0.001' : w.p.toFixed(3)}</b><span>p-value of Little’s test</span></p><p>{w.random ? 'The gaps could be completely random. That is not proof, so check the columns one by one.' : 'Completely random gaps would almost never look like this.'}</p><p className="muted small">χ² = {num(Math.round(w.statistic * 10) / 10)} with {w.df} degrees of freedom, from {plural(w.patterns, 'pattern')} in {plural(w.columns, 'number and date column')} and {num(w.rows)} rows. Columns are first put on a normal scale.</p></> : <p className="muted">Little’s test needs at least two number or date columns, and gaps in one of them.</p>}
          {r.notes.map((n) => <p className="muted small" key={n}>{n}</p>)}</section>
      </div>
    </>
  )
}

export function Rail({ gaps, value, onChange, extra }: { gaps: Gap[]; value: string; onChange: (n: string) => void; extra?: (g: Gap) => string }) {
  return <nav className="rail" aria-label="Columns with gaps"><ul>{gaps.map((g) => <li key={g.name}><button aria-current={g.name === value || undefined} onClick={() => onChange(g.name)}><span className="ring" aria-hidden><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="14" /><circle cx="18" cy="18" r="14" className={g.verdict} pathLength="100" strokeDasharray={`${Math.max(2, g.pct)} 100`} /></svg></span><span><b>{g.name}</b><small>{extra ? extra(g) : `${pct(g.pct)} empty`}</small></span></button></li>)}</ul></nav>
}

export function Reason({ g, children }: { g: Gap; children?: React.ReactNode }) {
  const tests = g.tests.slice(0, 8), money = g.mean
  return (
    <article className="reason-page">
      <header><div><h2>{g.name}</h2><p className="muted">{num(g.gaps)} empty cells, {pct(g.pct)} of the column</p></div><WhyTag why={g.verdict} /></header>
      <p className="lead">{g.reason}</p><p>{WHY[g.verdict].means}</p>
      {children}
      {g.charts.length > 0 && g.verdict !== 'mcar' && <div className="thirds">{g.charts.map((c) => <RateBars key={c.by} chart={c} average={g.pct} why={g.verdict} />)}</div>}
      <section><h3>Suggested: {METHOD[g.advice.method].name}</h3><p>{g.advice.why}{g.kind === 'number' && g.verdict === 'mar' && g.advice.method !== 'chain' && g.advice.method !== 'leave' && ' That is enough for a prediction. If you want true averages, choose MICE under Repair.'}</p>{g.recovery && <><p className="muted small">{g.recovery.measure === 'wrong' ? 'We hid cells that were filled and asked each method to guess them.' : 'We hid known cells and measured how far each method was from the truth. An error of 1 means it did no better than always answering the average.'}</p><Recovery gap={g} /></>}</section>
      {money && <section><h3>The true average</h3><p>The known values average <b>{short(money.seen)}</b>. With the gaps filled by MICE it is <b>{short(money.filled)}</b>, and somewhere between {short(money.low)} and {short(money.high)} in 95 of 100 cases.{g.verdict === 'mnar' && ' The values hide themselves, so the truth can still lie outside this range.'}</p></section>}
      {tests.length > 0 && <section><h3>Tests</h3><div className="table-wrap"><table className="grid"><thead><tr><th scope="col">Compared with</th><th scope="col">Average where empty</th><th scope="col">Average where filled</th><th scope="col">Difference</th><th scope="col">p-value</th></tr></thead>
        <tbody>{tests.map((t) => <tr key={t.column}><th scope="row">{t.column}</th>{t.kind === 'number' && t.mean_gap !== undefined ? <><td>{short(t.mean_gap)}</td><td>{short(t.mean_seen!)}</td></> : <td colSpan={2} className="muted">{t.kind === 'date' ? 'A date' : 'A category'}, {t.test}</td>}<td>{size(t.effect)}</td><td>{pText(t.p_adjusted)}</td></tr>)}</tbody></table></div>
        <p className="muted small">p-values are corrected for the number of tests.{g.auc !== null && ` A model that only sees the other columns can tell a gap from a filled cell with an AUC of ${g.auc.toFixed(2)}, where 0.5 is a coin flip.`}</p></section>}
    </article>
  )
}
const size = (e: number) => { const a = Math.abs(e); return `${a < 0.1 ? 'None' : a < 0.3 ? 'Small' : a < 0.5 ? 'Medium' : 'Large'} (${a.toFixed(2)})` }

/** What the numbers in the chart say, in a sentence. */
export function judge(rows: VersionScore[], metric: 'auc' | 'r2'): string {
  const get = (m: string) => rows.find((r) => r.method === m), unit = metric === 'auc' ? 'AUC' : 'R²'
  // Four methods are compared with the median, so each one has to clear a stricter bar.
  const better = rows.filter((r) => ['flag', 'knn', 'chain', 'pick'].includes(r.method) && r.gain > 0 && r.p < 0.05 / 4).sort((a, b) => b.gain - a.gain)[0], del = get('rows')
  const first = better ? `${VERSION[better.method]} beats the plain median by ${better.gain.toFixed(3)} ${unit}, more than chance would explain.` : 'No method beats the plain median by more than chance would explain. For this model, a simple repair is enough.'
  const second = del && del.gain < 0 ? ` Deleting rows costs ${Math.abs(del.gain).toFixed(3)} ${unit}${del.p < 0.05 ? '.' : ', though that difference could still be chance.'}` : ''
  return first + second
}

export function Filling({ r }: { r: Result }) {
  const m = r.impact
  const at = (k: string) => m?.rows.find((x) => x.method === 'simple' && x.model === k)?.score ?? 0
  const [model, setModel] = useState<'linear' | 'trees'>(at('linear') > at('trees') ? 'linear' : 'trees')
  const tested = r.gaps.filter((g) => g.recovery), rows = m?.rows.filter((x) => x.model === model) ?? []
  return (
    <>
      {m ? <section aria-labelledby="f-m"><div className="section-head"><h2 id="f-m">Which version of the data gives the best model?</h2><Segmented label="Model" value={model} onChange={setModel} options={[{ value: 'trees', label: 'Boosted trees' }, { value: 'linear', label: 'Linear' }]} /></div>
        <p className="lead">{judge(rows, m.metric)}</p>
        <p className="muted">Predicting {r.target}. {m.metric === 'auc' ? 'AUC, where 0.5 is guessing and 1 is perfect.' : 'R², where 0 is no better than the average and 1 is perfect.'} The bar shows the range over five test rounds.</p>
        <Scores rows={rows} metric={m.metric} />
        {Object.entries(m.skipped).map(([k, v]) => <p className="muted small" key={k}>{VERSION[k as 'rows']} was skipped. {v}</p>)}
        <p className="muted small">{num(m.rows_used)} rows. Filling rules were learned from the training rows of each round only. {model === 'linear' && 'A linear model cannot work with empty cells, so “Gaps left empty” is missing here.'}</p></section>
        : <section><h2>Model comparison</h2><p className="muted">{r.target ? r.notes.at(-1) : 'You did not choose something to predict, so no models were trained. Start another study with a target to compare the methods that way.'}</p></section>}
      {tested.length > 0 && <section aria-labelledby="f-r"><h2 id="f-r">Which method guesses hidden cells best?</h2><p className="muted">We hid cells that were known and filled them back in. Lower is better.</p>
        <div className="table-wrap"><table className="grid nums"><thead><tr><th scope="col">Column</th><th scope="col">Median or most common</th><th scope="col">Similar rows</th><th scope="col">MICE</th><th scope="col">MICE keeps the spread</th></tr></thead>
          <tbody>{tested.map((g) => { const v = g.recovery!.methods, best = Math.min(v.simple.error, v.knn.error, v.chain.error); return <tr key={g.name}><th scope="row">{g.name}</th>{(['simple', 'knn', 'chain'] as const).map((k) => <td key={k} className={v[k].error === best ? 'best' : ''}>{g.recovery!.measure === 'wrong' ? `${Math.round(v[k].error * 100)}% wrong` : v[k].error.toFixed(2)}</td>)}<td>{v.chain.shape === null ? <span className="muted">Text</span> : `${Math.round(v.chain.shape * 100)}%`}</td></tr> })}</tbody></table></div>
        <p className="muted small">For numbers, 1.00 is what you get by always answering the average. MICE adds natural scatter on purpose, so its single guesses are further off while its averages and spread are closer to the truth.</p></section>}
    </>
  )
}
