import { useState } from 'react'
import { num, pct, short, VERSION, type Gap, type Preview, type RateChart, type Result, type VersionScore, type Why } from '../api'

/** Share of empty cells in each group. The line is the average of the whole column. */
export function RateBars({ chart, average, why }: { chart: RateChart; average: number; why: Why }) {
  return (
    <figure className="rates" aria-label={`Share of empty cells by ${chart.by}`}>
      <figcaption>Empty cells by <b>{chart.by}</b></figcaption>
      <ul>{chart.bars.map((b) => (
        <li key={b.label} title={`${b.label}: ${pct(b.rate * 100)} empty, ${num(b.rows)} rows`}>
          <span className="name">{b.label}</span><span className="track"><i className={why} style={{ width: `${b.rate * 100}%` }} /><em style={{ left: `${average}%` }} /></span><span className="val">{pct(b.rate * 100)}</span>
        </li>))}</ul>
      <small>The thin line marks the whole column, {pct(average)}.</small>
    </figure>
  )
}

/** Model scores with the range of the five test folds. */
export function Scores({ rows, metric }: { rows: VersionScore[]; metric: 'auc' | 'r2' }) {
  const low = Math.min(...rows.map((r) => r.low)), high = Math.max(...rows.map((r) => r.high)), room = Math.max(0.01, high - low)
  const [a, b] = [Math.max(metric === 'auc' ? 0 : -1, low - room * 0.08), Math.min(1, high + room * 0.08)]
  const x = (v: number) => `${((v - a) / (b - a)) * 100}%`
  const ticks = [0, 1, 2, 3].map((i) => a + ((b - a) * (i + 0.5)) / 4)
  return (
    <div className="scores">
      {rows.map((r) => (
        <div key={r.method} className={`score ${r.method}`} title={`${VERSION[r.method]}: ${r.score.toFixed(3)}, folds from ${r.low.toFixed(3)} to ${r.high.toFixed(3)}`}>
          <span className="name">{VERSION[r.method]}</span>
          <span className="track">{ticks.map((t) => <em key={t} style={{ left: x(t) }} />)}<i className="range" style={{ left: x(r.low), width: `calc(${x(r.high)} - ${x(r.low)})` }} /><i className="dot" style={{ left: x(r.score) }} /></span>
          <span className="val">{r.score.toFixed(3)}</span>
        </div>
      ))}
      <div className="score axis" aria-hidden><span /><span className="track">{ticks.map((t) => <small key={t} style={{ left: x(t) }}>{t.toFixed(2)}</small>)}</span><span /></div>
    </div>
  )
}

/** Real values in green, filled ones stacked on top in gold. */
export function FillChart({ data }: { data: Preview }) {
  const [at, setAt] = useState(-1)
  const top = Math.max(1, ...data.bars.map((b) => b.seen + b.filled)), b = data.bars[at], text = data.bars.length > 0 && data.seen === null && data.bars.some((x) => !x.label.includes(' to '))
  return (
    <figure className="fillchart" aria-label={`Real and filled values of ${data.column}`}>
      <div className="cols" onPointerLeave={() => setAt(-1)}>{data.bars.map((x, i) => (
        <div key={x.label} className={i === at ? 'on' : ''} onPointerEnter={() => setAt(i)} title={`${x.label}: ${num(x.seen)} real, ${num(x.filled)} filled`}>
          <span><i className="new" style={{ height: `${(x.filled / top) * 100}%` }} /><i className="old" style={{ height: `${(x.seen / top) * 100}%` }} /></span>{text && <small>{x.label}</small>}
        </div>))}</div>
      {!text && data.bars.length > 0 && <div className="ends" aria-hidden><span>{data.bars[0].label.split(' to ')[0]}</span><span>{data.bars.at(-1)!.label.split(' to ')[1]}</span></div>}
      <figcaption><ul className="legend"><li><i className="sw seen" />Real</li><li><i className="sw mar" />Filled in</li></ul><span className="muted">{b ? `${b.label}: ${num(b.seen)} real, ${num(b.filled)} filled` : `${num(data.rows)} rows shown`}</span></figcaption>
    </figure>
  )
}

/** One small line per column, all on the same 0 to 100% scale. */
export function Timeline({ data, gaps }: { data: NonNullable<Result['timeline']>; gaps: Gap[] }) {
  const [at, setAt] = useState(-1)
  const n = data.labels.length, x = (i: number) => (n > 1 ? (i / (n - 1)) * 300 : 150)
  return (
    <div className="timeline">
      <ul onPointerLeave={() => setAt(-1)}>{gaps.filter((g) => data.series[g.name]).slice(0, 10).map((g) => {
        const s = data.series[g.name], line = s.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${(38 - v * 34).toFixed(1)}`).join('')
        return (
          <li key={g.name}><span className="name" title={g.name}>{g.name}</span>
            <svg viewBox="0 0 300 40" preserveAspectRatio="none" className={g.verdict} role="img" aria-label={`${g.name}: from ${pct(s[0] * 100)} to ${pct(s[n - 1] * 100)} empty`}
              onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setAt(Math.round(((e.clientX - b.left) / b.width) * (n - 1))) }}>
              <path className="area" d={`${line}L300 39L0 39Z`} /><path className="line" d={line} />{at >= 0 && at < n && <path className="cursor" d={`M${x(at)} 0V40`} />}
            </svg><span className="val">{pct(s[at >= 0 && at < n ? at : n - 1] * 100)}</span></li>)
      })}</ul>
      <div className="ends" aria-hidden><span /><span><span>{data.labels[0]}</span><span>{at > 0 && at < n - 1 ? data.labels[at] : ''}</span><span>{data.labels[n - 1]}</span></span><span /></div>
    </div>
  )
}

/** Which columns are empty at the same time? */
export function Patterns({ rows, names }: { rows: Result['patterns']; names: string[] }) {
  const shown = names.slice(0, 12), top = Math.max(...rows.map((r) => r.pct))
  return (
    <div className="table-wrap"><table className="patterns"><thead><tr>{shown.map((n) => <th key={n} scope="col"><span>{n}</span></th>)}<th scope="col" className="wide-cell"><span className="flat">Rows</span></th></tr></thead>
      <tbody>{rows.slice(0, 8).map((r) => <tr key={r.columns.join()}>{shown.map((n) => <td key={n}><i className={r.columns.includes(n) ? 'hole' : 'full'} /><span className="sr">{r.columns.includes(n) ? 'empty' : 'filled'}</span></td>)}
        <td className="wide-cell"><span className="track"><i style={{ width: `${(r.pct / top) * 100}%` }} /></span><span className="val">{pct(r.pct)}</span></td></tr>)}</tbody></table></div>
  )
}

/** How far each method was from cells we hid on purpose. Shorter is better. */
export function Recovery({ gap }: { gap: Gap }) {
  const r = gap.recovery!, all = Object.entries(r.methods) as ['simple' | 'knn' | 'chain', { error: number; shape: number | null }][]
  const top = Math.max(1, ...all.map(([, v]) => v.error)), best = Math.min(...all.map(([, v]) => v.error))
  return (
    <ul className="recovery">{all.map(([m, v]) => (
      <li key={m}><span className="name">{VERSION[m]}</span><span className="track"><i className={v.error === best ? 'best' : ''} style={{ width: `${(v.error / top) * 100}%` }} /></span>
        <span className="val">{r.measure === 'wrong' ? `${Math.round(v.error * 100)}% wrong` : short(v.error)}</span><small>{r.measure === 'error' ? `keeps ${Math.round((v.shape ?? 0) * 100)}% of the spread` : ''}</small></li>))}</ul>
  )
}
