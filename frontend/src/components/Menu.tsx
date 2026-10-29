import { useCallback, useRef, useState, type ReactNode } from 'react'
import { useDismiss } from './useDismiss.ts'

type Props = {
  id: string
  // Above the button, like the top bar's other fields; the panel's name too
  label: string
  // What the button says of the settings inside
  summary: ReactNode
  // The shortcuts that change them from outside, for aria-keyshortcuts
  keyShortcuts?: string
  children: ReactNode
}

/** A top bar field whose button opens a panel of settings, closed by a click outside or Escape, not by a change inside. */
export function Menu({ id, label, summary, keyShortcuts, children }: Props) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useDismiss(open, root, useCallback(() => setOpen(false), []))

  return (
    <div className="field menu" ref={root}>
      <label htmlFor={id}>{label}</label>
      <button
        type="button"
        id={id}
        className="menu-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts={keyShortcuts}
        onClick={() => setOpen(!open)}
      >
        {summary}
        <span className="menu-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <div className="menu-panel" role="dialog" aria-label={label}>
          {children}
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
export function LineSample({ color, style }: { color: string; style: 'dashed' | 'dotted' }) {
  return <span className={`legend-line legend-line-${style}`} style={{ color: `var(${color})` }} />
}
