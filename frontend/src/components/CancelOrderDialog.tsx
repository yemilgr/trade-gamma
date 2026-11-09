import { useRef, useState } from 'react'
import { cancelOrder, reasonOf } from '../api.ts'
import { cancelQuestion } from '../account.ts'
import type { OrderRow } from '../types.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'

type Props = {
  // The order, or the Bracket's orders (any of them cancels them all), to cancel
  rows: OrderRow[]
  onDone: () => void
  onCancel: () => void
}

/** Confirms cancelling an order of this app, or a whole Bracket. */
export function CancelOrderDialog({ rows, onDone, onCancel }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Set at once, where `busy` waits for the next render: a second Enter
  // can't cancel twice
  const sending = useRef(false)

  const go = async () => {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      await cancelOrder(rows[0].id)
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
      question={cancelQuestion(rows)}
      confirm={rows.length > 1 ? 'Cancel Bracket' : 'Cancel order'}
      busy={busy}
      detail={
        <>
          {rows.length > 1 && (
            <p className="close-detail">Cancels its take profit and stop loss together</p>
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
