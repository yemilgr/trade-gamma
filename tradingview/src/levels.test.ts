import { describe, expect, it } from 'vitest'
import { PROFILE } from './fixtures'
import { levelsOf, type Shown } from './levels'
import type { Profile } from './protocol'
import { DEFAULT_SETTINGS } from './settings'
import { PALETTE } from './theme'

const simple = (levels: ReturnType<typeof levelsOf>) => levels.map(({ key, price, text, style }) => [key, price, text, style])

describe('levelsOf', () => {
  it("draws the expected move, the zero gamma and the 1st expiration's majors, those last", () => {
    expect(simple(levelsOf(PROFILE, 'VOL', 'dark'))).toEqual([
      ['em+', 705.29 + 3.21, 'EM 0DTE +3.21', 'dotted'],
      ['em−', 705.29 - 3.21, 'EM 0DTE −3.21', 'dotted'],
      ['zg', 704.3, 'ZG VOL · 704.30', 'dotted'],
      ['first+', 710, 'VOL+ 0DTE 710', 'dashed'],
      ['first−', 700, 'VOL− 0DTE 700', 'dashed'],
    ])
  })

  it("adds the next expiration's majors, dotted, and makes one line of a strike both have", () => {
    const profile: Profile = {
      ...PROFILE,
      expirations: [],
      metrics: {
        ...PROFILE.metrics,
        VOL: {
          ...PROFILE.metrics.VOL,
          zero_gamma: null,
          majors: [
            { dte: 0, positive: 710, negative: 700 },
            { dte: 3, positive: 715, negative: 700 },
          ],
        },
      },
    }
    expect(simple(levelsOf(profile, 'VOL', 'dark'))).toEqual([
      ['next+', 715, 'VOL+ 3DTE 715', 'dotted'],
      ['first+', 710, 'VOL+ 0DTE 710', 'dashed'],
      ['first−', 700, 'VOL− 0DTE·3DTE 700', 'dashed'],
    ])
  })

  it("colors the majors by metric and sign, all of it by the chart's theme", () => {
    const colors = (theme: 'light' | 'dark') => {
      const levels = levelsOf(PROFILE, 'VOL', theme)
      const color = (key: string) => levels.find((level) => level.key === key)?.color
      return [color('first+'), color('first−'), color('em+'), color('zg')]
    }
    expect(colors('dark')).toEqual(['#3fb68b', '#e05561', '#6b7280', '#e8eaed'])
    const light = PALETTE.light
    expect(colors('light')).toEqual([light.majors.VOL.positive, light.majors.VOL.negative, light.expectedMove, light.zeroGamma])
  })

  it('leaves out the lines not shown', () => {
    const keys = (shown: Partial<Shown>) => levelsOf(PROFILE, 'VOL', 'dark', { ...DEFAULT_SETTINGS, ...shown }).map((level) => level.key)
    expect(keys({ expectedMove: false })).toEqual(['zg', 'first+', 'first−'])
    expect(keys({ zeroGamma: false })).toEqual(['em+', 'em−', 'first+', 'first−'])
    expect(keys({ firstMajors: false, nextMajors: false })).toEqual(['em+', 'em−', 'zg'])
  })

  it("draws a next expiration's major on its own when the 1st's aren't shown, and the 1st's with their DTE alone when the next's aren't", () => {
    const profile: Profile = {
      ...PROFILE,
      expirations: [],
      metrics: {
        ...PROFILE.metrics,
        VOL: {
          ...PROFILE.metrics.VOL,
          zero_gamma: null,
          majors: [
            { dte: 0, positive: 710, negative: 700 },
            { dte: 3, positive: 715, negative: 700 },
          ],
        },
      },
    }
    expect(simple(levelsOf(profile, 'VOL', 'dark', { ...DEFAULT_SETTINGS, firstMajors: false }))).toEqual([
      ['next+', 715, 'VOL+ 3DTE 715', 'dotted'],
      ['next−', 700, 'VOL− 3DTE 700', 'dotted'],
    ])
    expect(simple(levelsOf(profile, 'VOL', 'dark', { ...DEFAULT_SETTINGS, nextMajors: false }))).toEqual([
      ['first+', 710, 'VOL+ 0DTE 710', 'dashed'],
      ['first−', 700, 'VOL− 0DTE 700', 'dashed'],
    ])
  })

  it("draws with composite bars both metrics' majors, one line per strike, and no zero gamma", () => {
    const profile: Profile = {
      ...PROFILE,
      expirations: [],
      metrics: {
        VOL: { ...PROFILE.metrics.VOL, majors: [{ dte: 0, positive: 710, negative: 700 }] },
        OI: { ...PROFILE.metrics.OI, zero_gamma: 702, majors: [{ dte: 0, positive: 710, negative: 695 }] },
      },
    }
    expect(simple(levelsOf(profile, 'VOL', 'dark', { ...DEFAULT_SETTINGS, composite: true }))).toEqual([
      ['firstOI−', 695, 'OI− 0DTE 695', 'dashed'],
      ['firstVOL−', 700, 'VOL− 0DTE 700', 'dashed'],
      ['firstVOL+', 710, 'VOL+ OI+ 0DTE 710', 'dashed'],
    ])
  })

  it('leaves out what the metric has none of', () => {
    expect(levelsOf({ ...PROFILE, expirations: [] }, 'OI', 'dark')).toEqual([])
  })
})
