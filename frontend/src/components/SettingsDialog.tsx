import { useEffect, useRef, useState } from 'react'
import { fetchSettings } from '../api.ts'
import {
  draftsOf,
  envPlaceholder,
  resolveDrafts,
  selectionOf,
  isHidden,
  sectionOf,
  tabOf,
  tabsOf,
  tabsWithErrors,
  sections,
  sectionsWithErrors,
  type Drafts,
  type Overrides,
  type Setting,
  type Values,
} from '../settings.ts'
import type { SettingsRefusal } from '../settingsSync.ts'
import {
  DEFAULT_TOAST_PREFS,
  MAX_TOAST_SECONDS,
  TOAST_PLACES,
  parseSeconds,
  type ToastPlace,
  type ToastPrefs,
} from '../toasts.ts'
import { DialogBackdrop } from './DialogBackdrop.tsx'

type Props = {
  // The overrides kept in this browser
  overrides: Overrides
  // Sends the overrides to the backend and resolves with its refusal, if any; without one the dialog closes
  onSave: (overrides: Overrides) => Promise<SettingsRefusal | null>
  // Where the popups show and for how long: kept in this browser, no backend
  toastPrefs: ToastPrefs
  onToastPrefs: (prefs: ToastPrefs) => void
  onClose: () => void
}

const SECTIONS = sections()
// The popups' section is the browser's alone: not a backend setting
const NOTIFICATIONS = 'Notifications'
const SECTION_NAMES = [...SECTIONS.map((s) => s.name), NOTIFICATIONS]

/**
 * The settings dialog (spec 24): the sections in a column on the left, a row
 * per field with its control (the environment's value as placeholder), Reset
 * when it has an override and a note of when it takes effect. Nothing is
 * applied while editing: Save hands the overrides over and closes; Cancel,
 * Escape or a click outside discard them.
 */
export function SettingsDialog({ overrides, onSave, toastPrefs, onToastPrefs, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const [drafts, setDrafts] = useState<Drafts>(() => draftsOf(overrides))
  // The environment's values, null without an answer
  const [env, setEnv] = useState<Values | null>(null)
  // The backend's refusal of the last Save, shown under its field until that is edited
  const [refusal, setRefusal] = useState<SettingsRefusal | null>(null)
  const [saving, setSaving] = useState(false)
  const [sectionName, setSectionName] = useState(SECTIONS[0].name)
  const [tabChoice, setTabChoice] = useState<string | null>(null)
  const [place, setPlace] = useState<ToastPlace>(toastPrefs.place)
  const [secondsText, setSecondsText] = useState(String(toastPrefs.seconds))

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

  const selection = selectionOf(drafts, env)
  const { overrides: resolved, errors } = resolveDrafts(drafts, selection)
  const parsedSeconds = parseSeconds(secondsText)
  const withErrors = [
    ...sectionsWithErrors(errors),
    ...(parsedSeconds.ok ? [] : [NOTIFICATIONS]),
  ]
  const invalid = withErrors.length > 0
  const notifications = sectionName === NOTIFICATIONS
  const section = SECTIONS.find((s) => s.name === sectionName) ?? SECTIONS[0]
  const tabs = notifications ? [] : tabsOf(section.name)
  const tab = tabs.find((t) => t === tabChoice) ?? tabs[0]
  const tabErrors = tabsWithErrors(errors, section.name)
  const shown = section.settings.filter((s) => (!tab || s.tab === tab) && !isHidden(s, selection))
  const showSection = (name: string, at?: string) => {
    setSectionName(name)
    setTabChoice(at ?? null)
  }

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
      const first = withErrors[0]
      showSection(first, tabsWithErrors(errors, first)[0])
      return
    }
    setSaving(true)
    onSave(resolved).then(
      (refused) => {
        setSaving(false)
        if (!refused && parsedSeconds.ok) onToastPrefs({ place, seconds: parsedSeconds.value })
        setRefusal(refused)
        const at = refused?.field ? sectionOf(refused.field) : undefined
        if (at) showSection(at, refused?.field ? tabOf(refused.field) : undefined)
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
            {SECTION_NAMES.map((name) => (
              <button
                key={name}
                type="button"
                aria-current={name === (notifications ? NOTIFICATIONS : section.name) ? 'true' : undefined}
                onClick={() => showSection(name)}
              >
                {name}
                {withErrors.includes(name) && (
                  <span className="settings-section-error" role="img" aria-label="has an error">
                    !
                  </span>
                )}
              </button>
            ))}
          </nav>
          <form
            className="settings-fields"
            aria-label={notifications ? NOTIFICATIONS : section.name}
            onSubmit={(event) => {
              event.preventDefault()
              save()
            }}
          >
            {tabs.length > 0 && (
              <div className="settings-tabs" role="tablist" aria-label={`${section.name} settings`}>
                {tabs.map((name, i) => (
                  <button
                    key={name}
                    type="button"
                    role="tab"
                    aria-selected={name === tab}
                    tabIndex={name === tab ? 0 : -1}
                    onClick={() => setTabChoice(name)}
                    onKeyDown={(event) => {
                      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
                      if (!step) return
                      event.preventDefault()
                      const next = tabs[(i + step + tabs.length) % tabs.length]
                      setTabChoice(next)
                      ;(event.currentTarget.parentElement?.querySelector(`[data-tab="${next}"]`) as HTMLElement | null)?.focus()
                    }}
                    data-tab={name}
                  >
                    {name}
                    {tabErrors.includes(name) && (
                      <span className="settings-section-error" role="img" aria-label="has an error">
                        !
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
            {notifications && (
              <>
                <div className="settings-field">
                  <label htmlFor="toast-place">Popup position</label>
                  <div className="settings-control">
                    <select
                      id="toast-place"
                      value={place}
                      onChange={(event) => setPlace(event.target.value as ToastPlace)}
                    >
                      {TOAST_PLACES.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    {place !== DEFAULT_TOAST_PREFS.place && (
                      <button
                        type="button"
                        className="settings-reset"
                        aria-label="Reset Popup position to its default"
                        onClick={() => setPlace(DEFAULT_TOAST_PREFS.place)}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <p className="settings-note">Where notices pop up: IB's rejections and fills · Applies when saved</p>
                </div>
                <div className="settings-field">
                  <label htmlFor="toast-seconds">Popup duration (seconds)</label>
                  <div className="settings-control">
                    <input
                      id="toast-seconds"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      spellCheck={false}
                      value={secondsText}
                      aria-invalid={parsedSeconds.ok ? undefined : true}
                      aria-describedby="toast-seconds-note"
                      onChange={(event) => setSecondsText(event.target.value)}
                    />
                    {secondsText !== String(DEFAULT_TOAST_PREFS.seconds) && (
                      <button
                        type="button"
                        className="settings-reset"
                        aria-label="Reset Popup duration to its default"
                        onClick={() => setSecondsText(String(DEFAULT_TOAST_PREFS.seconds))}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <p id="toast-seconds-note" className="settings-note">
                    {parsedSeconds.ok ? (
                      `0 to ${MAX_TOAST_SECONDS}; 0 keeps a popup until it's dismissed · Applies when saved`
                    ) : (
                      <span className="settings-error">{parsedSeconds.error}</span>
                    )}
                  </p>
                </div>
              </>
            )}
            {(notifications ? [] : shown).map((setting) => {
              const id = `setting-${setting.key}`
              const text = drafts[setting.key]
              const error = errors[setting.key] ?? (refusal?.field === setting.key ? refusal.error : undefined)
              const placeholder = envPlaceholder(env, setting.key)
              return (
                <div key={setting.key} className="settings-field">
                  <label htmlFor={id} title={setting.hint}>
                    {setting.label}
                  </label>
                  <div className="settings-control">
                    {setting.kind === 'choice' || setting.kind === 'boolean' ? (
                      <select
                        id={id}
                        value={text || inherited(setting, placeholder) || ''}
                        onChange={(event) => {
                          if (event.target.value === '') reset(setting)
                          else change(setting, event.target.value)
                        }}
                      >
                        {!inherited(setting, placeholder) && <option value="">{placeholder}</option>}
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
                    {setting.hint && !error && ` · ${setting.hint}`}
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

/** The option the environment's value is, so the select needs no blank one that repeats it (Reset clears the override). */
function inherited(setting: Setting, placeholder: string | undefined): string | undefined {
  return (setting.options ?? []).find((o) => o.toLowerCase() === (placeholder ?? '').toLowerCase())
}
