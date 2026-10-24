import { INDICES, type Ticker } from '../launcher.ts'

// The monograms' colors: dark enough for white letters, apart from one another
const COLORS = ['#3d5afe', '#8e24aa', '#00897b', '#d81b60', '#ef6c00', '#6d4c41', '#0288d1', '#558b2f']

// The same color for a symbol every time
function colorOf(symbol: string): string {
  let hash = 0
  for (const char of symbol) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return COLORS[hash % COLORS.length]
}

/** A ticker's icon: its letters, or an index's monogram, on its own color. */
export function TickerIcon({ ticker }: { ticker: Ticker }) {
  const index = ticker.kind === 'index' ? INDICES[ticker.symbol] : undefined
  const icon = index
    ? { text: index.monogram, color: index.color }
    : { text: ticker.symbol.slice(0, 4), color: colorOf(ticker.symbol) }
  return (
    <span
      // Smaller letters for 3 or 4 of them
      className={icon.text.length > 2 ? `ticker-icon ticker-icon-${icon.text.length}` : 'ticker-icon'}
      style={{ background: icon.color }}
      aria-hidden="true"
    >
      {icon.text}
    </span>
  )
}
