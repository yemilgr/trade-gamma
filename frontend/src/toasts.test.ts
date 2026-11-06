import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_TOAST_PREFS,
  MAX_TOASTS,
  loadToastPrefs,
  parseSeconds,
  saveToastPrefs,
  dismissToast,
  shownToasts,
  toastsAfter,
  toastPrefsOf,
} from './toasts.ts'

afterEach(() => vi.unstubAllGlobals())

describe('toastPrefsOf', () => {
  it('reads a stored value', () => {
    expect(toastPrefsOf({ version: 1, place: 'bottom', seconds: 20 })).toEqual({
      place: 'bottom',
      seconds: 20,
    })
  })
  it('reads top center', () => {
    expect(toastPrefsOf({ place: 'top-center', seconds: 8 })).toEqual({ place: 'top-center', seconds: 8 })
  })
  it('takes the default of each field it cannot read', () => {
    expect(toastPrefsOf({ place: 'left', seconds: -1 })).toEqual(DEFAULT_TOAST_PREFS)
    expect(toastPrefsOf({ place: 'bottom', seconds: 2.5 })).toEqual({ place: 'bottom', seconds: 8 })
    expect(toastPrefsOf({ seconds: 0 })).toEqual({ place: 'top-right', seconds: 0 })
    expect(toastPrefsOf(null)).toEqual(DEFAULT_TOAST_PREFS)
    expect(toastPrefsOf('x')).toEqual(DEFAULT_TOAST_PREFS)
  })
})

describe('parseSeconds', () => {
  it('takes whole seconds from 0 to 120', () => {
    expect(parseSeconds(' 8 ')).toEqual({ ok: true, value: 8 })
    expect(parseSeconds('0')).toEqual({ ok: true, value: 0 })
    expect(parseSeconds('120')).toEqual({ ok: true, value: 120 })
  })
  it('refuses the rest', () => {
    for (const text of ['', '121', '-1', '2.5', 'abc'])
      expect(parseSeconds(text)).toEqual({ ok: false, error: 'Enter 0 to 120 seconds' })
  })
})

describe('shownToasts', () => {
  it('keeps the newest', () => {
    const all = Array.from({ length: MAX_TOASTS + 2 }, (_, i) => i)
    expect(shownToasts(all)).toEqual(all.slice(2))
    expect(shownToasts([1, 2])).toEqual([1, 2])
  })
})

describe('toastsAfter', () => {
  const toast = (key: string) => ({ key, kind: 'info' as const, text: key })
  it('adds a popup once, newest last, and dismisses it by key', () => {
    const shown = toastsAfter(toastsAfter([], toast('a')), toast('b'))
    expect(toastsAfter(shown, toast('a'))).toBe(shown)
    expect(shown.map((t) => t.key)).toEqual(['a', 'b'])
    expect(dismissToast(shown, 'a').map((t) => t.key)).toEqual(['b'])
  })
})

describe('keeping', () => {
  it('round-trips and survives storage that throws', () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    })
    expect(loadToastPrefs()).toEqual(DEFAULT_TOAST_PREFS)
    saveToastPrefs({ place: 'bottom', seconds: 0 })
    expect(loadToastPrefs()).toEqual({ place: 'bottom', seconds: 0 })

    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    })
    expect(loadToastPrefs()).toEqual(DEFAULT_TOAST_PREFS)
    expect(() => saveToastPrefs(DEFAULT_TOAST_PREFS)).not.toThrow()
  })
})
