import { readFileSync } from 'node:fs'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App'
import type { CaseStudy, Study, VersionScore } from '../api'
import { simulate } from '../components/lab'
import { judge } from '../components/Result'

const bank = JSON.parse(readFileSync('../backend/gaplens/case_study/results.json', 'utf8')) as CaseStudy
const study: Study = {
  id: 'x1', name: 'My study', file: 'a.csv', status: 'done', progress: 100, step: 'Finished', created: '2027-01-01T00:00:00Z', plan: bank.result.plan, result: bank.result,
  summary: { cells_pct: 12, cells_empty: 90, rows: 500, columns: 5, gap_columns: 1, complete_pct: 50, kinds: { mcar: 0, mar: 1, mnar: 0, rule: 0, unclear: 0 }, verdict: 'The gaps are not random', target: 'y', shares: [['age', 12, 'mar']] },
  setup: { target: 'got_money_back', time: 'date_received', hidden: {}, answers: {} },
}
const user = { id: 1, name: 'Saad Jadoon', email: 's@example.com', role: 'AI Engineer', avatar: null, guest: false, since: '2027-01-01T00:00:00Z' }
const dataset = {
  id: 'd1', name: 'my_file.csv', rows: 500, preview: [['1', null, 'Yes']], suggested: { target: 'y', time: null }, hidden: [{ column: 'age', value: '-999', count: 20, sure: true }],
  columns: [['age', 0], ['income', 40], ['y', 0]].map(([name, missing]) => ({ name, missing, kind: 'number', unique: 2, can_be_target: true, can_be_time: false, self_hint: name === 'income' })),
}
let me: typeof user | null
const calls: { url: string; method: string; body: string }[] = []
const reply = (body: unknown, status = 200) => Promise.resolve(new Response(status === 204 ? null : JSON.stringify(body), { status }))
const score = { score: 0.7, low: 0.6, high: 0.8, gain: 0.01, p: 0.4 }

beforeEach(() => {
  me = user
  calls.length = 0
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ url, method, body: typeof init.body === 'string' ? init.body : '' })
    if (url === '/api/me') return reply({ user: me })
    if (url === '/api/auth/login') return reply({ detail: 'Email or password is not correct.' }, 401)
    if (url === '/api/samples') return reply([{ id: 'air', title: 'New York air', about: 'How warm?', source: 'Real' }])
    if (url === '/api/datasets') return reply(dataset, 201)
    if (url === '/api/studies' && method === 'POST') return reply({ ...study, result: null }, 201)
    if (url === '/api/studies') return reply([study])
    if (url.endsWith('/score')) return reply({ linear: score, trees: score })
    if (url.includes('/preview')) return reply({ column: 'sub_issue', method: 'label', rows: 10, bars: [{ label: 'a', seen: 5, filled: 1 }], seen: null, after: null })
    if (url.startsWith('/api/studies/x1')) return reply(study)
    if (url === '/api/case-study') return reply(bank)
    return reply({ detail: 'Not found' }, 404)
  }))
})
const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)

test('landing page shows the lab and both ways in', async () => {
  me = null
  open('/')
  expect(await screen.findByRole('button', { name: 'Try it without an account' })).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'MICE' }))
  expect(screen.getByText('Close to the truth')).toBeTruthy()
})

test('the lab teaches what it should', () => {
  for (const reason of ['mcar', 'mar'] as const) expect(Math.abs(simulate(reason, 0.35, 1.4, 'chain').after)).toBeLessThan(0.06)
  expect(simulate('mar', 0.35, 1.4, 'simple').after).toBeLessThan(-0.15)
  expect(simulate('mar', 0.35, 1.4, 'simple').spread).toBeLessThan(0.85)
  expect(simulate('mnar', 0.35, 1.4, 'chain').after).toBeLessThan(-0.15)
  expect(simulate('mar', 0.2, 1, 'rows').hidden.filter(Boolean).length / 1200).toBeCloseTo(0.2, 1)
})

test('private pages ask for a sign-in and show the error', async () => {
  me = null
  open('/app/lab')
  await userEvent.type(await screen.findByLabelText('Email'), 'a@b.co')
  await userEvent.type(screen.getByLabelText('Password'), 'not-the-password')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Email or password is not correct.')
})

test('a new study sends the codes and the answers', async () => {
  open('/app/new')
  await userEvent.upload(await screen.findByTestId('file'), new File(['x'], 'my_file.csv'))
  expect((await screen.findByLabelText<HTMLInputElement>('Study name')).value).toBe('My file')
  expect(screen.getByRole<HTMLInputElement>('checkbox').checked).toBe(true)
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await userEvent.click(within(screen.getByRole('group', { name: /Could income/ })).getByRole('button', { name: 'Yes' }))
  await userEvent.click(screen.getByRole('button', { name: 'Run the study' }))
  const sent = JSON.parse(calls.find((c) => c.url === '/api/studies' && c.method === 'POST')!.body)
  expect(sent).toMatchObject({ target: 'y', time: null, hidden: { age: ['-999'] }, answers: { income: 'yes' } })
})

test('a study can be read, compared and repaired', async () => {
  open('/app/studies/x1')
  expect(await screen.findByRole('heading', { name: 'The gaps are not random' })).toBeTruthy()
  await userEvent.click(screen.getAllByRole('button', { name: 'sub_issue' })[0])
  expect(await screen.findByText(/almost perfectly/)).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Comparison' }))
  expect(screen.getAllByText('Suggested plan').length).toBe(1)
  await userEvent.click(screen.getByRole('button', { name: 'Repair' }))
  await userEvent.click(screen.getByRole('radio', { name: /^Leave empty/ }))
  expect(JSON.parse(calls.find((c) => c.method === 'PATCH')!.body).plan.sub_issue).toBe('leave')
  await userEvent.click(screen.getByRole('button', { name: 'Test this plan' }))
  expect((await screen.findAllByText('0.700')).length).toBe(2)
  await userEvent.click(screen.getByRole('button', { name: 'Downloads' }))
  expect(screen.getByRole('link', { name: 'CSV' }).getAttribute('href')).toBe('/api/studies/x1/filled.csv')
})

test('the verdict on methods does not oversell', () => {
  const row = (method: VersionScore['method'], gain: number, p: number): VersionScore => ({ method, model: 'trees', score: 0.7 + gain, low: 0.6, high: 0.8, gain, p })
  expect(judge([row('simple', 0, 1), row('knn', 0.02, 0.03), row('rows', -0.1, 0.2)], 'auc')).toMatch(/^No method beats.*could still be chance/)
  expect(judge([row('simple', 0, 1), row('chain', 0.05, 0.001)], 'r2')).toMatch(/^MICE beats the plain median by 0.050 R²/)
})

test.each([['/app', 'Studies'], ['/app/lab', 'Lab'], ['/app/methods', 'Methods'], ['/app/case-study', '150,000 bank complaints'], ['/app/profile', 'Profile'], ['/app/studies/x1/report', 'My study']])('%s opens', async (path, title) => {
  open(path)
  expect(await screen.findByRole('heading', { level: 1, name: title })).toBeTruthy()
})
