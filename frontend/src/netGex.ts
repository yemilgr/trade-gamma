import type { Metric, NetGex } from './types.ts'

// The market's gamma regime from the sign of the net GEX: positive, dealers'
// hedging steadies the price; negative, it amplifies the moves
export type GexRegime = 'positive' | 'negative' | 'flat'

export function regimeOf(net: number): GexRegime {
  if (net > 0) return 'positive'
  if (net < 0) return 'negative'
  return 'flat'
}

/** A net GEX in dollars per 1 % move, short and signed: `+$2.1B`, `−$340M`, `+$12.3K`, `$0`. */
export function formatNetGex(net: number): string {
  if (net === 0) return '$0'
  const abs = Math.abs(net)
  let scaled = abs
  let suffix = ''
  if (abs >= 1e9) [scaled, suffix] = [abs / 1e9, 'B']
  else if (abs >= 1e6) [scaled, suffix] = [abs / 1e6, 'M']
  else if (abs >= 1e3) [scaled, suffix] = [abs / 1e3, 'K']
  const digits = suffix === '' || scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2
  // Trailing zeros of the decimals go: 2.00 → 2, 2.10 → 2.1
  const text = String(Number(scaled.toFixed(digits)))
  // A true minus sign, like the rest of the UI's negative numbers
  return `${net > 0 ? '+' : '−'}$${text}${suffix}`
}

/**
 * The chart legend's Net GEX line: the total first, then each expiration by its
 * DTE. The total names metric, if given: with composite bars.
 */
export function netGexRows(
  netGex: NetGex,
  metric: Metric | null = null,
): { label: string; value: string; regime: GexRegime }[] {
  return [
    { label: metric ? `Net GEX ${metric}` : 'Net GEX', value: formatNetGex(netGex.total), regime: regimeOf(netGex.total) },
    ...netGex.by_expiration.map((expiration) => ({
      label: `${expiration.dte}DTE`,
      value: formatNetGex(expiration.net),
      regime: regimeOf(expiration.net),
    })),
  ]
}

/** What a regime means for the price, for a row's tooltip. */
export const REGIME_TITLES: Record<GexRegime, string> = {
  positive: 'Positive gamma: dealers’ hedging tends to steady the price',
  negative: 'Negative gamma: dealers’ hedging tends to amplify the moves',
  flat: 'No net gamma',
}
