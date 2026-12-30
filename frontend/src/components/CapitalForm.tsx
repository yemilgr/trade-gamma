import { useState } from 'react'
import { reasonOf, saveJournalCapital } from '../api.ts'
import { parseAmount, shortDate, type JournalCapital } from '../performanceCurve.ts'

type Props = {
  capital: JournalCapital
  mode: 'paper' | 'live'
  // ET
  today: string
  // null while there is no starting capital: nothing to go back to
  onClose: (() => void) | null
}

type Row = { key: number; date: string; kind: 'deposit' | 'withdrawal'; amount: string }

const written = (amount: number) => amount.toLocaleString('en-US', { maximumFractionDigits: 2 })

/** The starting capital and what has moved in and out since (spec 82), saved together. */
export function CapitalForm({ capital, mode, today, onClose }: Props) {
  const { first_day: first, starting: kept, movements, proposed } = capital
  const [starting, setStarting] = useState(() => {
    const amount = kept ?? proposed
    return amount === null ? '' : written(amount)
  })
  const [rows, setRows] = useState<Row[]>(() =>
    movements.map(({ date, amount }, key) => ({
      key,
      date,
      kind: amount > 0 ? 'deposit' : 'withdrawal',
      amount: written(Math.abs(amount)),
    })),
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const change = (key: number, changed: Partial<Row>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...changed } : row)))

  const save = async () => {
    const amount = parseAmount(starting)
    if (amount === null) return setError('Enter a starting capital over 0')
    const moved = rows.map((row) => {
      const size = parseAmount(row.amount)
      return { date: row.date, amount: size === null ? 0 : row.kind === 'deposit' ? size : -size }
    })
    if (moved.some((movement) => movement.amount === 0)) return setError('Enter an amount over 0 for each movement')
    if (first && moved.some(({ date }) => date < first || date > today)) {
      return setError(`Enter dates from ${shortDate(first)}, the journal's first day, to today`)
    }
    setSaving(true)
    setError(null)
    try {
      // The backend tells every page, this one too, which asks for it again
      await saveJournalCapital(mode, amount, moved)
      onClose?.()
    } catch (failure) {
      setError(reasonOf(failure))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="journal-capital"
      aria-label="Capital"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (!saving) void save()
      }}
      onKeyDown={(event) => {
        // The form first, then the dialog
        if (event.key !== 'Escape' || !onClose) return
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
    >
      <label>
        Starting capital $ <input inputMode="decimal" value={starting} onChange={(e) => setStarting(e.target.value)} />
      </label>
      <p>
        What the account had {first ? `on ${shortDate(first)}, ` : ''}when the journal began.
        {kept === null &&
          (proposed === null
            ? ' It is needed for percentages and to compare with an index.'
            : " Proposed from IB's net liquidation less the journal's P&L and what is open: lower it by any deposit made since.")}
      </p>
      {rows.map(({ key, date, kind, amount }) => (
        <div key={key} className="journal-movement">
          <input
            type="date"
            aria-label="Date"
            value={date}
            min={first ?? undefined}
            max={today}
            onChange={(event) => change(key, { date: event.target.value })}
          />
          <select
            aria-label="Movement"
            value={kind}
            onChange={(event) => change(key, { kind: event.target.value as Row['kind'] })}
          >
            <option value="deposit">Deposit</option>
            <option value="withdrawal">Withdrawal</option>
          </select>
          <label>
            ${' '}
            <input
              inputMode="decimal"
              aria-label="Amount"
              value={amount}
              onChange={(event) => change(key, { amount: event.target.value })}
            />
          </label>
          <button
            type="button"
            className="account-journal"
            onClick={() => setRows(rows.filter((row) => row.key !== key))}
          >
            Remove
          </button>
        </div>
      ))}
      {error && (
        <p className="close-error" role="alert">
          {error}
        </p>
      )}
      <div className="journal-capital-actions">
        {first && (
          <button
            type="button"
            className="account-journal"
            onClick={() =>
              setRows([
                ...rows,
                { key: Math.max(-1, ...rows.map((row) => row.key)) + 1, date: today, kind: 'deposit', amount: '' },
              ])
            }
          >
            Add deposit or withdrawal
          </button>
        )}
        <button type="submit" className="account-journal" aria-disabled={saving}>
          Save
        </button>
        {onClose && (
          <button type="button" className="account-journal" onClick={onClose}>
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}
