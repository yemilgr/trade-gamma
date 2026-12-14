import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { fetchPlaybook, reasonOf, savePlaybook } from '../api.ts'
import { DialogBackdrop } from './DialogBackdrop.tsx'

type Props = {
  onClose: () => void
}

/**
 * The companion's playbook, edited as Markdown (spec 63). Save or ⌘S writes it
 * and closes; Cancel, Escape or a click outside close it, asking first if
 * something changed. No key reaches the page's shortcuts from here.
 */
export function PlaybookDialog({ onClose }: Props) {
  const field = useRef<HTMLTextAreaElement>(null)
  // As the file has it; null until it was read
  const [saved, setSaved] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [discarding, setDiscarding] = useState(false)

  useEffect(() => {
    let gone = false
    field.current?.focus()
    fetchPlaybook().then(
      (playbook) => {
        if (gone) return
        setSaved(playbook.text)
        setText(playbook.text)
      },
      (failure) => {
        if (!gone) setError(reasonOf(failure))
      },
    )
    return () => {
      gone = true
    }
  }, [])

  // The textarea turns the file's line ends into \n
  const changed = saved !== null && text !== saved.replace(/\r\n?/g, '\n')
  const unsavable = !changed || saving || !text.trim()

  const save = async () => {
    if (unsavable) return
    setSaving(true)
    setError(null)
    try {
      await savePlaybook(text)
      onClose()
    } catch (failure) {
      setError(reasonOf(failure))
      setSaving(false)
    }
  }
  const close = () => {
    if (saving) return
    if (changed) setDiscarding(true)
    else onClose()
  }
  const keepEditing = () => {
    setDiscarding(false)
    field.current?.focus()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      if (discarding) keepEditing()
      else close()
    } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      void save()
    }
  }

  return (
    <DialogBackdrop onClose={close} field={field}>
      <div
        className="playbook-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="playbook-title"
        onKeyDown={onKeyDown}
      >
        <h2 id="playbook-title" data-dialog-handle>
          Playbook
        </h2>
        <textarea
          ref={field}
          aria-label="Playbook in Markdown"
          spellCheck={false}
          readOnly={saved === null || saving}
          placeholder={saved === null && !error ? 'Loading…' : undefined}
          maxLength={64_000}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setDiscarding(false)
          }}
        />
        {error && (
          <p className="companion-error" role="alert">
            {error}
          </p>
        )}
        <div className="confirm-actions">
          {discarding ? (
            <>
              <span role="alert">Discard changes?</span>
              <button type="button" className="confirm-cancel" onClick={keepEditing}>
                Keep editing
              </button>
              <button type="button" className="confirm-go" onClick={onClose}>
                Discard
              </button>
            </>
          ) : (
            <>
              <button type="button" className="confirm-cancel" disabled={saving} onClick={close}>
                Cancel
              </button>
              <button type="button" className="playbook-save" disabled={unsavable} onClick={() => void save()}>
                Save
              </button>
            </>
          )}
        </div>
      </div>
    </DialogBackdrop>
  )
}
