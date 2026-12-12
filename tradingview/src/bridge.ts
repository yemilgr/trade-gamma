// The bridge, in the extension's isolated world: passes the page's script's requests to the service
// worker and its answers back. The page's script can't call chrome.runtime; this one can't see
// TradingView's objects.

import { type ExtensionMessage, type GexState, type PageMessage, SOURCE } from './protocol'

function isRequest(data: unknown): data is PageMessage {
  const message = data as PageMessage | null
  return message?.source === SOURCE && message.to === 'extension' && typeof message.id === 'number'
}

window.addEventListener('message', (event) => {
  if (event.source !== window || !isRequest(event.data)) return
  const { id, request } = event.data
  chrome.runtime
    .sendMessage(request)
    .catch((): GexState => ({ kind: 'error', message: 'the extension was reloaded: reload this page' }))
    .then((state: GexState) => {
      const reply: ExtensionMessage = { source: SOURCE, to: 'page', id, state }
      window.postMessage(reply, window.location.origin)
    })
})
