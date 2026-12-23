import { useState } from 'react'
import { editTrail, pauseTrail, reasonOf, resumeTrail } from '../api.ts'
import { editFormOf, editOf, switchMode, type TrailEdit } from '../trail.ts'
import type { TrailRow } from '../types.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { DialogBackdrop } from './DialogBackdrop.tsx'
import { TrailFields } from './TrailPanel.tsx'

type Props = {
  // The trail as the backend has it now
  trail: TrailRow
  // What the texts call the holding, and its signed quantity as shown
  name: string
  quantity: number
  mode: 'paper' | 'live'
  onClose: () => void
}

const PAUSED = {
  user: 'Paused',
  moved: 'Paused: its stop was moved elsewhere',
  rejected: 'Paused: IB turned down its changes',
}

const LIVE_DETAIL = 'The app will then move this stop by itself, only in your favor'

/** A trail's panel, opened from its label (spec 74): change how it trails, pause it or resume it. */
export function TrailDialog({ trail, name, quantity, mode, onClose }: Props) {
  const [form, setForm] = useState(() => editFormOf(trail))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // LIVE: what is being asked about before it is sent
  const [asked, setAsked] = useState<{ edit: TrailEdit } | 'resume' | null>(null)
  const edit = editOf(form, trail, quantity)
  const problem = edit !== null && 'problem' in edit ? edit.problem : null
  const paused = trail.state === 'paused'
  // It may have started while the dialog was open
  const waits = trail.start_price !== null

  const send = async (action: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await action()
      onClose()
    } catch (failure) {
      setError(reasonOf(failure))
      setAsked(null)
      setBusy(false)
    }
  }
  const save = (body: TrailEdit) => send(() => editTrail(trail.con_id, body))
  const resume = () => send(() => resumeTrail(trail.con_id))

  if (asked !== null) {
    return (
      <ConfirmDialog
        question={`${asked === 'resume' ? 'Resume' : 'Change'} the trailing stop on ${name}?`}
        confirm={asked === 'resume' ? 'Resume' : 'Save'}
        busy={busy}
        detail={
          <p className="close-detail">
            <span className="account-mode account-mode-live">LIVE</span> {LIVE_DETAIL}
          </p>
        }
        onCancel={() => !busy && setAsked(null)}
        onConfirm={() => void (asked === 'resume' ? resume() : save(asked.edit))}
      />
    )
  }
  const submit = () => {
    if (edit === null) return onClose()
    if ('problem' in edit) return
    if (mode === 'live') setAsked({ edit })
    else void save(edit)
  }
  return (
    <DialogBackdrop onClose={onClose}>
      <div
        className="confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="trail-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
            event.preventDefault()
            submit()
          }
        }}
      >
        <h2 id="trail-title" data-dialog-handle>Trailing stop on {name}</h2>
        {paused && trail.pause_reason && <p className="close-detail">{PAUSED[trail.pause_reason]}</p>}
        <div className="trail-fields">
          <TrailFields
            mode={form.mode}
            value={form.value}
            onMode={(one) => setForm(switchMode(form, one, trail))}
            onValue={(value) => setForm({ ...form, value })}
            move={form.move}
            onMove={(move) => setForm({ ...form, move })}
            interval={form.interval}
            onInterval={(interval) => setForm({ ...form, interval })}
            start={waits ? form.start : null}
            startText={form.startText}
            onStart={(start) =>
              setForm({ ...form, start, startText: form.startText || String(trail.start_price ?? '') })
            }
            onStartText={(startText) => setForm({ ...form, startText })}
          />
        </div>
        {(problem || error) && (
          <p className="close-error" role="alert">
            {problem ?? error}
          </p>
        )}
        <div className="confirm-actions">
          <button
            type="button"
            className="confirm-cancel trail-pause"
            disabled={busy}
            onClick={() => {
              if (!paused) void send(() => pauseTrail(trail.con_id))
              else if (mode === 'live') setAsked('resume')
              else void resume()
            }}
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button type="button" className="confirm-cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="confirm-go" autoFocus disabled={busy || problem !== null} onClick={submit}>
            Save
          </button>
        </div>
      </div>
    </DialogBackdrop>
  )
}
