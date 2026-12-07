import { useRef, useState } from 'react'
import { changeOrderQuantity, reasonOf } from '../api.ts'
import {
  alsoChanges,
  changesQuantity,
  quantityOf,
  quantityQuestion,
  uncoveredWarning,
  unitOf,
  type Resize,
} from '../orderQuantity.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'

type Props = {
  // The order and what changes with it, as the account has them now
  resize: Resize
  mode: 'paper' | 'live'
  onDone: () => void
  onCancel: () => void
}

/** A live order's new quantity; its button is the only confirmation, in LIVE too. */
export function QuantityDialog({ resize, mode, onDone, onCancel }: Props) {
  const [text, setText] = useState(() => String(resize.current))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Set at once, where `busy` waits for the next render: a second Enter
  // can't send twice
  const sending = useRef(false)
  const typed = quantityOf(text, resize)
  const quantity = 'quantity' in typed ? typed.quantity : null
  const changes = quantity !== null && changesQuantity(quantity, resize)
  const together = alsoChanges(resize)
  const warning = quantity === null ? null : uncoveredWarning(quantity, resize)

  const go = async () => {
    if (sending.current || quantity === null || !changes) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      await changeOrderQuantity(resize.row.id, quantity)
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
      question={quantityQuestion(resize)}
      confirm="Change quantity"
      busy={busy || !changes}
      detail={
        <>
          <label className="quantity-field">
            {unitOf(resize)}
            <input
              autoFocus
              inputMode="numeric"
              autoComplete="off"
              value={text}
              onFocus={(event) => event.target.select()}
              onChange={(event) => {
                setText(event.target.value)
                setError(null)
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                void go()
              }}
            />
          </label>
          <p className="close-detail">
            {mode === 'live' && <span className="account-mode account-mode-live">LIVE</span>}{' '}
            {resize.max === null ? `Now ${resize.current}` : `Now ${resize.current} · at most ${resize.max}`}
          </p>
          {together && <p className="close-detail">{together}</p>}
          {warning && <p className="close-detail">{warning}</p>}
          {('error' in typed || error) && (
            <p className="close-error" role="alert">
              {'error' in typed ? typed.error : error}
            </p>
          )}
        </>
      }
      onConfirm={go}
      onCancel={() => !sending.current && onCancel()}
    />
  )
}
