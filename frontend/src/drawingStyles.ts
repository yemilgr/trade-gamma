// The last style given to a line, trend line or rectangle, kept per kind: the
// next one of the kind starts with it (spec 44). In the kept state (ADR 0013).

import { PALETTE_IDS } from './drawingPalette.ts'
import { LINE_STYLES, LINE_WIDTHS, type Rectangle, type Styleable } from './drawings.ts'
import { prefs } from './prefs.ts'

// The kept state's key
const KEY = 'drawing-styles'

// What is remembered of a style: never whether it is locked
export type LastStyle = Pick<Styleable, 'color' | 'width' | 'style'> & Pick<Rectangle, 'extended'>
export type LastStyles = Partial<Record<Styleable['kind'], LastStyle>>

const KINDS: readonly Styleable['kind'][] = ['hline', 'trend', 'rect']

/** The styles in what was kept, dropping what isn't one (it may be from another version). */
export function readStyles(kept: unknown): LastStyles {
  const styles: LastStyles = {}
  if (typeof kept !== 'object' || kept === null) return styles
  for (const kind of KINDS) {
    const raw = (kept as Record<string, unknown>)[kind]
    if (typeof raw !== 'object' || raw === null) continue
    const { color, width, style, extended } = raw as Record<string, unknown>
    const last: LastStyle = {}
    if (typeof color === 'string' && PALETTE_IDS.includes(color)) last.color = color
    if (LINE_WIDTHS.includes(width as never) && width !== 1) last.width = width as LastStyle['width']
    if (LINE_STYLES.includes(style as never) && style !== 'solid') last.style = style as LastStyle['style']
    if (kind === 'rect' && extended === true) last.extended = true
    if (Object.keys(last).length > 0) styles[kind] = last
  }
  return styles
}

/** The styles with the one of this drawing's kind taken from it (its defaults, none). */
export function withRemembered(styles: LastStyles, drawing: Styleable): LastStyles {
  const { color, width, style } = drawing
  const last: LastStyle = {}
  if (color !== undefined) last.color = color
  if (width !== undefined) last.width = width
  if (style !== undefined) last.style = style
  if (drawing.kind === 'rect' && styles.rect?.extended) last.extended = true
  const next = { ...styles }
  if (Object.keys(last).length > 0) next[drawing.kind] = last
  else delete next[drawing.kind]
  return next
}

/** A new drawing with the last style of its kind, if any. */
export function withLastStyle<T extends Styleable>(drawing: T, styles: LastStyles): T {
  const style = { ...styles[drawing.kind] }
  delete style.extended
  return { ...drawing, ...style }
}

/** The styles kept now. */
export function loadDrawingStyles(): LastStyles {
  return readStyles(prefs.get(KEY))
}

/** Keeps the style of this drawing as the last of its kind. */
export function rememberStyle(drawing: Styleable) {
  prefs.set(KEY, withRemembered(loadDrawingStyles(), drawing))
}

/** Remembers only the rectangle's extension, independently of its visual style. */
export function withRememberedExtension(styles: LastStyles, extended: boolean): LastStyles {
  const rect = { ...styles.rect }
  if (extended) rect.extended = true
  else delete rect.extended
  const next = { ...styles }
  if (Object.keys(rect).length > 0) next.rect = rect
  else delete next.rect
  return next
}

export function rememberRectangleExtension(extended: boolean) {
  prefs.set(KEY, withRememberedExtension(loadDrawingStyles(), extended))
}

/** Applies the remembered extension only once a rectangle is complete. */
export function withLastExtension(drawing: Rectangle, styles: LastStyles): Rectangle {
  return styles.rect?.extended ? { ...drawing, extended: true } : drawing
}
