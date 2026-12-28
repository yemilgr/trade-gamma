import { describe, expect, test } from 'vitest'
import { DEFAULTS } from './bracket.ts'
import {
  addLeg,
  BracketAsks,
  bracketDisabled,
  chartFor,
  chartShows,
  CONFIRM_AFTER_MS,
  CONFIRM_FOR_MS,
  contractFailed,
  disarm,
  dragLeg,
  draggedLeg,
  drawnOn,
  entryKinds,
  failureNotice,
  legViews,
  missingLegs,
  openAsked,
  openOnAccount,
  openPending,
  openRefusalNotice,
  pairingFailed,
  pairingWanted,
  removeLeg,
  sendFailed,
  settlePlaced,
  syncPending,
  transmit,
  transmitBar,
  withPairing,
  type PendingBracket,
} from './pendingBracket.ts'
import type { AccountMessage, BracketPreview, OrderRow, PositionRow } from './types.ts'

const SPY: PositionRow = {
  id: 756733,
  symbol: 'SPY',
  sec_type: 'STK',
  underlying: null,
  expiry: null,
  strike: null,
  right: null,
  qty: 5,
  avg_price: 100,
  cost: 500,
  market_value: 507.5,
  unrealized: 7.5,
  unrealized_pct: 1.5,
  realized: null,
  realized_pct: null,
}
const CALL: PositionRow = {
  ...SPY,
  id: 928,
  sec_type: 'OPT',
  underlying: 'SPY',
  expiry: '20261218',
  strike: 650,
  right: 'C',
  qty: 2,
  avg_price: 3.6,
  cost: 720,
  market_value: 800,
  unrealized: 80,
}

const PREVIEW: BracketPreview = {
  eligible: true,
  reason: null,
  quantity: 5,
  average: 100,
  last: 101.5,
  tick: 0.01,
  option: false,
  stop: null,
  take_profit: null,
  trailing: false,
}

function order(over: Partial<OrderRow> = {}): OrderRow {
  return {
    ...SPY,
    con_id: SPY.id,
    id: 1,
    order_id: 1,
    parent_id: null,
    side: 'SELL',
    qty: 5,
    remaining: 5,
    type: 'STP',
    limit: null,
    stop: 95,
    trail_amount: null,
    trail_percent: null,
    tif: 'GTC',
    status: 'Submitted',
    modifiable: true,
    resizable: true,
    ...over,
  }
}
const TARGET = order({ id: 2, order_id: 2, type: 'LMT', stop: null, limit: 110 })

function account(
  positions: PositionRow[] = [SPY],
  orders: OrderRow[] = [],
  stale = false,
): AccountMessage {
  return { available: true, stale, positions, orders } as unknown as AccountMessage
}

type Over = {
  position?: PositionRow
  preview?: Partial<BracketPreview>
  orders?: OrderRow[]
  kinds?: ('stop' | 'take_profit')[]
}

function opened({ position = SPY, preview, orders = [], kinds }: Over = {}) {
  return openPending({
    position,
    preview: { ...PREVIEW, ...preview },
    orders,
    distances: DEFAULTS,
    kinds,
  })
}
// A single click, `at` milliseconds
const click = (at = 0, detail = 1) => ({ at, detail })

function pendingOf(over: Over = {}): PendingBracket {
  const result = opened(over)
  if (result.pending === null) throw new Error(result.refusal)
  return result.pending
}

describe('what it opens with', () => {
  test('both legs at the default distances of a share', () => {
    expect(pendingOf().legs).toEqual({ stop: 95, take_profit: 110 })
  })
  test('mirrored for a short', () => {
    const short = { ...SPY, qty: -5, market_value: -495, unrealized: 5 }
    expect(pendingOf({ position: short, preview: { last: 99 } }).legs).toEqual({ stop: 105, take_profit: 90 })
  })
  test('at the distances of an option', () => {
    expect(pendingOf({ position: CALL, preview: { average: 3.6, last: 4, option: true } }).legs).toEqual({
      stop: 2.52,
      take_profit: 5.4,
    })
  })
  test('on the nickel of an index option from $3', () => {
    const spx = { ...CALL, symbol: 'SPX' }
    expect(pendingOf({ position: spx, preview: { average: 3.6, last: 4, option: true } }).legs).toEqual({
      stop: 2.52,
      take_profit: 5.4,
    })
    expect(
      pendingOf({ position: spx, preview: { average: 4.11, last: 5, option: true } }).legs.take_profit,
    ).toBe(6.15)
  })
  test('a tick from the market, on its side, when the market is past the distance', () => {
    expect(pendingOf({ preview: { last: 94 } }).legs.stop).toBe(93.99)
    expect(pendingOf({ preview: { last: 120 } }).legs.take_profit).toBe(120.01)
    expect(pendingOf({ preview: { last: 94.005 } }).legs.stop).toBe(93.99)
  })
  test('a tick of the new price from the market when crossing the nickel', () => {
    const spx = { ...CALL, symbol: 'SPX' }
    expect(
      pendingOf({ position: spx, preview: { average: 1, last: 2.99, option: true } }).legs.take_profit,
    ).toBe(3.05)
  })

  test('only the legs the holding lacks, by the preview or by its live orders', () => {
    expect(Object.keys(pendingOf({ preview: { stop: 95 } }).legs)).toEqual(['take_profit'])
    expect(Object.keys(pendingOf({ preview: { trailing: true } }).legs)).toEqual(['take_profit'])
    expect(Object.keys(pendingOf({ preview: { take_profit: 110 } }).legs)).toEqual(['stop'])
    expect(Object.keys(pendingOf({ orders: [order()] }).legs)).toEqual(['take_profit'])
  })
  test('only the leg asked for', () => {
    expect(pendingOf({ kinds: ['take_profit'] }).legs).toEqual({ take_profit: 110 })
  })
  test('not with both legs on', () => {
    expect(opened({ preview: { stop: 95, take_profit: 110 } })).toEqual({
      pending: null,
      refusal: 'It already has a stop and a take profit: drag their lines',
    })
  })
  test('not when the backend says the holding is not eligible', () => {
    expect(opened({ preview: { eligible: false, reason: 'SPY is being closed' } })).toEqual({
      pending: null,
      refusal: 'SPY is being closed',
    })
  })
  test('not on a short option, a fraction or without a market price', () => {
    expect(opened({ position: { ...CALL, qty: -2 } }).refusal).toBe('Only long options are protected')
    expect(opened({ position: { ...SPY, qty: 1.5 } }).refusal).toBe('Only whole shares or contracts are protected')
    expect(opened({ preview: { last: 0 } }).refusal).toBe('SPY has no market price yet')
  })
})

describe('the legs a holding lacks', () => {
  test('a stop, a trailing stop or a stop limit is the stop; a limit the take profit', () => {
    expect(missingLegs(SPY, [])).toEqual(['stop', 'take_profit'])
    expect(missingLegs(SPY, [order({ type: 'TRAIL' })])).toEqual(['take_profit'])
    expect(missingLegs(SPY, [order({ type: 'STP LMT' })])).toEqual(['take_profit'])
    expect(missingLegs(SPY, [TARGET])).toEqual(['stop'])
  })
  test('ignores orders of another instrument, of the opening side or of an Open not filled', () => {
    const entry = order({ id: 9, order_id: 9, side: 'BUY', type: 'LMT' })
    expect(missingLegs(SPY, [order({ con_id: 1 }), entry, order({ parent_id: 9 })])).toEqual([
      'stop',
      'take_profit',
    ])
  })
  test('has none to send while its Open is only partly filled: the backend says why', () => {
    const entry = order({ id: 9, order_id: 9, side: 'BUY', type: 'LMT', remaining: 3 })
    const orders = [entry, order({ parent_id: 9 })]
    const reason = 'SPY has a partly filled Open; try again once it fills or is cancelled'
    const preview = { eligible: false, stop_eligible: false, reason }
    const refused = { pending: null, refusal: reason }
    expect(opened({ orders, preview })).toEqual(refused)
    expect(opened({ orders, preview, kinds: ['stop'] })).toEqual(refused)
    expect(opened({ orders, preview, kinds: ['take_profit'] })).toEqual(refused)
  })
  test('says why the Bracket button is disabled with both on', () => {
    expect(bracketDisabled(SPY, [order()])).toBeNull()
    expect(bracketDisabled(SPY, [order(), TARGET])).toBe(
      'It already has a stop and a take profit: drag their lines',
    )
  })
})

describe('dragging, adding and removing', () => {
  test('a drag snaps to the tick of the instrument and moves only that leg', () => {
    expect(dragLeg(pendingOf(), 'stop', 96.4567).legs).toEqual({ stop: 96.46, take_profit: 110 })
    const spx = pendingOf({ position: { ...CALL, symbol: 'SPX' }, preview: { average: 3.6, last: 4, option: true } })
    expect(dragLeg(spx, 'take_profit', 6.12).legs.take_profit).toBe(6.1)
    expect(dragLeg(pendingOf(), 'stop', -3).legs.stop).toBe(0.01)
  })
  test('a drag of a leg that is not pending does nothing', () => {
    const only = pendingOf({ kinds: ['stop'] })
    expect(dragLeg(only, 'take_profit', 120)).toBe(only)
  })
  test('a leg is added at the distance kept, or where it is dropped', () => {
    const only = pendingOf({ kinds: ['stop'] })
    expect(addLeg(only, 'take_profit', DEFAULTS).legs).toEqual({ stop: 95, take_profit: 110 })
    expect(addLeg(only, 'take_profit', DEFAULTS, 108.123).legs.take_profit).toBe(108.12)
  })
  test('not one it already has, as a live order or as pending', () => {
    const only = pendingOf({ orders: [order()] })
    expect(addLeg(only, 'stop', DEFAULTS)).toBe(only)
    const both = pendingOf()
    expect(addLeg(both, 'stop', DEFAULTS)).toBe(both)
  })
  test('removing one keeps the other, and with none there is no Bracket', () => {
    const one = removeLeg(pendingOf(), 'stop')
    expect(one?.legs).toEqual({ take_profit: 110 })
    expect(removeLeg(one!, 'take_profit')).toBeNull()
  })
})

describe('what each line shows', () => {
  test('price, percent from the average and dollars for the whole holding', () => {
    expect(legViews(pendingOf())).toEqual([
      { kind: 'stop', price: 95, percent: -5, result: -25, quantity: 5, refusal: null, label: 'SL 95.00 · −5.0% · −$25' },
      { kind: 'take_profit', price: 110, percent: 10, result: 50, quantity: 5, refusal: null, label: 'TP 110.00 · +10.0% · +$50' },
    ])
  })
  test('the percent signed as the price, the dollars as the money, for a short', () => {
    const short = pendingOf({ position: { ...SPY, qty: -5, market_value: -495, unrealized: 5 }, preview: { last: 99 } })
    expect(legViews(short)[0]).toMatchObject({ percent: 5, result: -25, label: 'SL 105.00 · +5.0% · −$25' })
  })
  test('an option contract counts 100', () => {
    const call = pendingOf({ position: CALL, preview: { average: 3.6, last: 4, option: true } })
    expect(legViews(call)[1].result).toBeCloseTo(360)
  })
  test('a leg on the wrong side of the market says why and stays where it is', () => {
    const wrong = dragLeg(pendingOf(), 'stop', 102)
    expect(legViews(wrong)[0]).toMatchObject({ price: 102, refusal: 'A stop must be below the market' })
  })
})

describe('the account while it is pending', () => {
  test('the market moving past a leg turns it red without moving it', () => {
    const moved = syncPending(pendingOf(), account([{ ...SPY, market_value: 470, unrealized: -30 }]))!
    expect(moved.last).toBe(94)
    expect(legViews(moved)[0]).toMatchObject({ price: 95, refusal: 'A stop must be below the market' })
  })
  test('nothing new leaves it as it was', () => {
    const pending = pendingOf()
    expect(syncPending(pending, account())).toBe(pending)
  })
  test('is discarded when the holding changes quantity or is closed', () => {
    expect(syncPending(pendingOf(), account([{ ...SPY, qty: 3 }]))).toBeNull()
    expect(syncPending(pendingOf(), account([]))).toBeNull()
  })
  test('is kept while the account says nothing or is stale', () => {
    const pending = pendingOf()
    expect(syncPending(pending, null)).toBe(pending)
    expect(syncPending(pending, { available: false } as AccountMessage)).toBe(pending)
    expect(syncPending(pending, account([], [], true))).toBe(pending)
  })
  test('a leg that becomes a live order drops out, and with none left it is gone', () => {
    const stopped = syncPending(pendingOf(), account([SPY], [order()]))!
    expect(stopped.legs).toEqual({ take_profit: 110 })
    expect(addLeg(stopped, 'stop', DEFAULTS)).toBe(stopped)
    expect(syncPending(stopped, account([SPY], [order(), TARGET]))).toBeNull()
  })
  test('a leg can be added again once its order is cancelled', () => {
    const only = pendingOf({ orders: [order()] })
    const freed = syncPending(only, account())!
    expect(addLeg(freed, 'stop', DEFAULTS).legs).toEqual({ stop: 95, take_profit: 110 })
  })
})

describe('the chart it is on', () => {
  const shares = pendingOf()
  const call = pendingOf({ position: CALL, preview: { average: 3.6, last: 4, option: true } })
  test('shares stay on their ticker in the latest session', () => {
    expect(chartShows(shares, { contract: null, symbol: 'SPY', session: null })).toBe(true)
    expect(chartShows(shares, { contract: null, symbol: 'QQQ', session: null })).toBe(false)
    expect(chartShows(shares, { contract: null, symbol: 'SPY', session: '2026-12-09' })).toBe(false)
    expect(chartShows(shares, { contract: { conId: 928 }, symbol: 'SPY', session: null })).toBe(false)
  })
  test('an option stays on its contract chart', () => {
    expect(chartShows(call, { contract: { conId: 928 }, symbol: 'SPY', session: null })).toBe(true)
    expect(chartShows(call, { contract: { conId: 1 }, symbol: 'SPY', session: null })).toBe(false)
    expect(chartShows(call, { contract: null, symbol: 'SPY', session: null })).toBe(false)
  })
})

describe('Transmit', () => {
  test('two legs go to the Bracket path, for the holding as shown', () => {
    const { pending, send } = transmit(pendingOf(), account(), 'paper', click())
    expect(send).toEqual({ to: 'bracket', id: SPY.id, body: { stop: 95, take_profit: 110, quantity: 5 } })
    expect(pending.sending).toBe(true)
  })
  test('one leg goes to the protective order path', () => {
    expect(transmit(pendingOf({ kinds: ['take_profit'] }), account(), 'paper', click()).send).toEqual({
      to: 'protect',
      id: SPY.id,
      body: { kind: 'take_profit', price: 110, quantity: 5 },
    })
  })
  const arm = (pending = pendingOf(), at = 1000) => transmit(pending, account(), 'live', click(at)).pending

  test('LIVE takes a second click', () => {
    const first = transmit(pendingOf(), account(), 'live', click(1000))
    expect(first.send).toBeNull()
    expect(transmitBar(first.pending, account())).toMatchObject({ label: 'Confirm LIVE', disabled: false })
    expect(transmit(first.pending, account(), 'live', click(2000)).send).not.toBeNull()
  })
  test('the shortcut sends in LIVE at once, armed or not', () => {
    const key = { ...click(1000), confirmed: true as const }
    const { pending, send } = transmit(pendingOf(), account(), 'live', key)
    expect(send).not.toBeNull()
    expect(pending).toMatchObject({ sending: true, confirming: null })
    expect(transmit(arm(), account(), 'live', key).send).not.toBeNull()
    expect(transmit(pending, account(), 'live', key).send).toBeNull()
    expect(transmit(dragLeg(pendingOf(), 'take_profit', 90), account(), 'live', key).send).toBeNull()
    expect(transmit(pendingOf(), account([SPY], [], true), 'live', key).send).toBeNull()
  })
  test('a double click on LIVE does not send', () => {
    const second = transmit(arm(), account(), 'live', click(1000 + CONFIRM_AFTER_MS + 100, 2))
    expect(second.send).toBeNull()
    expect(transmitBar(second.pending, account()).label).toBe('Confirm LIVE')
  })
  test('nor does a click right after the one that armed it', () => {
    const armed = arm()
    expect(transmit(armed, account(), 'live', click(1000 + CONFIRM_AFTER_MS - 1))).toMatchObject({
      pending: armed,
      send: null,
    })
    expect(transmit(armed, account(), 'live', click(1000 + CONFIRM_AFTER_MS)).send).not.toBeNull()
  })
  test('a confirmation expires: a late click only asks again', () => {
    const late = transmit(arm(), account(), 'live', click(1000 + CONFIRM_FOR_MS))
    expect(late.send).toBeNull()
    expect(late.pending.confirming).toBe(1000 + CONFIRM_FOR_MS)
    expect(transmitBar(disarm(arm()), account()).label).toBe('Transmit')
  })
  test('a leg turning red disarms it', () => {
    const red = syncPending(arm(), account([{ ...SPY, market_value: 470, unrealized: -30 }]))!
    expect(red.confirming).toBeNull()
    const back = syncPending(red, account())!
    expect(transmitBar(back, account()).label).toBe('Transmit')
  })
  test('a stale or absent account disarms it', () => {
    expect(syncPending(arm(), account([SPY], [], true))!.confirming).toBeNull()
    expect(syncPending(arm(), { available: false } as AccountMessage)!.confirming).toBeNull()
    expect(syncPending(arm(), null)!.confirming).toBeNull()
  })
  test('the distances to keep come with the request, without a stop that locks profit', () => {
    expect(transmit(pendingOf(), account(), 'paper', click()).keep).toEqual({ stop: 5, take_profit: 10 })
    const locked = dragLeg(pendingOf(), 'stop', 100.5)
    expect(transmit(locked, account(), 'paper', click()).keep).toEqual({ take_profit: 10 })
    expect(transmit(pendingOf(), account(), 'live', click()).keep).toBeNull()
  })
  test('a change asks for it again, the market moving does not', () => {
    const armed = arm()
    expect(transmitBar(dragLeg(armed, 'stop', 96), account()).label).toBe('Transmit')
    expect(transmitBar(removeLeg(armed, 'stop')!, account()).label).toBe('Transmit')
    expect(transmitBar(syncPending(armed, account([SPY], [order()]))!, account()).label).toBe('Transmit')
    const moved = syncPending(armed, account([{ ...SPY, market_value: 510, unrealized: 10 }]))!
    expect(transmitBar(moved, account()).label).toBe('Confirm LIVE')
  })
  test('is blocked by a leg on the wrong side, with why', () => {
    const wrong = dragLeg(pendingOf(), 'take_profit', 90)
    expect(transmitBar(wrong, account())).toMatchObject({
      disabled: true,
      reason: 'A take profit must be above the market',
    })
    expect(transmit(wrong, account(), 'paper', click())).toEqual({ pending: wrong, send: null, keep: null })
  })
  test('is blocked while IB is not there', () => {
    expect(transmitBar(pendingOf(), account([SPY], [], true)).reason).toBe('IB is not connected')
    expect(transmitBar(pendingOf(), null).reason).toBe('IB is not connected')
  })
  test('while sending it can not be changed or sent again', () => {
    const { pending } = transmit(pendingOf(), account(), 'paper', click())
    expect(transmitBar(pending, account())).toMatchObject({ sending: true, disabled: true })
    expect(transmit(pending, account(), 'paper', click()).send).toBeNull()
    expect(dragLeg(pending, 'stop', 96)).toBe(pending)
    expect(removeLeg(pending, 'stop')).toBe(pending)
    const one = transmit(pendingOf({ kinds: ['stop'] }), account(), 'paper', click()).pending
    expect(addLeg(one, 'take_profit', DEFAULTS)).toBe(one)
  })
  test('while sending the account neither drops its legs nor discards it', () => {
    const { pending } = transmit(pendingOf(), account(), 'paper', click())
    expect(syncPending(pending, account([SPY], [order(), TARGET]))).toBe(pending)
    expect(syncPending(pending, account([]))).toBe(pending)
  })
  test('a refusal keeps it to try again', () => {
    const { pending } = transmit(pendingOf(), account(), 'paper', click())
    const back = sendFailed(pending, account())!
    expect(back.legs).toEqual({ stop: 95, take_profit: 110 })
    expect(transmitBar(back, account())).toMatchObject({ sending: false, disabled: false })
  })
  test('a take profit refused after the stop leaves only the take profit pending', () => {
    const { pending } = transmit(pendingOf(), account(), 'paper', click())
    expect(sendFailed(pending, account([SPY], [order()]))!.legs).toEqual({ take_profit: 110 })
    // also when the account hears of the stop later
    const early = sendFailed(pending, account())!
    expect(syncPending(early, account([SPY], [order()]))!.legs).toEqual({ take_profit: 110 })
  })
  test('what it says when refused', () => {
    expect(failureNotice(pendingOf(), 'No')).toBe("Couldn't place the Bracket on SPY: No")
    expect(failureNotice(pendingOf({ kinds: ['stop'] }), 'No')).toBe("Couldn't place the stop on SPY: No")
    expect(openRefusalNotice('SPY', 'No')).toBe("Couldn't create a Bracket on SPY: No")
  })
})

describe('one leg beside the order the holding has', () => {
  const stop3 = order({ qty: 3, remaining: 3 })
  const held = account([SPY], [stop3])
  const beside = pendingOf({ orders: [stop3] })
  const wantedOf = (pending: PendingBracket) => pairingWanted(pending, held)
  const answered = (size = 3, resends = ['stop']) =>
    withPairing(beside, wantedOf(beside)!.key, { size, resends })
  const refused = () => pairingFailed(beside, wantedOf(beside)!, 'A take profit must be above the market (111.00)')
  const moved = (market_value: number) => account([{ ...SPY, market_value, unrealized: market_value - 500 }], [stop3])

  test('asks the protective order preview, once', () => {
    expect(wantedOf(beside)).toMatchObject({ id: SPY.id, kind: 'take_profit', price: 110, last: 101.5 })
    expect(wantedOf(answered())).toBeNull()
    expect(wantedOf(dragLeg(answered(), 'take_profit', 112))).toBeNull()
  })
  test('none is asked with nothing to pair with', () => {
    expect(wantedOf(pendingOf())).toBeNull()
    expect(wantedOf(pendingOf({ kinds: ['stop'] }))).toBeNull()
  })
  test('waits for it before Transmit, showing no dollars meanwhile', () => {
    expect(transmitBar(beside, held)).toMatchObject({ disabled: true, reason: 'Checking…', note: null })
    expect(legViews(beside)[0]).toMatchObject({ quantity: null, result: null, label: 'TP 110.00 · +10.0%' })
  })
  test('then covers what the existing order has left, and says it is resent', () => {
    expect(legViews(answered())[0]).toMatchObject({ quantity: 3, result: 30 })
    expect(transmitBar(answered(), held)).toMatchObject({ disabled: false, note: 'Resends the stop · 3 of 5' })
  })
  test('says no count when it covers the whole holding', () => {
    expect(transmitBar(answered(5, ['stop', 'stop']), held).note).toBe('Resends the stops')
  })
  test('asks again when the existing order changes, and ignores a late answer', () => {
    const { key } = wantedOf(beside)!
    const resized = syncPending(answered(), account([SPY], [order({ qty: 4, remaining: 4 })]))!
    expect(wantedOf(resized)).not.toBeNull()
    expect(transmitBar(resized, held).reason).toBe('Checking…')
    expect(withPairing(resized, key, { size: 3, resends: ['stop'] })).toBe(resized)
  })
  test('a failed preview blocks with why, until the leg is moved', () => {
    expect(wantedOf(refused())).toBeNull()
    expect(transmitBar(refused(), held).reason).toBe('A take profit must be above the market (111.00)')
    expect(wantedOf(dragLeg(refused(), 'take_profit', 112))).not.toBeNull()
  })
  test('or until the market moves', () => {
    const after = syncPending(refused(), moved(510))!
    expect(wantedOf(after)).toMatchObject({ last: 102 })
    expect(transmitBar(after, held).reason).toBe('Checking…')
  })
  test('or until the account is back', () => {
    const stale = account([SPY], [stop3], true)
    const gone = syncPending(refused(), stale)!
    expect(pairingWanted(gone, stale)).toBeNull()
    expect(wantedOf(syncPending(gone, held)!)).not.toBeNull()
  })
  test('a refusal for a price or a market there is no more is ignored', () => {
    const asked = wantedOf(beside)!
    const dragged = dragLeg(beside, 'take_profit', 112)
    expect(pairingFailed(dragged, asked, 'No')).toBe(dragged)
    const later = syncPending(beside, moved(510))!
    expect(pairingFailed(later, asked, 'No')).toBe(later)
  })
  test('the same answer again does not disarm LIVE', () => {
    const { key } = wantedOf(beside)!
    const armed = transmit(answered(), held, 'live', click()).pending
    expect(withPairing(armed, key, { size: 3, resends: ['stop'] })).toBe(armed)
  })
})

const ticker = (symbol: string, session: string | null = null) => ({ contract: null, symbol, session })

describe('the chart it goes on', () => {
  test('the active one if it shows the instrument, else the first that does, else none', () => {
    const shares = pendingOf()
    expect(chartFor(shares, [ticker('SPY'), ticker('SPY')], 1)).toBe(1)
    expect(chartFor(shares, [ticker('QQQ'), ticker('SPY')], 0)).toBe(1)
    expect(chartFor(shares, [ticker('QQQ'), ticker('SPY', '2026-12-09')], 0)).toBeNull()
  })
  test('for an option, only its contract chart', () => {
    const call = pendingOf({ position: CALL, preview: { average: 3.6, last: 4, option: true } })
    const contract = { contract: { conId: CALL.id }, symbol: 'SPY', session: null }
    expect(chartFor(call, [ticker('SPY'), contract], 0)).toBe(1)
    expect(chartFor(call, [ticker('SPY')], 0)).toBeNull()
  })
})

describe('on its chart', () => {
  const placed = (arrived = true) => ({ pending: pendingOf(), chart: 0, arrived, from: ticker('QQQ') })

  test('waits for the chart to switch to the instrument before holding it to it', () => {
    const waiting = placed(false)
    expect(settlePlaced(waiting, account(), ticker('QQQ'))).toBe(waiting)
    expect(settlePlaced(waiting, account(), ticker('SPY'))).toMatchObject({ arrived: true })
  })
  test('is discarded if the chart goes elsewhere before arriving', () => {
    expect(settlePlaced(placed(false), account(), ticker('AAPL'))).toBeNull()
    expect(settlePlaced(placed(false), account(), ticker('QQQ', '2026-12-09'))).toBeNull()
    const contract = { contract: { conId: 1 }, symbol: 'QQQ', session: null }
    expect(settlePlaced(placed(false), account(), contract)).toBeNull()
  })
  test('waits while a contract chart is switching to its ticker', () => {
    const waiting = { ...placed(false), from: { contract: { conId: 1 }, symbol: 'QQQ', session: null } }
    expect(settlePlaced(waiting, account(), ticker('QQQ'))).toBe(waiting)
  })
  test('is discarded when its contract’s candles fail to load', () => {
    const call = pendingOf({ position: CALL, preview: { average: 3.6, last: 4, option: true } })
    const shown = { contract: { conId: CALL.id }, symbol: 'SPY', session: null, failed: true }
    expect(settlePlaced({ pending: call, chart: 0, arrived: true }, account([CALL]), shown)).toBeNull()
    expect(chartFor(call, [shown], 0)).toBeNull()
    expect(contractFailed(call, [shown])).toBe(true)
    expect(contractFailed(call, [{ ...shown, failed: false }])).toBe(false)
  })
  test('is discarded once its chart shows another instrument or session, or is gone', () => {
    expect(settlePlaced(placed(), account(), ticker('QQQ'))).toBeNull()
    expect(settlePlaced(placed(), account(), ticker('SPY', '2026-12-09'))).toBeNull()
    expect(settlePlaced(placed(), account(), null)).toBeNull()
  })
  test('follows the account, and is the same object when nothing changed', () => {
    const same = placed()
    expect(settlePlaced(same, account(), ticker('SPY'))).toBe(same)
    expect(settlePlaced(same, account([]), ticker('SPY'))).toBeNull()
    expect(settlePlaced(same, account([{ ...SPY, market_value: 510, unrealized: 10 }]), ticker('SPY'))?.pending.last).toBe(102)
  })
  test('stays as it is while sending, whatever the chart shows', () => {
    const sending = { ...placed(), pending: { ...pendingOf(), sending: true } }
    expect(settlePlaced(sending, account([]), ticker('QQQ'))).toBe(sending)
    expect(settlePlaced(sending, account(), null)).toBe(sending)
  })
})

describe('whether a chart draws it', () => {
  test('only once it shows the instrument and its order lines', () => {
    const shares = pendingOf()
    expect(drawnOn(shares, { conId: null, symbol: 'SPY', linesShown: true })).toBe(true)
    // A ticker that failed to load leaves the chart with the last one's candles
    expect(drawnOn(shares, { conId: null, symbol: 'QQQ', linesShown: true })).toBe(false)
    expect(drawnOn(shares, { conId: null, symbol: 'SPY', linesShown: false })).toBe(false)
    expect(drawnOn(shares, { conId: 928, symbol: 'SPY', linesShown: true })).toBe(false)
    const call = pendingOf({ position: CALL, preview: { average: 3.6, last: 4, option: true } })
    expect(drawnOn(call, { conId: CALL.id, symbol: null, linesShown: true })).toBe(true)
    expect(drawnOn(call, { conId: null, symbol: 'SPY', linesShown: true })).toBe(false)
  })
})

describe('the entry line’s TP and SL', () => {
  test('are offered for the legs the holding lacks', () => {
    expect(entryKinds(SPY, [], null)).toEqual(['stop', 'take_profit'])
    expect(entryKinds(SPY, [order({ type: 'TRAIL' })], null)).toEqual(['take_profit'])
    expect(entryKinds(SPY, [order(), TARGET], null)).toEqual([])
  })
  test('not for a leg pending already, of this holding', () => {
    expect(entryKinds(SPY, [], pendingOf({ kinds: ['stop'] }))).toEqual(['take_profit'])
    expect(entryKinds(SPY, [], pendingOf({ position: CALL, preview: { average: 3.6, last: 4 } }))).toEqual([
      'stop',
      'take_profit',
    ])
  })
  test('not while the holding’s Bracket is being sent', () => {
    expect(entryKinds(SPY, [], { ...pendingOf({ kinds: ['stop'] }), sending: true })).toEqual([])
  })
})

describe('what a TP or SL asks for, once the preview arrives', () => {
  const asked = (legs: Parameters<typeof openAsked>[1]) =>
    openAsked({ position: SPY, preview: PREVIEW, orders: [], distances: DEFAULTS }, legs).pending?.legs

  test('a click: the leg at the distance kept', () => {
    expect(asked({ take_profit: null })).toEqual({ take_profit: 110 })
  })
  test('a drag: the leg where it was dropped, on the tick', () => {
    expect(asked({ stop: 97.123 })).toEqual({ stop: 97.12 })
  })
  test('dropped on the wrong side of the market it stays there', () => {
    expect(asked({ stop: 103 })).toEqual({ stop: 103 })
  })
  test('both, asked one after the other', () => {
    expect(asked({ take_profit: 108, stop: null })).toEqual({ stop: 95, take_profit: 108 })
  })
  test('not a leg the holding has', () => {
    const opening = { position: SPY, preview: { ...PREVIEW, stop: 95 }, orders: [], distances: DEFAULTS }
    expect(openAsked(opening, { stop: 97 }).refusal).toBe('It already has a stop: drag its line')
  })
})

describe('the line that follows a drag from TP or SL', () => {
  test('with none pending, as the account has the holding', () => {
    const shown = draggedLeg(SPY, [], null, 'stop', 97.123)!
    expect(shown.legs).toEqual({ stop: 97.12 })
    expect(legViews(shown)[0].label).toBe('SL 97.12 · −2.9% · −$14')
  })
  test('added to the holding’s pending Bracket', () => {
    const pending = pendingOf({ kinds: ['stop'] })
    expect(draggedLeg(SPY, [], pending, 'take_profit', 108)!.legs).toEqual({ stop: 95, take_profit: 108 })
  })
  test('not onto another holding’s', () => {
    const other = pendingOf({ position: CALL, preview: { average: 3.6, last: 4 }, kinds: ['stop'] })
    expect(draggedLeg(SPY, [], other, 'take_profit', 108)!.legs).toEqual({ take_profit: 108 })
  })
  test('none where there can be no Bracket', () => {
    expect(draggedLeg({ ...CALL, qty: -2 }, [], null, 'stop', 3)).toBeNull()
    expect(draggedLeg({ ...SPY, market_value: null, unrealized: null }, [], null, 'stop', 97)).toBeNull()
  })
})

describe('opening it on the account as it is when the preview arrives', () => {
  const open = (now: AccountMessage | null) =>
    openOnAccount(SPY, PREVIEW, now, DEFAULTS, { stop: null, take_profit: null })

  test('for the holding as it is now', () => {
    expect(open(account([{ ...SPY, qty: 3 }])).pending?.quantity).toBe(3)
  })
  test('not without IB, nor once the holding is gone', () => {
    expect(open(account([SPY], [], true)).refusal).toBe('IB is not connected')
    expect(open(null).refusal).toBe('IB is not connected')
    expect(open(account([])).refusal).toBe('it is no longer held')
  })
})

describe('the preview asked for and not answered yet', () => {
  const asks = () => {
    const all = new BracketAsks()
    all.see('chart 0 SPY')
    return all
  }

  test('its answer counts once', () => {
    const all = asks()
    const asked = all.ask(1, null, { stop: null })
    expect(all.take(asked)).toBe(true)
    expect(all.take(asked)).toBe(false)
  })
  test('a later ask supersedes it, adding up the legs of the same holding', () => {
    const all = asks()
    const first = all.ask(1, 0, { take_profit: null })
    const second = all.ask(1, 0, { stop: 97 })
    expect(all.take(first)).toBe(false)
    expect(second.legs).toEqual({ take_profit: null, stop: 97 })
    expect(all.ask(2, 0, { stop: null }).legs).toEqual({ stop: null })
  })
  test('not after the active chart or its instrument change, even back again', () => {
    const all = asks()
    const asked = all.ask(1, null, {})
    all.see('chart 0 QQQ')
    all.see('chart 0 SPY')
    expect(all.take(asked)).toBe(false)
  })
  test('the same chart seen again keeps it', () => {
    const all = asks()
    const asked = all.ask(1, null, {})
    all.see('chart 0 SPY')
    expect(all.take(asked)).toBe(true)
  })
  test('not once dropped (Escape)', () => {
    const all = asks()
    const asked = all.ask(1, null, {})
    all.drop()
    expect(all.take(asked)).toBe(false)
  })
})

describe('a holding with an Underlying stop (spec 69, ticket 05)', () => {
  const watching = (over: Partial<OrderRow> = {}) =>
    order({
      ...CALL, con_id: CALL.id, id: 7, order_id: 7, qty: 2, remaining: 2, type: 'MKT', stop: null,
      underlying_stop: { price: 396, above: false }, ...over,
    }) // prettier-ignore
  // What the backend says of it
  const BESIDE = { eligible: false, reason: 'IB would hold it back', stop_eligible: true, quantity: 2, average: 3.6, last: 4 }
  const orders = [watching()]
  const held = () => pendingOf({ position: CALL, preview: BESIDE, orders, kinds: ['stop'] })
  const reason = expect.stringContaining('IB would hold a take profit beside it back for margin')

  test('can have a stop, which replaces it, and no take profit', () => {
    expect(missingLegs(CALL, orders)).toEqual(['stop'])
    expect(entryKinds(CALL, orders, null)).toEqual(['stop'])
    expect(draggedLeg(CALL, orders, null, 'take_profit', 5)).toBeNull()
    expect(draggedLeg(CALL, orders, null, 'stop', 3)?.legs).toEqual({ stop: 3 })
  })

  test('has no Bracket, with the reason', () => {
    expect(bracketDisabled(CALL, orders)).toEqual(reason)
    expect(bracketDisabled(CALL, [])).toBeNull()
    expect(opened({ position: CALL, preview: BESIDE, orders })).toEqual({ pending: null, refusal: 'IB would hold it back' })
    // The account knows it a moment before the preview
    expect(opened({ position: CALL, preview: { ...BESIDE, eligible: true }, orders }).refusal).toEqual(reason)
  })

  test('opens with a stop alone, unless the backend says not even that', () => {
    expect(Object.keys(held().legs)).toEqual(['stop'])
    const refused = opened({ position: CALL, preview: { ...BESIDE, stop_eligible: false }, orders, kinds: ['stop'] })
    expect(refused).toEqual({ pending: null, refusal: 'IB would hold it back' })
  })

  test('the bar names what is replaced, and Transmit sends only the stop', () => {
    const pending = held()
    const now = account([CALL], orders)
    expect(transmitBar(pending, now)).toMatchObject({
      disabled: false, note: 'Replaces the underlying stop at 396.00',
    }) // prettier-ignore
    const { send } = transmit(pending, now, 'paper', click())
    expect(send).toEqual({ to: 'protect', id: CALL.id, body: { kind: 'stop', price: pending.legs.stop, quantity: 2 } })
  })

  test('the bar names the target that goes with it (spec 75)', () => {
    const both = [watching({ underlying_stop: { price: 396, above: false, target: 402 } })]
    const pending = pendingOf({ position: CALL, preview: BESIDE, orders: both, kinds: ['stop'] })
    expect(transmitBar(pending, account([CALL], both)).note).toBe(
      'Replaces the underlying stop at 396.00 and its target at 402.00',
    )
  })

  test('beside a take profit the bar says both', () => {
    const target = order({ ...TARGET, con_id: CALL.id, limit: 6, remaining: 2 })
    const pending = pendingOf({ position: CALL, preview: BESIDE, orders: [...orders, target], kinds: ['stop'] })
    const { key } = pairingWanted(pending, account([CALL], [...orders, target]))!
    const asked = withPairing(pending, key, { size: 2, resends: ['take profit'] })
    expect(transmitBar(asked, account([CALL], [...orders, target])).note).toBe(
      'Replaces the underlying stop at 396.00 · Resends the take profit',
    )
  })

  test('no take profit is added to the stop, nor sent if one was there', () => {
    const pending = held()
    expect(addLeg(pending, 'take_profit', DEFAULTS, 5)).toBe(pending)

    const both = pendingOf({ position: CALL, preview: { ...BESIDE, eligible: true }, orders: [] })
    const after = syncPending(both, account([{ ...CALL }], orders))!
    expect(transmitBar(after, account([CALL], orders))).toMatchObject({ disabled: true, reason })
  })

  test('moved while LIVE waits for the second click, it is asked again', () => {
    const armed = transmit(held(), account([CALL], orders), 'live', click(0)).pending
    expect(armed.confirming).toBe(0)
    const moved = account([CALL], [watching({ underlying_stop: { price: 397, above: false } })])
    const after = syncPending(armed, moved)!
    expect(after.confirming).toBeNull()
    expect(transmitBar(after, moved).note).toBe('Replaces the underlying stop at 397.00')
  })

  test('under an entry not filled yet it protects nothing', () => {
    const entry = order({ ...CALL, con_id: CALL.id, id: 6, order_id: 6, side: 'BUY', type: 'LMT', stop: null, limit: 3 })
    expect(missingLegs(CALL, [entry, watching({ parent_id: 6 })])).toEqual(['stop', 'take_profit'])
  })
})
