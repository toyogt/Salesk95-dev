import { useEffect, useRef } from 'react'
import Icon from './Icons.jsx'

export function Button({ children, variant = 'soft', icon, onClick, type = 'button', disabled = false, className = '' }) {
  return <button type={type} disabled={disabled} onClick={onClick} className={`button button-${variant} ${className}`}>{icon && <Icon name={icon} size={16} />}{children}</button>
}

export function PageHeading({ eyebrow, title, subtitle, actions }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{actions && <div className="heading-actions">{actions}</div>}</div>
}

export function Metric({ label, value, note, icon, tone = 'green', trend }) {
  return <article className="metric-card"><div className={`metric-icon ${tone}`}><Icon name={icon} size={19} /></div><div className="metric-label">{label}</div><strong>{value}</strong><div className="metric-foot"><span>{note}</span>{trend && <b>{trend}</b>}</div></article>
}

export function Badge({ children, tone = 'neutral' }) {
  const normalized = String(tone || 'neutral').toLowerCase().replaceAll(' ', '-')
  return <span className={`badge badge-${normalized}`}>{children}</span>
}

export function Field({ label, children, hint, className = '' }) {
  return <label className={`field ${className}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

export function Modal({ open, title, description, onClose, children, footer, size = 'normal' }) {
  const dialogRef = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return undefined
    const previousFocus = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusable = () => [...(dialogRef.current?.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]') || [])].filter((item) => item.offsetParent !== null)
    focusable()[0]?.focus()
    function handleKey(event) {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current?.(); return }
      if (event.key !== 'Tab') return
      const items = focusable()
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('keydown', handleKey)
      document.body.style.overflow = previousOverflow
      previousFocus?.focus?.()
    }
  }, [open])
  if (!open) return null
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose?.()}><section ref={dialogRef} className={`modal-card modal-${size}`} role="dialog" aria-modal="true" aria-labelledby="sales-modal-title" aria-describedby={description ? 'sales-modal-description' : undefined}><header className="modal-head"><div><h2 id="sales-modal-title">{title}</h2>{description && <p id="sales-modal-description">{description}</p>}</div><button className="icon-button" onClick={onClose} aria-label="Close dialog"><Icon name="close" /></button></header><div className="modal-body">{children}</div>{footer && <footer className="modal-foot">{footer}</footer>}</section></div>
}

export function SearchInput({ value, onChange, placeholder = 'Search…' }) {
  return <label className="search-input"><Icon name="search" size={17} /><input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={placeholder} /></label>
}

export function EmptyState({ title = 'Nothing here yet', text }) {
  return <div className="empty-state"><span><Icon name="spark" size={20} /></span><strong>{title}</strong>{text && <p>{text}</p>}</div>
}

export function DataTable({ columns, children, empty }) {
  const rows = Array.isArray(children) ? children.filter(Boolean) : children ? [children] : []
  return <div className="table-scroll"><table className="data-table"><thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>{rows.length ? rows : <tr><td colSpan={columns.length}><EmptyState text={empty} /></td></tr>}</tbody></table></div>
}

export function Toggle({ checked, onChange, label, small = false }) {
  return <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={`toggle ${checked ? 'on' : ''} ${small ? 'toggle-small' : ''}`}><span /><b>{label}</b></button>
}

export function SectionCard({ title, subtitle, action, children, className = '' }) {
  return <section className={`section-card ${className}`}><header className="section-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</header>{children}</section>
}
