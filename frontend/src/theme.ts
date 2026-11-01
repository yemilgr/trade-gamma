// The themes: the look of the whole app, one for all the charts

import type { Ramp } from './liquidity.ts'

export type ThemeId = 'midnight' | 'slate' | 'mono' | 'daylight'

export interface Theme {
  id: ThemeId
  name: string
  /** The liquidity map's ramp: transparent dark blue, cyan, yellow, opaque white. */
  ramp: Ramp
}

/** In the dropdown's order. index.html knows the ids too. */
export const THEMES: readonly Theme[] = [
  {
    id: 'midnight',
    name: 'Midnight',
    ramp: [
      [8, 16, 64, 0],
      [0, 229, 255, 0.55],
      [255, 214, 0, 0.8],
      [255, 255, 255, 1],
    ],
  },
  // Dark, like Midnight: only its look differs, so it has Midnight's ramp
  {
    id: 'slate',
    name: 'Slate',
    ramp: [
      [8, 16, 64, 0],
      [0, 229, 255, 0.55],
      [255, 214, 0, 0.8],
      [255, 255, 255, 1],
    ],
  },
  // Dark, with hollow up candles: Midnight's ramp too
  {
    id: 'mono',
    name: 'Mono',
    ramp: [
      [8, 16, 64, 0],
      [0, 229, 255, 0.55],
      [255, 214, 0, 0.8],
      [255, 255, 255, 1],
    ],
  },
  // Light: its ramp darkens with the intensity, so the strongest walls stand out on white
  {
    id: 'daylight',
    name: 'Daylight',
    ramp: [
      [66, 135, 245, 0],
      [66, 135, 245, 0.45],
      [245, 124, 0, 0.75],
      [160, 20, 20, 1],
    ],
  },
]

export const DEFAULT_THEME: ThemeId = 'midnight'

// Where this browser keeps it
const KEY = 'trade-gamma.theme'

/** The theme a value read names, Midnight if it names none. */
export function themeOf(value: unknown): Theme {
  return THEMES.find(({ id }) => id === value) ?? THEMES.find(({ id }) => id === DEFAULT_THEME)!
}

/** The theme this browser kept, Midnight if it can't be read. */
export function loadTheme(): ThemeId {
  try {
    return themeOf(localStorage.getItem(KEY)).id
  } catch {
    return DEFAULT_THEME
  }
}

/** Keeps it in this browser, if it lets it be kept. */
export function saveTheme(id: ThemeId) {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    // Not kept: the next load starts with Midnight
  }
}

/** Dresses the page in it: the tokens of its data-theme apply. */
export function applyTheme(id: ThemeId) {
  document.documentElement.dataset.theme = id
}
