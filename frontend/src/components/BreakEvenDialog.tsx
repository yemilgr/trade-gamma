import { useEffect, useRef, useState } from 'react'
import { breakEvenPlan, breakEvenQuestion, type BreakEvenKind } from '../account.ts'
import { breakEven, fetchBreakEven, reasonOf } from '../api.ts'
import { MANAGED_DETAIL } from '../trail.ts'
import type { BreakEvenPreview, PositionRow } from '../types.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'

type Props = {
  kind: BreakEvenKind
  position: PositionRow
  mode: 'paper' | 'live'
  onDone: () => void
  onCancel: () => void
}

/**
 * Asks to protect a holding at its break-even (spec 35, ADR 0009): BE Stop
 * moves or creates its stop, BE Trail does the same and has the app trail it
 * from there (spec 74; a future's gets IB's `TRAIL`). Shows the backend's preview (nothing is sent until Confirm) with the
 * account's PAPER / LIVE badge; PAPER sends on Confirm, and LIVE asks first
 * (ADR 0007): the first Confirm only arms it, a second one sends. If the
 * backend refuses the dialog stays with its reason.
 */
export function BreakEvenDialog({ kind, position, mode, onDone, onCancel }: Props) {
  const [preview, setPreview] = useState<BreakEvenPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [armed, setArmed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sending = useRef(false)

  useEffect(() => {
    let live = true
    fetchBreakEven(kind, position.id)
      .then((answer) => live && setPreview(answer))
      .catch((failure) => live && setError(reasonOf(failure)))
    return () => {
      live = false
    }
  }, [kind, position.id])

  const plan = preview && breakEvenPlan(kind, preview)
  const refusal = plan?.refusal ?? error
  const label = kind === 'stop' ? 'BE Stop' : 'BE Trail'

  const send = async () => {
    if (sending.current || !preview || plan?.refusal) return
    if (mode === 'live' && !armed) {
      setArmed(true)
      return
    }
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      await breakEven(kind, position.id, position.qty)
      onDone()
    } catch (failure) {
      setError(reasonOf(failure))
      setBusy(false)
      setArmed(false)
    } finally {
      sending.current = false
    }
  }

  return (
    <ConfirmDialog
      question={breakEvenQuestion(kind, position)}
      confirm={armed ? `Yes, ${label} on LIVE` : label}
      busy={busy || !preview || Boolean(plan?.refusal)}
      detail={
        <>
          <p className="close-detail">
            <span className={`account-mode account-mode-${mode}`}>
              {mode === 'paper' ? 'PAPER' : 'LIVE'}
            </span>{' '}
            {!preview && !error && 'Checking…'}
            {plan?.lines.map((line) => (
              <span key={line} className="break-even-line">
                {line}
              </span>
            ))}
          </p>
          {mode === 'live' && preview?.managed && !refusal && (
            <p className="close-detail">{MANAGED_DETAIL}</p>
          )}
          {armed && !busy && (
            <p className="close-detail" role="status">
              This is the LIVE account: confirm again to send it.
            </p>
          )}
          {refusal && (
            <p className="close-error" role="alert">
              {refusal}
            </p>
          )}
        </>
      }
      onConfirm={send}
      onCancel={() => !sending.current && onCancel()}
    />
  )
}
