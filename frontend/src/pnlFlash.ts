// The P&L flash (spec 81): which steps of unrealized P&L, in %, a holding has
// just reached, on its row and its charts. Pure but for keeping its preferences.

import { formatPnlStep, instrumentName, onTickerChart } from './account.ts'
import { prefs } from './prefs.ts'
import type { AccountMessage, PositionRow } from './types.ts'

export const STEP_KINDS = [
  { id: 'options', name: 'Options steps (%)' },
  { id: 'shares', name: 'Shares steps (%)' },
  { id: 'futures', name: 'Futures steps (%)' },
] as const

export type StepKind = (typeof STEP_KINDS)[number]['id']

export type PnlFlashPrefs = { on: boolean } & Record<StepKind, readonly number[]>

export const DEFAULT_PNL_FLASH_PREFS: PnlFlashPrefs = {
  on: true,
  options: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 125, 150, 200, 250],
  shares: [1, 2, 3, 5, 7.5, 10, 15, 20],
  // Of the notional, not of the margin: 0.25% of the ES at 6900 is some 17 points
  futures: [0.25, 0.5, 0.75, 1, 1.5, 2, 3],
}

export const MAX_STEPS = 30
// How long a flash is on screen; index.css's animations take the same
export const FLASH_MS = 1600
// After a holding's size or average changes, its cost and its live P&L arrive
// apart, so its % can be wrong for a moment
export const SETTLE_MS = 3000

const KEY = 'pnl-flash'

const isSteps = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.length <= MAX_STEPS &&
  value.every(
    (step, i) => typeof step === 'number' && Number.isFinite(step) && step > (i === 0 ? 0 : (value[i - 1] as number)),
  )

/** What a kept value holds, field by field: one that can't be read is the default. */
export function pnlFlashPrefsOf(value: unknown): PnlFlashPrefs {
  const kept = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const steps = (kind: StepKind) => {
    const own = kept[kind]
    return isSteps(own) ? own : DEFAULT_PNL_FLASH_PREFS[kind]
  }
  return { on: kept.on !== false, options: steps('options'), shares: steps('shares'), futures: steps('futures') }
}

export function loadPnlFlashPrefs(): PnlFlashPrefs {
  return pnlFlashPrefsOf(prefs.get(KEY))
}

/** Keeps them. */
export function savePnlFlashPrefs(flashPrefs: PnlFlashPrefs) {
  prefs.set(KEY, { version: 1, ...flashPrefs })
}

/** Steps as they are typed: `10, 20, 30`. */
export function stepsText(steps: readonly number[]): string {
  return steps.join(', ')
}

export type ParsedSteps = { ok: true; value: number[] } | { ok: false; error: string }

/** A control's text as steps, or the message to show. */
export function parseSteps(text: string): ParsedSteps {
  const parts = text.split(',').map((part) => part.trim())
  if (!parts.every((part) => /^(\d+(\.\d+)?|\.\d+)$/.test(part)))
    return { ok: false, error: 'Enter percents separated by commas, like 10, 20, 30' }
  if (parts.length > MAX_STEPS) return { ok: false, error: `Enter ${MAX_STEPS} steps at most` }
  const value = parts.map(Number)
  if (!isSteps(value)) return { ok: false, error: 'Each step must be above 0 and above the one before it' }
  return { ok: true, value }
}

// Past the last step they go on by the distance between the last two; a single one by itself
const gapOf = (steps: readonly number[]) => steps[steps.length - 1] - (steps[steps.length - 2] ?? 0)

/** The nth step (1 the first), 0 for none. */
export function stepAt(steps: readonly number[], n: number): number {
  if (n <= 0) return 0
  return n <= steps.length ? steps[n - 1] : steps[steps.length - 1] + (n - steps.length) * gapOf(steps)
}

// So 0.1 + 0.2 reaches 0.3
const EPSILON = 1e-9

/** How many steps a % this far from zero, either way, has reached. */
export function stepsReached(steps: readonly number[], percent: number): number {
  const size = Math.abs(percent) + EPSILON
  const last = steps[steps.length - 1]
  if (size < last) return steps.filter((step) => step <= size).length
  return steps.length + Math.floor((size - last) / gapOf(steps))
}

export type FlashTone = 'positive' | 'negative'

/** A step just reached. Its serial tells it from the next one of the same holding. */
export type PnlFlash = { serial: number; position: PositionRow; tone: FlashTone; step: number }

type Tracked = {
  qty: number
  average: number
  tone: FlashTone
  // The steps reached and not given back
  reached: number
  // Until when (ms) its % isn't to be trusted; null once it is
  settling: number | null
}

export type FlashState = {
  // The account and mode heard; null with none to compare with
  account: string | null
  prefs: PnlFlashPrefs | null
  held: ReadonlyMap<number, Tracked>
  serial: number
}

export const NO_FLASH_STATE: FlashState = { account: null, prefs: null, held: new Map(), serial: 0 }

function stepsOf(position: PositionRow, flashPrefs: PnlFlashPrefs): readonly number[] | null {
  if (position.sec_type === 'OPT') return flashPrefs.options
  if (position.sec_type === 'STK') return flashPrefs.shares
  if (position.sec_type === 'FUT') return flashPrefs.futures
  return null
}

/**
 * What an account message, heard at now (ms), flashes. A step flashes as the
 * P&L moves away from zero, only the furthest of those passed at once, and
 * again only once the P&L has been back at the step before it. What is first
 * heard of a holding, of an account, after stale data or with other steps
 * flashes nothing: it's what the next is compared with.
 */
export function advance(
  state: FlashState,
  account: AccountMessage | null,
  flashPrefs: PnlFlashPrefs,
  now: number,
): { state: FlashState; flashes: PnlFlash[] } {
  if (!account?.available || account.stale || !flashPrefs.on)
    return { state: { ...NO_FLASH_STATE, serial: state.serial }, flashes: [] }
  const name = `${account.mode}:${account.account}`
  const before = state.account === name && state.prefs === flashPrefs ? state.held : NO_FLASH_STATE.held
  const held = new Map<number, Tracked>()
  const flashes: PnlFlash[] = []
  let serial = state.serial
  for (const position of account.positions) {
    const steps = stepsOf(position, flashPrefs)
    const percent = position.unrealized_pct
    if (steps === null || percent === null || position.qty === 0) continue
    const tone: FlashTone = percent < 0 ? 'negative' : 'positive'
    const count = stepsReached(steps, percent)
    const last = before.get(position.id)
    const changed = last !== undefined && (last.qty !== position.qty || last.average !== position.avg_price)
    const settling = changed ? now + SETTLE_MS : (last?.settling ?? null)
    let reached = count
    if (last !== undefined && settling === null && last.tone === tone) {
      reached = last.reached
      // Given back once at the step before it
      while (reached > count && Math.abs(percent) <= stepAt(steps, reached - 1) + EPSILON) reached--
    }
    if (last !== undefined && settling === null && count > (last.tone === tone ? last.reached : 0)) {
      reached = count
      flashes.push({ serial: ++serial, position, tone, step: stepAt(steps, count) })
    }
    held.set(position.id, {
      qty: position.qty,
      average: position.avg_price,
      tone,
      reached,
      // The first heard once settled is still only what the next is compared with
      settling: settling !== null && now < settling ? settling : null,
    })
  }
  return { state: { account: name, prefs: flashPrefs, held, serial }, flashes }
}

/**
 * The flashes a chart shows: on a contract's, that contract's; on a ticker's,
 * those of its shares, of the future's month it follows and of its options.
 */
export function flashesOn(
  flashes: readonly PnlFlash[],
  contract: { conId: number } | null,
  symbol: string,
): PnlFlash[] {
  return flashes.filter(({ position }) =>
    contract !== null
      ? position.id === contract.conId
      : onTickerChart(position, symbol) || (position.sec_type === 'OPT' && position.underlying === symbol),
  )
}

/** What a chart says of a flash: `SPY 06 Nov 26 650 C +20%`. */
export function flashLabel({ position, tone, step }: PnlFlash): string {
  return `${instrumentName(position)} ${formatPnlStep(tone === 'negative' ? -step : step)}`
}
