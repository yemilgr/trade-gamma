import { useRef, useState } from 'react'
import { closeLabel, closeOrder, closeQuestion } from '../account.ts'
import { closeHolding, reasonOf } from '../api.ts'
import type { PositionRow } from '../types.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'

type Props = {
  position: PositionRow
  // Of the holding: 100 closes it, 50 is Close Half
  percent: number
  mode: 'paper' | 'live'
  onDone: () => void
  onCancel: () => void
}

/**
 * Asks to close a holding, or a part of it, at market (spec 25): the quantity
 * that will close and the account's PAPER / LIVE badge. If the backend refuses
 * (orders of another application on the holding, the holding changed) the
 * dialog stays with its reason.
 */
export function CloseDialog({ position, percent, mode, onDone, onCancel }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { action, quantity } = closeOrder(position, percent)

  // Set at once, where `busy` waits for the next render: a second Enter
  // can't send the close twice
  const sending = useRef(false)

  const go = async () => {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      await closeHolding(position.id, position.qty, percent)
      onDone()
    } catch (failure) {
      setError(reasonOf(failure))
      setBusy(false)
    } finally {
      sending.current = false
    }
  }

  return (
    <ConfirmDialog
      question={closeQuestion(position, percent)}
      confirm={closeLabel(position, percent)}
      busy={busy}
      detail={
        <>
          <p className="close-detail">
            <span className={`account-mode account-mode-${mode}`}>
              {mode === 'paper' ? 'PAPER' : 'LIVE'}
            </span>{' '}
            {action === 'SELL' ? 'Sells' : 'Buys'} {quantity} at market
          </p>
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
