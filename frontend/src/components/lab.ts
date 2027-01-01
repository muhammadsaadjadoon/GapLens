/** The simulation behind the Lab. 1,200 invented people whose income rises with age. */
export type Reason = 'mcar' | 'mar' | 'mnar'
export type Fix = 'rows' | 'simple' | 'line' | 'chain'

function random(seed: number) {
  let s = seed
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const bell = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r())
export const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
const spread = (v: number[]) => { const m = mean(v); return Math.sqrt(mean(v.map((x) => (x - m) ** 2))) }

const r = random(20270101), N = 1200
/** x is age and y is income, both on a standard scale. luck decides whose cell is emptied, noise is used by the MICE fix. */
const PEOPLE = Array.from({ length: N }, () => { const x = bell(r); return { x, y: 0.68 * x + 0.733 * bell(r), luck: r(), noise: bell(r) } })

export interface Trial { hidden: boolean[]; filled: number[]; truth: number; seen: number; after: number; spread: number; ageGap: number; z: number }
export function simulate(reason: Reason, share: number, force: number, fix: Fix): Trial {
  const pull = PEOPLE.map((p) => force * (reason === 'mcar' ? 0 : reason === 'mar' ? p.x : p.y))
  let low = -30, high = 30
  for (let i = 0; i < 50; i++) { const m = (low + high) / 2; if (mean(pull.map((z) => 1 / (1 + Math.exp(-m - z)))) < share) low = m; else high = m }
  const hidden = PEOPLE.map((p, i) => p.luck < 1 / (1 + Math.exp(-low - pull[i])))
  const open = PEOPLE.filter((_, i) => !hidden[i]), ys = open.map((p) => p.y).sort((a, b) => a - b), xs = open.map((p) => p.x)
  const mx = mean(xs), my = mean(ys), slope = mean(open.map((p) => (p.x - mx) * (p.y - my))) / mean(xs.map((x) => (x - mx) ** 2))
  const rest = spread(open.map((p) => p.y - my - slope * (p.x - mx))), middle = ys[Math.floor(ys.length / 2)]
  const filled = PEOPLE.map((p, i) => (!hidden[i] || fix === 'rows' ? p.y : fix === 'simple' ? middle : my + slope * (p.x - mx) + (fix === 'chain' ? rest * p.noise : 0)))
  const use = fix === 'rows' ? open.map((p) => p.y) : filled, truth = PEOPLE.map((p) => p.y), sd = spread(truth)
  const gone = PEOPLE.filter((_, i) => hidden[i]).map((p) => p.x), ageGap = mean(gone) - mx
  return { hidden, filled, truth: mean(truth), seen: my, after: (mean(use) - mean(truth)) / sd, spread: spread(use) / sd, ageGap, z: ageGap / Math.sqrt(spread(gone) ** 2 / gone.length + spread(xs) ** 2 / xs.length) }
}
export const SHOWN = PEOPLE.slice(0, 360)
export const toIncome = (y: number) => 3100 + y * 700
