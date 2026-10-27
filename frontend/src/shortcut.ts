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
  description: 'Cambiar de ticker',
  matches: (event, mac = IS_MAC) =>
    modifier(event, mac) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k',
}

// A letter or digit typed outside a text field opens the launcher with it,
// as TradingView does; Shift for capitals, but no ⌥, which types others on
// a Mac. Its keys are a range aria-keyshortcuts can't name: no button has it
export const TYPED_TICKER: Shortcut = {
  hint: 'A–Z 0–9',
  keys: 'A-Z',
  description: 'Buscar el ticker que se escribe',
  matches: (event) =>
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.isComposing &&
    /^[a-z0-9]$/i.test(event.key),
}

// With Shift or not: on a Spanish keyboard / is Shift+7
export const SHORTCUTS_HELP: Shortcut = {
  hint: IS_MAC ? '⌘/' : 'Ctrl /',
  keys: IS_MAC ? 'Meta+/' : 'Control+/',
  description: 'Atajos de teclado',
  matches: (event, mac = IS_MAC) =>
    modifier(event, mac) && !event.altKey && (event.key === '/' || event.code === 'Slash'),
}

// By the key's place: on a Mac, ⌥R types ®
export const RESET_VIEW: Shortcut = {
  hint: IS_MAC ? '⌥R' : 'Alt R',
  keys: 'Alt+R',
  description: 'Restablecer el gráfico',
  matches: (event) =>
    event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyR',
}

// By the key's place: on a Mac, ⌥B types ∫
export const BUBBLES: Shortcut = {
  hint: IS_MAC ? '⌥B' : 'Alt B',
  keys: 'Alt+B',
  description: 'Mostrar u ocultar las burbujas',
  matches: (event) =>
    event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyB',
}

// By the key's place: on a Mac, ⌥L types ¬
export const LIQUIDITY_MAP: Shortcut = {
  hint: IS_MAC ? '⌥L' : 'Alt L',
  keys: 'Alt+L',
  description: 'Mostrar u ocultar el mapa de liquidez',
  matches: (event) =>
    event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyL',
}

// As the help lists them
export const SHORTCUTS: Shortcut[] = [
  LAUNCHER,
  TYPED_TICKER,
  RESET_VIEW,
  LIQUIDITY_MAP,
  BUBBLES,
  SHORTCUTS_HELP,
]
