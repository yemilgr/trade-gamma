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
  type Toast,
} from './toasts.ts'
import { stubStorage } from './prefsTestStorage.ts'

afterEach(() => vi.unstubAllGlobals())

describe('toastPrefsOf', () => {
  it('reads a stored value', () => {
    expect(toastPrefsOf({ version: 1, place: 'bottom', seconds: 20 })).toEqual({
      place: 'bottom',
      seconds: 20,
      size: 'normal',
      style: 'solid',
    })
  })
  it('reads top center', () => {
    expect(toastPrefsOf({ place: 'top-center', seconds: 8 })).toEqual({ place: 'top-center', seconds: 8, size: 'normal', style: 'solid' })
  })
  it('takes the default of each field it cannot read', () => {
    expect(toastPrefsOf({ place: 'left', seconds: -1 })).toEqual(DEFAULT_TOAST_PREFS)
    expect(toastPrefsOf({ place: 'bottom', seconds: 2.5 })).toEqual({ place: 'bottom', seconds: 8, size: 'normal', style: 'solid' })
    expect(toastPrefsOf({ seconds: 0 })).toEqual({ place: 'top-right', seconds: 0, size: 'normal', style: 'solid' })
    expect(toastPrefsOf(null)).toEqual(DEFAULT_TOAST_PREFS)
    expect(toastPrefsOf('x')).toEqual(DEFAULT_TOAST_PREFS)
  })
})

describe('the corners and sizes', () => {
  it('are read when kept', () => {
    for (const place of ['top-left', 'bottom-left', 'bottom-right'])
      expect(toastPrefsOf({ place }).place).toBe(place)
    expect(toastPrefsOf({ size: 'xxl' }).size).toBe('xxl')
    expect(toastPrefsOf({ size: 'huge' }).size).toBe('normal')
  })
})

describe('the designs', () => {
  it('are read when kept', () => {
    for (const style of ['solid', 'tinted', 'inverted', 'glow', 'classic'])
      expect(toastPrefsOf({ style }).style).toBe(style)
    expect(toastPrefsOf({ style: 'neon' }).style).toBe('solid')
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
  const of = (kinds: ('error' | 'info' | 'alert')[]) => kinds.map((kind, i) => ({ key: `${kind}${i}`, kind }))
  const keys = (shown: { key: string }[]) => shown.map((t) => t.key)

  it('keeps the newest', () => {
    const all = of(Array.from({ length: MAX_TOASTS + 2 }, () => 'info'))
    expect(shownToasts(all)).toEqual(all.slice(2))
    expect(shownToasts(all.slice(0, 2))).toEqual(all.slice(0, 2))
  })

  it('takes alerts and infos off before errors, oldest first', () => {
    const all = of(['error', 'info', 'error', 'alert', 'alert', 'alert', 'alert'])
    expect(keys(shownToasts(all))).toEqual(['error0', 'error2', 'alert4', 'alert5', 'alert6'])
  })

  it('does not show an alert in the place of a rejection', () => {
    const all = of(['error', 'error', 'error', 'error', 'error', 'alert'])
    expect(keys(shownToasts(all))).toEqual(['error0', 'error1', 'error2', 'error3', 'error4'])
  })

  it('keeps the newest errors when they are all that is left', () => {
    const all = of(['error', 'error', 'error', 'error', 'error', 'error'])
    expect(keys(shownToasts(all))).toEqual(keys(all.slice(1)))
  })
})

describe('alert popups past the limit', () => {
  const add = (shown: Toast[], kind: Toast['kind'], key: string) => toastsAfter(shown, { key, kind, text: key })
  const all = (kind: Toast['kind'], keys: string[], shown: Toast[] = []) =>
    keys.reduce((before, key) => add(before, kind, key), shown)
  const keys = (shown: Toast[]) => shown.map((t) => t.key)

  it('are dropped, not kept to come back when there is room', () => {
    expect(keys(all('alert', ['1', '2', '3', '4', '5', '6']))).toEqual(['2', '3', '4', '5', '6'])
    expect(keys(add(all('alert', ['1', '2', '3', '4', '5']), 'error', 'e'))).toEqual(['2', '3', '4', '5', 'e'])
    const rejections = all('error', ['a', 'b', 'c', 'd', 'e'])
    expect(add(rejections, 'alert', '1')).toEqual(rejections)
  })

  it('leave fills and rejections waiting as before', () => {
    expect(keys(all('info', ['1', '2', '3', '4', '5', '6']))).toHaveLength(6)
    expect(keys(all('error', ['1', '2', '3', '4', '5', '6']))).toHaveLength(6)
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
  it('round-trips, and a page that keeps nothing gives the defaults', () => {
    const data: Record<string, string> = {}
    stubStorage(data)
    expect(loadToastPrefs()).toEqual(DEFAULT_TOAST_PREFS)
    saveToastPrefs({ place: 'bottom', seconds: 0, size: 'xl', style: 'glow' })
    expect(loadToastPrefs()).toEqual({ place: 'bottom', seconds: 0, size: 'xl', style: 'glow' })
    expect(JSON.parse(data['trade-gamma.toasts'])).toEqual({ version: 1, place: 'bottom', seconds: 0, size: 'xl', style: 'glow' })

    stubStorage('throws')
    expect(loadToastPrefs()).toEqual(DEFAULT_TOAST_PREFS)
  })

  it('reads what an old page kept, and nothing of what is no preferences', () => {
    stubStorage({ 'trade-gamma.toasts': '{"version":1,"place":"top-center","seconds":20}' })
    expect(loadToastPrefs()).toEqual({ place: 'top-center', seconds: 20, size: 'normal', style: 'solid' })
    stubStorage({ 'trade-gamma.toasts': '[1' })
    expect(loadToastPrefs()).toEqual(DEFAULT_TOAST_PREFS)
  })
})
