import { useEffect, useRef, useState } from 'react'
import { fetchSettings } from '../api.ts'
import {
  draftsOf,
  envPlaceholder,
  resolveDrafts,
  sectionOf,
  sections,
  sectionsWithErrors,
  type Drafts,
  type Overrides,
  type Setting,
  type Values,
} from '../settings.ts'
import type { SettingsRefusal } from '../settingsSync.ts'
import { DialogBackdrop } from './DialogBackdrop.tsx'

type Props = {
  // The overrides kept in this browser
  overrides: Overrides
  // Sends the overrides to the backend and resolves with its refusal, if any; without one the dialog closes
  onSave: (overrides: Overrides) => Promise<SettingsRefusal | null>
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
  // The backend's refusal of the last Save, shown under its field until that is edited
  const [refusal, setRefusal] = useState<SettingsRefusal | null>(null)
  const [saving, setSaving] = useState(false)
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
  const withErrors = sectionsWithErrors(errors)
  const invalid = withErrors.length > 0
  const section = SECTIONS.find((s) => s.name === sectionName) ?? SECTIONS[0]

  const change = (setting: Setting, text: string) => {
    if (refusal?.field === setting.key) setRefusal(null)
    setDrafts((before) => ({ ...before, [setting.key]: text }))
  }
  const reset = (setting: Setting) => {
    if (refusal?.field === setting.key) setRefusal(null)
    setDrafts((before) => {
      const rest = { ...before }
      delete rest[setting.key]
      return rest
    })
  }
  const save = () => {
    if (saving) return
    // Show the first section with a mistake rather than leave it out of sight
    if (invalid) {
      setSectionName(withErrors[0])
      return
    }
    setSaving(true)
    onSave(resolved).then(
      (refused) => {
        setSaving(false)
        setRefusal(refused)
        const at = refused?.field ? sectionOf(refused.field) : undefined
        if (at) setSectionName(at)
      },
      () => setSaving(false),
    )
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
                {withErrors.includes(s.name) && (
                  <span className="settings-section-error" role="img" aria-label="has an error">
                    !
                  </span>
                )}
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
              const error = errors[setting.key] ?? (refusal?.field === setting.key ? refusal.error : undefined)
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
                        {(setting.options ?? []).map((option) => (
                          <option key={option} value={option}>
                            {option}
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
                    {setting.kind === 'list' && !error && ' · Empty means none'}
                  </p>
                </div>
              )
            })}
          </form>
        </div>
        <div className="settings-foot">
          {refusal && !SECTIONS.some((s) => s.settings.some((x) => x.key === refusal.field)) ? (
            <span className="settings-error" role="alert">
              {refusal.error}
            </span>
          ) : (
            <span className="settings-saved">
              Saved in this browser. The backend uses it while this page is connected.
            </span>
          )}
          <button type="button" className="confirm-cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="confirm-go" disabled={saving} onClick={save}>
            Save
          </button>
        </div>
      </div>
    </DialogBackdrop>
  )
}
