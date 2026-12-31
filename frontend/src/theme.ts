// The themes: the look of the whole app, one for all the charts

import type { Ramp } from './liquidity.ts'
import { prefs } from './prefs.ts'

export type ThemeId = 'midnight' | 'slate' | 'mono' | 'daylight' | 'sora' | 'pastel' | 'deep'

export interface Theme {
  id: ThemeId
  name: string
  light: boolean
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
    light: false,
    ramp: DARK_RAMP,
  },
  // Dark, like Midnight: only its look differs, so it has Midnight's ramp
  {
    id: 'slate',
    name: 'Slate',
    light: false,
    ramp: DARK_RAMP,
  },
  // Black, with white up candles and slate-blue down ones: Midnight's ramp too
  {
    id: 'mono',
    name: 'Mono',
    light: false,
    ramp: DARK_RAMP,
  },
  // Light: its ramp darkens with the intensity, so the strongest walls stand out on white
  {
    id: 'daylight',
    name: 'Daylight',
    light: true,
    ramp: LIGHT_RAMP,
  },
  // Light gray, with pale and slate candles, translucent, black wicks and
  // borders: Daylight's ramp
  {
    id: 'sora',
    name: 'Sora',
    light: true,
    ramp: LIGHT_RAMP,
  },
  // White, with solid pastel candles, blue up and pink down, dark gray wicks
  // and borders: Daylight's ramp
  {
    id: 'pastel',
    name: 'Pastel',
    light: true,
    ramp: LIGHT_RAMP,
  },
  // Near black, with neon green up candles and purple down ones, gray wicks
  // and borders (DeepCharts' palette): Midnight's ramp
  {
    id: 'deep',
    name: 'Deep',
    light: false,
    ramp: DARK_RAMP,
  },
]

export const DEFAULT_THEME: ThemeId = 'midnight'

/** The theme of each side of the top bar's light / dark button. */
export type ThemePair = { light: ThemeId; dark: ThemeId }
export type ThemeSide = keyof ThemePair

export const DEFAULT_PAIR: ThemePair = { light: 'daylight', dark: DEFAULT_THEME }

// Where the kept state has the pair
const PAIR_KEY = 'theme-pair'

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

/**
 * The pair a value read names, any theme on either side. A side it names none
 * for is the theme in use, if it's of that kind, else the side's default.
 */
export function pairOf(value: unknown, current: ThemeId): ThemePair {
  const kept = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  const side = (name: ThemeSide) =>
    THEMES.find(({ id }) => id === kept?.[name])?.id ??
    (themeOf(current).light === (name === 'light') ? current : DEFAULT_PAIR[name])
  return { light: side('light'), dark: side('dark') }
}

/** The side the theme in use is on: the pair's, else by its own kind. */
export function sideOf(current: ThemeId, pair: ThemePair): ThemeSide {
  if (current === pair.dark) return 'dark'
  if (current === pair.light) return 'light'
  return themeOf(current).light ? 'light' : 'dark'
}

export function loadThemePair(current: ThemeId): ThemePair {
  return pairOf(prefs.get(PAIR_KEY), current)
}

export function saveThemePair(pair: ThemePair) {
  prefs.set(PAIR_KEY, pair)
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
