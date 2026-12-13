// The extension's popup, from Chrome's toolbar: the profile's metric, which of its parts are drawn
// and in which look, saved in chrome.storage.local on each change. The bridge tells every TradingView tab.

import { type Settings, SETTINGS_KEY, settingsOf } from './settings'

const form = document.getElementById('settings') as HTMLFormElement
const SWITCHES = ['bars', 'firstMajors', 'nextMajors', 'zeroGamma', 'expectedMove'] as const

function input(name: string, value?: string): HTMLInputElement {
  const selector = value === undefined ? `input[name="${name}"]` : `input[name="${name}"][value="${value}"]`
  return form.querySelector(selector) as HTMLInputElement
}

function show(settings: Settings) {
  input('metric', settings.metric).checked = true
  input('theme', settings.theme).checked = true
  for (const key of SWITCHES) input(key).checked = settings[key]
}

function read(): Settings {
  const checked = (name: string) => (form.querySelector(`input[name="${name}"]:checked`) as HTMLInputElement | null)?.value
  const settings: Record<string, unknown> = { metric: checked('metric'), theme: checked('theme') }
  for (const key of SWITCHES) settings[key] = input(key).checked
  return settingsOf(settings)
}

form.addEventListener('change', () => void chrome.storage.local.set({ [SETTINGS_KEY]: read() }))

// The pill's chip can switch the metric while the popup is open
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && SETTINGS_KEY in changes) show(settingsOf(changes[SETTINGS_KEY].newValue))
})

void chrome.storage.local.get(SETTINGS_KEY).then((stored) => show(settingsOf(stored[SETTINGS_KEY])))
