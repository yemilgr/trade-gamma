// The account drawer's model (spec 21), pure but for keeping its state

import type { AccountMessage } from './types.ts'

// A true minus, as the drawings' labels have
const MINUS = '−'

const WHOLE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const CENTS = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Rounded to what's shown, so a loss too small to show has no minus
function cents(value: number): number {
  return Math.round(value * 100) / 100
}

/** A balance in whole dollars (`$2,576`); `--` where IB sent none, never `$0`. */
export function formatMoney(value: number | null): string {
  if (value === null) return '--'
  const rounded = Math.round(Math.abs(value))
  return `${value < 0 && rounded > 0 ? MINUS : ''}$${WHOLE.format(rounded)}`
}

/**
 * A P&L signed with two decimals and its % of the equity the day started
 * with, `+$25.76 (1.01%)`; the amount alone while the % is unknown, `--`
 * where IB sent no P&L.
 */
export function formatPnl(amount: number | null, percent: number | null): string {
  if (amount === null) return '--'
  const sign = (value: number) => (cents(value) < 0 ? MINUS : '+')
  const shown = `${sign(amount)}$${CENTS.format(Math.abs(amount))}`
  if (percent === null) return shown
  const percentSign = cents(percent) < 0 ? MINUS : ''
  return `${shown} (${percentSign}${CENTS.format(Math.abs(percent))}%)`
}

export type PnlTone = 'positive' | 'negative' | 'neutral'

/** What colors a P&L: nothing for zero as shown, or unknown. */
export function pnlTone(amount: number | null): PnlTone {
  if (amount === null) return 'neutral'
  const shown = cents(amount)
  return shown > 0 ? 'positive' : shown < 0 ? 'negative' : 'neutral'
}

/** The closed drawer's one line: `Account DU815011 · Net Liq $2,576 · P&L +$0.00`. */
export function accountSummary(message: AccountMessage | null): string {
  if (message === null) return 'Account · no data'
  if (!message.available) return 'Account data unavailable'
  const parts = [
    `Account ${message.account}`,
    `Net Liq ${formatMoney(message.net_liquidation)}`,
    `P&L ${formatPnl(message.daily_pnl, null)}`,
  ]
  if (message.stale) parts.push('stale')
  return parts.join(' · ')
}

/** What the open drawer's header warns of, apart from the values. */
export function accountNotices(message: AccountMessage | null): string[] {
  if (message === null || !message.available) return []
  const notices: string[] = []
  if (message.stale) notices.push('stale: showing the last values heard')
  if (message.accounts > 1) notices.push(`IB manages ${message.accounts} accounts: showing the first`)
  return notices
}

// The least the open drawer is tall: its header and a row of a table
export const MIN_DRAWER_HEIGHT = 132

/** The drawer's state: whether it's open, and how tall it is when it is. */
export type DrawerState = { open: boolean; height: number }

export const DEFAULT_DRAWER: DrawerState = { open: false, height: 240 }

/**
 * A height as the drawer can be: whole pixels, at most half the window (the
 * charts keep the rest) and at least what shows its header and a row.
 */
export function clampDrawerHeight(height: number, windowHeight: number): number {
  const most = Math.floor(windowHeight / 2)
  return Math.max(MIN_DRAWER_HEIGHT, Math.min(Math.round(height), most))
}

// Where this browser keeps it
const KEY = 'trade-gamma.account'

/** Value read as a drawer's state, a field it hasn't a valid value for as at first. */
export function drawerOf(value: unknown): DrawerState {
  const kept = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  const height = kept?.height
  return {
    open: kept?.open === true,
    height:
      typeof height === 'number' && Number.isFinite(height) && height > 0
        ? height
        : DEFAULT_DRAWER.height,
  }
}

/** The state this browser kept: closed at its default height if it keeps nothing. */
export function loadDrawer(): DrawerState {
  let parsed: unknown = null
  try {
    parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    // Unreadable: start as at first
  }
  return drawerOf(parsed)
}

/** Keeps the state in this browser, if it lets it be kept. */
export function saveDrawer(state: DrawerState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    // Not kept: the next page load starts as at first
  }
}
