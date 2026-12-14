// The app's font: one for the page and for what the charts write on their canvas

import { prefs } from './prefs.ts'

export type FontId = 'system' | 'inter' | 'roboto' | 'plex' | 'jetbrains'

export interface Font {
  id: FontId
  name: string
  /** The CSS font-family list. */
  family: string
  /** The bundled face it needs loaded before the canvas can write with it. */
  face?: string
}

const SYSTEM = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"

function bundled(id: FontId, name: string, face: string): Font {
  return { id, name, face, family: `'${face}', ${SYSTEM}` }
}

/** In the select's order. */
export const FONTS: readonly Font[] = [
  { id: 'system', name: 'System', family: SYSTEM },
  bundled('inter', 'Inter', 'Inter Variable'),
  bundled('roboto', 'Roboto', 'Roboto Variable'),
  bundled('plex', 'IBM Plex Sans', 'IBM Plex Sans'),
  bundled('jetbrains', 'JetBrains Mono', 'JetBrains Mono Variable'),
]

export const DEFAULT_FONT: FontId = 'system'

const KEY = 'font'

/** The font a value read names, the system's if it names none. */
export function fontOf(value: unknown): Font {
  return FONTS.find(({ id }) => id === value) ?? FONTS[0]
}

/** The font kept, the system's if none is. */
export function loadFont(): FontId {
  return fontOf(prefs.get(KEY)).id
}

export function saveFont(id: FontId) {
  prefs.set(KEY, id)
}

let family = SYSTEM

/** The family of the font applied. */
export function fontFamily(): string {
  return family
}

/** A canvas font in the one applied: read it on each draw, since it changes. */
export function canvasFont(weight: number, size: number): string {
  return `${weight} ${size}px ${family}`
}

/**
 * Dresses the page in it. Its face is loaded first: the page's text redraws
 * by itself when a face arrives, the canvas doesn't.
 */
export async function applyFont(id: FontId) {
  const font = fontOf(id)
  if (font.face) {
    try {
      await Promise.all([400, 600].map((weight) => document.fonts.load(`${weight} 12px '${font.face}'`)))
    } catch {
      // Not loaded: the family's fallback, the system's, is what shows
    }
  }
  family = font.family
  document.documentElement.style.setProperty('--font-ui', family)
}
