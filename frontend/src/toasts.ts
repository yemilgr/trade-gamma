// The popups' preferences (IB's rejections shown as toasts), kept in this browser only

export type ToastPlace = 'top-right' | 'top-center' | 'bottom'

export const TOAST_PLACES: readonly { id: ToastPlace; name: string }[] = [
  { id: 'top-right', name: 'Top right' },
  { id: 'top-center', name: 'Top center' },
  { id: 'bottom', name: 'Bottom' },
]

export type ToastPrefs = {
  place: ToastPlace
  // How long a popup stays, in whole seconds; 0 until it is dismissed
  seconds: number
}

export const DEFAULT_TOAST_PREFS: ToastPrefs = { place: 'top-right', seconds: 8 }
export const MAX_TOAST_SECONDS = 120
// The popups on screen at once: the newest ones
export const MAX_TOASTS = 5

const KEY = 'trade-gamma.toasts'

const isPlace = (value: unknown): value is ToastPlace =>
  TOAST_PLACES.some((p) => p.id === value)

const isSeconds = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_TOAST_SECONDS

/** What a stored value holds, field by field: one that can't be read is the default. */
export function toastPrefsOf(value: unknown): ToastPrefs {
  const stored = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  return {
    place: isPlace(stored.place) ? stored.place : DEFAULT_TOAST_PREFS.place,
    seconds: isSeconds(stored.seconds) ? stored.seconds : DEFAULT_TOAST_PREFS.seconds,
  }
}

export type ParsedSeconds = { ok: true; value: number } | { ok: false; error: string }

/** A control's text as the seconds a popup stays, or the message to show. */
export function parseSeconds(text: string): ParsedSeconds {
  const trimmed = text.trim()
  if (!/^\d+$/.test(trimmed) || Number(trimmed) > MAX_TOAST_SECONDS)
    return { ok: false, error: `Enter 0 to ${MAX_TOAST_SECONDS} seconds` }
  return { ok: true, value: Number(trimmed) }
}

/** A popup: an error (IB's rejection) or an info (a fill), told apart by its colour. */
export type Toast = { key: string; kind: 'error' | 'info'; text: string }

/** The popups with this one added, newest last; one with a key already shown isn't again. */
export function toastsAfter(shown: Toast[], toast: Toast): Toast[] {
  return shown.some((s) => s.key === toast.key) ? shown : [...shown, toast]
}

export function dismissToast(shown: Toast[], key: string): Toast[] {
  return shown.filter((s) => s.key !== key)
}

/** The newest popups that fit, oldest first. */
export function shownToasts<T>(all: readonly T[]): T[] {
  return all.slice(-MAX_TOASTS)
}

export function loadToastPrefs(): ToastPrefs {
  try {
    const raw = localStorage.getItem(KEY)
    return toastPrefsOf(raw === null ? null : JSON.parse(raw))
  } catch {
    return DEFAULT_TOAST_PREFS
  }
}

/** Keeps them in this browser, if it lets them be kept. */
export function saveToastPrefs(prefs: ToastPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, ...prefs }))
  } catch {
    // Not kept: the next load starts with the defaults
  }
}
