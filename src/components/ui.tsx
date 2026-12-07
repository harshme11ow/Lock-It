import { ArrowUpRight, CircleHelp, X } from 'lucide-react'
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useId, useRef } from 'react'

export const number = (value: number | null | undefined) => typeof value === 'number' ? Math.round(value).toString() : '—'

export function Button({ children, tone = 'primary', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'secondary' | 'quiet' | 'danger' }) {
  return <button type="button" {...props} className={['button', 'button-' + tone, props.className].filter(Boolean).join(' ')}>{children}</button>
}

export function Empty({ title, children, icon = <CircleHelp size={20} /> }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return <div className="empty"><div className="empty-icon">{icon}</div><strong>{title}</strong>{children && <div>{children}</div>}</div>
}

export function Heading({ title, children, description }: { title: string; children?: ReactNode; description?: string }) {
  return <header className="page-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{children && <div className="heading-actions">{children}</div>}</header>
}

export function PanelTitle({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return <div className="panel-title"><div>{icon && <span className="panel-icon">{icon}</span>}<h2>{title}</h2></div>{children}</div>
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

export function Modal({ title, children, close, compact = false }: { title: string; children: ReactNode; close: () => void; compact?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return <dialog className={compact ? 'dialog dialog-compact' : 'dialog'} ref={ref} aria-labelledby={id} onCancel={(event) => { event.preventDefault(); close() }} onClick={(event) => {
    if (event.target === event.currentTarget) {
      const rect = event.currentTarget.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close()
    }
  }}>
    <div className="dialog-header"><h2 id={id}>{title}</h2><button type="button" className="icon-button" aria-label="Close dialog" onClick={close}><X size={19} /></button></div>
    {children}
  </dialog>
}

export function LinkArrow() { return <ArrowUpRight size={14} aria-hidden /> }
export function ErrorText({ children }: { children: ReactNode }) { return children ? <p className="error-text" role="alert">{children}</p> : null }
