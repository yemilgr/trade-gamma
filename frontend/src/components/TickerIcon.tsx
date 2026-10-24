import type { Ticker } from '../launcher.ts'

// The indices stand for their logos with a fixed monogram and color
const INDEX_ICONS: Record<string, { text: string; color: string }> = {
  SPX: { text: '500', color: '#c62828' },
  NDX: { text: '100', color: '#1e88a8' },
  RUT: { text: '2000', color: '#6a4fb3' },
}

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
  const icon = INDEX_ICONS[ticker.symbol] ?? {
    text: ticker.symbol.slice(0, 4),
    color: colorOf(ticker.symbol),
  }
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
