// What the trading journal's views share

import type { ReactNode } from 'react'
import type { pnlTone } from '../account.ts'

export function Choice<T extends string>({
  label,
  names,
  value,
  onChange,
  className = 'journal-choice',
}: {
  className?: string
  label: string
  names: Record<T, string>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className={className} role="group" aria-label={label}>
      {(Object.keys(names) as T[]).map((key) => (
        <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>
          {names[key]}
        </button>
      ))}
    </div>
  )
}

export function Figure({
  name,
  tone = 'neutral',
  note,
  children,
}: {
  name: string
  tone?: ReturnType<typeof pnlTone>
  note?: string
  children: ReactNode
}) {
  return (
    <div>
      <dt>{name}</dt>
      <dd className={`account-pnl-${tone}`}>
        {children}
        {note && <small>{note}</small>}
      </dd>
    </div>
  )
}
