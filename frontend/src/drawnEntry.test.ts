import { describe, expect, test } from 'vitest'
import { DEFAULTS } from './bracket.ts'
import { drawnFollows, drawnPricesOf, enterButtons, waitingDrawings, type EnterOn } from './drawnEntry.ts'
import type { Position } from './drawings.ts'
import type { OpenPreview } from './openOrder.ts'
import {
  addLeg,
  dragLeg,
  missingLegs,
  newPendingOpen,
  openBar,
  openDrawn,
  openFailureNotice,
  openLegs,
  previewWanted,
  setQuantity,
  syncOpen,
  transmit,
  withPreview,
  type PendingOpen,
} from './pendingOpen.ts'
import type { AccountMessage, OrderRow } from './types.ts'

const DRAWING: Position = { id: 'abc', kind: 'long', entry: 98.004, stop: 96, target: 104, start: 0, end: 600 }

// The backend's answer to it: $100 of Risk over the $2 to the stop
const PREVIEW: OpenPreview = {
  symbol: 'SPY',
  side: 'long',
  mode: 'paper',
  order_type: 'LMT',
  entry: 98,
  entry_price: 98,
  entry_side: 'below',
  drawing_id: 'abc',
  quantity: 50,
  cost: 4900,
  stop_loss: 96,
  take_profit: 104,
  stop_loss_percent: null,
  take_profit_percent: null,
  tick: 0.01,
  stop_price: 96,
  take_profit_price: 104,
  take_profit_multiple: null,
  loss_at_stop: 100,
  risk: { dollars: 100, percent: 0.1 },
  sized_by: 'risk',
  cap: null,
  caps: { budget: null, buying_power: 100000 },
  session: 'open',
  outside_rth_offset: null,
}
const ACCOUNT = { available: true, stale: false } as AccountMessage

const drawn = () => newPendingOpen({ symbol: 'SPY', side: 'long', needsStop: false, distances: DEFAULTS, drawn: DRAWING })

// Answered, with the market at 100
function previewed(preview: OpenPreview = PREVIEW): PendingOpen {
  const priced = syncOpen(drawn(), 100, ACCOUNT)
  return withPreview(priced, previewWanted(priced)!, preview)
}

const prices = (pending: PendingOpen) => openLegs(pending).map((leg) => [leg.kind, leg.price])
const bar = (pending: PendingOpen) => openBar(pending, { account: ACCOUNT, mode: 'paper', quote: null })
const click = { at: 0, detail: 1 }

describe('a pending Open of a drawn position', () => {
  test('asks for the drawing’s three prices', () => {
    expect(previewWanted(drawn())).toEqual({
      symbol: 'SPY',
      side: 'long',
      quantity: null,
      entry_price: 98,
      drawing_id: 'abc',
      stop_price: 96,
      take_profit_price: 104,
    })
  })

  test('draws them before the backend has answered, at the drawn entry and not the live price', () => {
    const priced = syncOpen(drawn(), 100, ACCOUNT)

    expect(openDrawn(priced)!.average).toBe(98)
    expect(prices(priced)).toEqual([['stop', 96], ['take_profit', 104]])
  })

  test('its entry doesn’t move with the live price', () => {
    const moved = syncOpen(previewed(), 101, ACCOUNT)

    expect(openDrawn(moved)!.average).toBe(98)
    expect(bar(moved).quantity).toBe('50')
    expect(bar(moved).cost).toBe('$4,900.00')
  })

  test('its lines are the drawing’s: not dragged, added nor removed', () => {
    const pending = previewed()

    expect(dragLeg(pending, 'stop', 90)).toBe(pending)
    expect(addLeg(pending, 'stop')).toBe(pending)
    expect(missingLegs(pending)).toEqual([])
    expect(openLegs(pending).some((leg) => leg.removable)).toBe(false)
  })

  test('follows the drawing, and waits for the preview of the prices shown', () => {
    const followed = drawnFollows(previewed(), { ...DRAWING, entry: 99, stop: 97, target: 105 })!

    expect(openDrawn(followed)!.average).toBe(99)
    expect(prices(followed)).toEqual([['stop', 97], ['take_profit', 105]])
    expect(bar(followed)).toMatchObject({ disabled: true, reason: 'Checking…' })
    expect(previewWanted(followed)).toMatchObject({ entry_price: 99, stop_price: 97, take_profit_price: 105 })
  })

  test('is the same while the drawing is, and gone with it', () => {
    const pending = previewed()

    expect(drawnFollows(pending, { ...DRAWING })).toBe(pending)
    expect(drawnFollows(pending, undefined)).toBeNull()
    expect(drawnFollows({ ...pending, sending: true }, undefined)).not.toBeNull()
  })

  test('sends the side its preview gave', () => {
    const { send } = transmit(previewed(), ACCOUNT, 'paper', click)

    expect(send).toMatchObject({ entry_price: 98, entry_side: 'below', drawing_id: 'abc', quantity: null })
  })

  test('asks LIVE for its first click again when the preview puts the entry on the other side', () => {
    const armed = { ...previewed(), confirming: 0 }
    const asked = previewWanted(armed)!

    expect(withPreview(armed, asked, { ...PREVIEW, entry_side: 'above', order_type: 'STP' }).confirming).toBeNull()
  })

  test('the bar says how it waits, and that nothing cancels it with the app closed', () => {
    expect(bar(previewed()).waits).toEqual({
      order: 'Limit at 98.00',
      warning: 'With the app closed nothing cancels this entry, even if the plan is spoiled',
    })
    expect(bar(previewed({ ...PREVIEW, order_type: 'STP LMT' })).waits!.order).toBe('Stop limit at 98.00')
  })
})

const ON: EnterOn = { symbol: 'SPY', kind: 'long', waiting: false }

describe('the bar’s Enter buttons', () => {
  const labels = (on: EnterOn) => enterButtons(on).map((button) => [button.label, button.instrument])

  test.each([
    ['SPY', 'long', [['Enter with shares', 'underlying'], ['Enter with calls', 'option']]],
    ['AAPL', 'short', [['Enter with shares', 'underlying'], ['Enter with puts', 'option']]],
    ['SPX', 'long', [['Enter with calls', 'option']]],
    ['NDX', 'short', [['Enter with puts', 'option']]],
    ['MNQ1!', 'long', [['Enter with futures', 'underlying']]],
  ] as const)('%s, %s', (symbol, kind, buttons) => {
    expect(labels({ ...ON, symbol, kind })).toEqual(buttons)
  })

  test.each([
    ['a future not traded', { symbol: 'CL1!' }],
    ['a chart that isn’t a ticker’s live one', { symbol: null }],
  ])('none on %s', (_, over) => {
    expect(enterButtons({ ...ON, ...over })).toEqual([])
  })

  test('both off, with why, while an entry of the drawing waits', () => {
    const reason = 'An entry of this drawing is already waiting'
    expect(enterButtons({ ...ON, waiting: true }).map((button) => button.reason)).toEqual([reason, reason])
  })
})

// A long drawn on TSLA at 396.00 with the price at 398.00, and the backend's answer to its calls
const CALLS: Position = { id: 'xyz', kind: 'long', entry: 396, stop: 395.5, target: 402, start: 0, end: 600 }
const CALL_PREVIEW: OpenPreview = {
  symbol: 'TSLA',
  side: 'long',
  mode: 'paper',
  order_type: 'MKT',
  entry: 0.3,
  entry_price: 396,
  entry_side: 'below',
  drawing_id: 'xyz',
  quantity: 2,
  cost: 60,
  stop_loss: null,
  take_profit: null,
  stop_loss_percent: null,
  take_profit_percent: null,
  tick: 0.01,
  option: { expiration: '2026-10-22', strike: 400, right: 'C', delta: 0.3, con_id: 77, premium_now: 1, delta_now: 0.4 },
  underlying_stop: 395.5,
  underlying_target: 402,
  spot: 398,
  loss_per_contract: 15,
  loss_at_stop: 30,
  risk: { dollars: 100, percent: 1 },
  sized_by: 'risk',
  cap: null,
  caps: { budget: 1000, buying_power: 10000 },
}

describe('a pending Open of a drawn position with options', () => {
  const calls = (drawing: Position = CALLS) =>
    newPendingOpen({ symbol: 'TSLA', side: drawing.kind, needsStop: false, distances: DEFAULTS, drawn: drawing, option: true })
  const answered = (preview: OpenPreview = CALL_PREVIEW): PendingOpen => {
    const priced = syncOpen(calls(), 398, ACCOUNT)
    return withPreview(priced, previewWanted(priced)!, preview)
  }

  test('asks for a call of a long with the drawing’s prices on the underlying', () => {
    expect(previewWanted(calls())).toEqual({
      symbol: 'TSLA',
      side: 'long',
      option: 'call',
      quantity: null,
      entry_price: 396,
      drawing_id: 'xyz',
      underlying_stop: 395.5,
      underlying_target: 402,
    })
    expect(previewWanted(calls({ ...CALLS, kind: 'short', stop: 397, target: 390 }))).toMatchObject({
      side: 'long',
      option: 'put',
    })
  })

  test('its lines are the drawing’s prices, not the premium, with no dollars of their own', () => {
    const pending = answered()

    expect(openDrawn(pending)!.average).toBe(396)
    expect(openLegs(pending).map((leg) => leg.label)).toEqual(['SL 395.50 · −0.1%', 'TP 402.00 · +1.5% · 12R'])
  })

  test('the bar gives the contract, and the estimates at the entry with ≈', () => {
    const shown = bar(answered())

    expect(shown).toMatchObject({ quantity: '2', cost: '≈ $60.00', bidAsk: { bid: null, ask: null, spread: null } })
    expect(shown.option).toEqual({
      contract: 'Oct 22 · 400 C · Δ 0.30',
      estimates: '≈ $0.30 premium · ≈ Δ 0.30 at 396.00',
      loss: '≈ $30.00',
      target: 'Stop and target go as one order: a market sell at TSLA 395.50 or 402.00',
      warnings: [],
    })
  })

  test('says so when no target is sent', () => {
    expect(bar(answered({ ...CALL_PREVIEW, underlying_target: null })).option!.target).toBe('No target is sent')
  })

  test('a typed quantity is costed at once, and waits for the backend', () => {
    const typed = setQuantity(answered(), 5)

    expect(bar(typed)).toMatchObject({ quantity: '5', cost: '≈ $150.00', disabled: true, reason: 'Checking…' })
    expect(bar(typed).option!.loss).toBe('≈ $75.00')
  })

  test('sends the side its preview gave', () => {
    const { send } = transmit(answered(), ACCOUNT, 'paper', click)

    expect(send).toMatchObject({ option: 'call', entry_price: 396, entry_side: 'below', quantity: null })
  })

  test('LIVE asks again for another contract, not for a premium that moved', () => {
    const armed = { ...answered(), confirming: 0 }
    const asked = previewWanted(armed)!

    expect(withPreview(armed, asked, { ...CALL_PREVIEW, entry: 0.31, cost: 62 }).confirming).toBe(0)
    const other = { ...CALL_PREVIEW, option: { ...CALL_PREVIEW.option!, con_id: 78 } }
    expect(withPreview(armed, asked, other).confirming).toBeNull()
  })

  test('is titled and reported as what it buys', () => {
    expect(openFailureNotice(answered(), 'no')).toBe('Couldn\'t Buy CALL TSLA: no')
  })
})

test('the drawings with an entry waiting are those of the account’s orders', () => {
  const account = {
    available: true,
    orders: [{ drawing_id: 'abc' }, { drawing_id: null }, {}] as OrderRow[],
  } as AccountMessage

  expect([...waitingDrawings(account)]).toEqual(['abc'])
  expect([...waitingDrawings(null)]).toEqual([])
})

test('a drawn future shows and sends its prices on the tick', () => {
  const drawing = { ...DRAWING, entry: 5010.13, stop: 5000.13, target: 5030.9 }
  const fresh = newPendingOpen({ symbol: 'ES1!', side: 'long', needsStop: false, distances: DEFAULTS, drawn: drawing })
  const pending = { ...fresh, tick: 0.25, month: '202703' }

  expect(openDrawn(pending)!.average).toBe(5010.25)
  expect(prices(pending)).toEqual([['stop', 5000.25], ['take_profit', 5031]])
  expect(previewWanted(pending)).toMatchObject({ entry_price: 5010.25, stop_price: 5000.25, take_profit_price: 5031 })
})

test('the dialog gets a drawing’s prices on the cent', () => {
  expect(drawnPricesOf({ ...CALLS, entry: 396.004, stop: 395.5049, target: 401.996 })).toEqual({
    id: 'xyz',
    entry: 396,
    stop: 395.5,
    target: 402,
  })
})
