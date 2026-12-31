import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import type { AlertPrefs } from '../alerts.ts'
import { ALERT_TONES, DEFAULT_ALERT_TONE, type AlertTone } from '../alertSound.ts'
import { fetchSettings } from '../api.ts'
import {
  CHART_COLOR_FIELDS,
  parseHex,
  resolveChartColors,
  toHex,
  type ChartColorField,
  type ChartColorOverrides,
  type ThemeColors,
} from '../chartColors.ts'
import { DEFAULT_FONT, fontOf, FONTS, type FontId } from '../font.ts'
import { sideOf, themeOf, THEMES, type ThemeId, type ThemePair, type ThemeSide } from '../theme.ts'
import {
  draftsOf,
  effectiveOf,
  envPlaceholder,
  unusedReason,
  optionLabel,
  resolveDrafts,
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
import { canSpeak, installedVoices, speak, voiceChoices } from '../speech.ts'
import type { SettingsRefusal } from '../settingsSync.ts'
import {
  DEFAULT_TOAST_PREFS,
  MAX_TOAST_SECONDS,
  TOAST_PLACES,
  TOAST_SIZES,
  TOAST_STYLES,
  dismissToast,
  parseSeconds,
  type ToastPlace,
  type ToastPrefs,
  type ToastSize,
  type ToastStyle,
  type Toast,
} from '../toasts.ts'
import { previewTone } from '../useAlertSound.ts'
import { appliesTomorrow, tightens } from '../brake.ts'
import type { BrakeMessage } from '../types.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { DialogBackdrop } from './DialogBackdrop.tsx'
import { ToastStack } from './ToastStack.tsx'
import {
  PACE_STEPS,
  paceOf,
  PACES,
  parseSteps,
  STEP_KINDS,
  stepsSample,
  stepsText,
  type Pace,
  type PnlFlashPrefs,
  type StepKind,
} from '../pnlFlash.ts'

type Props = {
  // The overrides kept (ADR 0013)
  overrides: Overrides
  // The Trading Brake's rules in force (spec 80); null until the backend has said
  brake: BrakeMessage | null
  // Sends the overrides to the backend and resolves with its refusal, if any; without one the dialog closes
  onSave: (overrides: Overrides) => Promise<SettingsRefusal | null>
  // The alerts' sound, their tone and their voice, which are chosen here
  alertPrefs: AlertPrefs
  // The tone and the voice of an alert, together: they are kept together
  onAlertSaid: (tone: AlertTone, voice: string | undefined) => void
  // Where the popups show, how big and for how long: kept like the rest of the preferences
  toastPrefs: ToastPrefs
  onToastPrefs: (prefs: ToastPrefs) => void
  // Whether a holding flashes at steps of its P&L (spec 81), and the steps
  pnlFlashPrefs: PnlFlashPrefs
  onPnlFlashPrefs: (prefs: PnlFlashPrefs) => void
  // The voice that reads the companion's cards; none is the automatic one
  voice?: string
  onVoice: (voice: string | undefined) => void
  // Whether new cards are read aloud as they arrive; off at first
  autoRead?: boolean
  onAutoRead: (autoRead: boolean) => void
  // The active theme and the candle and background colors its user changed (kept per theme)
  theme: ThemeId
  // The light and the dark theme of the top bar's button
  themePair: ThemePair
  // Applies at once if it's of the side shown
  onSideTheme: (side: ThemeSide, theme: ThemeId) => void
  chartColors: ChartColorOverrides
  onChartColors: (theme: ThemeId, colors: ThemeColors) => void
  // The app's font
  font: FontId
  onFont: (font: FontId) => void
  onClose: () => void
}

const SECTIONS = sections()
// What each kind's steps are of
const STEP_NOTES: Record<StepKind, string> = {
  options: 'of the premium paid',
  shares: 'of what the shares cost',
  futures: "of the contract's full value, not its margin",
}
// The popups' section is the browser's alone: not a backend setting
const NOTIFICATIONS = 'Notifications'
// The chart's colors are the browser's alone too
const CHART = 'Chart'
// And so is the app's font
const APPEARANCE = 'Appearance'
const FONT_SAMPLE = 'SPY 598.42 +0.35% · Call wall 600 · 0123456789'
// Its limits are the backend's settings; the voice is the browser's
const COMPANION = 'AI Companion'
const VOICE_SAMPLE = 'SPY. Open Long. Bounce off the VWAP. Invalid if: 5 minute close below 599.'
const ALERT_SAMPLE = 'Preview: SPY crossed above V WAP, 598.42'
const SECTION_NAMES = [...SECTIONS.map((s) => s.name), APPEARANCE, CHART, NOTIFICATIONS]
const COLOR_LABELS: Record<ChartColorField, string> = {
  bg: 'Background',
  upBody: 'Up candle body',
  upBorder: 'Up candle border',
  upWick: 'Up candle wick',
  downBody: 'Down candle body',
  downBorder: 'Down candle border',
  downWick: 'Down candle wick',
}
// What Preview pops up, one of each kind: worded so none passes for a real notice
const PREVIEW_TOASTS: readonly Omit<Toast, 'key'>[] = [
  { kind: 'error', text: 'Preview: an order rejection' },
  { kind: 'info', text: 'Preview: a fill' },
  { kind: 'alert', text: 'Preview: an alert' },
]
// The rows of the chart's colors: a column for the up candles and one for the down ones
const COLOR_ROWS: { label: string; fields: ChartColorField[] }[] = [
  { label: 'Background', fields: ['bg'] },
  { label: 'Body', fields: ['upBody', 'downBody'] },
  { label: 'Borders', fields: ['upBorder', 'downBorder'] },
  { label: 'Wick', fields: ['upWick', 'downWick'] },
]
function templateColor(token: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(token).trim()
}

/** Says text in place of what was being said. */
function previewVoice(text: string, voice: string) {
  window.speechSynthesis.cancel()
  speak(text, voice)
}

function VoiceOptions({ voices, chosen }: { voices: SpeechSynthesisVoice[]; chosen: string }) {
  const choices = voiceChoices(voices)
  return (
    <>
      <option value="">Automatic</option>
      {/* One chosen in another browser, which this one hasn't */}
      {chosen && !choices.some((one) => one.name === chosen) && <option value={chosen}>{chosen} (not available here)</option>}
      {choices.map((one) => (
        <option key={`${one.name} ${one.lang}`} value={one.name}>
          {one.name} · {one.lang}
          {one.localService ? '' : ' · online'}
        </option>
      ))}
    </>
  )
}

/**
 * The settings dialog (spec 24): the sections in a column on the left, a row
 * per field with its control (the environment's value as placeholder), Reset
 * when it has an override and a note of when it takes effect. Nothing is
 * applied while editing: Save hands the overrides over and closes; Cancel,
 * Escape or a click outside discard them.
 */
export function SettingsDialog({
  overrides,
  brake,
  onSave,
  alertPrefs,
  onAlertSaid,
  toastPrefs,
  onToastPrefs,
  pnlFlashPrefs,
  onPnlFlashPrefs,
  voice,
  onVoice,
  autoRead,
  onAutoRead,
  theme,
  themePair,
  onSideTheme,
  chartColors,
  onChartColors,
  font,
  onFont,
  onClose,
}: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const [drafts, setDrafts] = useState<Drafts>(() => draftsOf(overrides))
  // The environment's values, null without an answer
  const [env, setEnv] = useState<Values | null>(null)
  // The backend's refusal of the last Save, shown under its field until that is edited
  const [refusal, setRefusal] = useState<SettingsRefusal | null>(null)
  const [saving, setSaving] = useState(false)
  // Whether it asks before tightening the Trading Brake, which LIVE holds for the day
  const [asking, setAsking] = useState(false)
  const [sectionName, setSectionName] = useState(SECTIONS[0].name)
  const [tabChoice, setTabChoice] = useState<string | null>(null)
  const [tone, setTone] = useState<AlertTone>(alertPrefs.tone)
  const [alertVoiceDraft, setAlertVoiceDraft] = useState(alertPrefs.voice ?? '')
  const [voiceDraft, setVoiceDraft] = useState(voice ?? '')
  const [autoReadDraft, setAutoReadDraft] = useState(autoRead === true)
  // The browser may list its voices only after being asked
  const [voices, setVoices] = useState(installedVoices)
  useEffect(() => {
    if (!canSpeak()) return
    const listed = () => setVoices(installedVoices())
    window.speechSynthesis.addEventListener('voiceschanged', listed)
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', listed)
      // A preview doesn't outlast the dialog
      window.speechSynthesis.cancel()
    }
  }, [])
  const [place, setPlace] = useState<ToastPlace>(toastPrefs.place)
  const [size, setSize] = useState<ToastSize>(toastPrefs.size)
  const [style, setStyle] = useState<ToastStyle>(toastPrefs.style)
  // The sample popups on screen, and how many times Preview was pressed: new keys restart their time
  const [previews, setPreviews] = useState<Toast[]>([])
  const previewCount = useRef(0)
  const [fontDraft, setFontDraft] = useState<FontId>(font)
  // The active theme's colors being edited: only the ones that differ from its template
  const [colorDrafts, setColorDrafts] = useState<Partial<Record<ThemeId, ThemeColors>>>({})
  const colorDraft = colorDrafts[theme] ?? chartColors[theme] ?? {}
  const setColorDraft = (change: ThemeColors | ((before: ThemeColors) => ThemeColors)) =>
    setColorDrafts((drafts) => ({
      ...drafts,
      [theme]: typeof change === 'function' ? change(drafts[theme] ?? chartColors[theme] ?? {}) : change,
    }))
  // The hex fields being typed in or left invalid; the others show their color
  const [hexTexts, setHexTexts] = useState<Partial<Record<ChartColorField, string>>>({})
  const [secondsText, setSecondsText] = useState(String(toastPrefs.seconds))
  const [flashOn, setFlashOn] = useState(pnlFlashPrefs.on)
  const [stepTexts, setStepTexts] = useState<Record<StepKind, string>>(() => ({
    options: stepsText(pnlFlashPrefs.options),
    shares: stepsText(pnlFlashPrefs.shares),
    futures: stepsText(pnlFlashPrefs.futures),
  }))
  // The pace chosen for each: its steps are the text's; custom shows the text to edit
  const [paces, setPaces] = useState<Record<StepKind, Pace | 'custom'>>(() => ({
    options: paceOf('options', pnlFlashPrefs.options),
    shares: paceOf('shares', pnlFlashPrefs.shares),
    futures: paceOf('futures', pnlFlashPrefs.futures),
  }))
  const choosePace = (kind: StepKind, pace: Pace | 'custom') => {
    setPaces((before) => ({ ...before, [kind]: pace }))
    // Custom starts at the steps of the pace it leaves
    if (pace !== 'custom') setStepTexts((before) => ({ ...before, [kind]: stepsText(PACE_STEPS[kind][pace].steps) }))
  }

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
  const parsedSeconds = parseSeconds(secondsText)
  const parsedSteps = {
    options: parseSteps(stepTexts.options),
    shares: parseSteps(stepTexts.shares),
    futures: parseSteps(stepTexts.futures),
  }
  const stepsOk = STEP_KINDS.every(({ id }) => parsedSteps[id].ok)
  const saveFlashes = () => {
    const { options, shares, futures } = parsedSteps
    if (options.ok && shares.ok && futures.ok)
      onPnlFlashPrefs({ on: flashOn, options: options.value, shares: shares.value, futures: futures.value })
  }
  const previewPopups = () => {
    const serial = ++previewCount.current
    setPreviews(PREVIEW_TOASTS.map((t) => ({ ...t, key: `preview:${serial}:${t.kind}` })))
  }
  // Stable but for `previews` leaving: a popup's time restarts if this changes
  const dismissPreview = useCallback((key: string) => {
    setPreviews((shown) => dismissToast(shown, key))
    // A dismissed popup's button takes the focus with it, and Escape must still reach the dialog
    if (document.activeElement === document.body) panel.current?.focus()
  }, [])
  const badHex = (field: ChartColorField) => {
    const text = hexTexts[field]
    return text !== undefined && parseHex(text) === null
  }
  const anyBadHex = CHART_COLOR_FIELDS.some(badHex)
  const withErrors = [
    ...sectionsWithErrors(errors),
    ...(anyBadHex ? [CHART] : []),
    ...(parsedSeconds.ok && stepsOk ? [] : [NOTIFICATIONS]),
  ]
  const invalid = withErrors.length > 0
  const notifications = sectionName === NOTIFICATIONS
  const chartSection = sectionName === CHART
  const appearance = sectionName === APPEARANCE
  const own = notifications || chartSection || appearance
  const templates = resolveChartColors(theme, {}, templateColor)
  const section = SECTIONS.find((s) => s.name === sectionName) ?? SECTIONS[0]
  const tabs = own ? [] : tabsOf(section.name)
  const tab = tabs.find((t) => t === tabChoice) ?? tabs[0]
  const tabErrors = tabsWithErrors(errors, section.name)
  const shown = section.settings.filter((s) => !tab || s.tab === tab)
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
  const dropHexText = (field: ChartColorField) =>
    setHexTexts((before) => {
      const rest = { ...before }
      delete rest[field]
      return rest
    })
  const pickColor = (field: ChartColorField, color: string) => {
    dropHexText(field)
    setColorDraft((before) => ({ ...before, [field]: color }))
  }
  const typeColor = (field: ChartColorField, text: string) => {
    setHexTexts((before) => ({ ...before, [field]: text }))
    const color = parseHex(text)
    if (color) setColorDraft((before) => ({ ...before, [field]: color }))
  }
  const resetColor = (field: ChartColorField) => {
    dropHexText(field)
    setColorDraft((before) => {
      const rest = { ...before }
      delete rest[field]
      return rest
    })
  }
  const resetColors = () => {
    setHexTexts({})
    setColorDraft({})
  }
  const save = () => {
    if (saving) return
    // Show the first section with a mistake rather than leave it out of sight
    if (invalid) {
      const first = withErrors[0]
      showSection(first, tabsWithErrors(errors, first)[0])
      return
    }
    if (tightens(effectiveOf(env ?? {}, resolved), brake, effectiveOf(env ?? {}, overrides))) setAsking(true)
    else send()
  }
  const send = () => {
    setAsking(false)
    setSaving(true)
    onSave(resolved).then(
      (refused) => {
        setSaving(false)
        if (!refused && parsedSeconds.ok) onToastPrefs({ place, size, style, seconds: parsedSeconds.value })
        if (!refused) saveFlashes()
        if (!refused) onAlertSaid(tone, alertVoiceDraft || undefined)
        if (!refused) onVoice(voiceDraft || undefined)
        if (!refused) onAutoRead(autoReadDraft)
        if (!refused)
          for (const [id, colors] of Object.entries(colorDrafts)) onChartColors(id as ThemeId, colors)
        if (!refused && fontDraft !== font) onFont(fontDraft)
        setRefusal(refused)
        const at = refused?.field ? sectionOf(refused.field) : undefined
        if (at) showSection(at, refused?.field ? tabOf(refused.field) : undefined)
      },
      () => setSaving(false),
    )
  }

  return (
    <>
      {/* Outside the backdrop, so a click on a sample isn't one on the dialog; as drafted, saved or not */}
      <ToastStack
        toasts={previews}
        prefs={{ place, size, style, seconds: parsedSeconds.ok ? parsedSeconds.value : DEFAULT_TOAST_PREFS.seconds }}
        onDismiss={dismissPreview}
      />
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
          <h2 id="settings-title" data-dialog-handle>Settings</h2>
          <div className="settings-body">
            <nav className="settings-sections" aria-label="Settings sections">
              {SECTION_NAMES.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-current={name === (own ? sectionName : section.name) ? 'true' : undefined}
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
              aria-label={own ? sectionName : section.name}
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
              {appearance &&
                (['light', 'dark'] as const).map((side) => (
                  <div key={side} className="settings-field">
                    <label htmlFor={`theme-${side}`}>{side === 'light' ? 'Light theme' : 'Dark theme'}</label>
                    <div className="settings-control">
                      <ThemeSwatch id={themePair[side]} />
                      <select
                        id={`theme-${side}`}
                        value={themePair[side]}
                        onChange={(event) => {
                          // A hex left half typed was of the theme left
                          setHexTexts({})
                          onSideTheme(side, event.target.value as ThemeId)
                        }}
                      >
                        {[true, false].map((light) => (
                          <optgroup key={String(light)} label={light ? 'Light' : 'Dark'}>
                            {THEMES.filter((t) => t.light === light).map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}
              {appearance && (
                <p className="settings-note">
                  Showing the {sideOf(theme, themePair)} theme · The button in the top bar switches between them
                </p>
              )}
              {appearance && (
                <div className="settings-field">
                  <label htmlFor="app-font">Font</label>
                  <div className="settings-control">
                    <select id="app-font" value={fontDraft} onChange={(event) => setFontDraft(event.target.value as FontId)}>
                      {FONTS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                    {fontDraft !== DEFAULT_FONT && (
                      <button
                        type="button"
                        className="settings-reset"
                        aria-label="Reset Font to its default"
                        onClick={() => setFontDraft(DEFAULT_FONT)}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  <p className="settings-font-sample" style={{ fontFamily: fontOf(fontDraft).family }}>
                    {FONT_SAMPLE}
                  </p>
                  <p className="settings-note">The text of the whole app, the charts included · Applies when saved</p>
                </div>
              )}
              {chartSection && (
                <div className="chart-colors">
                  <div className="chart-colors-row chart-colors-head" aria-hidden="true">
                    <span />
                    <span>Up</span>
                    <span>Down</span>
                  </div>
                  {COLOR_ROWS.map((row) => (
                    <Fragment key={row.label}>
                      <div className="chart-colors-row">
                        <span className="chart-colors-label">{row.label}</span>
                        {row.fields.map((field) => {
                          const value = colorDraft[field] ?? toHex(templates[field])
                          return (
                            <span key={field} className="chart-colors-cell">
                              <input
                                type="color"
                                className="chart-colors-swatch"
                                value={value}
                                aria-label={COLOR_LABELS[field]}
                                title={`${COLOR_LABELS[field]} ${value}`}
                                onChange={(event) => pickColor(field, event.target.value)}
                              />
                              <input
                                type="text"
                                className="chart-colors-hex"
                                value={hexTexts[field] ?? value}
                                aria-label={`${COLOR_LABELS[field]} hex`}
                                aria-invalid={badHex(field) ? true : undefined}
                                autoComplete="off"
                                spellCheck={false}
                                // All selected, so a paste replaces it
                                onFocus={(event) => event.target.select()}
                                onClick={(event) => event.currentTarget.select()}
                                onChange={(event) => typeColor(field, event.target.value)}
                                onBlur={() => {
                                  if (!badHex(field)) dropHexText(field)
                                }}
                              />
                              {(colorDraft[field] !== undefined || badHex(field)) && (
                                <button
                                  type="button"
                                  className="settings-reset"
                                  aria-label={`Reset ${COLOR_LABELS[field]} to its default`}
                                  onClick={() => resetColor(field)}
                                >
                                  Reset
                                </button>
                              )}
                            </span>
                          )
                        })}
                      </div>
                      {row.fields.filter(badHex).map((field) => (
                        <p key={field} className="settings-note settings-error">
                          {COLOR_LABELS[field]}: use a hex color like #1a2b3c
                        </p>
                      ))}
                    </Fragment>
                  ))}
                  <div className="chart-colors-row">
                    <button
                      type="button"
                      className="settings-reset"
                      disabled={Object.keys(colorDraft).length === 0 && !anyBadHex}
                      onClick={resetColors}
                    >
                      Reset all colors
                    </button>
                  </div>
                  <p className="settings-note">
                    Colors of the {themeOf(theme).name} theme; reset returns to its template · Applies when saved
                  </p>
                </div>
              )}
              {notifications && (
                <>
                  <div className="settings-field">
                    <label htmlFor="alert-tone">Alert sound</label>
                    <div className="settings-control">
                      <select id="alert-tone" value={tone} onChange={(event) => setTone(event.target.value as AlertTone)}>
                        {ALERT_TONES.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                      <button type="button" className="settings-reset" onClick={() => previewTone(tone)}>
                        Preview
                      </button>
                      {tone !== DEFAULT_ALERT_TONE && (
                        <button
                          type="button"
                          className="settings-reset"
                          aria-label="Reset Alert sound to its default"
                          onClick={() => setTone(DEFAULT_ALERT_TONE)}
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <p className="settings-note">
                      {alertPrefs.sound ? 'What an alert sounds like' : 'The sound is off: turn it on in the Alerts menu'} ·
                      Applies when saved
                    </p>
                  </div>
                  {canSpeak() && (
                    <div className="settings-field">
                      <label htmlFor="alert-voice">Alert voice</label>
                      <div className="settings-control">
                        <select
                          id="alert-voice"
                          value={alertVoiceDraft}
                          onChange={(event) => setAlertVoiceDraft(event.target.value)}
                        >
                          <VoiceOptions voices={voices} chosen={alertVoiceDraft} />
                        </select>
                        <button
                          type="button"
                          className="settings-reset"
                          onClick={() => previewVoice(ALERT_SAMPLE, alertVoiceDraft)}
                        >
                          Preview
                        </button>
                      </div>
                      <p className="settings-note">
                        {alertPrefs.speak ? 'Who says an alert' : 'Speaking is off: turn it on in the Alerts menu'}. An
                        online voice sends its text to its provider · Applies when saved
                      </p>
                    </div>
                  )}
                  <div className="settings-field">
                    <label htmlFor="toast-style">Popup design</label>
                    <div className="settings-control">
                      <select id="toast-style" value={style} onChange={(event) => setStyle(event.target.value as ToastStyle)}>
                        {TOAST_STYLES.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      <button type="button" className="settings-reset" onClick={previewPopups}>
                        Preview
                      </button>
                      {style !== DEFAULT_TOAST_PREFS.style && (
                        <button
                          type="button"
                          className="settings-reset"
                          aria-label="Reset Popup design to its default"
                          onClick={() => setStyle(DEFAULT_TOAST_PREFS.style)}
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <p className="settings-note">How every popup looks · Applies when saved</p>
                  </div>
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
                    <p className="settings-note">
                      Where notices pop up: alerts, IB's rejections and fills · Applies when saved
                    </p>
                  </div>
                  <div className="settings-field">
                    <label htmlFor="toast-size">Popup size</label>
                    <div className="settings-control">
                      <select id="toast-size" value={size} onChange={(event) => setSize(event.target.value as ToastSize)}>
                        {TOAST_SIZES.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      {size !== DEFAULT_TOAST_PREFS.size && (
                        <button
                          type="button"
                          className="settings-reset"
                          aria-label="Reset Popup size to its default"
                          onClick={() => setSize(DEFAULT_TOAST_PREFS.size)}
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <p className="settings-note">How big every popup is · Applies when saved</p>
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
                  <div className="settings-field">
                    <div className="settings-control">
                      <label htmlFor="pnl-flash-on">
                        <input
                          id="pnl-flash-on"
                          type="checkbox"
                          checked={flashOn}
                          onChange={(event) => setFlashOn(event.target.checked)}
                        />{' '}
                        P&L flashes
                      </label>
                    </div>
                    <p className="settings-note">
                      A position's row and charts flash green or red as its unrealized P&L reaches each step · Applies
                      when saved
                    </p>
                  </div>
                  {STEP_KINDS.map(({ id, name }) => {
                    const parsed = parsedSteps[id]
                    const pace = paces[id]
                    return (
                      <div key={id} className="settings-field">
                        <label htmlFor={`pnl-pace-${id}`}>{name} pace</label>
                        <div className="settings-control">
                          <select
                            id={`pnl-pace-${id}`}
                            value={pace}
                            aria-describedby={`pnl-steps-${id}-note`}
                            onChange={(event) => choosePace(id, event.target.value as Pace | 'custom')}
                          >
                            {PACES.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} · {PACE_STEPS[id][p.id].text}
                              </option>
                            ))}
                            <option value="custom">Custom…</option>
                          </select>
                          {pace !== 'normal' && (
                            <button
                              type="button"
                              className="settings-reset"
                              aria-label={`Reset ${name} pace to its default`}
                              onClick={() => choosePace(id, 'normal')}
                            >
                              Reset
                            </button>
                          )}
                        </div>
                        {pace === 'custom' && (
                          <div className="settings-control">
                            <input
                              type="text"
                              autoComplete="off"
                              spellCheck={false}
                              value={stepTexts[id]}
                              aria-label={`${name} custom steps (%)`}
                              aria-invalid={parsed.ok ? undefined : true}
                              aria-describedby={`pnl-steps-${id}-note`}
                              onChange={(event) => setStepTexts((before) => ({ ...before, [id]: event.target.value }))}
                            />
                          </div>
                        )}
                        <p id={`pnl-steps-${id}-note`} className="settings-note">
                          {parsed.ok ? (
                            `Flashes at ${stepsSample(parsed.value)} ${STEP_NOTES[id]}${
                              pace === 'custom' ? '; past the last step, the last gap repeats' : ''
                            } · Applies when saved`
                          ) : (
                            <span className="settings-error">{parsed.error}</span>
                          )}
                        </p>
                      </div>
                    )
                  })}
                </>
              )}
              {!own && section.name === COMPANION && canSpeak() && (
                <div className="settings-field">
                  <label htmlFor="companion-voice">Reading voice</label>
                  <div className="settings-control">
                    <select id="companion-voice" value={voiceDraft} onChange={(event) => setVoiceDraft(event.target.value)}>
                      <VoiceOptions voices={voices} chosen={voiceDraft} />
                    </select>
                    <button type="button" className="settings-reset" onClick={() => previewVoice(VOICE_SAMPLE, voiceDraft)}>
                      Preview
                    </button>
                  </div>
                  <p className="settings-note">
                    Reads the cards aloud. An online voice sends their text to its provider · Applies when saved
                  </p>
                  <div className="settings-control">
                    <label htmlFor="companion-auto-read">
                      <input
                        id="companion-auto-read"
                        type="checkbox"
                        checked={autoReadDraft}
                        onChange={(event) => setAutoReadDraft(event.target.checked)}
                      />{' '}
                      Read new cards aloud
                    </label>
                  </div>
                  <p className="settings-note">
                    Off by default. Reads each new card as it appears while the panel is open · Applies when saved
                  </p>
                </div>
              )}
              {(own ? [] : shown).map((setting) => {
                const id = `setting-${setting.key}`
                const text = drafts[setting.key]
                const error = errors[setting.key] ?? (refusal?.field === setting.key ? refusal.error : undefined)
                const placeholder = envPlaceholder(env, setting.key)
                const unused = unusedReason(setting, drafts, env)
                const waits = env && appliesTomorrow(setting, effectiveOf(env, overrides), brake)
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
                          disabled={unused !== null}
                          aria-describedby={`${id}-note`}
                          onChange={(event) => {
                            if (event.target.value === '') reset(setting)
                            else change(setting, event.target.value)
                          }}
                        >
                          {!inherited(setting, placeholder) && <option value="">{placeholder}</option>}
                          {(setting.options ?? []).map((option) => (
                            <option key={option} value={option}>
                              {optionLabel(setting, option)}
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
                          aria-label={
                            setting.env
                              ? `Reset ${setting.label} to the environment's value`
                              : `Reset ${setting.label} to its default`
                          }
                          onClick={() => reset(setting)}
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <p id={`${id}-note`} className="settings-note">
                      {error ? <span className="settings-error">{error}</span> : (unused ?? waits ?? setting.effect)}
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
                Saved in the backend, which uses it from startup, with no page open.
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
      {asking && (
        <ConfirmDialog
          question="Tighten the Trading Brake?"
          detail={<p>You can't loosen this until tomorrow.</p>}
          confirm="Tighten"
          onConfirm={send}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  )
}

/** The option the environment's value is, so the select needs no blank one that repeats it (Reset clears the override). */
function inherited(setting: Setting, placeholder: string | undefined): string | undefined {
  return (setting.options ?? []).find((o) => o.toLowerCase() === (placeholder ?? '').toLowerCase())
}

// A sample of a theme drawn in its own tokens (data-theme), whatever the page's is
function ThemeSwatch({ id }: { id: ThemeId }) {
  return (
    <span className="theme-swatch" data-theme={id} aria-hidden="true">
      <span className="theme-candle theme-candle-up" />
      <span className="theme-candle theme-candle-down" />
      <span className="theme-candle theme-candle-up" />
    </span>
  )
}
