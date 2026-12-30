// An Open of options on its underlying's chart (spec 79, ADR 0039)
import { describe, expect, test } from 'vitest'
import { DEFAULTS } from './bracket.ts'
import {
  addLeg,
  dragLeg,
  missingLegs,
  newPendingOpen,
  openBar,
  openDrawn,
  openLegs,
  optionTicketOf,
  optionWatch,
  previewWanted,
  removeLeg,
  sentDistances,
  setQuantity,
  syncOpen,
  transmit,
  withChainQuotes,
  withPreview,
  type PendingOpen,
} from './pendingOpen.ts'
import type { OpenPreview } from './openOrder.ts'
import type { AccountMessage, ChainQuotesMessage } from './types.ts'

const ACCOUNT = { available: true, stale: false } as AccountMessage
const click = { at: 0, detail: 1 }

// TSLA at 400: the stop 0.5% under and the target 1% over. A 400 call at $2.00 with a delta of
// 0.50 loses 0.50 × $2 × 100 = $100 at its stop: a Risk of $200 buys 2
const CALL: OpenPreview = {
  symbol: 'TSLA',
  side: 'long',
  mode: 'paper',
  order_type: 'LMT',
  entry: 2,
  quantity: 2,
  cost: 400,
  stop_loss: null,
  take_profit: null,
  stop_loss_percent: null,
  take_profit_percent: null,
  tick: 0.01,
  option: { expiration: '2027-01-08', strike: 400, right: 'C', delta: 0.5, con_id: 77 },
  underlying_stop: 398,
  underlying_target: 404,
  spot: 400,
  loss_per_contract: 100,
  loss_at_stop: 200,
  risk: { dollars: 200, percent: 1 },
  sized_by: 'risk',
  cap: null,
  caps: { budget: 10000, buying_power: 10000 },
}

const fresh = (side: 'long' | 'short' = 'long') =>
  newPendingOpen({ symbol: 'TSLA', side, needsStop: true, distances: DEFAULTS, option: true })

const answered = (preview = CALL): PendingOpen => {
  const priced = syncOpen(fresh(), 400, ACCOUNT)
  return withPreview(priced, previewWanted(priced)!, preview)
}

const bar = (pending: PendingOpen, over: Partial<Parameters<typeof openBar>[1]> = {}) =>
  openBar(pending, { account: ACCOUNT, mode: 'paper', quote: null, ...over })

const chain = (over: Partial<ChainQuotesMessage> = {}, quote = {}): ChainQuotesMessage => ({
  type: 'chain_quotes',
  symbol: 'TSLA',
  spot: 400,
  quotes: [{ con_id: 77, bid: 1.98, ask: 2.02, spread: 0.04, delta: 0.5, volume: 1000, ...quote }],
  stale: false,
  ...over,
})

describe('the starting lines', () => {
  test('wait for the underlying’s price, and are asked nothing of before', () => {
    expect(previewWanted(fresh())).toBeNull()
    expect(bar(fresh())).toMatchObject({ disabled: true, reason: 'Waiting for the price of TSLA' })
  })

  test('are a stop and a take profit of the underlying, at the distances kept', () => {
    expect(previewWanted(syncOpen(fresh(), 400, ACCOUNT))).toEqual({
      symbol: 'TSLA',
      side: 'long',
      option: 'call',
      quantity: null,
      underlying_stop: 398,
      underlying_target: 404,
    })
    expect(previewWanted(syncOpen(fresh('short'), 400, ACCOUNT))).toMatchObject({
      side: 'long',
      option: 'put',
      underlying_stop: 402,
      underlying_target: 396,
    })
  })

  test('say what the option is estimated to lose and win, the entry the underlying’s', () => {
    expect(openDrawn(answered())!.average).toBe(400)
    expect(openLegs(answered()).map((leg) => leg.label)).toEqual([
      'SL 398.00 · −0.5% · ≈ −$200',
      'TP 404.00 · +1.0% · ≈ +$400 · 2R',
    ])
  })
})

describe('working the lines', () => {
  test('the stop is dragged but never removed; the contracts follow the Risk', () => {
    const pending = answered()
    expect(openLegs(pending).map((leg) => leg.removable)).toEqual([false, true])
    expect(removeLeg(pending, 'stop')).toBe(pending)

    const closer = dragLeg(pending, 'stop', 399)

    expect(previewWanted(closer)).toMatchObject({ underlying_stop: 399, underlying_target: 404 })
    expect(bar(closer)).toMatchObject({ quantity: '4', cost: '$800.00', disabled: true, reason: 'Checking…' })
  })

  test('the take profit is removed and added again from the underlying, not from the premium', () => {
    const alone = removeLeg(answered(), 'take_profit')
    expect(previewWanted(alone)).not.toHaveProperty('underlying_target')
    expect(missingLegs(alone)).toEqual(['take_profit'])

    expect(addLeg({ ...alone, price: null }, 'take_profit').typed.take_profit).toBe(404)
  })

  test('a line on the wrong side blocks Transmit, named for what it buys', () => {
    const wrong = dragLeg(answered(), 'stop', 401)
    expect(bar(wrong).reason).toBe('Stop $401.00 must be below the entry $400.00 for a call')
    expect(openLegs(wrong)[0].label).toBe('SL 401.00 · +0.3%')
  })
})

describe('the live quotes', () => {
  test('are asked of the underlying at once and of the contract once it is known', () => {
    expect(optionWatch(fresh())).toEqual({ symbol: 'TSLA', con_ids: [] })
    expect(optionWatch(answered())).toEqual({ symbol: 'TSLA', con_ids: [77] })
    expect(optionWatch(newPendingOpen({ symbol: 'TSLA', side: 'long', needsStop: false, distances: DEFAULTS }))).toBeNull()
    expect(optionWatch(null)).toBeNull()
  })

  test('move the premium, the delta and the cost', () => {
    const heard = withChainQuotes(answered(), chain({}, { bid: 2.48, ask: 2.52, delta: 0.6 }))
    const shown = bar(heard.pending, { quote: heard.quote })

    expect(heard.spot).toBe(400)
    // 0.60 × $2 × 100 = $120 a contract: the Risk covers one
    expect(shown).toMatchObject({ quantity: '1', cost: '$250.00', bidAsk: { bid: '$2.48', ask: '$2.52' } })
    expect(shown.option).toMatchObject({
      contract: 'Jan 8 · 400 C · Δ 0.60',
      premium: 'Premium $2.50 · limit order',
      loss: '≈ $120.00',
      target: 'Stop and target go as one order: a market sell at TSLA 398.00 or 404.00',
    })
    // The same quote changes nothing: a render settles
    expect(withChainQuotes(heard.pending, chain({}, { bid: 2.48, ask: 2.52, delta: 0.6 })).pending).toBe(heard.pending)
  })

  test('of another ticker or another contract are not its', () => {
    const pending = answered()
    expect(withChainQuotes(pending, chain({ symbol: 'QQQ' }))).toEqual({ pending, spot: null, quote: null })
    expect(withChainQuotes(pending, chain({}, { con_id: 78 }))).toEqual({ pending, spot: 400, quote: null })
  })
})

describe('sending', () => {
  test('names the contract on screen', () => {
    const { send } = transmit(answered(), ACCOUNT, 'paper', click)
    expect(send).toEqual({
      symbol: 'TSLA',
      side: 'long',
      option: 'call',
      quantity: null,
      underlying_stop: 398,
      underlying_target: 404,
      con_id: 77,
    })
  })

  test('LIVE takes two clicks, or the one of Shift+T', () => {
    expect(transmit(answered(), ACCOUNT, 'live', click).send).toBeNull()
    expect(transmit(answered(), ACCOUNT, 'live', { ...click, confirmed: true }).send).toMatchObject({ con_id: 77 })
  })

  test('a typed quantity goes as typed', () => {
    const typed = setQuantity(answered(), 5)
    expect(bar(typed)).toMatchObject({ quantity: '5', cost: '$1,000.00' })
    expect(previewWanted(typed)).toMatchObject({ quantity: 5 })
  })

  test('warns that it waits for the open out of regular hours', () => {
    expect(bar(answered(), { session: 'open' }).session).toBeNull()
    expect(bar(answered(), { session: 'pre' }).session).toMatch(/waits for the open/)
  })

  test('keeps the distances sent, and those alone', () => {
    const wider = dragLeg(answered(), 'stop', 396)
    expect(sentDistances(wider)).toEqual({ stop: 1, take_profit: 1 })
    expect(sentDistances(removeLeg(wider, 'take_profit'))).toEqual({ stop: 1 })
    expect(sentDistances(newPendingOpen({ symbol: 'TSLA', side: 'long', needsStop: false, distances: DEFAULTS }))).toBeNull()
  })
})

test('goes on the chart by its own setting, and never with the manual selection', () => {
  expect(optionTicketOf({ opt_order_ticket: 'chart', opt_selection: 'auto' })).toEqual({ onChart: true, needsStop: true })
  expect(optionTicketOf({ opt_order_ticket: 'chart', opt_selection: 'manual' }).onChart).toBe(false)
  expect(optionTicketOf({ order_ticket: 'chart', opt_selection: 'auto' }).onChart).toBe(false)
})
