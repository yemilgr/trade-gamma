// The trading companion's page side (spec 57, ADR 0024): the market briefing
// it is asked to judge, built here since the candle levels and walls are only
// worked out in the page (as in ADR 0023), and its cards: recommendations and
// replies, those the journal holds among them. Pure but for loadCompanionPanel
// and saveCompanionPanel.

import { alertGex, alerting, candleLevels, sideAt } from './alerts.ts'
import { S4_MINUTE, type Invalidation } from './detectors.ts'
import type { Drawing } from './drawings.ts'
import { atr, openingRange, premarketLevels, rvol, type OrMinutes, type Segment } from './indicators.ts'
import type { Interval } from './interval.ts'
import { walls, type WallOptions } from './liquidity.ts'
import type { LoadedState } from './loaded.ts'
import { sessionAt, type Hours } from './marketStatus.ts'
import { prefs } from './prefs.ts'
import { priceText } from './priceText.ts'
import { regularCandles } from './premarket.ts'
import { candleEnd, clockET, clockOf, dateET, minuteET, timeET } from './time.ts'
import type { BookSample, Candle, Metric, MetricProfile } from './types.ts'
import type { ConnectionStatus } from './ws.ts'

export type Recommendation = {
  action: 'Wait' | 'Open Long' | 'Open Short' | 'Take partial' | 'Close' | 'Move stop'
  entry: number | null
  stop: number | null
  target: number | null
  // Words alone on a journal row from before it was data; null with no price condition
  invalidation: Invalidation | string | null
  rule: string
  confidence: 'low' | 'medium' | 'high'
  why: string
  // The contract of the holding it is about; none for an entry
  holding?: string | null
}

// What every card has: of a ticker, at a time (ms) and at its price then
type Shown = {
  id: string
  symbol: string
  time: number
  // None for a ticker on no chart that has no shares held
  price: number | null
  // Over a price more than a minute old
  stale: boolean
}

// Which of the stop and the target the price touched first, as the journal says
export type Touched = 'target' | 'stop' | 'both' | 'neither'

/** What it saved (positive) or cost at 60 minutes, in R or, with no stop to measure by, in ATR. */
export type Management = { saved: number; atr: boolean; option: boolean }

/**
 * A recommendation as the backend gives it: id is its place in the journal. Past
 * 1, times says it repeats one already made (spec 70): the rest says when it was
 * last said and first (ms), and the price then.
 */
export type Recorded = Recommendation & {
  id?: number | null
  times?: number
  last_time?: number | null
  since?: number | null
  price_then?: number | null
}

export type RecommendationCard = Shown &
  Recommendation & {
    kind: 'recommendation'
    // The ticker was on no chart: judged from the holdings alone
    accountOnly: boolean
    // None if it couldn't be recorded: it can't be marked then
    journalId: number | null
    useful: boolean | null
    firstTouch: Touched | null
    // What an action on a holding saved against keeping it, once measured
    management: Management | null
    // How many times it has been said, and when last (ms); its time is the first
    times: number
    lastTime: number
  }

/** A recommendation as the journal holds it. */
export type JournalRow = Recommendation & {
  id: number
  symbol: string
  // ms
  time: number
  price: number | null
  stale: boolean
  account_only: boolean
  first_touch: Touched | null
  useful: boolean | null
  management_60: number | null
  management_atr: boolean | null
  // Whether the holding the action was on is an option
  held_option: boolean | null
  times: number
  // ms; null while said once
  last_time: number | null
}

/** A reply in words: to a question (title), or the pre-market brief. */
export type ReplyCard = Shown & { kind: 'reply'; title: string; text: string; question: boolean }

export type Card = RecommendationCard | ReplyCard

// What of a GEX profile goes in the briefing
type GexProfile = {
  ts: string
  session_date: string
  expirations: readonly { expected_move: number | null }[]
  metrics: Record<Metric, Pick<MetricProfile, 'zero_gamma' | 'majors'> & { net_gex: { total: number } }>
}

/** What a ticker's briefing is built from: its source chart's data. */
export type BriefingSource = {
  symbol: string
  interval: Interval
  candles: readonly Candle[]
  // The ticker's daily candles, for the ATR (a 1d chart's are its candles)
  daily: readonly Candle[]
  // Its last live price; null with none heard
  price: number | null
  // Whether the chart shows an opening range, and of how many minutes
  orShown: boolean
  orMinutes: OrMinutes
  // Its live GEX profile, the chart's metric and latest session, and the tickers loaded
  profile: GexProfile | null
  metric: Metric
  latestSession: string
  loaded: LoadedState
  // Its book's samples, recorded plus live; null with none
  samples: readonly BookSample[] | null
  wallOptions: WallOptions
  // Its drawings; undefined until they load
  drawings: readonly Drawing[] | undefined
  // The day's cards, the newest first
  previous: readonly Card[]
}

const CANDLES = 60
const DEFAULT_RANGE: OrMinutes = 15
const STALE_GEX_MINUTES = 5
const STALE_BOOK_SECONDS = 60
const PREVIOUS = 5

const NO_LEVEL_SWITCHES = {
  zeroGamma: false,
  majors: false,
  lines: false,
  walls: false,
  wallsGone: false,
  rvol: false,
  premarketRange: false,
}

const round4 = (value: number) => Math.round(value * 10_000) / 10_000

const candleRow = ({ time, open, high, low, close, volume }: Candle) =>
  `${dateET(new Date(time * 1000)).slice(5)} ${timeET(time)},${open},${high},${low},${close},${volume ?? ''}`

// The ticker's last said recommendations, of the cards
function previousOf(cards: readonly Card[], symbol: string) {
  return cards
    .flatMap((card) => (card.kind === 'recommendation' && card.symbol === symbol ? [card] : []))
    .sort((a, b) => b.lastTime - a.lastTime)
    .slice(0, PREVIOUS)
    .map((card) => ({
      time: `${timeET(card.time / 1000)} ET`,
      price: card.price,
      action: card.action,
      entry: card.entry,
      stop: card.stop,
      target: card.target,
      invalidation: card.invalidation,
      rule: card.rule,
      confidence: card.confidence,
      why: card.why,
      holding: card.holding ?? null,
      repeated: card.times - 1,
    }))
}

// The high and low of the last regular session before today (ET)
function previousDay(candles: readonly Candle[], today: string) {
  const dayOf = (candle: Candle) => dateET(new Date(candle.time * 1000))
  const earlier = regularCandles(candles).filter((candle) => dayOf(candle) < today)
  const last = earlier.at(-1)
  if (!last) return null
  const day = earlier.filter((candle) => dayOf(candle) === dayOf(last))
  return {
    high: Math.max(...day.map((candle) => candle.high)),
    low: Math.min(...day.map((candle) => candle.low)),
    close: last.close,
  }
}

/**
 * The market briefing of a ticker at now (ms). What it lacks, or has stale, is
 * said in missing: nothing is left out in silence. For the pre-market brief
 * (premarket) an earlier session's GEX is wanted. The holdings the backend adds.
 */
export function buildBriefing(
  source: BriefingSource,
  now: number,
  {
    premarket = false,
    wokenBy = premarket ? 'the user asked (Pre-market brief)' : 'the user asked (Analyze now)',
  }: { premarket?: boolean; wokenBy?: string } = {},
) {
  const { symbol, interval, candles, profile, samples, drawings } = source
  const missing: string[] = []
  const price = source.price ?? candles.at(-1)?.close ?? null
  if (source.price === null) missing.push("Live price: none, the price is the last candle's close")
  // A candle is forming until it ends: a daily one, all day
  const forming = (candle: Candle) => candleEnd(candle.time, interval) * 1000 > now

  const minutes = source.orShown ? source.orMinutes : DEFAULT_RANGE
  const levelsOf = new Map(
    candleLevels(
      { ...NO_LEVEL_SWITCHES, vwap: true, openingRange: true, previousDay: true },
      { candles, interval, orMinutes: minutes },
      now,
    ).map((level) => [level.name, round4(level.price)]),
  )
  const level = (name: string) => levelsOf.get(name) ?? null
  const today = dateET(new Date(now))
  const before = previousDay(candles, today)
  // Not from candleLevels, which holds them back until the open: the pre-market brief wants them as they are
  const premarketRange = premarketLevels(candles)
  const ofToday = (segments: Segment[]) => {
    const last = segments.at(-1)?.at(-1)
    return last && dateET(new Date(last.time * 1000)) === today ? round4(last.value) : null
  }
  const premarketHigh = ofToday(premarketRange.pmh)

  // Before the open the last session's levels are the ones to plan by
  const latest = premarket ? '' : source.latestSession
  const gex = alertGex({ symbol, interval }, profile, source.metric, latest, source.loaded)
  let gexLevels = null
  if (gex) {
    const { zero_gamma, majors, net_gex } = gex.profile.metrics[gex.metric]
    gexLevels = {
      metric: gex.metric,
      zero_gamma,
      major_positive: majors[0]?.positive ?? null,
      major_negative: majors[0]?.negative ?? null,
      net_gex: net_gex.total,
    }
    const age = Math.floor((now - Date.parse(gex.profile.ts)) / 60_000)
    if (premarket && gex.profile.session_date < today) missing.push(`GEX is the ${gex.profile.session_date} session's`)
    else if (age >= STALE_GEX_MINUTES) missing.push(`GEX is stale: ${age} minutes old`)
    if (gex.profile.expirations[0]?.expected_move == null) missing.push('Expected move: not available')
  } else {
    const why = interval === '1d' ? 'not on a daily chart' : profile ? "only an earlier session's" : 'not loaded'
    missing.push(`GEX: ${why}`)
  }

  let bookWalls = null
  const last = samples?.at(-1)
  const silent = last ? Math.round(now / 1000 - last.time) : null
  if (!samples || silent === null) {
    missing.push('Liquidity walls: not loaded')
  } else if (silent > STALE_BOOK_SECONDS) {
    missing.push(`Liquidity walls: stale, no book for ${silent} s`)
  } else {
    bookWalls = walls(samples, source.wallOptions)
      .filter((wall) => wall.alive)
      .map((wall) => ({
        side: sideAt(samples, wall.price),
        price: wall.price,
        size: wall.size,
        minutes: Math.floor((wall.end - wall.start) / 60),
      }))
  }

  const volumes = new Map((rvol(candles)[0] ?? []).map((point) => [point.time, round4(point.value)]))
  const newest = candles.at(-1)
  const open = newest && forming(newest) ? newest : undefined
  const closed = candles.at(open ? -2 : -1)
  const relativeVolume = {
    last_closed: (closed && volumes.get(closed.time)) ?? null,
    forming: (open && volumes.get(open.time)) ?? null,
  }
  if (relativeVolume.last_closed === null) missing.push('RVOL of the last closed candle: not available')

  const range = atr(interval === '1d' ? candles : source.daily, candles)
  if (level('VWAP') === null) missing.push('VWAP: not available')
  if (level('ORH') === null) {
    const { status } = openingRange(candles, minutes, interval)
    const why =
      status.state === 'not-divisible'
        ? `doesn't fit ${interval} candles`
        : status.state === 'forming'
          ? `forming until ${status.until} ET`
          : 'not available'
    missing.push(`Opening range (${minutes}m): ${why}`)
  }
  const previousHigh = level('PDH') ?? before?.high ?? null
  const previousLow = level('PDL') ?? before?.low ?? null
  if (!before) missing.push('Previous close: not available')
  if (previousHigh === null) missing.push("Previous day's high and low: not available")
  if (premarketHigh === null) missing.push('Pre-market high and low: not available')
  if (range === null) missing.push('ATR: needs 15 daily candles')
  if (drawings === undefined) missing.push('Drawings: not loaded')

  return {
    symbol,
    price,
    time: `${timeET(now / 1000)} ET`,
    interval,
    woken_by: wokenBy,
    candles: candles.slice(-CANDLES).map((one) => candleRow(one) + (forming(one) ? ',forming' : '')),
    gex: gexLevels,
    levels: {
      vwap: level('VWAP'),
      opening_range:
        level('ORH') === null ? null : { minutes, high: level('ORH'), low: level('ORL') },
      previous_day_high: previousHigh,
      previous_day_low: previousLow,
      previous_close: before?.close ?? null,
      premarket_high: premarketHigh,
      premarket_low: ofToday(premarketRange.pml),
      atr: range === null ? null : round4(range),
      expected_move: gex?.profile.expirations[0]?.expected_move ?? null,
    },
    rvol: relativeVolume,
    walls: bookWalls,
    horizontal_lines: (drawings ?? []).flatMap((one) => (one.kind === 'hline' ? [one.price] : [])),
    drawn_positions: (drawings ?? []).flatMap((one) =>
      one.kind === 'long' || one.kind === 'short'
        ? [{ kind: one.kind, entry: one.entry, stop: one.stop, target: one.target }]
        : [],
    ),
    previous_recommendations: previousOf(source.previous, symbol),
    missing,
  }
}

/** What is known of a ticker no chart shows live: the backend has its holdings. */
export function accountBriefing(symbol: string, now: number, previous: readonly Card[] = []) {
  return {
    symbol,
    price: null,
    time: `${timeET(now / 1000)} ET`,
    woken_by: '',
    missing: [`Market data: none, ${symbol} is on no live chart; judge from the holdings alone`],
    previous_recommendations: previousOf(previous, symbol),
  }
}

export type Briefing = ReturnType<typeof buildBriefing> | ReturnType<typeof accountBriefing>

type Asked = {
  // Whether a chart shows it live
  hasSource: boolean
  status: ConnectionStatus | null
  hours: Hours | null
  now: number
}

const unready = ({ hasSource, status }: Asked): string | null =>
  !hasSource ? 'The active chart shows no live ticker' : status !== 'active' ? "IB isn't connected" : null

/** Why the active chart's ticker can't be analyzed at now (ms), or null if it can. */
export function analyzeRefusal(asked: Asked): string | null {
  const { status, hours, now } = asked
  return unready(asked) ?? (alerting(status, now, hours) ? null : 'The market is closed')
}

/** Why the pre-market brief can't be asked for at now (ms), or null if it can. */
export function premarketRefusal(asked: Asked): string | null {
  const session = sessionAt(new Date(asked.now), asked.hours)
  return unready(asked) ?? (session === 'open' || session === 'post' ? 'The pre-market brief is for before the open' : null)
}

/** A price as the companion's cards and popups say it. */

let cardsMade = 0

const shownAs = (symbol: string, price: number | null, time: number, stale: boolean): Shown => ({
  id: `${time}-${cardsMade++}`,
  symbol,
  time,
  price,
  stale,
})

/** The cards of what was recommended of symbol at time (ms), when it was at price. */
export function cardsOf(
  symbol: string,
  price: number | null,
  time: number,
  recommendations: readonly Recorded[],
  { stale = false, accountOnly = false } = {},
): RecommendationCard[] {
  return recommendations.map(({ id = null, times = 1, last_time, since, price_then, ...one }) => ({
    ...one,
    // A repeat is the card first made
    ...shownAs(symbol, times > 1 ? (price_then ?? null) : price, since ?? time, stale),
    // The same card as the journal's row, when that comes
    ...(id === null ? {} : { id: journalKey(id) }),
    kind: 'recommendation',
    accountOnly,
    journalId: id,
    useful: null,
    firstTouch: null,
    management: null,
    times,
    lastTime: last_time ?? time,
  }))
}

const journalKey = (id: number) => `journal-${id}`

const measuredOf = ({ management_60, management_atr, held_option }: JournalRow): Management | null =>
  management_60 === null ? null : { saved: management_60, atr: management_atr === true, option: held_option === true }

const cardOfRow = (row: JournalRow): RecommendationCard => {
  const { id, symbol, time, price, stale, account_only, first_touch, useful, times, last_time, ...rest } = row
  const { action, entry, stop, target, invalidation, rule, confidence, why, holding } = rest
  const recommendation = { action, entry, stop, target, invalidation, rule, confidence, why, holding }
  const [card] = cardsOf(symbol, price, time, [{ ...recommendation, id }], { stale, accountOnly: account_only })
  return { ...card, useful, firstTouch: first_touch, management: measuredOf(row), times, lastTime: last_time ?? time }
}

// What a repeat brings to the card already shown; an older one, nothing
function repeated(card: RecommendationCard, times: number, lastTime: number, why: string): RecommendationCard {
  return times > card.times ? { ...card, times, lastTime, why } : card
}

/**
 * The cards with the journal's rows: one already shown takes its mark, outcome
 * and repeats, one not shown (after a reload, or answered to another page) is
 * added. The newest first.
 */
export function withJournal(cards: readonly Card[], rows: readonly JournalRow[]): Card[] {
  const byKey = new Map(rows.map((row) => [journalKey(row.id), row]))
  const shown = cards.map((card) => {
    const row = byKey.get(card.id)
    byKey.delete(card.id)
    if (!row || card.kind !== 'recommendation') return card
    const said = repeated(card, row.times, row.last_time ?? row.time, row.why)
    return { ...said, useful: row.useful, firstTouch: row.first_touch, management: measuredOf(row) }
  })
  return [...shown, ...[...byKey.values()].map(cardOfRow)].sort((a, b) => b.time - a.time)
}

/**
 * The cards with those that just arrived on top; one the journal already brought
 * is replaced. A repeat of a card shown only updates it, where it is.
 */
export function withCards(cards: readonly Card[], added: readonly Card[]): Card[] {
  const shown = new Set(cards.map((card) => card.id))
  const repeats = new Map(
    added.flatMap((card) =>
      card.kind === 'recommendation' && card.times > 1 && shown.has(card.id) ? [[card.id, card] as const] : [],
    ),
  )
  const top = added.filter((card) => !repeats.has(card.id))
  const ids = new Set(top.map((card) => card.id))
  const rest = cards.flatMap((card) => {
    if (ids.has(card.id)) return []
    const again = repeats.get(card.id)
    if (!again || card.kind !== 'recommendation') return [card]
    return [repeated(card, again.times, again.lastTime, again.why)]
  })
  return [...top, ...rest]
}

/** `×9 since 09:42` for a card said more than once; null for any other. */
export function repeatText({ times, time }: RecommendationCard): string | null {
  return times > 1 ? `×${times} since ${timeET(time / 1000)}` : null
}

type Panel = {
  on: boolean
  // The ticker the user's request is about
  asking: string | null
  // The tickers it looks at by itself
  watching: readonly string[]
  // The active chart's ticker, if a chart shows it live
  symbol: string | null
}

/** What the panel says under its buttons, a line at a time. */
export function panelLines({ on, asking, watching, symbol }: Panel): string[] {
  if (!on) return ['Off: nothing is asked']
  return [
    watching.length ? `Watching ${watching.join(', ')} (9:30–16:00 ET)` : 'Watching nothing: no live chart or holding',
    asking !== null
      ? `Analyzing ${asking}…`
      : symbol !== null
        ? `Buttons and questions: ${symbol}`
        : 'The active chart shows no live ticker',
  ]
}

function savedText({ saved, atr }: Pick<Management, 'saved' | 'atr'>): string {
  const amount = Math.abs(saved).toFixed(atr ? 2 : 1)
  if (Number(amount) === 0) return 'no difference'
  return `${saved > 0 ? 'saved' : 'cost'} ${amount}${atr ? ' ATR' : 'R'}`
}

/** What a card says its action saved or cost against keeping the holding; null while not measured. */
export function managementLine({ action, time, management }: RecommendationCard): string | null {
  if (!management) return null
  const line = `${action}: ${savedText(management)}`
  // A stop moved is carried to what it touches, which may be sooner
  if (action === 'Move stop') return line
  const s4 = management.option ? S4_MINUTE.options : S4_MINUTE.shares
  const toS4 = s4 - minuteET(time / 1000)
  return `${line} ${toS4 > 0 && toS4 < 60 ? `by ${clockOf(s4)}` : 'in 60 min'}`
}

/** The day's summary, a line at a time, of its cards; none with no recommendation. */
export function daySummary(cards: readonly Card[]): string[] {
  const recommended = cards.flatMap((card) => (card.kind === 'recommendation' ? [card] : []))
  const count = recommended.length
  if (count === 0) return []
  const touched = (one: Touched) => recommended.filter((card) => card.firstTouch === one).length
  const marked = (useful: boolean) => recommended.filter((card) => card.useful === useful).length
  const both = touched('both')
  const managed = recommended.flatMap((card) => (card.management ? [card.management] : []))
  // R and ATR don't add up
  const totals = [false, true].flatMap((atr) => {
    const saved = managed.filter((one) => one.atr === atr).map((one) => one.saved)
    return saved.length ? [savedText({ saved: saved.reduce((sum, one) => sum + one, 0), atr })] : []
  })
  return [
    `Today: ${count} recommendation${count === 1 ? '' : 's'}`,
    `${touched('target')} target · ${touched('stop')} stop · ${touched('neither')} neither${both ? ` · ${both} both` : ''}`,
    `${marked(true)} useful · ${marked(false)} not useful`,
    ...(managed.length ? [`Management: ${managed.length} · ${totals.join(' · ')}`] : []),
  ]
}

/** A call of the companion as the backend gives it (spec 70), with a card or without. */
export type CompanionCall = {
  id: number
  // ms
  time: number
  symbol: string
  woken_by: string
  // How many recommendation cards it made
  recommendations: number
  // Why, in the model's words; empty for an answer in words or a failed call
  reason: string
  // The cards it only repeated, by their place in the journal
  repeated: number[]
  asked: boolean
  // A question's or the pre-market brief's: its card is the reply
  in_words: boolean
  error: string | null
}

const cardsFrom = (call: CompanionCall) => (call.error !== null ? 0 : call.in_words ? 1 : call.recommendations - call.repeated.length)

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

/** What's said of the day's calls (the newest first): their count, and those with no card; null with none. */
export function callLog(calls: readonly CompanionCall[]) {
  if (!calls.length) return null
  const silent = calls.filter((call) => cardsFrom(call) === 0)
  const cards = calls.reduce((sum, call) => sum + cardsFrom(call), 0)
  return {
    summary: `${counted(calls.length, 'call')} · ${counted(cards, 'card')} · ${silent.length} silent`,
    silent: silent.map((call) => ({
      id: call.id,
      head: `${call.symbol} · ${timeET(call.time / 1000)} ET`,
      wokenBy: call.woken_by,
      reason: call.error !== null ? `Failed: ${call.error}` : call.reason,
    })),
  }
}

export function replyCard(
  symbol: string,
  price: number | null,
  time: number,
  title: string,
  text: string,
  { question = false, stale = false },
): ReplyCard {
  return { ...shownAs(symbol, price, time, stale), kind: 'reply', title, text, question }
}

/** The ticker's last 5 questions and their answers, the oldest first, of the cards (the newest first). */
export function earlierQuestions(cards: readonly Card[], symbol: string) {
  return cards
    .flatMap((card) =>
      card.kind === 'reply' && card.question && card.symbol === symbol
        ? [{ question: card.title, answer: card.text }]
        : [],
    )
    .slice(0, PREVIOUS)
    .reverse()
}

/** The cards of now's day (ET). */
export function todaysCards(cards: readonly Card[], now: number): Card[] {
  const today = dateET(new Date(now))
  return cards.filter((card) => dateET(new Date(card.time)) === today)
}

/** What a card's read-aloud button says, a sentence to each part. */
export function spokenText(card: Card): string {
  const parts =
    card.kind === 'reply'
      ? [card.symbol, card.question ? '' : card.title, card.text]
      : [
          card.symbol,
          card.action,
          card.entry !== null ? `Entry ${priceText(card.entry)}` : '',
          card.stop !== null ? `Stop ${priceText(card.stop)}` : '',
          card.target !== null ? `Target ${priceText(card.target)}` : '',
          card.why,
          invalidationText(card.invalidation) && `Invalid if: ${invalidationText(card.invalidation)}`,
        ]
  const sentence = (part: string) => (/[.!?:]$/.test(part) ? part : `${part}.`)
  return [...parts, card.stale ? 'Stale' : ''].filter(Boolean).map(sentence).join(' ')
}

/** An invalidation in words; '' with no price condition. */
export const invalidationText = (invalidation: Recommendation['invalidation']) =>
  typeof invalidation === 'string' ? invalidation : (invalidation?.label ?? '')

/** How long the newest card is told apart. */
export const FRESH_MS = 30_000

/**
 * The cards that just arrived, at now (ms): the newest's, with any of the same
 * answer, until it is FRESH_MS old. The cards are the newest first.
 */
export function freshCards(cards: readonly Card[], now: number): ReadonlySet<string> {
  const newest = cards[0]?.time
  if (newest === undefined || now >= newest + FRESH_MS) return new Set()
  return new Set(cards.filter((card) => card.time === newest).map((card) => card.id))
}

/**
 * The cards to read aloud by themselves at now (ms), oldest first: those not
 * seen yet and just arrived (within FRESH_MS), so the journal's rows, which
 * load with the page, are not read as if new.
 */
export function newCardsToRead(cards: readonly Card[], seen: ReadonlySet<string>, now: number): Card[] {
  return cards
    .filter((card) => !seen.has(card.id) && now - card.time < FRESH_MS)
    .sort((a, b) => a.time - b.time)
}

type Used = { percent: number; resets_at: number | null } | null

/** What the backend counts: the day's automatic calls and the subscription's usage. */
export type CompanionStatus = {
  automatic_calls: number
  daily_calls: number
  usage: { five_hour: Used; seven_day: Used }
}

export function statusLines({ automatic_calls, daily_calls, usage }: CompanionStatus): string[] {
  const used = [
    usage.five_hour && `${usage.five_hour.percent}% of 5 h`,
    usage.seven_day && `${usage.seven_day.percent}% of the week`,
  ].filter(Boolean)
  return [`${automatic_calls} / ${daily_calls} automatic calls`, ...(used.length ? [`Used: ${used.join(' · ')}`] : [])]
}

// The actions on a holding, and where each one's price is said
const ON_A_HOLDING: Partial<Record<Recommendation['action'], (card: Recommendation) => [string, number | null]>> = {
  'Take partial': ({ target }) => ['at', target],
  'Move stop': ({ stop }) => ['to', stop],
  Close: () => ['', null],
}

/** What pops up of a new recommendation about a holding; null for any other, which stays in the panel. */
export function popupText(card: RecommendationCard): string | null {
  const priceOf = ON_A_HOLDING[card.action]
  if (!priceOf || card.times > 1) return null
  const [word, price] = priceOf(card)
  const at = price === null ? '' : ` ${word} ${priceText(price)}`
  const rule = card.rule && ` (${card.rule})`
  return `${card.symbol}: ${card.action}${at}${rule} · ${clockET(card.time / 1000)} ET${card.stale ? ' · stale' : ''}`
}

const KEY = 'companion'

// The least the panel is wide, and the most of the window
const MIN_WIDTH = 280
const MAX_SHARE = 0.6
const DEFAULT_WIDTH = 320

/** The panel's state kept: whether it's open, how wide, and the voice chosen to read its cards. */
export type CompanionPanelState = { open: boolean; width: number; voice?: string; autoRead?: boolean }

/** A width as the panel can be: whole pixels, at least the least and at most 60 % of the window. */
export function clampCompanionWidth(width: number, windowWidth: number): number {
  const most = Math.max(MIN_WIDTH, Math.floor(windowWidth * MAX_SHARE))
  return Math.max(MIN_WIDTH, Math.min(Math.round(width), most))
}

export function loadCompanionPanel(): CompanionPanelState {
  const value = prefs.get(KEY)
  const kept = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const { width, voice, autoRead } = kept
  return {
    open: kept.open === true,
    width: typeof width === 'number' && Number.isFinite(width) && width > 0 ? width : DEFAULT_WIDTH,
    ...(typeof voice === 'string' && voice ? { voice } : {}),
    ...(autoRead === true ? { autoRead } : {}),
  }
}

export function saveCompanionPanel(state: CompanionPanelState) {
  prefs.set(KEY, { version: 1, ...state })
}
