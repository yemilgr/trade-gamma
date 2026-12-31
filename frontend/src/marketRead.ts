// The chart legend's reading of the price against the GEX's major levels:
// how far the nearest one over it and the nearest one under it are

export type ReadLevel = { price: number; title: string }

// Closer than this is on the level
const AT = 0.005

const named = ({ price, title }: ReadLevel) => `${price} (${title})`

/**
 * `Under 668 (VOL− 0DTE) by 0.70 · over 665 (VOL+ 0DTE) by 2.30`, or `At 668 (…)`
 * on one; null with no price or no level.
 */
export function marketRead(price: number | null, levels: readonly ReadLevel[]): string | null {
  if (price === null || levels.length === 0) return null
  const on = levels.find((level) => Math.abs(level.price - price) < AT)
  if (on) return `At ${named(on)}`
  const sorted = [...levels].sort((a, b) => a.price - b.price)
  const over = sorted.find((level) => level.price > price)
  const under = sorted.findLast((level) => level.price < price)
  const parts = [
    over && `under ${named(over)} by ${(over.price - price).toFixed(2)}`,
    under && `over ${named(under)} by ${(price - under.price).toFixed(2)}`,
  ].filter(Boolean)
  const text = parts.join(' · ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
