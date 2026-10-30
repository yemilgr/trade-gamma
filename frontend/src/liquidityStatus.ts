// What the backend says is behind a ticker's missing liquidity, as notices.

import type { LiquidityMessage } from './types.ts'

/** The notices for the last liquidity message heard, of the trades and of
 * the book: "off" (not taken: the
 * market is closed, or it's an index) and "ok" give none. */
export function liquidityNotices(message: LiquidityMessage | null): string[] {
  if (!message) return []
  const notices: string[] = []
  if (message.trades === 'no-subscription') notices.push('no bubbles: Level 1 missing')
  if (message.trades === 'limit') notices.push('no bubbles: IB limit')
  if (message.book === 'no-subscription') notices.push('no book: Level II missing')
  if (message.book === 'limit') notices.push('no book: IB limit')
  return notices
}
