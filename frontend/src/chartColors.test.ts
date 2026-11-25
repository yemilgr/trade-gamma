import { describe, expect, test } from 'vitest'
import { parseHex, readChartColors, resolveChartColors, toHex, withThemeColors } from './chartColors.ts'

const template = (token: string) => `tpl${token}`

describe('chart colors', () => {
  test('the reader drops what is not a theme, a field or a hex color', () => {
    expect(
      readChartColors({
        midnight: { upBody: '#AABBCC', upWick: 'red', nope: '#000000' },
        ghost: { bg: '#000000' },
        slate: 'x',
      }),
    ).toEqual({ midnight: { upBody: '#aabbcc' } })
    expect(readChartColors(null)).toEqual({})
  })

  test('a field without an override is the theme template, per theme', () => {
    const colors = resolveChartColors('midnight', { midnight: { bg: '#111111' }, slate: { bg: '#222222' } }, template)
    expect(colors.bg).toBe('#111111')
    expect(colors.upBody).toBe('tpl--candle-up-body')
    expect(resolveChartColors('mono', { midnight: { bg: '#111111' } }, template).bg).toBe('tpl--bg')
  })

  test('reset: a theme left with no colors is dropped from the overrides', () => {
    const set = withThemeColors({}, 'midnight', { bg: '#111111' })
    expect(set).toEqual({ midnight: { bg: '#111111' } })
    expect(withThemeColors(set, 'midnight', {})).toEqual({})
  })

  test('parseHex reads a typed or pasted color', () => {
    expect(parseHex('#1A2B3C')).toBe('#1a2b3c')
    expect(parseHex('  1a2b3c ')).toBe('#1a2b3c')
    expect(parseHex('#AbC')).toBe('#aabbcc')
    expect(parseHex('abc')).toBe('#aabbcc')
    for (const text of ['', '#', '#abcd', '#abcde', '#abcdef0', '#abcdef00', '#ggg', '##abc', 'rgb(1, 2, 3)', 'red']) {
      expect(parseHex(text)).toBeNull()
    }
  })

  test('toHex gives a color input its value', () => {
    expect(toHex('#ABC')).toBe('#aabbcc')
    expect(toHex('rgba(208, 212, 222, 0.71)')).toBe('#d0d4de')
    expect(toHex('')).toBe('#000000')
  })
})
