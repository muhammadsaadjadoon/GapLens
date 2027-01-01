import { useMemo, useState } from 'react'
import { WHY } from '../api'
import { SHOWN, simulate, toIncome, type Fix, type Reason } from './lab'
import { Segmented } from './ui'

const X = (x: number) => 52 + ((Math.max(-2.7, Math.min(2.7, x)) + 2.7) / 5.4) * 560, Y = (y: number) => 330 - ((Math.max(-2.8, Math.min(2.8, y)) + 2.8) / 5.6) * 310
const STORY: Record<Reason, string> = {
  mcar: 'A form got lost in the post. It could have been anybody’s.',
  mar: 'Older people skip the question more often. You know everybody’s age, so you can see it happening.',
  mnar: 'People who earn a lot skip the question because they earn a lot. The reason is in the cell you cannot see.',
}
const FIX: { value: Fix; label: string }[] = [{ value: 'rows', label: 'Delete rows' }, { value: 'simple', label: 'Median' }, { value: 'line', label: 'Predict' }, { value: 'chain', label: 'MICE' }]

export default function LabView() {
  const [reason, setReason] = useState<Reason>('mar')
  const [fix, setFix] = useState<Fix>('rows')
  const [share, setShare] = useState(35)
  const [force, setForce] = useState(1.4)
  const t = useMemo(() => simulate(reason, share / 100, force, fix), [reason, share, force, fix])
  const off = Math.round(t.after * 700), good = Math.abs(t.after) < 0.06, wide = Math.abs(1 - t.spread) < 0.06
  const money = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`
  const after = toIncome(t.truth + t.after)
  const verdict = Math.abs(t.z) > 3.3 ? 'The gaps follow age.' : 'Age looks the same with and without a gap.'
  return (
    <div className="lab">
      <div className="lab-side">
        <fieldset><legend>Why are the incomes missing?</legend>
          {(['mcar', 'mar', 'mnar'] as const).map((k) => <label key={k} className={`reason ${k}`}><input type="radio" name="reason" checked={reason === k} onChange={() => setReason(k)} /><span><b>{WHY[k].name}</b><small>{WHY[k].short}. {STORY[k]}</small></span></label>)}
        </fieldset>
        <label className="range-field"><span>Empty cells<b>{share}%</b></span><input type="range" min={5} max={70} value={share} onChange={(e) => setShare(+e.target.value)} /></label>
        <label className="range-field"><span>How strong is the reason?<b>{reason === 'mcar' ? 'No reason' : force < 0.9 ? 'Weak' : force < 1.9 ? 'Clear' : 'Strong'}</b></span><input type="range" min={0.3} max={3} step={0.1} value={force} disabled={reason === 'mcar'} onChange={(e) => setForce(+e.target.value)} /></label>
      </div>
      <div className="lab-main">
        <div className="lab-fix"><span>Repair with</span><Segmented label="Repair with" value={fix} onChange={setFix} options={FIX} /></div>
        <svg viewBox="0 0 640 372" role="img" aria-label={`Age and income of 360 people. True average income ${money(toIncome(t.truth))}, after the repair ${money(after)}.`}>
          <line x1="52" x2="612" y1="330" y2="330" className="axis" /><line x1="52" x2="52" y1="20" y2="330" className="axis" />
          {[-2, -1, 0, 1, 2].map((v) => <text key={v} x={X(v)} y="350" textAnchor="middle">{45 + v * 13}</text>)}<text x="612" y="368" textAnchor="end">Age</text>
          {[-2, 0, 2].map((v) => <text key={v} x="46" y={Y(v) + 4} textAnchor="end">{toIncome(v) / 1000}k</text>)}<text x="58" y="18">Income per month</text>
          {SHOWN.map((p, i) => <circle key={i} r={t.hidden[i] ? 4.6 : 3.9} className={t.hidden[i] ? (fix === 'rows' ? `gone ${reason}` : 'fixed') : 'here'} style={{ transform: `translate(${X(p.x).toFixed(1)}px, ${Y(t.filled[i]).toFixed(1)}px)` }} />)}
          <g className="truth"><line x1="52" x2="612" y1={Y(t.truth)} y2={Y(t.truth)} /></g>
          <g className="result" style={{ transform: `translateY(${Y(t.truth + t.after)}px)` }}><line x1="52" x2="612" y1="0" y2="0" /></g>
        </svg>
        <ul className="legend"><li><i className="sw dotty seen" />Known</li><li><i className={`sw dotty ${fix === 'rows' ? `open ${reason}` : 'mar'}`} />{fix === 'rows' ? 'Missing' : 'Filled in'}</li><li><i className="sw dash" />True average</li><li><i className="sw solid" />Average after the repair</li></ul>
        <dl className="lab-read" aria-live="polite">
          <div><dt>Average income</dt><dd>{money(after)}</dd><small className={good ? 'ok' : 'bad'}>{good ? 'Close to the truth' : `${money(Math.abs(off))} too ${off < 0 ? 'low' : 'high'}`}</small></div>
          <div><dt>Spread kept</dt><dd>{Math.round(t.spread * 100)}%</dd><small className={wide ? 'ok' : 'bad'}>{wide ? 'Looks natural' : t.spread < 1 ? 'Values look too much alike' : 'Too wide'}</small></div>
          <div><dt>What a test sees</dt><dd className="words">{verdict}</dd><small>{reason === 'mnar' ? 'It cannot see the real reason.' : reason === 'mar' ? 'That is the real reason.' : 'Correct, it was chance.'}</small></div>
        </dl>
      </div>
    </div>
  )
}
