// What the backend says is behind a ticker's missing liquidity, as notices.

import type { LiquidityMessage } from './types.ts'

/** The notices for the last liquidity message heard, of the trades and of
 * the book: "off" (not taken: the
 * market is closed, or it's an index) and "ok" give none. */
export function liquidityNotices(message: LiquidityMessage | null): string[] {
  if (!message) return []
  const notices: string[] = []
  if (message.trades === 'no-subscription') notices.push('sin burbujas: falta Level 1')
  if (message.trades === 'limit') notices.push('sin burbujas: límite de IB')
  if (message.book === 'no-subscription') notices.push('sin libro: falta Level II')
  if (message.book === 'limit') notices.push('sin libro: límite de IB')
  return notices
}
