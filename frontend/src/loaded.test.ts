import { describe, expect, it } from 'vitest'
import { hasLiquidity, isLoaded, isStaleProfile, loadButton, NOTHING_LOADED, type LoadedState } from './loaded.ts'

const state: LoadedState = {
  gex: ['TSLA', 'NVDA'],
  liquidity: ['TSLA'],
  recorded_gex: ['SPY'],
  recorded_liquidity: ['SPY', 'QQQ'],
}

describe('isLoaded', () => {
  it('counts a ticker loaded by the user and a recorded one', () => {
    expect(isLoaded(state, 'TSLA', 'gex')).toBe(true)
    expect(isLoaded(state, 'SPY', 'gex')).toBe(true)
    expect(isLoaded(state, 'QQQ', 'gex')).toBe(false)
    expect(isLoaded(state, 'QQQ', 'liquidity')).toBe(true)
  })
})

describe('loadButton', () => {
  it('offers to load a ticker that is not', () => {
    const button = loadButton(NOTHING_LOADED, 'AAPL', 'gex', false)
    expect(button).toMatchObject({ label: 'Load GEX', on: false, locked: false })
    expect(button.title).toContain('0 tickers loaded')
  })

  it('says GEX on once loaded, Loading… until its first profile', () => {
    expect(loadButton(state, 'TSLA', 'gex', false)).toMatchObject({ label: 'GEX on', on: true })
    expect(loadButton(state, 'TSLA', 'gex', true).label).toBe('Loading…')
    expect(loadButton(state, 'TSLA', 'liquidity', false).label).toBe('Liquidity on')
    expect(loadButton(NOTHING_LOADED, 'TSLA', 'liquidity', false).label).toBe('Load liquidity')
  })

  it('locks a recorded ticker, on', () => {
    const button = loadButton(state, 'SPY', 'gex', false)
    expect(button).toMatchObject({ on: true, locked: true })
    expect(button.title).toContain('Recorded ticker: always loaded')
  })

  it('lists the tickers loaded in its tooltip', () => {
    expect(loadButton(state, 'AAPL', 'gex', false).title).toContain('3 tickers loaded: SPY, TSLA, NVDA')
  })
})

describe('hasLiquidity', () => {
  it('is false for an index', () => {
    expect(hasLiquidity('SPX')).toBe(false)
    expect(hasLiquidity('SPY')).toBe(true)
  })
})

describe('isStaleProfile', () => {
  const old = { session_date: '2026-10-29' }
  it('is stale from before the latest session, GEX not loaded', () => {
    expect(isStaleProfile(old, '2026-11-24', state, 'QQQ')).toBe(true)
  })
  it('is not stale when GEX is loaded or recorded', () => {
    expect(isStaleProfile(old, '2026-11-24', state, 'TSLA')).toBe(false)
    expect(isStaleProfile(old, '2026-11-24', state, 'SPY')).toBe(false)
  })
  it('is not stale from the latest session', () => {
    expect(isStaleProfile({ session_date: '2026-11-24' }, '2026-11-24', state, 'QQQ')).toBe(false)
  })
})
