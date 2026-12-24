import { describe, expect, test, vi } from 'vitest'
import { DEFAULTS } from './bracket.ts'
import { drawnOn, type ChartShown } from './pendingBracket.ts'
import {
  addLeg,
  disarmOpen,
  legAt,
  discardOpen,
  openDrawn,
  openTicketOf,
  pollPreview,
  quoteAfterStart,
  instrumentOf,
  settlePlacedOpen,
  openBar,
  openFailureNotice,
  previewFailed,
  sendFailed,
  setQuantity,
  transmit,
  missingLegs,
  removeLeg,
  dragLeg,
  newPendingOpen,
  openLegs,
  previewWanted,
  syncOpen,
  withPreview,
  type PendingOpen,
} from './pendingOpen.ts'
import type { OpenPreview } from './openOrder.ts'
import type { AccountMessage } from './types.ts'

// Settings: stop 5%, take profit 10%, a Risk of $100: 20 shares at $100
const PREVIEW: OpenPreview = {
  symbol: 'SPY',
  side: 'long',
  mode: 'paper',
  order_type: 'MKT',
  entry: 100,
  quantity: 20,
  cost: 2000,
  stop_loss: 95,
  take_profit: 110,
  stop_loss_percent: 5,
  take_profit_percent: 10,
  tick: 0.01,
  stop_price: null,
  take_profit_multiple: null,
  loss_at_stop: 100,
  risk: { dollars: 100, percent: 1 },
  sized_by: 'risk',
  cap: null,
  caps: { budget: null, buying_power: 100000 },
  session: 'open',
  outside_rth_offset: null,
}
const ACCOUNT = { available: true, stale: false } as AccountMessage

const open = (over: Partial<Parameters<typeof newPendingOpen>[0]> = {}) =>
  newPendingOpen({ symbol: 'SPY', side: 'long', needsStop: false, distances: DEFAULTS, ...over })

// Answered by the backend as `preview`, the market at its entry
function previewed(preview: OpenPreview = PREVIEW, pending: PendingOpen = open({ side: preview.side })): PendingOpen {
  const priced = syncOpen(pending, preview.entry, ACCOUNT)
  return withPreview(priced, previewWanted(priced)!, preview)
}

const legs = (pending: PendingOpen) => openLegs(pending).map((leg) => [leg.kind, leg.price])

describe('the starting legs', () => {
  test('asks for the Open with no quantity and no typed leg', () => {
    expect(previewWanted(open())).toEqual({ symbol: 'SPY', side: 'long', quantity: null })
  })

  test('are where the settings put them, labelled for the quantity', () => {
    expect(openLegs(previewed()).map((leg) => leg.label)).toEqual([
      'SL 95.00 · −5.0% · −$100',
      'TP 110.00 · +10.0% · +$200 · 2R',
    ])
  })

  test('follow the live entry until dragged', () => {
    expect(legs(syncOpen(previewed(), 200, ACCOUNT))).toEqual([['stop', 190], ['take_profit', 220]])
  })
})

describe('dragging a leg', () => {
  test('snaps it, asks again with its price and sizes the Open anew', () => {
    const dragged = dragLeg(previewed(), 'stop', 96.0041)
    expect(previewWanted(dragged)).toEqual({ symbol: 'SPY', side: 'long', quantity: null, stop_price: 96 })
    expect(openLegs(dragged)[0].label).toBe('SL 96.00 · −4.0% · −$100')
    expect(openLegs(dragged)[1].label).toBe('TP 110.00 · +10.0% · +$250 · 2.5R')
  })

  test('leaves it still while the entry moves', () => {
    const dragged = dragLeg(dragLeg(previewed(), 'stop', 96), 'take_profit', 108)
    expect(previewWanted(dragged)).toMatchObject({ stop_price: 96, take_profit_price: 108 })
    expect(legs(syncOpen(dragged, 101, ACCOUNT))).toEqual([['stop', 96], ['take_profit', 108]])
  })

  test('with ORDER_TP_R the take profit follows the stop until dragged itself', () => {
    const multiple = previewed({ ...PREVIEW, take_profit_percent: null, take_profit_multiple: 2 })
    const stopped = dragLeg(multiple, 'stop', 98)
    expect(legs(stopped)).toEqual([['stop', 98], ['take_profit', 104]])
    const fixed = dragLeg(dragLeg(stopped, 'take_profit', 107), 'stop', 99)
    expect(legs(fixed)).toEqual([['stop', 99], ['take_profit', 107]])
  })
})

// Settings that give no leg, and no Risk: the Budget sizes it
const BARE: OpenPreview = {
  ...PREVIEW,
  stop_loss: null,
  take_profit: null,
  stop_loss_percent: null,
  take_profit_percent: null,
  loss_at_stop: null,
  risk: null,
  sized_by: 'budget',
  caps: null,
}

describe('adding and removing a leg', () => {
  test('offers the legs the settings do not give', () => {
    expect(missingLegs(previewed())).toEqual([])
    expect(missingLegs(previewed(BARE))).toEqual(['stop', 'take_profit'])
    // The backend has not said yet what the settings give
    expect(missingLegs(open())).toEqual([])
  })

  test('adds it at the distance kept, where it stays and can be removed', () => {
    const distances = { ...DEFAULTS, share: { stop: 2, take_profit: 4 } }
    const added = addLeg(addLeg(previewed(BARE, open({ distances })), 'stop'), 'take_profit')
    expect(previewWanted(added)).toMatchObject({ stop_price: 98, take_profit_price: 104 })
    expect(openLegs(added).map((leg) => [leg.price, leg.removable])).toEqual([[98, true], [104, true]])
    expect(legs(syncOpen(added, 101, ACCOUNT))).toEqual([['stop', 98], ['take_profit', 104]])
    expect(missingLegs(added)).toEqual([])
    const removed = removeLeg(added, 'take_profit')
    expect(previewWanted(removed)).toEqual({ symbol: 'SPY', side: 'long', quantity: null, stop_price: 98 })
    expect(legs(removed)).toEqual([['stop', 98]])
  })

  test('a short’s are on the other sides', () => {
    const short = { ...BARE, side: 'short' as const }
    const added = addLeg(addLeg(previewed(short), 'stop'), 'take_profit')
    expect(legs(added)).toEqual([['stop', 105], ['take_profit', 90]])
  })

  test('a leg of the settings cannot be removed, even dragged', () => {
    const dragged = dragLeg(previewed(), 'stop', 96)
    expect(openLegs(dragged)[0].removable).toBe(false)
    expect(removeLeg(dragged, 'stop')).toBe(dragged)
  })

  test('with a Risk and no stop in the settings, the stop is born added', () => {
    const waiting = open({ needsStop: true })
    expect(previewWanted(waiting)).toBeNull()
    const born = syncOpen(waiting, 100, ACCOUNT)
    expect(previewWanted(born)).toEqual({ symbol: 'SPY', side: 'long', quantity: null, stop_price: 95 })
    expect(openLegs(born)).toMatchObject([{ kind: 'stop', price: 95, removable: true }])
    // It doesn't come back once removed
    expect(legs(syncOpen(removeLeg(born, 'stop'), 101, ACCOUNT))).toEqual([])
  })
})

const bar = (pending: PendingOpen, over: Partial<Parameters<typeof openBar>[1]> = {}) =>
  openBar(pending, { account: ACCOUNT, mode: 'paper', quote: null, ...over })

describe('a leg on the wrong side of the entry', () => {
  test('turns red, blocks Transmit saying why and is not asked about', () => {
    const wrong = dragLeg(previewed(), 'stop', 101)
    expect(openLegs(wrong)[0].refusal).toBe('Stop $101.00 must be below the entry $100.00 for a long')
    expect(bar(wrong)).toMatchObject({ disabled: true, reason: 'Stop $101.00 must be below the entry $100.00 for a long' })
    expect(previewWanted(wrong)).toBeNull()
    const target = dragLeg(previewed({ ...PREVIEW, side: 'short', stop_loss: 105, take_profit: 90 }), 'take_profit', 100)
    expect(openLegs(target)[1].refusal).toBe('Take profit $100.00 must be below the entry $100.00 for a short')
  })

  test('the entry passing a dragged stop does too, and the way back asks nothing new', () => {
    const dragged = dragLeg(previewed(), 'stop', 99)
    const confirmed = withPreview(dragged, previewWanted(dragged)!, { ...PREVIEW, stop_price: 99, quantity: 100 })
    expect(bar(syncOpen(confirmed, 98, ACCOUNT)).disabled).toBe(true)
    expect(bar(syncOpen(confirmed, 100, ACCOUNT))).toMatchObject({ disabled: false, reason: null })
  })
})

describe('the bar', () => {
  test('says what would be sent', () => {
    const quote = { symbol: 'SPY', con_id: null, bid: 99.98, ask: 100, last: 100, mid: 99.99, subscribed: true, stale: false }
    expect(bar(previewed({ ...PREVIEW, caps: { budget: 1500, buying_power: null } }), { quote })).toEqual({
      mode: 'paper',
      quantity: '15',
      typed: false,
      cost: '$1,500.00',
      risk: '$100.00 (1%) · $5.00/share',
      cap: 'capped by Budget',
      bidAsk: { bid: '$99.98', ask: '$100.00', spread: '$0.02 (0.02%)' },
      session: null,
      label: 'Transmit',
      disabled: false,
      sending: false,
      reason: null,
    })
  })

  test('warns out of regular hours', () => {
    const pre = previewed({ ...PREVIEW, session: 'pre', outside_rth_offset: 0.5 })
    expect(bar(pre).session).toMatch(/^Pre-market: sent as limits/)
  })

  test('waits for the preview of what is there now', () => {
    expect(bar(open())).toMatchObject({ disabled: true, reason: 'Checking…', quantity: null, cost: null })
    const dragged = dragLeg(previewed(), 'stop', 96)
    // Sized while dragging, the backend still to confirm
    expect(bar(dragged)).toMatchObject({ quantity: '25', cost: '$2,500.00', disabled: true, reason: 'Checking…' })
    const late = withPreview(dragged, previewWanted(previewed())!, PREVIEW)
    expect(late).toBe(dragged)
  })

  test('shows the backend’s refusal', () => {
    const priced = syncOpen(open(), 100, ACCOUNT)
    const refused = previewFailed(priced, previewWanted(priced)!, 'Daily Loss Limit reached')
    expect(bar(refused)).toMatchObject({ disabled: true, reason: 'Daily Loss Limit reached' })
  })

  test('says why the live entry spoils it', () => {
    const budget = previewed({ ...PREVIEW, cap: { by: 'budget', dollars: 150 }, caps: { budget: 150, buying_power: null }, quantity: 1 })
    expect(bar(syncOpen(budget, 160, ACCOUNT)).reason).toBe('Budget $150.00 can\'t afford one share at $160.00')
  })

  test('needs IB and the account’s mode', () => {
    expect(bar(previewed(), { account: null }).reason).toBe('IB is not connected')
    expect(bar(previewed(), { mode: null }).reason).toBe('Account mode (PAPER / LIVE) unknown: wait for the account')
  })
})

describe('Transmit', () => {
  const click = (pending: PendingOpen, at: number, mode: 'paper' | 'live' = 'paper', detail = 1) =>
    transmit(pending, ACCOUNT, mode, { at, detail })

  test('PAPER sends on one click, what was last previewed', () => {
    const dragged = dragLeg(dragLeg(previewed(), 'stop', 96), 'take_profit', 108)
    const confirmed = withPreview(dragged, previewWanted(dragged)!, PREVIEW)
    const { pending, send } = click(confirmed, 0)
    expect(send).toEqual({ symbol: 'SPY', side: 'long', quantity: null, stop_price: 96, take_profit_price: 108 })
    expect(pending.sending).toBe(true)
    expect(bar(pending)).toMatchObject({ disabled: true, sending: true, reason: null })
    expect(dragLeg(pending, 'stop', 90)).toBe(pending)
    expect(syncOpen(pending, 101, ACCOUNT)).toBe(pending)
    expect(click(pending, 1).send).toBeNull()
  })

  test('LIVE takes a second click, neither a double one nor too soon or late', () => {
    const first = click(previewed(), 1000, 'live')
    expect(first.send).toBeNull()
    expect(bar(first.pending, { mode: 'live' }).label).toBe('Confirm LIVE')
    expect(click(first.pending, 1200, 'live').send).toBeNull()
    expect(click(first.pending, 2000, 'live', 2).send).toBeNull()
    expect(click(first.pending, 7000, 'live').send).toBeNull()
    expect(click(first.pending, 2000, 'live').send).not.toBeNull()
  })

  test('the shortcut sends in LIVE at once, but nothing Transmit is off for', () => {
    const key = (pending: PendingOpen, account = ACCOUNT) =>
      transmit(pending, account, 'live', { at: 1000, detail: 1, confirmed: true })
    const { pending, send } = key(previewed())
    expect(send).not.toBeNull()
    expect(pending).toMatchObject({ sending: true, confirming: null })
    expect(key(pending).send).toBeNull()
    // Not previewed yet since the drag
    expect(key(dragLeg(previewed(), 'stop', 96)).send).toBeNull()
    expect(key(previewed(), { ...ACCOUNT, stale: true } as AccountMessage).send).toBeNull()
  })

  test('LIVE asks again after a drag, a red leg or IB lost', () => {
    const armed = click(previewed(), 1000, 'live').pending
    expect(dragLeg(armed, 'stop', 96).confirming).toBeNull()
    // A dragged stop the entry then passes
    const dragged = dragLeg(previewed(), 'stop', 96)
    const held = click(withPreview(dragged, previewWanted(dragged)!, PREVIEW), 1000, 'live').pending
    expect(held.confirming).toBe(1000)
    expect(syncOpen(held, 90, ACCOUNT).confirming).toBeNull()
    expect(syncOpen(armed, 100, { ...ACCOUNT, stale: true } as AccountMessage).confirming).toBeNull()
  })

  test('a refusal leaves the pending Open there', () => {
    const { pending } = click(previewed(), 0)
    expect(sendFailed(pending)).toMatchObject({ sending: false, confirming: null })
    expect(openFailureNotice(pending, 'IB said no')).toBe('Couldn\'t Open LONG SPY: IB said no')
  })
})

describe('where it is, and when it is discarded', () => {
  const ticker = { contract: null, symbol: 'SPY', session: null }
  const placed = { pending: previewed(), chart: 0, arrived: true }
  const settle = (shown: ChartShown | null, from = placed) => settlePlacedOpen(from, 100, ACCOUNT, shown, '')

  test('stays while its chart shows the ticker’s latest session', () => {
    expect(settle(ticker)).toBe(placed)
    expect(drawnOn(instrumentOf(placed.pending), { conId: null, symbol: 'SPY', linesShown: true })).toBe(true)
  })

  test('goes with its chart, its instrument or its session', () => {
    expect(settle(null)).toBeNull()
    expect(settle({ ...ticker, symbol: 'QQQ' })).toBeNull()
    expect(settle({ ...ticker, session: '2026-12-15' })).toBeNull()
    expect(settle({ ...ticker, contract: { conId: 7 } })).toBeNull()
  })

  test('waits for a chart asked to load the ticker’s latest session', () => {
    const from = { ...ticker, session: '2026-12-15' }
    const loading = { ...placed, arrived: false, from }
    expect(settle(from, loading)).toBe(loading)
    expect(settle(ticker, loading)).toMatchObject({ arrived: true })
    expect(settle({ ...ticker, symbol: 'QQQ' }, loading)).toBeNull()
  })

  test('keeps the price and LIVE’s state up to date there', () => {
    expect(settlePlacedOpen(placed, 101, ACCOUNT, ticker, '')?.pending.price).toBe(101)
  })

  test('✕ and Escape discard it, unless it is being sent', () => {
    expect(discardOpen(placed.pending)).toBeNull()
    const sending = transmit(placed.pending, ACCOUNT, 'paper', { at: 0, detail: 1 }).pending
    expect(discardOpen(sending)).toBe(sending)
    expect(settle(null, { ...placed, pending: sending })).not.toBeNull()
  })
})

describe('the setting', () => {
  test('opens on the chart only when it says chart', () => {
    expect(openTicketOf({ order_ticket: 'chart' }).onChart).toBe(true)
    expect(openTicketOf({ order_ticket: 'dialog' }).onChart).toBe(false)
    expect(openTicketOf({}).onChart).toBe(false)
  })

  test('the stop is born added when the Risk sizes and no stop is set', () => {
    const needsStop = (order_risk_percent: number | null, order_sl_percent: number | null) =>
      openTicketOf({ order_risk_percent, order_sl_percent }).needsStop
    expect(needsStop(1, null)).toBe(true)
    // A stop of 0% is none
    expect(needsStop(1, 0)).toBe(true)
    expect(needsStop(1, 5)).toBe(false)
    expect(needsStop(null, null)).toBe(false)
  })
})

describe('what its chart draws', () => {
  test('the entry and the legs', () => {
    expect(openDrawn(previewed())).toMatchObject({
      average: 100,
      zones: true,
      sending: false,
      legs: [{ kind: 'stop', price: 95 }, { kind: 'take_profit', price: 110 }],
    })
  })

  test('nothing until there is an entry', () => {
    expect(openDrawn(open())).toBeNull()
    expect(openDrawn(syncOpen(open(), 100, ACCOUNT))).toMatchObject({ average: 100, legs: [] })
  })
})

test('LIVE’s first click expires', () => {
  const armed = transmit(previewed(), ACCOUNT, 'live', { at: 0, detail: 1 }).pending
  expect(armed.confirming).toBe(0)
  expect(disarmOpen(armed).confirming).toBeNull()
})

test('a leg held at a price is drawn there, added if there is none', () => {
  expect(legs(legAt(previewed(), 'stop', 96))).toEqual([['stop', 96], ['take_profit', 110]])
  expect(legs(legAt(previewed(BARE), 'take_profit', 107))).toEqual([['take_profit', 107]])
})

describe('a preview known to be outdated', () => {
  const arm = (pending: PendingOpen) => transmit(pending, ACCOUNT, 'live', { at: 0, detail: 1 }).pending
  const answer = (pending: PendingOpen, preview: OpenPreview) => withPreview(pending, previewWanted(pending)!, preview)

  test('blocks Transmit when what it was asked under changes, until answered anew', () => {
    const changed = syncOpen(arm(previewed()), 100, ACCOUNT, 'post')
    expect(changed.confirming).toBeNull()
    // Still drawn and sized meanwhile
    expect(bar(changed)).toMatchObject({ disabled: true, reason: 'Checking…', quantity: '20' })
    expect(bar(answer(changed, PREVIEW))).toMatchObject({ disabled: false, reason: null })
  })

  test('does not take an answer asked before the change', () => {
    const changed = syncOpen(previewed(), 100, ACCOUNT, 'post')
    expect(withPreview(changed, previewWanted(changed)!, PREVIEW, '')).toBe(changed)
    expect(previewFailed(changed, previewWanted(changed)!, 'no', '')).toBe(changed)
  })

  test('is what there is once IB is back', () => {
    const lost = syncOpen(previewed(), 100, { ...ACCOUNT, stale: true } as AccountMessage)
    expect(bar(syncOpen(lost, 100, ACCOUNT))).toMatchObject({ disabled: true, reason: 'Checking…' })
  })

  test('is what there is after a refused send', () => {
    const { pending } = transmit(previewed(), ACCOUNT, 'paper', { at: 0, detail: 1 })
    expect(bar(sendFailed(pending))).toMatchObject({ disabled: true, reason: 'Checking…' })
  })

  test('never sends again one that was sent, or may have been, for all it is previewed or changed', () => {
    const { pending } = transmit(previewed(), ACCOUNT, 'paper', { at: 0, detail: 1 })
    const sent = sendFailed(pending, 'the position is OPEN')
    expect(bar(sent)).toMatchObject({ disabled: true, reason: 'the position is OPEN' })
    const again = answer(setQuantity(sent, 3), PREVIEW)
    expect(bar(again)).toMatchObject({ disabled: true, reason: 'the position is OPEN' })
    expect(transmit(again, ACCOUNT, 'paper', { at: 0, detail: 1 }).send).toBeNull()
    expect(discardOpen(again)).toBeNull()
  })

  test('a chart settling it carries the change', () => {
    const placed = { pending: previewed(), chart: 0, arrived: true }
    const ticker = { contract: null, symbol: 'SPY', session: null }
    const settled = settlePlacedOpen(placed, 100, ACCOUNT, ticker, 'post')
    expect(bar(settled!.pending).reason).toBe('Checking…')
  })

  test('a refresh disarms LIVE only if the quantity or a leg changed', () => {
    const armed = arm(previewed())
    expect(answer(armed, PREVIEW).confirming).toBe(0)
    expect(answer(armed, { ...PREVIEW, risk: { dollars: 50, percent: 1 } }).confirming).toBeNull()
    expect(answer(armed, { ...PREVIEW, take_profit_percent: 8, take_profit: 108 }).confirming).toBeNull()
  })
})

describe('asking for the preview', () => {
  test('asks now, then every so often, a refusal included, until stopped', async () => {
    vi.useFakeTimers()
    const heard: unknown[] = []
    const answers = [() => Promise.reject<OpenPreview>('no'), () => Promise.resolve(PREVIEW)]
    let asked = 0
    const stop = pollPreview(
      () => answers[Math.min(asked++, 1)](),
      (preview) => heard.push(preview),
      (failure) => heard.push(failure),
      1000,
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(heard).toEqual(['no'])
    await vi.advanceTimersByTimeAsync(1000)
    expect(heard).toEqual(['no', PREVIEW])
    stop()
    await vi.advanceTimersByTimeAsync(5000)
    expect(asked).toBe(2)
    vi.useRealTimers()
  })

  test('hears nothing answered after being stopped', async () => {
    const heard: unknown[] = []
    pollPreview(() => Promise.resolve(PREVIEW), (preview) => heard.push(preview), () => {})()
    await Promise.resolve()
    expect(heard).toEqual([])
  })
})

test('starting again on the symbol already quoted keeps its quote, which no tick may resend', () => {
  const quote = { symbol: 'SPY', con_id: null, bid: 99, ask: 100, last: 100, mid: 99.5, subscribed: true, stale: false }
  expect(quoteAfterStart(quote, 'SPY', 'SPY')).toBe(quote)
  // Another watch, or none: the backend sends the quote again
  expect(quoteAfterStart(quote, 'QQQ', 'SPY')).toBeNull()
  expect(quoteAfterStart(quote, null, 'SPY')).toBeNull()
})

describe('a quantity typed on the chart', () => {
  // Previewed, quoted at the previewed entry
  const ready = () => {
    const quoted = syncOpen(open(), 100, ACCOUNT)
    return withPreview(quoted, previewWanted(quoted)!, PREVIEW)
  }
  const answer = (pending: PendingOpen, quantity: number) =>
    withPreview(pending, previewWanted(pending)!, { ...PREVIEW, quantity, sized_by: 'typed' })
  const bar = (pending: PendingOpen) => openBar(pending, { account: ACCOUNT, mode: 'paper', quote: null })

  test('is shown at once, asked for, and Transmit waits for its preview', () => {
    const typed = setQuantity(ready(), 7)
    expect(previewWanted(typed)).toMatchObject({ quantity: 7 })
    expect(bar(typed)).toMatchObject({ quantity: '7', typed: true, cost: '$700.00', reason: 'Checking…' })
    expect(openLegs(typed)[0].result).toBe(-35)
  })

  test('is what Transmit sends, and the Risk no longer moves it', () => {
    const typed = answer(setQuantity(ready(), 7), 7)
    const dragged = answer(dragLeg(typed, 'stop', 90), 7)
    expect(bar(dragged)).toMatchObject({ quantity: '7', disabled: false, cap: null })
    expect(transmit(dragged, ACCOUNT, 'paper', { at: 0, detail: 1 }).send).toMatchObject({ quantity: 7 })
  })

  test('blank goes back to the automatic one', () => {
    const auto = setQuantity(answer(setQuantity(ready(), 7), 7), null)
    expect(previewWanted(auto)).toMatchObject({ quantity: null })
    expect(bar(auto)).toMatchObject({ typed: false, reason: 'Checking…' })
    expect(bar(withPreview(auto, previewWanted(auto)!, PREVIEW))).toMatchObject({ quantity: '20', disabled: false })
  })

  test('asks LIVE for its first click again, and nothing changes it while sending', () => {
    const armed = transmit(ready(), ACCOUNT, 'live', { at: 0, detail: 1 }).pending
    expect(armed.confirming).toBe(0)
    expect(setQuantity(armed, 7).confirming).toBeNull()
    const sending = transmit(ready(), ACCOUNT, 'paper', { at: 0, detail: 1 }).pending
    expect(setQuantity(sending, 7)).toBe(sending)
    const same = ready()
    expect(setQuantity(same, null)).toBe(same)
  })
})

describe('a pending Open of an index future (spec 72)', () => {
  // MNQ: tick 0.25, $2 a point; settings: stop 0.15%, target 0.30%, a Risk of $500 capped by the Budget
  const FUTURE: OpenPreview = {
    ...PREVIEW,
    symbol: 'MNQ1!',
    entry: 25000,
    quantity: 1,
    cost: 50000,
    notional: 50000,
    stop_loss: 24960,
    take_profit: 25080,
    stop_loss_percent: 0.16,
    take_profit_percent: 0.32,
    tick: 0.25,
    loss_at_stop: 80,
    loss_per_contract: 80,
    risk: { dollars: 500, percent: 1 },
    sized_by: 'risk',
    cap: { by: 'budget', dollars: 10000 },
    caps: { budget: 10000, available_funds: 50000 },
    future: { root: 'MNQ', contract_month: '202703', multiplier: 2 },
    margin: 9600,
    margin_per_contract: 9600,
    commission: 1.22,
    commission_per_contract: 1.22,
  }
  const MNQ = { month: '202703', tick: 0.25 }
  const futureOpen = (over: Partial<Parameters<typeof newPendingOpen>[0]> = {}) =>
    open({ symbol: 'MNQ1!', ...over })
  // Its chart has said the month and the tick
  const onFuture = (pending: PendingOpen, preview: OpenPreview = FUTURE) =>
    previewed(preview, { ...pending, month: pending.month ?? MNQ.month, tick: MNQ.tick })

  test('labels its legs in points and dollars, by the multiplier', () => {
    expect(openLegs(onFuture(futureOpen())).map((leg) => leg.label)).toEqual([
      'SL 24,960.00 · −40.00 pts · −$80',
      'TP 25,080.00 · +80.00 pts · +$160 · 2R',
    ])
  })

  test('drags a leg on the preview’s tick and sizes it again with both caps', () => {
    const wide = { ...FUTURE, caps: { budget: 100000, available_funds: 30000 }, cap: null }
    const dragged = dragLeg(onFuture(futureOpen(), wide), 'stop', 24950.1)
    expect(dragged.typed).toEqual({ stop: 24950 })
    // $500 / (50 pts × $2) = 5, the available funds pay for 3
    expect(openBar(dragged, { account: ACCOUNT, mode: 'paper', quote: null })).toMatchObject({
      quantity: '3',
      cap: 'capped by available funds',
      future: { margin: '$28,800.00' },
      disabled: true,
      reason: 'Checking…',
    })
  })

  test('the bar says what it ties up and controls, what it loses and how far past the Risk', () => {
    const typed = setQuantity(onFuture(futureOpen()), 10)
    expect(openBar(typed, { account: ACCOUNT, mode: 'paper', quote: null })).toMatchObject({
      cost: null,
      future: {
        month: 'Mar27',
        margin: '$96,000.00',
        notional: '$500,000.00',
        loss: '$800.00 + about $12.20 in commissions',
        overRisk: '$800.00: 1.6× your Risk',
      },
      risk: '$500.00 (1%) · 40.00 pts = $80.00/contract',
    })
  })

  test('with no stop in the settings it is born with one at the futures’ distance, which stays', () => {
    const born = syncOpen({ ...futureOpen({ needsStop: true }), tick: MNQ.tick }, 25000, ACCOUNT)
    // 0.15% of 25,000 is 37.5 points
    expect(born.typed).toEqual({ stop: 24962.5 })
    expect(openLegs(born)[0].removable).toBe(false)
    expect(removeLeg(born, 'stop')).toBe(born)
    expect(dragLeg(born, 'stop', 24900).typed).toEqual({ stop: 24900 })
  })

  test('adds a take profit at the futures’ distance, which can be removed', () => {
    const none = { ...FUTURE, take_profit: null, take_profit_percent: null }
    const added = addLeg(onFuture(futureOpen(), none), 'take_profit')
    expect(added.typed).toEqual({ take_profit: 25075 })
    expect(openLegs(added).at(-1)!.removable).toBe(true)
  })

  test('waits for the chart’s tick before adding the stop', () => {
    const waiting = syncOpen(futureOpen({ needsStop: true }), 25000, ACCOUNT)
    expect(waiting.typed).toEqual({})
    expect(previewWanted(waiting)).toBeNull()
  })

  test('takes the month and the tick from its chart, and is dropped when the future rolls', () => {
    const shown: ChartShown = { contract: null, symbol: 'MNQ1!', session: null, future: MNQ }
    const placed = { pending: futureOpen(), chart: 0, arrived: true }
    const settled = settlePlacedOpen(placed, 25000, ACCOUNT, shown, '')!
    expect([settled.pending.month, settled.pending.tick]).toEqual(['202703', 0.25])
    // The chart still loading what IB lists changes nothing
    expect(settlePlacedOpen(settled, 25000, ACCOUNT, { ...shown, future: null }, '')).not.toBeNull()
    expect(settlePlacedOpen(settled, 25000, ACCOUNT, { ...shown, future: { ...MNQ, month: '202706' } }, '')).toBeNull()
  })

  test('names the month its chart draws, and waits until the chart says it', () => {
    expect(previewWanted({ ...futureOpen(), month: '202703' })).toMatchObject({ contract_month: '202703' })
    const unsaid = previewed(FUTURE, futureOpen())
    expect(openBar(unsaid, { account: ACCOUNT, mode: 'paper', quote: null })).toMatchObject({
      disabled: true,
      reason: 'Waiting for the chart’s contract month',
    })
  })

  test('with no quote to put the born stop at, asks all the same and says why it can’t', () => {
    const born = futureOpen({ needsStop: true })
    const asked = previewWanted(born)!
    expect(asked).toEqual({ symbol: 'MNQ1!', side: 'long', quantity: null })
    const refused = previewFailed(born, asked, 'No price available for MNQ1!; order not sent')
    expect(openBar(refused, { account: ACCOUNT, mode: 'paper', quote: null }).reason).toBe(
      'No price available for MNQ1!; order not sent',
    )
  })

  test('goes on the chart by the futures’ own setting, always with a stop', () => {
    const settings = { order_ticket: 'dialog', fut_order_ticket: 'chart' }
    expect(openTicketOf(settings, true)).toEqual({ onChart: true, needsStop: true })
    expect(openTicketOf({ ...settings, fut_sl_percent: 0.15 }, true)).toEqual({ onChart: true, needsStop: false })
    expect(openTicketOf(settings, false).onChart).toBe(false)
  })
})
