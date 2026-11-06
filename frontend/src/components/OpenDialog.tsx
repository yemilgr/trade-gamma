import { useEffect, useId, useRef, useState } from 'react'
import { placeOpen, previewOpen, reasonOf } from '../api.ts'
import {
  canConfirm,
  describeCost,
  formatDollars,
  describeContract,
  openTitle,
  parseQuantity,
  requestOf,
  sideOf,
  type OpenKind,
  type OpenPreview,
} from '../openOrder.ts'
import { DialogBackdrop } from './DialogBackdrop.tsx'

type Props = {
  symbol: string
  kind: OpenKind
  // The account's mode, once its message has come
  mode: 'paper' | 'live' | null
  onClose: () => void
}

// What the backend answered for the quantity typed (its text, trimmed)
type Answer = { key: string; preview: OpenPreview | null; refusal: string | null }

// How long after the last key the preview is asked for
const PREVIEW_DELAY_MS = 250

/**
 * The Open dialog (spec 25): the preview of what would be sent, a quantity
 * (blank is the Budget's) and Confirm, which places the order with its
 * Bracket and closes once IB accepts it. The backend's refusals show under
 * the form. Escape or a click outside cancels, sending nothing; while an
 * order is being sent it can't be cancelled or confirmed again.
 */
export function OpenDialog({ symbol, kind, mode, onClose }: Props) {
  const side = sideOf(kind)
  const isOption = kind === 'call' || kind === 'put'
  const [text, setText] = useState('')
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [sending, setSending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const sendingRef = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const quantity = parseQuantity(text)
  const key = text.trim()

  useEffect(() => input.current?.focus(), [])

  // The preview of the quantity typed, a moment after the last key; one
  // that comes late for another quantity isn't shown
  useEffect(() => {
    if (quantity.type === 'invalid') return
    let current = true
    const asked = window.setTimeout(() => {
      previewOpen(requestOf(kind, symbol, quantity.type === 'quantity' ? quantity.value : null)).then(
        (preview) => current && setAnswer({ key, preview, refusal: null }),
        (error) => current && setAnswer({ key, preview: null, refusal: reasonOf(error) }),
      )
    }, PREVIEW_DELAY_MS)
    return () => {
      current = false
      window.clearTimeout(asked)
    }
    // quantity is read through key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, kind, key])

  const shown = answer?.key === key ? answer : null
  const preview = shown?.preview ?? null
  const problem =
    quantity.type === 'invalid' ? 'Quantity must be a whole number above 0' : (refusal ?? shown?.refusal)
  const loading = quantity.type !== 'invalid' && shown === null

  const close = () => {
    if (!sendingRef.current) onClose()
  }

  const confirm = () => {
    if (sendingRef.current || !canConfirm({ preview, quantity, sending })) return
    sendingRef.current = true
    setSending(true)
    setRefusal(null)
    placeOpen(requestOf(kind, symbol, quantity.type === 'quantity' ? quantity.value : null)).then(
      () => {
        sendingRef.current = false
        onClose()
      },
      (error) => {
        sendingRef.current = false
        setSending(false)
        setRefusal(reasonOf(error))
      },
    )
  }

  return (
    <DialogBackdrop onClose={close} field={input}>
      <form
        className="open-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        onSubmit={(event) => {
          event.preventDefault()
          confirm()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            close()
          }
        }}
      >
        <div className="open-dialog-head">
          <h2 id={`${id}-title`}>{openTitle(kind, symbol)}</h2>
          {mode !== null && (
            <span className={`account-mode account-mode-${mode}`}>{mode === 'paper' ? 'PAPER' : 'LIVE'}</span>
          )}
        </div>
        <label className="open-dialog-field" htmlFor={`${id}-quantity`}>
          Quantity
          <input
            ref={input}
            id={`${id}-quantity`}
            value={text}
            placeholder="from Budget"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            disabled={sending}
            aria-invalid={quantity.type === 'invalid'}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <dl className="open-dialog-preview" aria-live="polite">
          {isOption && (
            <>
              <dt>Contract</dt>
              <dd>{preview?.option ? describeContract(preview.option) : '--'}</dd>
            </>
          )}
          <dt>{isOption ? 'Price' : 'Entry'}</dt>
          <dd>
            {preview
              ? `${formatDollars(preview.entry)} · ${preview.order_type === 'MKT' ? 'market' : 'limit'}`
              : '--'}
          </dd>
          <dt>Cost</dt>
          <dd>{preview ? describeCost(preview) : loading ? 'loading…' : '--'}</dd>
          <dt>Stop loss</dt>
          <dd>{preview?.stop_loss != null ? formatDollars(preview.stop_loss) : '--'}</dd>
          <dt>Take profit</dt>
          <dd>{preview?.take_profit != null ? formatDollars(preview.take_profit) : '--'}</dd>
        </dl>
        <div className="open-dialog-problem" role="alert">
          {problem}
        </div>
        <div className="confirm-actions">
          <button type="button" className="confirm-cancel" onClick={close} disabled={sending}>
            Cancel
          </button>
          <button
            type="submit"
            className={`confirm-go open-${side}`}
            disabled={!canConfirm({ preview, quantity, sending })}
          >
            {sending ? 'Sending…' : 'Confirm'}
          </button>
        </div>
      </form>
    </DialogBackdrop>
  )
}
