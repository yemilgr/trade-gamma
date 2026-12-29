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

// Opens and closes the settings dialog
export const SETTINGS: Shortcut = {
  hint: IS_MAC ? '⌘,' : 'Ctrl ,',
  keys: IS_MAC ? 'Meta+,' : 'Control+,',
  description: 'Settings',
  matches: (event, mac = IS_MAC) =>
    modifier(event, mac) && !event.altKey && !event.shiftKey && event.key === ',',
}

// Only ⌥ (Alt)
function altOnly(event: KeyboardEvent): boolean {
  return event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey
}

// Only ⌥ (Alt) and Shift
function altShiftOnly(event: KeyboardEvent): boolean {
  return event.altKey && event.shiftKey && !event.metaKey && !event.ctrlKey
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

// The character may need Alt or Shift on some keyboard layouts.
export const ADD_CHART: Shortcut = {
  hint: IS_MAC ? '⌘\\' : 'Ctrl \\',
  keys: IS_MAC ? 'Meta+\\' : 'Control+\\',
  description: 'Add an empty chart',
  matches: (event, mac = IS_MAC) =>
    modifier(event, mac) && event.key === '\\',
}

// By the key's place: on a Mac, ⌥R types ®
export const RESET_VIEW: Shortcut = {
  hint: IS_MAC ? '⌥R' : 'Alt R',
  keys: 'Alt+R',
  description: 'Reset chart',
  matches: (event) => altOnly(event) && event.code === 'KeyR',
}

// By the key's place: on a Mac, ⌥B types ∫
export const BUBBLES: Shortcut = {
  hint: IS_MAC ? '⌥B' : 'Alt B',
  keys: 'Alt+B',
  description: 'Show or hide bubbles',
  matches: (event) => altOnly(event) && event.code === 'KeyB',
}

// By the key's place: on a Mac, ⌥L types ¬
export const LIQUIDITY_MAP: Shortcut = {
  hint: IS_MAC ? '⌥L' : 'Alt L',
  keys: 'Alt+L',
  description: 'Show or hide liquidity map',
  matches: (event) => altOnly(event) && event.code === 'KeyL',
}

// Opens or closes the account drawer. By the key's place: on a Mac, ⌥A types å
export const ACCOUNT: Shortcut = {
  hint: IS_MAC ? '⌥A' : 'Alt A',
  keys: 'Alt+A',
  description: 'Show or hide account',
  matches: (event) => altOnly(event) && event.code === 'KeyA',
}

// Shows or hides the watchlist sidebar. By the key's place: on a Mac, ⌥⇧W types a symbol
export const WATCHLIST: Shortcut = {
  hint: IS_MAC ? '⌥⇧W' : 'Alt Shift W',
  keys: 'Alt+Shift+W',
  description: 'Show or hide watchlist',
  matches: (event) => altShiftOnly(event) && event.code === 'KeyW',
}

// Shows or hides the backend logs panel. By the key's place: on a Mac, ⌥D types ∂
export const LOGS: Shortcut = {
  hint: IS_MAC ? '⌥D' : 'Alt D',
  keys: 'Alt+D',
  description: 'Show or hide backend logs',
  matches: (event) => altOnly(event) && event.code === 'KeyD',
}

// Adds the active chart's ticker to the watchlist. By the key's place: on a Mac, ⌥W types ∑
export const WATCHLIST_ADD: Shortcut = {
  hint: IS_MAC ? '⌥W' : 'Alt W',
  keys: 'Alt+W',
  description: 'Add chart to watchlist',
  matches: (event) => altOnly(event) && event.code === 'KeyW',
}

// Tries IB now when it's disconnected. By the key's place: on a Mac, ⌥C types ç
export const RECONNECT: Shortcut = {
  hint: IS_MAC ? '⌥C' : 'Alt C',
  keys: 'Alt+C',
  description: 'Reconnect to IB',
  matches: (event) => altOnly(event) && event.code === 'KeyC',
}

// By the key's place: on a Mac, ⌥H types ˙ (‘ on a Spanish keyboard)
export const HLINE_TOOL: Shortcut = {
  hint: IS_MAC ? '⌥H' : 'Alt H',
  keys: 'Alt+H',
  description: 'Horizontal line',
  matches: (event) => altOnly(event) && event.code === 'KeyH',
}

// By the key's place: on a Mac, ⌥T types †
export const TREND_TOOL: Shortcut = {
  hint: IS_MAC ? '⌥T' : 'Alt T',
  keys: 'Alt+T',
  description: 'Trend line',
  matches: (event) => altOnly(event) && event.code === 'KeyT',
}

// By the key's place: on a Mac, ⌥⇧R types ‰. ⌥R alone resets the view
export const RECT_TOOL: Shortcut = {
  hint: IS_MAC ? '⌥⇧R' : 'Alt Shift R',
  keys: 'Alt+Shift+R',
  description: 'Rectangle',
  matches: (event) => altShiftOnly(event) && event.code === 'KeyR',
}

// A long position drawn (up), by the key's place: on a Mac, ⌥⇧U types ¨
export const LONG_TOOL: Shortcut = {
  hint: IS_MAC ? '⌥⇧U' : 'Alt Shift U',
  keys: 'Alt+Shift+U',
  description: 'Long position',
  matches: (event) => altShiftOnly(event) && event.code === 'KeyU',
}

// And a short one (down). ⌥D alone is LOGS
export const SHORT_TOOL: Shortcut = {
  hint: IS_MAC ? '⌥⇧D' : 'Alt Shift D',
  keys: 'Alt+Shift+D',
  description: 'Short position',
  matches: (event) => altShiftOnly(event) && event.code === 'KeyD',
}

// Shows or hides the premarket candles (spec 30). By the key's place: on a Mac, ⌥⇧E types ´ (or ´ dead)
export const PREMARKET: Shortcut = {
  hint: IS_MAC ? '⌥⇧E' : 'Alt Shift E',
  keys: 'Alt+Shift+E',
  description: 'Show or hide pre-market',
  matches: (event) => altShiftOnly(event) && event.code === 'KeyE',
}

// Hides or shows every drawing, keeping them. ⌘⌥⇧H on a Mac (Ctrl+Alt+Shift+H
// elsewhere); by the key's place, since ⌥H types ˙. ⌥H alone is the line tool
// and ⌘⌥H alone is HIDE_OVERLAYS
export const HIDE_DRAWINGS: Shortcut = {
  hint: IS_MAC ? '⌘⌥⇧H' : 'Ctrl Alt Shift H',
  keys: IS_MAC ? 'Meta+Alt+Shift+H' : 'Control+Alt+Shift+H',
  description: 'Show or hide drawings',
  matches: (event, mac = IS_MAC) =>
    event.altKey && event.shiftKey && modifier(event, mac) && event.code === 'KeyH',
}

// Hides or shows the GEX, liquidity and indicators on every chart, keeping
// their settings. ⌘⌥H on a Mac; by the key's place. ⌘⌥⇧H is HIDE_DRAWINGS
export const HIDE_OVERLAYS: Shortcut = {
  hint: IS_MAC ? '⌘⌥H' : 'Ctrl Alt H',
  keys: IS_MAC ? 'Meta+Alt+H' : 'Control+Alt+H',
  description: 'Show or hide GEX, liquidity and indicators',
  matches: (event, mac = IS_MAC) =>
    event.altKey && !event.shiftKey && modifier(event, mac) && event.code === 'KeyH',
}

// The active chart taking the whole layout, or back to it. By the key, the
// keypad's Enter too
export const MAXIMIZE_CHART: Shortcut = {
  hint: IS_MAC ? '⌥Enter' : 'Alt Enter',
  keys: 'Alt+Enter',
  description: 'Maximize or restore chart',
  matches: (event) => altOnly(event) && event.key === 'Enter',
}

/** ⌥+click on a chart: maximizes it, or restores the layout. Only the primary button, no other modifier. */
export function isMaximizeClick(event: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; button: number }): boolean {
  return event.button === 0 && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
}

// The pointer's twin of MAXIMIZE_CHART, handled by LayoutGrid: no key, so it
// only shows in the help
export const MAXIMIZE_CLICK: Shortcut = {
  hint: IS_MAC ? '⌥Click' : 'Alt Click',
  keys: '',
  description: 'Maximize or restore the chart clicked',
  matches: () => false,
}

/** ⌘ (Ctrl elsewhere) with the press that grabs a drawing: drag a copy of it, as in TradingView. */
export function isDuplicateDrag(
  event: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; button: number },
  mac = IS_MAC,
): boolean {
  const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  return event.button === 0 && mod && !event.altKey && !event.shiftKey
}

// Handled by GexChart's pointer: no key, so it only shows in the help
export const DUPLICATE_DRAG: Shortcut = {
  hint: IS_MAC ? '⌘Drag' : 'Ctrl Drag',
  keys: '',
  description: 'Drag a copy of the drawing grabbed',
  matches: () => false,
}

/** ⌘+click (Ctrl elsewhere) on a row of the account or the watchlist: its own chart, not the active one. */
export function isOwnChartClick(
  event: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; button: number },
  mac = IS_MAC,
): boolean {
  const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  return event.button === 0 && mod && !event.altKey && !event.shiftKey
}

// Handled by the rows: no key, so it only shows in the help
export const OWN_CHART_CLICK: Shortcut = {
  hint: IS_MAC ? '⌘Click' : 'Ctrl Click',
  keys: '',
  description: 'Open the row clicked in its own chart',
  matches: () => false,
}

/** The chart, from 0, that ⌥1–⌥6 activates, by the key's place: on a Mac, ⌥1 types ¡. None for another key. */
export function activatedChart(event: KeyboardEvent): number | null {
  const digit = /^Digit([1-6])$/.exec(event.code)
  return altOnly(event) && digit ? Number(digit[1]) - 1 : null
}

// Its keys are a range: no button has it
export const ACTIVATE_CHART: Shortcut = {
  hint: IS_MAC ? '⌥1–⌥6' : 'Alt 1–6',
  keys: 'Alt+1 Alt+2 Alt+3 Alt+4 Alt+5 Alt+6',
  description: 'Activate chart 1 to 6',
  matches: (event) => activatedChart(event) !== null,
}

// With the focus on a chart, the next one (Shift: the one before) active
// and focused; elsewhere Tab is the browser's
export const NEXT_CHART: Shortcut = {
  hint: IS_MAC ? 'Tab · ⇧Tab' : 'Tab · Shift Tab',
  keys: 'Tab Shift+Tab',
  description: 'Next or previous chart, from a chart (maximized too)',
  matches: (event) => event.key === 'Tab' && !event.metaKey && !event.ctrlKey && !event.altKey,
}

/** Which way Tab goes among the charts: on, or back with Shift. */
export function chartStep(event: KeyboardEvent): 1 | -1 {
  return event.shiftKey ? -1 : 1
}

// Only Ctrl, on a Mac too (never ⌘), by the key's place
function ctrlOnly(event: KeyboardEvent): boolean {
  return event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
}

// Ctrl and Shift only, on a Mac too (never ⌘), by the key's place
function ctrlShiftOnly(event: KeyboardEvent): boolean {
  return event.ctrlKey && event.shiftKey && !event.metaKey && !event.altKey
}

// Opens the Open dialog for shares of the active chart's ticker, long
// (App also asks for a free focus, no selection and no dialog)
export const OPEN_LONG: Shortcut = {
  hint: 'Ctrl L',
  keys: 'Control+L',
  description: 'Open Long (shares or index future)',
  matches: (event) => ctrlOnly(event) && event.code === 'KeyL',
}

// And short
export const OPEN_SHORT: Shortcut = {
  hint: 'Ctrl S',
  keys: 'Control+S',
  description: 'Open Short (shares or index future)',
  matches: (event) => ctrlOnly(event) && event.code === 'KeyS',
}

// Buys a call of the active chart's ticker, an index's too (Ctrl, never ⌘: copy)
export const OPEN_CALL: Shortcut = {
  hint: 'Ctrl C',
  keys: 'Control+C',
  description: 'Buy Call',
  matches: (event) => ctrlOnly(event) && event.code === 'KeyC',
}

// And a put
export const OPEN_PUT: Shortcut = {
  hint: 'Ctrl P',
  keys: 'Control+P',
  description: 'Buy Put',
  matches: (event) => ctrlOnly(event) && event.code === 'KeyP',
}

// The same four Opens with no Confirm: the dialog shows its calculations and
// sends the order as soon as the preview is ready, Cancel being all it keeps
export const OPEN_LONG_AUTO: Shortcut = {
  hint: 'Ctrl ⇧ L',
  keys: 'Control+Shift+L',
  description: 'Open Long (shares or index future), no confirmation',
  matches: (event) => ctrlShiftOnly(event) && event.code === 'KeyL',
}

export const OPEN_SHORT_AUTO: Shortcut = {
  hint: 'Ctrl ⇧ S',
  keys: 'Control+Shift+S',
  description: 'Open Short (shares or index future), no confirmation',
  matches: (event) => ctrlShiftOnly(event) && event.code === 'KeyS',
}

export const OPEN_CALL_AUTO: Shortcut = {
  hint: 'Ctrl ⇧ C',
  keys: 'Control+Shift+C',
  description: 'Buy Call, no confirmation',
  matches: (event) => ctrlShiftOnly(event) && event.code === 'KeyC',
}

export const OPEN_PUT_AUTO: Shortcut = {
  hint: 'Ctrl ⇧ P',
  keys: 'Control+Shift+P',
  description: 'Buy Put, no confirmation',
  matches: (event) => ctrlShiftOnly(event) && event.code === 'KeyP',
}

// Arms a protective order for the holding of the active chart (spec 37): the
// order bar follows the pointer and a click places it. By the key's place
// (on a Mac ⌥S types ß, ⌥P π, ⌥⇧S Í). App also asks for a free focus and no dialog
export const PLACE_STOP: Shortcut = {
  hint: IS_MAC ? '⌥S' : 'Alt S',
  keys: 'Alt+S',
  description: "Place a stop on the chart (click): on a ticker's, its options' too, at the ticker's price",
  matches: (event) => altOnly(event) && event.code === 'KeyS',
}

export const PLACE_TAKE_PROFIT: Shortcut = {
  hint: IS_MAC ? '⌥P' : 'Alt P',
  keys: 'Alt+P',
  description: 'Place a take profit on the chart (click)',
  matches: (event) => altOnly(event) && event.code === 'KeyP',
}

export const PLACE_TRAIL: Shortcut = {
  hint: IS_MAC ? '⌥⇧S' : 'Alt Shift S',
  keys: 'Alt+Shift+S',
  description: "Place a trailing stop the app moves (click on the chart): on a ticker's, its options' too, at the ticker's price",
  matches: (event) => altShiftOnly(event) && event.code === 'KeyS',
}

// Only Shift, by the key's place
function shiftOnly(event: KeyboardEvent): boolean {
  return event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey && !event.isComposing
}

// Sends the pending Bracket or Open drawn on a chart, in LIVE too with no
// second press (ADR 0035). App takes it only with one pending: with none the
// letter is TYPED_TICKER's
export const TRANSMIT_PENDING: Shortcut = {
  hint: IS_MAC ? '⇧T' : 'Shift T',
  keys: 'Shift+T',
  description: 'Transmit the order previewed on the chart, no confirmation',
  matches: (event) => shiftOnly(event) && event.code === 'KeyT',
}

// Discards it, nothing sent: an order already at IB is never touched. Likewise
export const DISCARD_PENDING: Shortcut = {
  hint: IS_MAC ? '⇧C' : 'Shift C',
  keys: 'Shift+C',
  description: 'Discard the order previewed on the chart',
  matches: (event) => shiftOnly(event) && event.code === 'KeyC',
}

// BE Stop of the active chart's holding, as the row's button: the dialog asks
// first. By the key's place (a Mac types another character with ⌥⇧B)
export const BREAK_EVEN_STOP: Shortcut = {
  hint: IS_MAC ? '⌥⇧B' : 'Alt Shift B',
  keys: 'Alt+Shift+B',
  description: "BE Stop the active chart's holding",
  matches: (event) => altShiftOnly(event) && event.code === 'KeyB',
}

// The close list on Close Half (spec 61): every holding, the active chart's selected
export const CLOSE_HALF: Shortcut = {
  hint: IS_MAC ? '⇧Esc' : 'Shift Esc',
  keys: 'Shift+Escape',
  description: 'Close Half a position (pick it from a list)',
  matches: (event) =>
    event.key === 'Escape' && event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey,
}

/** The percent of the holding ⇧1–⇧9 closes (10–90), by the key's place: ⇧1 types !. None for another key. */
export function partialPercent(event: KeyboardEvent): number | null {
  const digit = /^Digit([1-9])$/.exec(event.code)
  const shiftOnly = event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey
  return shiftOnly && !event.repeat && digit ? Number(digit[1]) * 10 : null
}

// The close list on a partial. Its keys are a range: no button has it
export const CLOSE_PARTIAL: Shortcut = {
  hint: IS_MAC ? '⇧1–⇧9' : 'Shift 1–9',
  keys: 'Shift+1 Shift+2 Shift+3 Shift+4 Shift+5 Shift+6 Shift+7 Shift+8 Shift+9',
  description: 'Close 10–90% of a position (pick it from a list)',
  matches: (event) => partialPercent(event) !== null,
}

// The close list on a whole close: Escape twice. A single Escape is every other Escape's; whether this
// press is the second is isDoubleEscape's
export const CLOSE_ALL: Shortcut = {
  hint: 'Esc Esc',
  keys: 'Escape Escape',
  description: 'Close a position (press Escape twice, pick it from a list)',
  matches: (event) =>
    event.key === 'Escape' &&
    !event.repeat &&
    !event.shiftKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey,
}

// The replay of a session (spec 64), entered or left. By the key's place
export const REPLAY_TOGGLE: Shortcut = {
  hint: IS_MAC ? '⌥⇧P' : 'Alt Shift P',
  keys: 'Alt+Shift+P',
  description: 'Replay the session, or back to live',
  matches: (event) => altShiftOnly(event) && event.code === 'KeyP',
}

// The replay's transport: only while replaying, elsewhere these keys are the browser's
export const REPLAY_PLAY: Shortcut = {
  hint: 'Space',
  keys: 'Space',
  description: 'Replay: play or pause',
  matches: (event) =>
    event.code === 'Space' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && !event.repeat,
}

export const REPLAY_BACK: Shortcut = {
  hint: '⇧←',
  keys: 'Shift+ArrowLeft',
  description: 'Replay: back one minute',
  matches: (event) => shiftArrow(event, 'ArrowLeft'),
}

export const REPLAY_FORWARD: Shortcut = {
  hint: '⇧→',
  keys: 'Shift+ArrowRight',
  description: 'Replay: forward one minute',
  matches: (event) => shiftArrow(event, 'ArrowRight'),
}

function shiftArrow(event: KeyboardEvent, key: string): boolean {
  return event.key === key && event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey
}

/** Milliseconds within which a second Escape makes the double. */
export const DOUBLE_ESCAPE_MS = 500

/** Whether an Escape at `now` is the second of CLOSE_ALL, the first having been at `last` (null: none). */
export function isDoubleEscape(last: number | null, now: number, window = DOUBLE_ESCAPE_MS): boolean {
  return last !== null && now - last >= 0 && now - last <= window
}

// As the help lists them
export const SHORTCUTS: Shortcut[] = [
  LAUNCHER,
  SETTINGS,
  TYPED_TICKER,
  TYPED_INTERVAL,
  RESET_VIEW,
  LIQUIDITY_MAP,
  BUBBLES,
  ACCOUNT,
  WATCHLIST,
  WATCHLIST_ADD,
  LOGS,
  RECONNECT,
  HLINE_TOOL,
  TREND_TOOL,
  RECT_TOOL,
  LONG_TOOL,
  SHORT_TOOL,
  HIDE_DRAWINGS,
  HIDE_OVERLAYS,
  PREMARKET,
  OPEN_LONG,
  OPEN_SHORT,
  OPEN_CALL,
  OPEN_PUT,
  OPEN_LONG_AUTO,
  OPEN_SHORT_AUTO,
  OPEN_CALL_AUTO,
  OPEN_PUT_AUTO,
  PLACE_STOP,
  PLACE_TAKE_PROFIT,
  PLACE_TRAIL,
  TRANSMIT_PENDING,
  DISCARD_PENDING,
  BREAK_EVEN_STOP,
  CLOSE_HALF,
  CLOSE_PARTIAL,
  CLOSE_ALL,
  REPLAY_TOGGLE,
  REPLAY_PLAY,
  REPLAY_BACK,
  REPLAY_FORWARD,
  ADD_CHART,
  MAXIMIZE_CHART,
  MAXIMIZE_CLICK,
  DUPLICATE_DRAG,
  OWN_CHART_CLICK,
  ACTIVATE_CHART,
  NEXT_CHART,
  SHORTCUTS_HELP,
]
