import { useEffect, useRef, useState } from 'react'
import { fetchSettings } from '../api.ts'
import {
  draftsOf,
  envPlaceholder,
  LOG_LEVELS,
  resolveDrafts,
  sections,
  type Drafts,
  type Overrides,
  type Setting,
  type Values,
} from '../settings.ts'
import { DialogBackdrop } from './DialogBackdrop.tsx'

type Props = {
  // The overrides kept in this browser
  overrides: Overrides
  onSave: (overrides: Overrides) => void
  onClose: () => void
}

const SECTIONS = sections()

/**
 * The settings dialog (spec 24): the sections in a column on the left, a row
 * per field with its control (the environment's value as placeholder), Reset
 * when it has an override and a note of when it takes effect. Nothing is
 * applied while editing: Save hands the overrides over and closes; Cancel,
 * Escape or a click outside discard them.
 */
export function SettingsDialog({ overrides, onSave, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const [drafts, setDrafts] = useState<Drafts>(() => draftsOf(overrides))
  // The environment's values, null without an answer
  const [env, setEnv] = useState<Values | null>(null)
  const [sectionName, setSectionName] = useState(SECTIONS[0].name)

  useEffect(() => {
    panel.current?.focus()
    let wanted = true
    fetchSettings()
      .then((answer) => {
        if (wanted) setEnv(answer.env)
      })
      .catch(() => {})
    return () => {
      wanted = false
    }
  }, [])

  const { overrides: resolved, errors } = resolveDrafts(drafts)
  const invalid = Object.keys(errors).length > 0
  const section = SECTIONS.find((s) => s.name === sectionName) ?? SECTIONS[0]

  const change = (setting: Setting, text: string) =>
    setDrafts((before) => ({ ...before, [setting.key]: text }))
  const reset = (setting: Setting) =>
    setDrafts((before) => {
      const rest = { ...before }
      delete rest[setting.key]
      return rest
    })
  const save = () => {
    if (!invalid) onSave(resolved)
  }

  return (
    <DialogBackdrop onClose={onClose}>
      <div
        ref={panel}
        className="settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
      >
        <h2 id="settings-title">Settings</h2>
        <div className="settings-body">
          <nav className="settings-sections" aria-label="Settings sections">
            {SECTIONS.map((s) => (
              <button
                key={s.name}
                type="button"
                aria-current={s.name === section.name ? 'true' : undefined}
                onClick={() => setSectionName(s.name)}
              >
                {s.name}
              </button>
            ))}
          </nav>
          <form
            className="settings-fields"
            aria-label={section.name}
            onSubmit={(event) => {
              event.preventDefault()
              save()
            }}
          >
            {section.settings.map((setting) => {
              const id = `setting-${setting.key}`
              const text = drafts[setting.key]
              const error = errors[setting.key]
              const placeholder = envPlaceholder(env, setting.key)
              return (
                <div key={setting.key} className="settings-field">
                  <label htmlFor={id}>{setting.label}</label>
                  <div className="settings-control">
                    {setting.kind === 'choice' ? (
                      <select
                        id={id}
                        value={text ?? ''}
                        onChange={(event) => {
                          if (event.target.value === '') reset(setting)
                          else change(setting, event.target.value)
                        }}
                      >
                        <option value="">{placeholder}</option>
                        {LOG_LEVELS.map((level) => (
                          <option key={level} value={level}>
                            {level}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id={id}
                        type="text"
                        inputMode={setting.kind === 'text' || setting.kind === 'list' ? 'text' : 'decimal'}
                        autoComplete="off"
                        spellCheck={false}
                        value={text ?? ''}
                        placeholder={placeholder}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={`${id}-note`}
                        onChange={(event) => change(setting, event.target.value)}
                      />
                    )}
                    {text !== undefined && (
                      <button
                        type="button"
                        className="settings-reset"
                        aria-label={`Reset ${setting.label} to the environment's value`}
                        onClick={() => reset(setting)}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <p id={`${id}-note`} className="settings-note">
                    {error ? <span className="settings-error">{error}</span> : setting.effect}
                  </p>
                </div>
              )
            })}
          </form>
        </div>
        <div className="settings-foot">
          <span className="settings-saved">
            Saved in this browser. The backend uses it while this page is connected.
          </span>
          <button type="button" className="confirm-cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="confirm-go" disabled={invalid} onClick={save}>
            Save
          </button>
        </div>
      </div>
    </DialogBackdrop>
  )
}
