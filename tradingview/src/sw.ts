// The service worker: the only part of the extension that can reach the backend (the page is https
// and the backend http, with no CORS). Stateless: each request from a tab is answered on its own,
// so it doesn't matter that Chrome stops the worker between them.

import { gexState, loadGex } from './backend'
import { BACKEND, type GexState, type Request } from './protocol'

function answer(request: Request): Promise<GexState> {
  return request.type === 'load' ? loadGex(BACKEND, request.ticker) : gexState(BACKEND, request.ticker)
}

chrome.runtime.onMessage.addListener((request: Request, sender, sendResponse) => {
  // Only the extension's own content scripts
  if (sender.id !== chrome.runtime.id) return false
  answer(request).then(sendResponse)
  // The answer comes later
  return true
})
