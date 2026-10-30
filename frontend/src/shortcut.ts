// The app's shortcuts: with ⌘ / ⌥ on a Mac, Ctrl / Alt elsewhere

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent)

export type Shortcut = {
  // As the top bar and the help show it, and as aria-keyshortcuts names it
  hint: string
  keys: string
  // What it does, as the help lists it
  description: string
  /** Whether a key press is this shortcut. */
  matches: (event: KeyboardEvent, mac?: boolean) => boolean
}

// ⌘ on a Mac, Ctrl elsewhere
function modifier(event: KeyboardEvent, mac: boolean): boolean {
  return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
}

export const LAUNCHER: Shortcut = {
  hint: IS_MAC ? '⌘K' : 'Ctrl K',
  keys: IS_MAC ? 'Meta+K' : 'Control+K',
  description: 'Change ticker',
  matches: (event, mac = IS_MAC) =>
    modifier(event, mac) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k',
}

// No ⌘, Ctrl or ⌥ (which types others on a Mac), nor an IME composing
function typed(event: KeyboardEvent): boolean {
  return !event.metaKey && !event.ctrlKey && !event.altKey && !event.isComposing
}

// A letter typed outside a text field opens the launcher with it, as
// TradingView does; Shift for capitals. Its keys are a range
// aria-keyshortcuts can't name: no button has it
export const TYPED_TICKER: Shortcut = {
  hint: 'A–Z',
  keys: 'A-Z',
  description: 'Search the ticker typed',
  matches: (event) => typed(event) && /^[a-z]$/i.test(event.key),
}

// A digit typed outside a text field opens the interval dialog with it, as
// TradingView does. By the key typed, so the keypad's work as the top row's
export const TYPED_INTERVAL: Shortcut = {
  hint: '0–9',
  keys: '0-9',
  description: 'Change interval',
  matches: (event) => typed(event) && /^[0-9]$/.test(event.key),
}

// With Shift or not: on a Spanish keyboard / is Shift+7
export const SHORTCUTS_HELP: Shortcut = {
  hint: IS_MAC ? '⌘/' : 'Ctrl /',
  keys: IS_MAC ? 'Meta+/' : 'Control+/',
  description: 'Keyboard shortcuts',
  matches: (event, mac = IS_MAC) =>
    modifier(event, mac) && !event.altKey && (event.key === '/' || event.code === 'Slash'),
}

// By the key's place: on a Mac, ⌥R types ®
export const RESET_VIEW: Shortcut = {
  hint: IS_MAC ? '⌥R' : 'Alt R',
  keys: 'Alt+R',
  description: 'Reset chart',
  matches: (event) =>
    event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyR',
}

// By the key's place: on a Mac, ⌥B types ∫
export const BUBBLES: Shortcut = {
  hint: IS_MAC ? '⌥B' : 'Alt B',
  keys: 'Alt+B',
  description: 'Show or hide bubbles',
  matches: (event) =>
    event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyB',
}

// By the key's place: on a Mac, ⌥L types ¬
export const LIQUIDITY_MAP: Shortcut = {
  hint: IS_MAC ? '⌥L' : 'Alt L',
  keys: 'Alt+L',
  description: 'Show or hide liquidity map',
  matches: (event) =>
    event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyL',
}

// By the key's place: on a Mac, ⌥H types ˙ (‘ on a Spanish keyboard)
export const HLINE_TOOL: Shortcut = {
  hint: IS_MAC ? '⌥H' : 'Alt H',
  keys: 'Alt+H',
  description: 'Horizontal line',
  matches: (event) =>
    event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyH',
}

// By the key's place: on a Mac, ⌥T types †
export const TREND_TOOL: Shortcut = {
  hint: IS_MAC ? '⌥T' : 'Alt T',
  keys: 'Alt+T',
  description: 'Trend line',
  matches: (event) =>
    event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyT',
}

// As the help lists them
export const SHORTCUTS: Shortcut[] = [
  LAUNCHER,
  TYPED_TICKER,
  TYPED_INTERVAL,
  RESET_VIEW,
  LIQUIDITY_MAP,
  BUBBLES,
  HLINE_TOOL,
  TREND_TOOL,
  SHORTCUTS_HELP,
]
