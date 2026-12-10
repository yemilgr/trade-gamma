import { useCallback, useRef, useState, type ReactNode } from 'react'
import { useDismiss } from './useDismiss.ts'

type Props = {
  id: string
  // The field's name: read with the button's summary, and the panel's name
  label: string
  // Inside the button, left of the summary, where a label above it was
  icon: ReactNode
  // The button's tooltip: the field's name, and its shortcuts if any
  title: string
  // What the button says of the settings inside
  summary: ReactNode
  // The shortcuts that change them from outside, for aria-keyshortcuts
  keyShortcuts?: string
  // A class of the panel's own, for one laid out apart
  panelClassName?: string
  // The panel's contents, or a function of what closes it, for a choice that does
  children: ReactNode | ((close: () => void) => ReactNode)
}

/** A top bar field whose button, its icon and a summary, opens a panel of settings, closed by a click outside or Escape, not by a change inside unless it closes it. */
export function Menu({
  id,
  label,
  icon,
  title,
  summary,
  keyShortcuts,
  panelClassName,
  children,
}: Props) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setOpen(false), [])

  useDismiss(open, root, close)

  return (
    <div className="field menu" ref={root}>
      <button
        type="button"
        id={id}
        className="menu-button"
        title={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts={keyShortcuts}
        onClick={() => setOpen(!open)}
      >
        <span className="field-icon">{icon}</span>
        {/* A button that says its name isn't read twice */}
        {summary !== label && <span className="visually-hidden">{label} </span>}
        {summary}
        <span className="menu-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <div
          className={panelClassName ? `menu-panel ${panelClassName}` : 'menu-panel'}
          role="dialog"
          aria-label={label}
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  )
}

/** A switch in a menu, with a sample of what it draws and, if any, its shortcut. */
export function MenuSwitch({
  checked,
  disabled,
  onChange,
  sample,
  hint,
  children,
}: {
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
  sample: ReactNode
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="menu-switch">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {sample}
      {children}
      {hint && <kbd>{hint}</kbd>}
    </label>
  )
}

/** A line's sample, as in the legend. */
export function LineSample({ color, style }: { color: string; style: 'solid' | 'dashed' | 'dotted' | 'band' }) {
  return <span className={`legend-line legend-line-${style}`} style={{ color: `var(${color})` }} />
}
