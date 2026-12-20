import { useState } from 'react'
import { rootOf } from '../futures.ts'
import { INDICES, type Ticker } from '../launcher.ts'

// The monograms' colors: dark enough for white letters, apart from one another
const COLORS = ['#3d5afe', '#8e24aa', '#00897b', '#d81b60', '#ef6c00', '#6d4c41', '#0288d1', '#558b2f']

// A stock's or ETF's logo, from a public CDN with no key; a 404 if it has none
function logoUrl(symbol: string): string {
  return `https://financialmodelingprep.com/image-stock/${encodeURIComponent(symbol)}.png`
}

// What came of each logo asked for, until the page reloads: the symbols with
// none (a 404, or the CDN out of reach), not asked for again; and the tile
// under each that loaded
const NO_LOGO = new Set<string>()
const TILES = new Map<string, string>()

// A logo is read small: enough to tell its corners and how light it is
const SAMPLE_PX = 16
// A corner this opaque (of 255), and this close in each channel to the
// first, is the logo's own background
const OPAQUE = 230
const ALIKE = 24
// A logo whose mean luminance (0 to 1) is above this is a light one
const LIGHT = 0.8

/**
 * The tile a logo goes on: its own background's color if it has one, all
 * four corners opaque and alike (Apple's is white; Microsoft's four squares
 * reach the corners but differ); else, on a transparent logo, the dark tile
 * for a light mark (Invesco's is white) and the white tile for the rest.
 * Its pixels can be read because the CDN sends a CORS header; without it
 * the logo wouldn't load at all (it's asked for with crossOrigin).
 */
function tileOf(logo: HTMLImageElement): string {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SAMPLE_PX
  const context = canvas.getContext('2d')
  if (!context) return 'var(--logo-tile)'
  context.drawImage(logo, 0, 0, SAMPLE_PX, SAMPLE_PX)
  const pixels = context.getImageData(0, 0, SAMPLE_PX, SAMPLE_PX).data
  const last = SAMPLE_PX - 1
  const corners = [0, last, SAMPLE_PX * last, SAMPLE_PX * last + last].map((pixel) => pixel * 4)
  const [first] = corners
  const background = corners.every(
    (at) =>
      pixels[at + 3] > OPAQUE &&
      [0, 1, 2].every((channel) => Math.abs(pixels[at + channel] - pixels[first + channel]) < ALIKE),
  )
  if (background) return `rgb(${pixels[first]}, ${pixels[first + 1]}, ${pixels[first + 2]})`
  // The mean luminance of its pixels, each weighed by how opaque it is
  let weight = 0
  let light = 0
  for (let at = 0; at < pixels.length; at += 4) {
    const alpha = pixels[at + 3] / 255
    weight += alpha
    light += (alpha * (0.2126 * pixels[at] + 0.7152 * pixels[at + 1] + 0.0722 * pixels[at + 2])) / 255
  }
  return weight > 0 && light / weight > LIGHT ? 'var(--logo-tile-dark)' : 'var(--logo-tile)'
}

// The same color for a symbol every time
function colorOf(symbol: string): string {
  let hash = 0
  for (const char of symbol) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return COLORS[hash % COLORS.length]
}

type Props = {
  ticker: Ticker
  // Whether to ask the CDN for its logo: not for what's typed, a symbol
  // half written at each key
  withLogo?: boolean
  // A small one, for a chart's legend
  size?: 'small'
}

/**
 * A ticker's icon: a stock's or ETF's logo once it loads, over its letters on
 * its own color, which stay if it has none; an index's or a future's monogram.
 */
export function TickerIcon({ ticker, withLogo = true, size }: Props) {
  // Rendered again once its logo loads or fails: what came of it is in
  // NO_LOGO and TILES
  const [, setSettled] = useState<string | null>(null)
  const symbol = ticker.symbol
  const index = ticker.kind === 'index' ? INDICES[symbol] : undefined
  // A future's monogram is its root: MNQ of MNQ1!
  const icon = index
    ? { text: index.monogram, color: index.color }
    : ticker.kind === 'future'
      ? { text: rootOf(symbol).slice(0, 4), color: colorOf(rootOf(symbol)) }
      : { text: symbol.slice(0, 4), color: colorOf(symbol) }
  const showLogo = withLogo && ticker.kind === 'stock' && !NO_LOGO.has(symbol)
  const tile = TILES.get(symbol)
  return (
    <span
      // Smaller letters for 3 or 4 of them
      className={[
        'ticker-icon',
        icon.text.length > 2 && `ticker-icon-${icon.text.length}`,
        size === 'small' && 'ticker-icon-sm',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ background: icon.color }}
      aria-hidden="true"
    >
      {icon.text}
      {showLogo && (
        <img
          // A new image for each symbol, so no load of another's lands here
          key={symbol}
          className={tile ? 'ticker-logo' : 'ticker-logo ticker-logo-loading'}
          style={tile ? { background: tile } : undefined}
          src={logoUrl(symbol)}
          // So its pixels can be read
          crossOrigin="anonymous"
          alt=""
          onLoad={(event) => {
            if (!TILES.has(symbol)) TILES.set(symbol, tileOf(event.currentTarget))
            setSettled(symbol)
          }}
          onError={() => {
            NO_LOGO.add(symbol)
            setSettled(symbol)
          }}
        />
      )}
    </span>
  )
}
