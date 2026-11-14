// The colors a line, trend line or rectangle can be given (right click on it):
// a few fixed ones that read on every theme. A drawing keeps the id, not the
// hex, and none means the theme's own color

export const PALETTE = [
  { id: 'blue', label: 'Blue', hex: '#2f81f7' },
  { id: 'cyan', label: 'Cyan', hex: '#22d3ee' },
  { id: 'green', label: 'Green', hex: '#22c55e' },
  { id: 'yellow', label: 'Yellow', hex: '#eab308' },
  { id: 'orange', label: 'Orange', hex: '#f97316' },
  { id: 'red', label: 'Red', hex: '#ef4444' },
  { id: 'purple', label: 'Purple', hex: '#a855f7' },
  { id: 'gray', label: 'Gray', hex: '#9ca3af' },
] as const

export type PaletteId = (typeof PALETTE)[number]['id']

export const PALETTE_IDS: readonly string[] = PALETTE.map((entry) => entry.id)

// How opaque a rectangle's fill is, against its border
const FILL_ALPHA = 0.1

/** The hex of a palette id; null for none, or one that isn't in the palette. */
export function paletteHex(id: string | undefined): string | null {
  return PALETTE.find((entry) => entry.id === id)?.hex ?? null
}

/** The color of a drawing: its own, or the theme's. */
export function lineColor(id: string | undefined, theme: string): string {
  return paletteHex(id) ?? theme
}

/** A rectangle's fill: its own color, translucent, or the theme's. */
export function fillColor(id: string | undefined, theme: string): string {
  const hex = paletteHex(id)
  if (!hex) return theme
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
  return `rgba(${r}, ${g}, ${b}, ${FILL_ALPHA})`
}
