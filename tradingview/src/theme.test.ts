import { describe, expect, it } from 'vitest'
import { type ChartLook, isDarkColor, PALETTE, themeOf } from './theme'

describe('isDarkColor', () => {
  it('reads hex colors', () => {
    expect(isDarkColor('#ffffff')).toBe(false)
    expect(isDarkColor('#FFF')).toBe(false)
    expect(isDarkColor('#131722')).toBe(true)
    expect(isDarkColor('#131722ff')).toBe(true)
  })

  it('reads rgb() and rgba()', () => {
    expect(isDarkColor('rgb(19, 23, 34)')).toBe(true)
    expect(isDarkColor('rgba(250, 250, 250, 1)')).toBe(false)
    expect(isDarkColor('rgb(240 243 250)')).toBe(false)
  })

  it("gives null for what isn't a color it reads", () => {
    expect(isDarkColor('')).toBeNull()
    expect(isDarkColor('white')).toBeNull()
    expect(isDarkColor('#12')).toBeNull()
  })
})

describe('themeOf', () => {
  const none: ChartLook = { background: null, basedTheme: null, siteDark: false }

  it('takes the setting when it says light or dark', () => {
    expect(themeOf('light', { ...none, background: '#000000' })).toBe('light')
    expect(themeOf('dark', { ...none, background: '#ffffff' })).toBe('dark')
  })

  it("with auto, follows the chart's background before the site's theme", () => {
    expect(themeOf('auto', { background: '#ffffff', basedTheme: 'dark', siteDark: true })).toBe('light')
    expect(themeOf('auto', { background: '#131722', basedTheme: 'light', siteDark: false })).toBe('dark')
  })

  it("falls back on TradingView's reading of the background, then the site's theme", () => {
    expect(themeOf('auto', { background: 'nonsense', basedTheme: 'dark', siteDark: false })).toBe('dark')
    expect(themeOf('auto', { ...none, siteDark: true })).toBe('dark')
    expect(themeOf('auto', none)).toBe('light')
  })
})

describe('PALETTE', () => {
  it("has darker majors on light, so they read on white", () => {
    for (const metric of ['VOL', 'OI'] as const) {
      for (const side of ['positive', 'negative'] as const) {
        expect(PALETTE.light.majors[metric][side]).not.toBe(PALETTE.dark.majors[metric][side])
      }
    }
  })
})
