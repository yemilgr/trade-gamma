// The popups' preferences (IB's rejections shown as toasts), part of the kept state (ADR 0013)

import { prefs } from './prefs.ts'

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

const KEY = 'toasts'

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

/** A popup: an error (IB's rejection), an info (a fill) or an alert (spec 56), told apart by its colour. */
export type Toast = { key: string; kind: 'error' | 'info' | 'alert'; text: string }

/**
 * The popups with this one added, newest last; one with a key already shown
 * isn't again. An alert that doesn't fit is dropped: later it would be stale.
 */
export function toastsAfter(shown: Toast[], toast: Toast): Toast[] {
  if (shown.some((s) => s.key === toast.key)) return shown
  const all = [...shown, toast]
  const fit = new Set(shownToasts(all))
  return all.filter((s) => s.kind !== 'alert' || fit.has(s))
}

export function dismissToast(shown: Toast[], key: string): Toast[] {
  return shown.filter((s) => s.key !== key)
}

/**
 * The popups that fit, oldest first: past the most, the oldest alerts and
 * infos go before any error, so none of them takes a rejection off screen.
 */
export function shownToasts<T extends Pick<Toast, 'kind'>>(all: readonly T[]): T[] {
  let over = all.length - MAX_TOASTS
  return all.filter((toast) => toast.kind === 'error' || over-- <= 0).slice(-MAX_TOASTS)
}

export function loadToastPrefs(): ToastPrefs {
  return toastPrefsOf(prefs.get(KEY))
}

/** Keeps them. */
export function saveToastPrefs(toastPrefs: ToastPrefs) {
  prefs.set(KEY, { version: 1, ...toastPrefs })
}
