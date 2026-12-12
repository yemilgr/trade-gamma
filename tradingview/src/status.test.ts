import { describe, expect, it } from 'vitest'
import { PROFILE } from './fixtures'
import { statusOf } from './status'

const now = new Date('2026-12-11T21:00:00Z')
const SPY = { ticker: 'SPY' }

describe('statusOf', () => {
  it("sums up a loaded ticker's profile", () => {
    expect(statusOf({ api: true, ticker: SPY, state: { kind: 'ready', profile: PROFILE, ib: 'connected' }, metric: 'VOL', now })).toEqual({
      text: 'GEX · SPY 705.29 · VOL +710 −700 · ZG 704.30 · 15:44:12 ET',
      tone: 'ok',
      canLoad: false,
    })
  })

  it('leaves out what a metric has none of', () => {
    const status = statusOf({ api: true, ticker: SPY, state: { kind: 'ready', profile: PROFILE, ib: 'connected' }, metric: 'OI', now })
    expect(status.text).toBe('GEX · SPY 705.29 · 15:44:12 ET')
  })

  it('warns that IB is disconnected', () => {
    const status = statusOf({ api: true, ticker: SPY, state: { kind: 'ready', profile: PROFILE, ib: 'disconnected' }, metric: 'VOL', now })
    expect(status.text.endsWith(' · IB disconnected')).toBe(true)
    expect(status.tone).toBe('warn')
  })

  it('offers to load a ticker that is not loaded', () => {
    expect(statusOf({ api: true, ticker: SPY, state: { kind: 'not-loaded', profile: null, ib: 'connected' }, metric: 'VOL' })).toEqual({
      text: "GEX · SPY isn't loaded",
      tone: 'warn',
      canLoad: true,
    })
    const recorded = statusOf({ api: true, ticker: SPY, state: { kind: 'not-loaded', profile: PROFILE, ib: 'connected' }, metric: 'VOL', now })
    expect(recorded.canLoad).toBe(true)
    expect(recorded.text.endsWith(' · not loaded')).toBe(true)
  })

  it('tells why there is nothing', () => {
    const text = (view: Parameters<typeof statusOf>[0]) => statusOf(view).text
    expect(text({ api: false, metric: 'VOL' })).toBe("GEX: TradingView's chart API wasn't found on this page")
    expect(text({ api: true, ticker: { none: 'future' }, metric: 'VOL' })).toBe('GEX: futures have no options profile')
    expect(text({ api: true, ticker: SPY, metric: 'VOL' })).toBe('GEX · SPY · asking TradeGamma…')
    expect(text({ api: true, ticker: SPY, state: { kind: 'backend-down' }, metric: 'VOL' })).toBe("GEX: TradeGamma's backend isn't running")
    expect(text({ api: true, ticker: SPY, state: { kind: 'waiting', ib: 'connected' }, metric: 'VOL' })).toBe(
      'GEX · SPY · taking its first snapshot…',
    )
    expect(text({ api: true, ticker: SPY, loadError: 'IB lists no options', metric: 'VOL' })).toBe('GEX · SPY: IB lists no options')
  })
})
