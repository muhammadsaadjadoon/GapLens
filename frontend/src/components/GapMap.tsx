import { useEffect, useMemo, useRef, useState } from 'react'
import { WHY, type Gap, type MapData, type Why } from '../api'
import { useSession } from '../session'

const LANE = 22, GAP = 3
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(' ')})`
const COLORS = {
  dark: { low: [16, 66, 55], high: [29, 138, 111], text: '#dff7ee', gapText: '#05201b', mcar: '#5c9df5', mar: '#f2b33d', mnar: '#ee6aa7', rule: '#c3cec8', unclear: '#8fa39a', ring: '#c9fff0', back: '#06251f' },
  light: { low: [205, 230, 220], high: [124, 196, 175], text: '#0b2f27', gapText: '#fff', mcar: '#2b6bd0', mar: '#a66d00', mnar: '#c2296f', rule: '#6c7a74', unclear: '#8b9a93', ring: '#0c4a3c', back: '#f4faf7' },
}

/** One lane per column, one tick per row. The lens shows the real values under the pointer. */
export default function GapMap({ map, gaps, onOpen }: { map: MapData; gaps: Gap[]; onOpen?: (name: string) => void }) {
  const { theme } = useSession()
  const canvas = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null)
  const why = useMemo(() => Object.fromEntries(gaps.map((g) => [g.name, g.verdict])) as Record<string, Why | undefined>, [gaps])
  const lanes = map.columns.length, rows = map.rows.length, height = lanes * (LANE + GAP) - GAP
  useEffect(() => {
    const el = canvas.current?.parentElement
    if (!el || typeof ResizeObserver === 'undefined') return
    const o = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  useEffect(() => {
    const c = canvas.current, g = c?.getContext('2d')
    if (!c || !g || !width) return
    const k = Math.min(2, window.devicePixelRatio || 1), col = COLORS[theme]
    c.width = width * k; c.height = height * k
    g.setTransform(k, 0, 0, k, 0, 0)
    const step = width / rows
    const fill = (i: number, r: number) => { const s = map.shade[i][r]; return s < 0 ? col[why[map.columns[i]] ?? 'unclear'] : mix(col.low, col.high, s / 9) }
    for (let i = 0; i < lanes; i++) for (let r = 0; r < rows; r++) {
      g.fillStyle = fill(i, r)
      g.fillRect(r * step, i * (LANE + GAP), Math.ceil(step * 10) / 10 + 0.3, LANE)
    }
    if (!spot) return
    const R = Math.min(118, width / 3.2), w = 82, h = 27
    const row = Math.min(rows - 1, Math.max(0, Math.floor(spot.x / step))), lane = Math.min(lanes - 1, Math.max(0, Math.floor(spot.y / (LANE + GAP))))
    g.save()
    g.shadowColor = 'rgb(0 0 0 / 0.5)'; g.shadowBlur = 24
    g.beginPath(); g.arc(spot.x, spot.y, R, 0, 7); g.fillStyle = col.back; g.fill()
    g.shadowBlur = 0; g.clip()
    g.font = '500 12px "Instrument Sans Variable", sans-serif'; g.textBaseline = 'middle'
    const fx = (spot.x / step - row - 0.5) * w * 0.6, fy = (spot.y / (LANE + GAP) - lane - 0.5) * h
    for (let i = lane - 5; i <= lane + 5; i++) for (let r = row - 2; r <= row + 2; r++) {
      if (i < 0 || r < 0 || i >= lanes || r >= rows) continue
      const x = spot.x - fx + (r - row) * (w + 4) - w / 2, y = spot.y - fy + (i - lane) * (h + 4) - h / 2, text = map.text[i][r]
      g.fillStyle = fill(i, r)
      g.beginPath(); g.roundRect(x, y, w, h, 5); g.fill()
      g.fillStyle = text === null ? col.gapText : col.text
      let t = text ?? 'empty'
      while (t.length > 2 && g.measureText(t).width > w - 14) t = `${t.slice(0, -2)}…`
      g.fillText(t, x + 7, y + h / 2 + 0.5)
    }
    g.restore()
    g.lineWidth = 3; g.strokeStyle = col.ring; g.beginPath(); g.arc(spot.x, spot.y, R, 0, 7); g.stroke()
  }, [map, width, height, lanes, rows, spot, theme, why])

  const kinds = [...new Set(gaps.filter((g) => map.columns.includes(g.name)).map((g) => g.verdict))]
  const lane = spot ? Math.min(lanes - 1, Math.max(0, Math.floor(spot.y / (LANE + GAP)))) : -1
  const row = spot && width ? Math.min(rows - 1, Math.max(0, Math.floor((spot.x / width) * rows))) : -1
  return (
    <figure className="gapmap">
      <div className="gapmap-in">
        <ul className="lanes" style={{ gap: GAP }}>{map.columns.map((c, i) => <li key={c} style={{ height: LANE }} className={`${i === lane ? 'on' : ''} ${why[c] ? 'has' : ''}`}>{why[c] && onOpen ? <button onClick={() => onOpen(c)} title={`Open ${c}`}>{c}</button> : <span title={c}>{c}</span>}</li>)}</ul>
        <div className="tracks" style={{ height }}>
          <canvas ref={canvas} style={{ width: '100%', height }} role="img" aria-label={`Map of ${rows} rows and ${lanes} columns. ${gaps.map((g) => `${g.name} is ${g.pct}% empty`).join(', ')}.`}
            onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setSpot({ x: e.clientX - b.left, y: e.clientY - b.top }) }} onPointerLeave={() => setSpot(null)} />
        </div>
      </div>
      <figcaption>
        <ul className="legend"><li><i className="sw seen" />Value</li>{kinds.map((k) => <li key={k}><i className={`sw ${k}`} />{k === 'rule' ? 'Empty on purpose' : k === 'unclear' ? 'Empty, too few to tell' : `Empty, ${WHY[k].name.toLowerCase()}`}</li>)}</ul>
        <span className="muted">{lane >= 0 ? `Row ${map.rows[row].toLocaleString('en-US')}, ${map.columns[lane]}` : `${rows} rows${map.by_time ? ', oldest on the left' : ''}. Move over the map to read the cells.`}</span>
      </figcaption>
    </figure>
  )
}
