import { describe, expect, test } from 'vitest'
import type { GexLayers } from '../gexLayers.ts'
import type { MetricProfile, Profile } from '../types.ts'
import { gexLevels, hasAxisLabel, hasPill } from './levels.ts'

const ALL_ON: GexLayers = { bars: true, composite: false, metricOff: false, majors: [true, true], zeroGamma: true, expectedMove: true }

const VOL: MetricProfile = {
  bars: [],
  majors: [
    { dte: 0, positive: 765, negative: 755 },
    { dte: 1, positive: 770, negative: null },
  ],
  zero_gamma: 763.04,
  net_gex: { total: 0, by_expiration: [] },
}

const PROFILE: Profile = {
  symbol: 'SPY',
  snapshot_id: 1,
  ts: '2026-10-29T15:44:12-04:00',
  session_date: '2026-10-29',
  data_mode: 'live',
  spot: 763.5,
  discarded: 0,
  expirations: [
    { date: '2026-10-29', dte: 0, expected_move: 3.92 },
    { date: '2026-10-30', dte: 1, expected_move: 6.1 },
  ],
  strikes: [],
  metrics: { VOL, OI: { bars: [], majors: [], zero_gamma: null, net_gex: { total: 0, by_expiration: [] } } },
}

/** Each line's label, in the order drawn. */
function labels(layers: GexLayers): string[] {
  return gexLevels(PROFILE, 'VOL', layers).map((level) => level.label)
}

describe('the lines of the GEX layers on', () => {
  test('all of them with every layer on', () => {
    expect(labels(ALL_ON)).toEqual([
      'VOL+ 0DTE 765',
      'VOL− 0DTE 755',
      'VOL+ 1DTE 770',
      'ZG VOL · 763.04',
      'EM 0DTE +3.92',
      'EM 0DTE −3.92',
    ])
  })

  test('the 2nd expiration keeps its dotted lines with the 1st off', () => {
    const levels = gexLevels(PROFILE, 'VOL', { ...ALL_ON, majors: [false, true] })
    const majors = levels.filter((level) => level.kind === 'major')
    expect(majors.map((level) => [level.label, level.style])).toEqual([['VOL+ 1DTE 770', 'dotted']])
  })

  test('none of an expiration that is off', () => {
    expect(labels({ ...ALL_ON, majors: [true, false] })).not.toContain('VOL+ 1DTE 770')
  })

  test('no zero gamma, nor expected move, with theirs off', () => {
    expect(labels({ ...ALL_ON, zeroGamma: false, expectedMove: false })).toEqual([
      'VOL+ 0DTE 765',
      'VOL− 0DTE 755',
      'VOL+ 1DTE 770',
    ])
  })

  test('only the expected move with both metrics off', () => {
    expect(labels({ ...ALL_ON, metricOff: true })).toEqual(['EM 0DTE +3.92', 'EM 0DTE −3.92'])
  })

  test('the bars being off leaves the lines alone', () => {
    expect(labels({ ...ALL_ON, bars: false })).toEqual(labels(ALL_ON))
  })
})

describe('a line’s labels', () => {
  test('the majors and the expected move have a pill; all but the majors, their price on the axis', () => {
    expect(gexLevels(PROFILE, 'VOL', ALL_ON).map((level) => [level.kind, hasPill(level), hasAxisLabel(level)])).toEqual([
      ['major', true, false],
      ['major', true, false],
      ['major', true, false],
      ['zero-gamma', false, true],
      ['expected-move', true, true],
      ['expected-move', true, true],
    ])
  })
})

describe('the lines of composite bars', () => {
  const profile: Profile = {
    ...PROFILE,
    metrics: {
      VOL,
      OI: {
        ...VOL,
        majors: [
          { dte: 0, positive: 765, negative: 750 },
          { dte: 1, positive: 775, negative: 755 },
        ],
        zero_gamma: 758.5,
      },
    },
  }
  const layers: GexLayers = { ...ALL_ON, composite: true, expectedMove: false }

  test('both metrics’ majors, one line per strike, and no zero gamma, whatever the metric', () => {
    const lines = gexLevels(profile, 'VOL', layers)
    expect(lines.map((level) => [level.label, level.color, level.style])).toEqual([
      ['VOL+ OI+ 0DTE 765', '--positive', 'dashed'],
      ['VOL− 0DTE · OI− 1DTE 755', '--negative', 'dashed'],
      ['OI− 0DTE 750', '--oi-negative', 'dashed'],
      ['VOL+ 1DTE 770', '--positive', 'dotted'],
      ['OI+ 1DTE 775', '--oi-positive', 'dotted'],
    ])
    expect(gexLevels(profile, 'OI', layers)).toEqual(lines)
  })

  test('none of an expiration that is off', () => {
    expect(gexLevels(profile, 'VOL', { ...layers, majors: [false, true] }).map((level) => level.label)).toEqual([
      'VOL+ 1DTE 770',
      'OI+ 1DTE 775',
      'OI− 1DTE 755',
    ])
  })
})
