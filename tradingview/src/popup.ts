// The extension's popup, from Chrome's toolbar: the profile's metrics, which of its parts are drawn,
// in which look and on which chart intervals, saved in chrome.storage.local on each change. The bridge
// tells every TradingView tab.

import { UNITS } from './intervals'
import type { Metric } from './protocol'
import { DEFAULT_SETTINGS, pressMetric, type Settings, SETTINGS_KEY, settingsOf } from './settings'

const form = document.getElementById('settings') as HTMLFormElement
const SWITCHES = ['bars', 'firstMajors', 'nextMajors', 'zeroGamma', 'expectedMove'] as const

function input(name: string, value?: string): HTMLInputElement {
  const selector = value === undefined ? `input[name="${name}"]` : `input[name="${name}"][value="${value}"]`
  return form.querySelector(selector) as HTMLInputElement
}

const rows = document.getElementById('intervals') as HTMLElement
const metrics = [...form.querySelectorAll<HTMLButtonElement>('button[data-metric]')]
/** The metrics on, which the buttons show */
let current: Settings = DEFAULT_SETTINGS

// A row per unit: its switch and, if it has a number, the range shown
for (const { id, label, bounds } of UNITS) {
  const row = document.createElement('div')
  row.className = 'interval'
  const toggle = document.createElement('label')
  toggle.className = 'switch'
  const box = document.createElement('input')
  box.type = 'checkbox'
  box.name = `${id}-on`
  toggle.append(box, label)
  row.append(toggle)
  for (const end of bounds ? (['from', 'to'] as const) : []) {
    const number = document.createElement('input')
    number.type = 'number'
    number.name = `${id}-${end}`
    number.min = String(bounds?.[0])
    number.max = String(bounds?.[1])
    number.setAttribute('aria-label', `${label} ${end}`)
    row.append(number)
  }
  rows.append(row)
}

function show(settings: Settings) {
  current = settings
  for (const button of metrics) {
    button.setAttribute('aria-pressed', String(settings.composite || settings.metric === button.dataset.metric))
  }
  input('theme', settings.theme).checked = true
  input('charts', settings.charts).checked = true
  for (const key of SWITCHES) input(key).checked = settings[key]
  // Not drawn with both metrics
  input('zeroGamma').disabled = settings.composite
  for (const { id, bounds } of UNITS) {
    const { on, from, to } = settings.intervals[id]
    input(`${id}-on`).checked = on
    if (!bounds) continue
    for (const [end, value] of [['from', from], ['to', to]] as const) {
      input(`${id}-${end}`).value = String(value)
      input(`${id}-${end}`).disabled = !on
    }
  }
}

function read(): Settings {
  const checked = (name: string) => (form.querySelector(`input[name="${name}"]:checked`) as HTMLInputElement | null)?.value
  const settings: Record<string, unknown> = { metric: current.metric, composite: current.composite, theme: checked('theme'), charts: checked('charts') }
  for (const key of SWITCHES) settings[key] = input(key).checked
  settings.intervals = Object.fromEntries(
    UNITS.map(({ id, bounds }) => {
      const number = (end: string) => (bounds ? input(`${id}-${end}`).valueAsNumber : 0)
      return [id, { on: input(`${id}-on`).checked, from: number('from'), to: number('to') }]
    }),
  )
  return settingsOf(settings)
}

function save(settings: Settings) {
  // A number out of its range shows as it was saved
  show(settings)
  void chrome.storage.local.set({ [SETTINGS_KEY]: settings })
}

form.addEventListener('change', () => save(read()))

for (const button of metrics) {
  button.addEventListener('click', () => save({ ...read(), ...pressMetric(current, button.dataset.metric as Metric) }))
}

// The pill's chip can switch the metric while the popup is open
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && SETTINGS_KEY in changes) show(settingsOf(changes[SETTINGS_KEY].newValue))
})

void chrome.storage.local.get(SETTINGS_KEY).then((stored) => show(settingsOf(stored[SETTINGS_KEY])))
