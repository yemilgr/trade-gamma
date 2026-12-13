// The bridge, in the extension's isolated world: passes the page's script's requests to the service
// worker and its answers back, and keeps the settings in chrome.storage.local, telling the page of
// each change (the popup's, or another tab's). The page's script can't call chrome.runtime or
// chrome.storage; this one can't see TradingView's objects.

import { type ExtensionMessage, type GexState, type PageMessage, SOURCE } from './protocol'
import { type Settings, SETTINGS_KEY, settingsOf } from './settings'

function isPageMessage(data: unknown): data is PageMessage {
  const message = data as PageMessage | null
  return message?.source === SOURCE && message.to === 'extension'
}

function post(message: ExtensionMessage) {
  window.postMessage(message, window.location.origin)
}

function postSettings(settings: Settings) {
  post({ source: SOURCE, to: 'page', kind: 'settings', settings })
}

/**
 * call's promise, a throw as a rejection: once the extension is reloaded, the bridge left on an open
 * page can no longer reach it, and its chrome calls throw "Extension context invalidated" rather
 * than reject
 */
function attempt<T>(call: () => Promise<T>): Promise<T> {
  try {
    return call()
  } catch (error) {
    return Promise.reject(error)
  }
}

window.addEventListener('message', (event) => {
  if (event.source !== window || !isPageMessage(event.data)) return
  const message = event.data
  switch (message.kind) {
    case 'request':
      attempt((): Promise<GexState> => chrome.runtime.sendMessage(message.request))
        .catch((): GexState => ({ kind: 'error', message: 'the extension was reloaded: reload this page' }))
        .then((state) => post({ source: SOURCE, to: 'page', kind: 'reply', id: message.id, state }))
      return
    case 'get-settings':
      attempt(() => chrome.storage.local.get(SETTINGS_KEY))
        .then((stored) => postSettings(settingsOf(stored[SETTINGS_KEY])))
        // The extension was reloaded: the page keeps what it has
        .catch(() => undefined)
      return
    case 'save-settings':
      // Its change comes back through onChanged, as to every tab
      attempt(() => chrome.storage.local.set({ [SETTINGS_KEY]: settingsOf(message.settings) })).catch(() => undefined)
      return
  }
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && SETTINGS_KEY in changes) postSettings(settingsOf(changes[SETTINGS_KEY].newValue))
})
