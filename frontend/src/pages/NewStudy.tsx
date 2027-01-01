import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api, num, pct, plural, type Answer, type Dataset } from '../api'
import Drop from '../components/Drop'
import { Segmented } from '../components/ui'
import { useSession } from '../session'
import { Samples } from './Studies'

const pretty = (file: string) => file.replace(/\.[^.]+$/, '').replaceAll(/[_-]+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase()).slice(0, 100) || 'My study'
const key = (h: { column: string; value: string }) => `${h.column}\n${h.value}`

export default function NewStudy() {
  const given = useLocation().state as { dataset?: Dataset; title?: string } | null
  return <Wizard key={given?.dataset?.id ?? 'empty'} given={given?.dataset ?? null} title={given?.title} />
}

function Wizard({ given, title }: { given: Dataset | null; title?: string }) {
  const { refresh } = useSession()
  const navigate = useNavigate()
  const sure = (d: Dataset | null) => new Set(d?.hidden.filter((h) => h.sure).map(key))
  const [data, setData] = useState(given)
  const [step, setStep] = useState(given ? 1 : 0)
  const [name, setName] = useState(title ?? '')
  const [target, setTarget] = useState(given?.suggested.target ?? '')
  const [time, setTime] = useState(given?.suggested.time ?? '')
  const [codes, setCodes] = useState(() => sure(given))
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const upload = async (f: File) => {
    setBusy(true); setError('')
    try {
      const d = await api.upload(f)
      setData(d); setName(pretty(d.name)); setTarget(d.suggested.target ?? ''); setTime(d.suggested.time ?? ''); setCodes(sure(d)); setAnswers({}); setStep(1)
    } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  const chosen = data?.hidden.filter((h) => codes.has(key(h))) ?? []
  const gaps = (data?.columns ?? []).map((c) => ({ ...c, missing: c.missing + chosen.filter((h) => h.column === c.name).reduce((n, h) => n + h.count, 0) })).filter((c) => c.missing > 0).sort((a, b) => b.missing - a.missing)
  const ask = gaps.filter((c) => c.name !== target)
  const run = async () => {
    setBusy(true); setError('')
    const hidden: Record<string, string[]> = {}
    for (const h of chosen) (hidden[h.column] ??= []).push(h.value)
    try {
      const s = await api.newStudy({ dataset_id: data!.id, name, target: target || null, time: time || null, hidden, answers: Object.fromEntries(Object.entries(answers).filter(([c, a]) => a !== 'unsure' && ask.some((x) => x.name === c))) })
      refresh()
      navigate(`/app/studies/${s.id}`)
    } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  const t = data?.columns.find((c) => c.name === target), same = !!target && target === time
  return (
    <div className="wizard">
      <div className="head"><div><h1>New study</h1>{data && step > 0 && <p>{data.name}, {num(data.rows)} rows and {data.columns.length} columns</p>}</div>{step > 0 && <button className="btn quiet small" onClick={() => { setStep(0); setData(null); setError('') }}>Use another file</button>}</div>
      <ol className="stepper" aria-label="Progress">{['Upload', 'Set up', 'Reasons'].map((s, i) => <li key={s} className={i === step ? 'on' : i < step ? 'past' : ''} aria-current={i === step ? 'step' : undefined}>{s}</li>)}</ol>
      {error && <p className="error" role="alert">{error}</p>}

      {step === 0 && <><Drop title="Drop your table here" text="CSV, Excel or Parquet, up to 100 MB and at least 100 rows." button="Choose a file" onFile={(f) => void upload(f)} busy={busy} /><section className="plain" aria-labelledby="n-s"><h2 id="n-s">Or open a sample</h2><Samples /></section></>}

      {step === 1 && data && <>
        {data.hidden.length > 0 && <section className="sheet gold" aria-labelledby="n-h"><h2 id="n-h">Do these mean “no answer”?</h2><p className="muted">Some files write a code or a word where a value is missing. Ticked ones are treated as empty.</p>
          <ul className="codes">{data.hidden.map((h) => <li key={key(h)}><label><input type="checkbox" checked={codes.has(key(h))} onChange={() => { const n = new Set(codes); if (!n.delete(key(h))) n.add(key(h)); setCodes(n) }} /><code>{h.value}</code><span>in <b>{h.column}</b>, {plural(h.count, 'time')}</span></label></li>)}</ul></section>}
        <section className="sheet" aria-labelledby="n-1"><h2 id="n-1">Set up the study</h2>
          <div className="fields">
            <label className="field">Study name<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
            <label className="field">What will you predict later?<select value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Nothing, only study the gaps</option>{data.columns.filter((c) => c.can_be_target).map((c) => <option key={c.name}>{c.name}</option>)}</select>
              <small>{!t ? 'Choose a column to see which filling method gives the best model.' : t.unique === 2 ? 'Two outcomes. Models are measured with AUC.' : t.kind === 'number' && t.unique > 20 ? 'A number. Models are measured with R².' : `${t.unique} classes. Models are measured with AUC.`}</small></label>
            <label className="field">Date column<select value={time} onChange={(e) => setTime(e.target.value)}><option value="">None</option>{data.columns.filter((c) => c.can_be_time).map((c) => <option key={c.name}>{c.name}</option>)}</select><small>Shows when the gaps began.</small></label>
          </div>
          {same && <p className="error">The target and the date must be two different columns.</p>}
          {!gaps.length && <p className="error">This table has no empty cells. {data.hidden.length ? 'Tick a code above if it means “no answer”.' : 'There is nothing to study in it.'}</p>}
          <button className="btn" onClick={() => setStep(2)} disabled={!name.trim() || same || !gaps.length}>Continue</button></section>
        <section className="plain" aria-labelledby="n-p"><h2 id="n-p">First rows</h2><div className="table-wrap"><table className="peek"><thead><tr>{data.columns.map((c) => <th key={c.name} scope="col">{c.name}</th>)}</tr></thead>
          <tbody>{data.preview.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={v === null || codes.has(`${data.columns[j].name}\n${v}`) ? 'hole' : ''}>{v ?? <span className="sr">empty</span>}</td>)}</tr>)}</tbody></table></div></section>
      </>}

      {step === 2 && data && <section className="sheet" aria-labelledby="n-2"><h2 id="n-2">Could the value itself be the reason?</h2>
        <p className="muted">Think of the person who left the cell empty. Would somebody with a very high or very low value be more likely to skip it? People with a high income often hide it. The table cannot show this, because those values are not there. Only you can know.</p>
        {ask.length ? <ul className="ask">{ask.map((c) => <li key={c.name}><div><b>{c.name}</b><small>{pct((c.missing / data.rows) * 100)} empty{c.self_hint && '. People often hold this kind of value back'}</small></div>
          <Segmented label={`Could ${c.name} be missing because of its own value?`} value={answers[c.name] ?? 'unsure'} onChange={(a) => setAnswers({ ...answers, [c.name]: a })} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unsure', label: 'Not sure' }]} /></li>)}</ul> : <p>Only the target has gaps, so there is nothing to answer here.</p>}
        <div className="row"><button className="btn" onClick={() => void run()} disabled={busy}>{busy ? 'Starting…' : 'Run the study'}</button><button className="btn quiet" onClick={() => setStep(1)}>Back</button></div>
        <p className="muted small">Your file stays on this computer and is deleted together with the study.</p></section>}
    </div>
  )
}
