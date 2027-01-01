import { useEffect, useRef, type ReactNode } from 'react'
import { CircleCheck, CircleHelp, Dices, EyeOff, Link2, X } from 'lucide-react'
import { WHY, type User, type Why } from '../api'

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  )
}

const ICON = { mcar: Dices, mar: Link2, mnar: EyeOff, rule: CircleCheck, unclear: CircleHelp } as const
export function WhyTag({ why, short = false }: { why: Why; short?: boolean }) {
  const Icon = ICON[why]
  return <span className={`tag ${why}`} title={WHY[why].says}><Icon size={14} aria-hidden />{short ? WHY[why].short : WHY[why].name}</span>
}

export function Avatar({ user, size = 36 }: { user: User; size?: number }) {
  if (user.avatar) return <img className="avatar" src={user.avatar} alt="" width={size} height={size} />
  const letters = user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()
  return <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden>{letters}</span>
}

/** Built on the browser's own dialog, so focus and Escape work. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; if (d && !d.open) { if (d.showModal) d.showModal(); else d.setAttribute('open', '') } }, [])
  const close = () => { if (ref.current?.close) ref.current.close(); else onClose() }
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) close() }}>
      <div className="dialog-in"><button type="button" className="icon-btn close" onClick={close} aria-label="Close"><X size={18} /></button>{children}</div>
    </dialog>
  )
}
