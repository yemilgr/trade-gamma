import { useRef, useState } from 'react'
import { closeLabel, closeOrder, closeQuestion, closesAt } from '../account.ts'
import { closeHolding, reasonOf } from '../api.ts'
import type { Session } from '../marketStatus.ts'
import type { PositionRow } from '../types.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'

type Props = {
  position: PositionRow
  // Of the holding: 100 closes it, 50 is Close Half
  percent: number
  mode: 'paper' | 'live'
  // The market's, which says how shares close
  session: Session
  // With what to tell of a close that went out, null for nothing
  onDone: (notice: string | null) => void
  onCancel: () => void
}

/**
 * Asks to close a holding, or a part of it, at market (spec 25), or shares
 * outside regular hours at a limit (spec 66): the quantity
 * that will close and the account's PAPER / LIVE badge. If the backend refuses
 * (orders of another application on the holding, the holding changed) the
 * dialog stays with its reason.
 */
export function CloseDialog({ position, percent, mode, session, onDone, onCancel }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { action, quantity } = closeOrder(position, percent)
  const at = closesAt(position, session)

  // Set at once, where `busy` waits for the next render: a second Enter
  // can't send the close twice
  const sending = useRef(false)

  const go = async () => {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      const done = await closeHolding(position.id, position.qty, percent)
      onDone(done.notice ?? null)
    } catch (failure) {
      setError(reasonOf(failure))
      setBusy(false)
    } finally {
      sending.current = false
    }
  }

  return (
    <ConfirmDialog
      question={closeQuestion(position, percent, at)}
      confirm={closeLabel(position, percent)}
      busy={busy}
      detail={
        <>
          <p className="close-detail">
            <span className={`account-mode account-mode-${mode}`}>
              {mode === 'paper' ? 'PAPER' : 'LIVE'}
            </span>{' '}
            {action === 'SELL' ? 'Sells' : 'Buys'} {quantity}{' '}
            {at === 'market' ? 'at market' : `at a limit just ${action === 'SELL' ? 'under the bid' : 'over the ask'}`}
          </p>
          {at === 'limit' && (
            <p className="close-detail">
              {session === 'pre' ? 'Pre-market' : 'Post-market'}: it may not fill at once, and what it closes has no stop
              meanwhile
            </p>
          )}
          {error && (
            <p className="close-error" role="alert">
              {error}
            </p>
          )}
        </>
      }
      onConfirm={go}
      onCancel={() => !sending.current && onCancel()}
    />
  )
}
