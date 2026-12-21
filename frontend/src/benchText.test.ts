import { describe, expect, it } from 'vitest'
import { listText, parseArgs, summaryText } from './benchText.ts'
import type { BenchSetup } from './bench.ts'

const URL = 'http://127.0.0.1:8000'

const blocked: BenchSetup = {
  symbol: 'SPY',
  session_date: '2026-12-16',
  rule: 'E1',
  direction: 'long',
  time: Date.parse('2026-12-16T10:00:00-05:00') / 1000,
  level_name: 'VOL−',
  level_price: 688,
  entry: 689.21,
  stop: 687.65,
  target: 690.42,
  regime: 'G2',
  blocked: ['N2: target 0.7R away'],
  repeated: false,
  result_r: 0.78,
  mfe_r: 0.78,
  mae_r: 0,
  first_touch: 'target',
  ended: 'target',
  exit_time: 0,
}

describe("the bench's arguments", () => {
  it('reads tickers, sessions and the numbers to change', () => {
    expect(parseArgs(['qqq', '2026-12-16', 'SPY', '--set', 'stopMargin=0.1', '--set', 'exitMinute=945', '--interval', '5m', '--list'], URL)).toEqual({
      tickers: ['QQQ', 'SPY'],
      sessions: ['2026-12-16'],
      params: { stopMargin: 0.1 },
      exitMinute: 945,
      interval: '5m',
      list: true,
      url: URL,
    })
    expect(parseArgs([], URL)).toMatchObject({ tickers: [], sessions: [], params: {} })
  })

  it('says what it cannot read', () => {
    expect(() => parseArgs(['--set', 'stop=1'], URL)).toThrow('Unknown number: stop')
    expect(() => parseArgs(['--set', 'minR='], URL)).toThrow('Not a number: minR=')
    expect(() => parseArgs(['--interval', '15m'], URL)).toThrow('Not 1m, 2m or 5m: 15m')
    expect(() => parseArgs(['--lst'], URL)).toThrow('Unknown option: --lst')
  })
})

describe('what the bench prints', () => {
  it('shows how many signals each N blocked and what they would have given', () => {
    const text = summaryText([blocked])
    expect(text).toContain('Blocked by N1 or N2: what they would have given')
    expect(text).toMatch(/E1 +1 +100% +1 +0 +100% +0% +\+0\.78 +\+0\.78/)
  })

  it('lists each setup on a line', () => {
    expect(listText([blocked]).split('\n')[1]).toMatch(
      /SPY +2026-12-16 +10:00 +E1 +long +VOL− 688\.00 +689\.21 +687\.65 +690\.42 +N2: target 0\.7R away +target \+0\.78R/,
    )
  })
})
