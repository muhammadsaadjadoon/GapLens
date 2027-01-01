export type Why = 'mcar' | 'mar' | 'mnar' | 'rule' | 'unclear'
export type Answer = 'yes' | 'no' | 'unsure'
export type Method = 'leave' | 'simple' | 'flag' | 'label' | 'knn' | 'chain' | 'drop'
export type Version = 'rows' | 'simple' | 'flag' | 'knn' | 'chain' | 'pick' | 'none'
export type Plan = Record<string, Method>

export interface User { id: number; name: string; email: string | null; role: string; avatar: string | null; guest: boolean; since: string }
export interface Test { column: string; test: string; p: number; p_adjusted: number; effect: number; kind: string; mean_gap?: number; mean_seen?: number; smd?: number }
export interface RateChart { by: string; bars: { label: string; rate: number; rows: number }[] }
export interface Gap {
  name: string; kind: string; gaps: number; pct: number; answer: Answer; verdict: Why; strength: 'weak' | 'moderate' | 'strong' | null; reason: string
  role: 'input' | 'target' | 'label'; auc: number | null; tests: Test[]; rule: { text: string } | null; charts: RateChart[]
  recovery: { measure: 'error' | 'wrong'; hidden: number; methods: Record<'simple' | 'knn' | 'chain', { error: number; shape: number | null }> } | null
  mean: { seen: number; filled: number; low: number; high: number; sd: number; share: number } | null
  advice: { method: Method; why: string }
}
export interface Score { score: number; low: number; high: number; gain: number; p: number }
export interface VersionScore extends Score { method: Version; model: 'linear' | 'trees' }
export interface MapData { columns: string[]; rows: number[]; shade: number[][]; text: (string | null)[][]; by_time: boolean }
export interface Result {
  rows: number; columns: number; target: string | null; time: string | null; task: 'binary' | 'multiclass' | 'regression' | null; classes: string[]; notes: string[]
  cells_empty: number; cells_pct: number; hidden_found: number; complete_rows: number; complete_pct: number; skipped: string[]; verdict: string
  whole: { statistic: number; df: number; p: number; patterns: number; columns: number; rows: number; random: boolean } | null
  gaps: Gap[]; plan: Plan; map: MapData
  impact: { metric: 'auc' | 'r2'; rows: VersionScore[]; skipped: Record<string, string>; complete_rows_pct: number; rows_used: number } | null
  patterns: { columns: string[]; rows: number; pct: number }[]; together: { a: string; b: string; link: number; both: number }[]
  timeline: { labels: string[]; rows: number[]; series: Record<string, number[]> } | null
}
export interface Summary {
  cells_pct: number; cells_empty: number; rows: number; columns: number; gap_columns: number; complete_pct: number
  kinds: Record<Why, number>; verdict: string; target: string | null; shares: [string, number, Why][]
}
export interface StudyCard { id: string; name: string; file: string; status: 'running' | 'done' | 'failed'; progress: number; step: string; summary: Summary | null; created: string }
export interface Study extends StudyCard { setup: { target: string | null; time: string | null; hidden: Record<string, string[]>; answers: Record<string, Answer> }; result: Result | null; plan: Plan | null }
export interface DatasetColumn { name: string; kind: string; unique: number; missing: number; can_be_target: boolean; can_be_time: boolean; self_hint: boolean }
export interface Dataset {
  id: string; name: string; rows: number; columns: DatasetColumn[]; preview: (string | null)[][]
  hidden: { column: string; value: string; count: number; sure: boolean }[]; suggested: { target: string | null; time: string | null }
}
export interface Sample { id: string; title: string; about: string; source: string }
export interface Preview {
  column: string; method: Method; rows: number; bars: { label: string; seen: number; filled: number }[]
  seen: { mean: number; sd: number } | null; after: { mean: number; sd: number } | null
}
export interface CaseStudy {
  result: Result; start: string; end: string; channels: { label: string; rate: number; rows: number }[]
  bias: { truth: 'mcar' | 'mar' | 'mnar'; method: 'rows' | 'simple' | 'knn' | 'chain'; shift: number; se: number; spread: number }[]
  accuracy: { rows: number; share: number; truth: 'mcar' | 'mar' | 'mnar'; mcar: number; mar: number; unclear: number; repeats: number }[]
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, { ...init, headers: { 'X-GapLens': '1', ...init.headers } })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError('The GapLens server is not answering. Start it with "python run.py" and try again.', 0)
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    let text = `The server could not finish this request (code ${res.status}).`
    if (typeof body?.detail === 'string') text = body.detail
    else if (Array.isArray(body?.detail)) text = explain(body.detail[0])
    if (res.status === 401 && path !== '/auth/login') window.dispatchEvent(new Event('gaplens-signed-out'))
    throw new ApiError(text, res.status)
  }
  return res
}

function explain(d: { loc?: string[]; msg?: string }): string {
  const field = d.loc?.at(-1) ?? ''
  if (field === 'email') return 'Enter a valid email address.'
  if (field === 'password' || field === 'new') return 'The password needs at least 8 characters.'
  if (field === 'name') return 'Enter a name with 1 to 80 characters.'
  return d.msg ?? 'Check the form and try again.'
}

const json = async <T,>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> => {
  const res = await send(path, { method, signal, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }) })
  return (res.status === 204 ? undefined : await res.json()) as T
}
const files = async <T,>(path: string, parts: Record<string, File>): Promise<T> => {
  const f = new FormData()
  for (const [k, v] of Object.entries(parts)) f.append(k, v)
  return (await send(path, { method: 'POST', body: f })).json() as Promise<T>
}

export const api = {
  me: () => json<{ user: User | null }>('/me'),
  register: (name: string, email: string, password: string) => json<{ user: User }>('/auth/register', 'POST', { name, email, password }),
  login: (email: string, password: string) => json<{ user: User }>('/auth/login', 'POST', { email, password }),
  guest: () => json<{ user: User }>('/auth/guest', 'POST'),
  logout: () => json<void>('/auth/logout', 'POST'),
  profile: (body: { name?: string; role?: string; avatar?: string }) => json<{ user: User }>('/me', 'PATCH', body),
  password: (current: string, next: string) => json<void>('/me/password', 'POST', { current, new: next }),
  deleteAccount: (password: string) => json<void>('/me/delete', 'POST', { password }),
  samples: () => json<Sample[]>('/samples'),
  useSample: (id: string) => json<Dataset>(`/datasets/sample/${id}`, 'POST'),
  upload: (file: File) => files<Dataset>('/datasets', { file }),
  studies: () => json<StudyCard[]>('/studies'),
  study: (id: string, signal?: AbortSignal) => json<Study>(`/studies/${id}`, 'GET', undefined, signal),
  newStudy: (body: { dataset_id: string; name: string; target: string | null; time: string | null; hidden: Record<string, string[]>; answers: Record<string, Answer> }) => json<StudyCard>('/studies', 'POST', body),
  changeStudy: (id: string, body: { name?: string; plan?: Plan; answers?: Record<string, Answer> }) => json<{ name: string; plan: Plan }>(`/studies/${id}`, 'PATCH', body),
  rerun: (id: string) => json<StudyCard>(`/studies/${id}/rerun`, 'POST'),
  deleteStudy: (id: string) => json<void>(`/studies/${id}`, 'DELETE'),
  score: (id: string, plan: Plan) => json<Record<'linear' | 'trees', Score>>(`/studies/${id}/score`, 'POST', { plan }),
  preview: (id: string, column: string, method: Method, signal?: AbortSignal) => json<Preview>(`/studies/${id}/preview?column=${encodeURIComponent(column)}&method=${method}`, 'GET', undefined, signal),
  caseStudy: () => json<CaseStudy>('/case-study'),
}

export const num = (n: number) => n.toLocaleString('en-US')
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`
export const pct = (n: number) => (n > 0 && n < 0.1 ? 'under 0.1%' : n < 100 && n > 99.9 ? 'over 99.9%' : `${n.toFixed(n < 10 ? 1 : 0)}%`)
export const short = (n: number) => (Math.abs(n) >= 1000 ? num(Math.round(n)) : Number(n.toPrecision(3)).toString())
export const pText = (p: number) => (p < 0.001 ? 'under 0.001' : p.toFixed(3))
export function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export const WHY: Record<Why, { name: string; short: string; says: string; means: string }> = {
  mcar: { name: 'By chance', short: 'MCAR', says: 'Missing completely at random', means: 'No other column is different where this one is empty. Deleting rows costs you data but does not bend the averages. The median is fine for a few gaps, though it makes values too much alike.' },
  mar: { name: 'Follows other columns', short: 'MAR', says: 'Missing at random, given the other columns', means: 'You can see who has the gaps. Use the other columns to fill them, or your averages will move.' },
  mnar: { name: 'Hides its own value', short: 'MNAR', says: 'Missing not at random', means: 'The values you cannot see differ from the ones you can. No method fully repairs this from the table alone.' },
  rule: { name: 'Empty on purpose', short: 'By design', says: 'Structurally missing', means: 'The question does not apply to these rows. Record that, and do not invent a value.' },
  unclear: { name: 'Too few gaps', short: 'Unclear', says: 'Not enough evidence', means: 'There are not enough gaps to tell. With so few, the filling method hardly matters.' },
}
export const METHOD: Record<Method, { name: string; about: string }> = {
  simple: { name: 'Median or most common', about: 'Puts the middle value, or the most common word, in every gap.' },
  flag: { name: 'Median with a gap flag', about: 'The same, plus a new column that remembers where the gaps were.' },
  label: { name: 'Write “Missing”', about: 'Makes the gap a value of its own.' },
  knn: { name: 'Similar rows', about: 'Averages the value over the rows that look most alike (KNN).' },
  chain: { name: 'MICE', about: 'Predicts the value from the other columns, then borrows a real value from a close match.' },
  leave: { name: 'Leave empty', about: 'Changes nothing.' },
  drop: { name: 'Remove the column', about: 'Takes the whole column out.' },
}
export const VERSION: Record<Version, string> = {
  rows: 'Rows with gaps deleted', simple: 'Median or most common', flag: 'Median with a gap flag', knn: 'Similar rows (KNN)', chain: 'MICE', pick: 'Suggested plan', none: 'Gaps left empty',
}

export const metric = (m: 'auc' | 'r2') => (m === 'auc' ? 'AUC' : 'R²')
