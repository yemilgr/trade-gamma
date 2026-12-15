// The themes: the look of the whole app, one for all the charts

import type { Ramp } from './liquidity.ts'
import { prefs } from './prefs.ts'

export type ThemeId = 'midnight' | 'slate' | 'mono' | 'daylight' | 'sora' | 'pastel' | 'deep'

export interface Theme {
  id: ThemeId
  name: string
  /** The liquidity map's ramp: transparent dark blue, cyan, yellow, opaque white. */
  ramp: Ramp
}

/** The ramp of the dark themes: transparent dark blue, cyan, yellow, opaque white. */
const DARK_RAMP: Ramp = [
  [8, 16, 64, 0],
  [0, 229, 255, 0.55],
  [255, 214, 0, 0.8],
  [255, 255, 255, 1],
]

/** The ramp of the light themes: it darkens with the intensity (light blue, blue,
    orange, an opaque dark red), so the strongest walls stand out on a light page. */
const LIGHT_RAMP: Ramp = [
  [66, 135, 245, 0],
  [66, 135, 245, 0.45],
  [245, 124, 0, 0.75],
  [160, 20, 20, 1],
]

/** In the dropdown's order. index.html knows the ids too. */
export const THEMES: readonly Theme[] = [
  {
    id: 'midnight',
    name: 'Midnight',
    ramp: DARK_RAMP,
  },
  // Dark, like Midnight: only its look differs, so it has Midnight's ramp
  {
    id: 'slate',
    name: 'Slate',
    ramp: DARK_RAMP,
  },
  // Black, with white up candles and slate-blue down ones: Midnight's ramp too
  {
    id: 'mono',
    name: 'Mono',
    ramp: DARK_RAMP,
  },
  // Light: its ramp darkens with the intensity, so the strongest walls stand out on white
  {
    id: 'daylight',
    name: 'Daylight',
    ramp: LIGHT_RAMP,
  },
  // Light gray, with pale and slate candles, translucent, black wicks and
  // borders: Daylight's ramp
  {
    id: 'sora',
    name: 'Sora',
    ramp: LIGHT_RAMP,
  },
  // White, with solid pastel candles, blue up and pink down, dark gray wicks
  // and borders: Daylight's ramp
  {
    id: 'pastel',
    name: 'Pastel',
    ramp: LIGHT_RAMP,
  },
  // Near black, with neon green up candles and purple down ones, gray wicks
  // and borders (DeepCharts' palette): Midnight's ramp
  {
    id: 'deep',
    name: 'Deep',
    ramp: DARK_RAMP,
  },
]

export const DEFAULT_THEME: ThemeId = 'midnight'

// Where this browser keeps it
const KEY = 'theme'
// Where the page start (index.html) reads it before the first paint, a copy of
// the kept state's: the kept state is authoritative and rewrites it on load
const CACHE_KEY = 'trade-gamma.theme'

/** The theme a value read names, Midnight if it names none. */
export function themeOf(value: unknown): Theme {
  return THEMES.find(({ id }) => id === value) ?? THEMES.find(({ id }) => id === DEFAULT_THEME)!
}

/** The theme kept, Midnight if none is. */
export function loadTheme(): ThemeId {
  return themeOf(prefs.get(KEY)).id
}

/** Keeps it, and its copy for the page start. */
export function saveTheme(id: ThemeId) {
  prefs.set(KEY, id)
  cacheTheme(id)
}

/** Writes the copy the page start reads, if localStorage lets it be written. */
export function cacheTheme(id: ThemeId) {
  try {
    localStorage.setItem(CACHE_KEY, id)
  } catch {
    // Not cached: the next load shows the default theme until the backend answers
  }
}

/** Dresses the page in it: the tokens of its data-theme apply. */
export function applyTheme(id: ThemeId) {
  document.documentElement.dataset.theme = id
}
