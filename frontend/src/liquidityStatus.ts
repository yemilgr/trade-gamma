// What the backend says is behind a ticker's missing liquidity, as notices.

import type { LiquidityMessage } from './types.ts'

/** The notices for the last liquidity message heard: "off" (not taken: the
 * market is closed, or it's an index) and "ok" give none. */
export function liquidityNotices(message: LiquidityMessage | null): string[] {
  if (!message) return []
  if (message.trades === 'no-subscription') return ['sin burbujas: falta Level 1']
  if (message.trades === 'limit') return ['sin burbujas: límite de IB']
  return []
}
