import { describe, expect, it } from 'vitest'
import { gexState, loadGex } from './backend'
import { PROFILE } from './fixtures'

/** A backend answering each path with what's given: a body (200) or a status */
function backend(routes: Record<string, unknown>) {
  const asked: string[] = []
  const fetchFn = (async (url: string, init?: RequestInit) => {
    const path = `${init?.method ?? 'GET'} ${url.replace('http://backend', '')}`
    asked.push(path)
    if (!(path in routes)) return new Response(JSON.stringify({ error: 'Not Found' }), { status: 404 })
    const route = routes[path]
    if (typeof route === 'number') return new Response(route === 204 ? null : '{}', { status: route })
    return new Response(JSON.stringify(route), { status: 200 })
  }) as typeof fetch
  return { fetchFn, asked }
}

const HEALTH = { 'GET /api/health': { ib: 'connected', market: 'open' } }

describe('gexState', () => {
  it('is the latest recorded profile of a loaded ticker', async () => {
    const { fetchFn } = backend({
      ...HEALTH,
      'GET /api/loaded': { gex: ['SPY'], recorded_gex: [] },
      'GET /api/profile/SPY?snapshot=latest': PROFILE,
    })
    expect(await gexState('http://backend', 'SPY', fetchFn)).toEqual({ kind: 'ready', profile: PROFILE, ib: 'connected' })
  })

  it('counts a recorded ticker as loaded', async () => {
    const { fetchFn } = backend({
      ...HEALTH,
      'GET /api/loaded': { gex: [], recorded_gex: ['SPY'] },
      'GET /api/profile/SPY?snapshot=latest': PROFILE,
    })
    expect((await gexState('http://backend', 'SPY', fetchFn)).kind).toBe('ready')
  })

  it('waits for the first snapshot of a ticker just loaded', async () => {
    const { fetchFn } = backend({ ...HEALTH, 'GET /api/loaded': { gex: ['SPY'], recorded_gex: [] } })
    expect(await gexState('http://backend', 'SPY', fetchFn)).toEqual({ kind: 'waiting', ib: 'connected' })
  })

  it('tells a ticker not loaded, with its latest recording if there is one', async () => {
    const recorded = backend({
      ...HEALTH,
      'GET /api/loaded': { gex: [], recorded_gex: [] },
      'GET /api/profile/SPY?snapshot=latest': PROFILE,
    })
    expect(await gexState('http://backend', 'SPY', recorded.fetchFn)).toEqual({
      kind: 'not-loaded',
      profile: PROFILE,
      ib: 'connected',
    })
    const never = backend({ ...HEALTH, 'GET /api/loaded': { gex: [], recorded_gex: [] } })
    expect(await gexState('http://backend', 'SPY', never.fetchFn)).toEqual({ kind: 'not-loaded', profile: null, ib: 'connected' })
  })

  it('writes a share class into the path', async () => {
    const { fetchFn, asked } = backend({ ...HEALTH, 'GET /api/loaded': { gex: [], recorded_gex: [] } })
    await gexState('http://backend', 'BRK B', fetchFn)
    expect(asked).toContain('GET /api/profile/BRK%20B?snapshot=latest')
  })

  it('tells a backend that is not running', async () => {
    const fetchFn = (async () => {
      throw new TypeError('Failed to fetch')
    }) as typeof fetch
    expect(await gexState('http://backend', 'SPY', fetchFn)).toEqual({ kind: 'backend-down' })
  })

  it("passes on the backend's error", async () => {
    const { fetchFn } = backend({ ...HEALTH, 'GET /api/loaded': 500 })
    expect(await gexState('http://backend', 'SPY', fetchFn)).toEqual({ kind: 'error', message: 'the backend answered 500' })
  })
})

describe('loadGex', () => {
  it('loads the ticker, then tells what there is of it', async () => {
    const { fetchFn, asked } = backend({
      ...HEALTH,
      'PUT /api/loaded/SPY/gex': 204,
      'GET /api/loaded': { gex: ['SPY'], recorded_gex: [] },
    })
    expect(await loadGex('http://backend', 'SPY', fetchFn)).toEqual({ kind: 'waiting', ib: 'connected' })
    expect(asked[0]).toBe('PUT /api/loaded/SPY/gex')
  })

  it("tells why the backend wouldn't load it", async () => {
    const fetchFn = (async () =>
      new Response(JSON.stringify({ error: 'IB lists no ZZZZ' }), { status: 404 })) as typeof fetch
    expect(await loadGex('http://backend', 'ZZZZ', fetchFn)).toEqual({ kind: 'error', message: 'IB lists no ZZZZ' })
  })
})
