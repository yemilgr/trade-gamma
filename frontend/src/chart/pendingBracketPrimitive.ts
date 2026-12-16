import type {
  AutoscaleInfo,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
} from 'lightweight-charts'
import type { LegKind } from '../bracket.ts'
import type { LegView } from '../pendingBracket.ts'
import { AnchoredPrimitive } from './entryAnchor.ts'
import { CROSS, drawCross, drawLink, font, HEIGHT, MARGIN, PADDING, textWidth, type OrderLineColors } from './orderLinesPrimitive.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

// A leg's line; one that can't be removed has no cross
export type DrawnLeg = Pick<LegView, 'kind' | 'price' | 'label' | 'refusal'> & { removable?: boolean }

/** What is drawn of a pending Bracket or Open: its legs and the entry they are measured from. */
export type DrawnBracket = {
  id: number
  average: number
  legs: readonly DrawnLeg[]
  // Nothing can be dragged or removed while it is sent
  sending: boolean
  // A pending Open's: the entry has no line of its own yet, so it is drawn, shaded to each leg
  zones?: boolean
}

const NEAR = 4
const CROSS_GAP = 6
const ZONE_ALPHA = 0.12

type Placed = { leg: DrawnLeg; y: number; left: number; top: number; width: number; text: string }

/**
 * A pending Bracket (spec 55, ADR 0022): a dotted line per leg with a pill of
 * its own, dash bordered, at the right end, `SL 95.00 · −5.0% · −$25`, and a
 * cross that removes it. A leg on the wrong side of the market is filled red,
 * with the reason. The price scale takes the legs in, so they are in view; it
 * only grows while the Bracket is there, so a dropped line stays put. A pending
 * Open (spec 67) is drawn so too, with its entry line and its zones.
 */
export class PendingBracketPrimitive extends AnchoredPrimitive {
  private bracket: DrawnBracket | null = null
  private extent: { id: number; min: number; max: number } | null = null
  private colors: OrderLineColors
  private readonly views: readonly IPrimitivePaneView[]

  constructor(colors: OrderLineColors) {
    super()
    this.colors = colors
    this.views = [
      { zOrder: () => 'bottom', renderer: () => ({ draw: (target) => this.drawZones(target) }) },
      { zOrder: () => 'top', renderer: () => ({ draw: (target) => this.draw(target) }) },
    ]
  }

  setColors(colors: OrderLineColors) {
    this.colors = colors
    this.requestUpdate?.()
  }

  /** Draw this Bracket, or none. `held`: a leg is under the pointer, which leaves the scale as it is. */
  setBracket(bracket: DrawnBracket | null, held = false) {
    this.bracket = bracket
    if (!bracket) this.extent = null
    else if (!held) {
      const before = this.extent?.id === bracket.id ? this.extent : null
      const prices = [bracket.average, ...bracket.legs.map((leg) => leg.price)]
      if (before) prices.push(before.min, before.max)
      this.extent = { id: bracket.id, min: Math.min(...prices), max: Math.max(...prices) }
    }
    this.requestUpdate?.()
  }

  paneViews() {
    return this.views
  }

  autoscaleInfo(): AutoscaleInfo | null {
    return this.extent ? { priceRange: { minValue: this.extent.min, maxValue: this.extent.max } } : null
  }

  private place(): Placed[] {
    const { series, chart, bracket } = this
    if (!series || !chart || !bracket) return []
    const paneWidth = chart.timeScale().width()
    return bracket.legs.flatMap((leg) => {
      const y = series.priceToCoordinate(leg.price)
      if (y === null) return []
      const text = leg.refusal === null ? leg.label : `${leg.label} · ${leg.refusal}`
      const width = textWidth(text) + 2 * PADDING + (leg.removable === false ? 0 : CROSS + CROSS_GAP)
      return [{ leg, y, left: paneWidth - MARGIN - width, top: Math.round(y - HEIGHT / 2), width, text }]
    })
  }

  private pillAt(x: number, y: number): Placed | undefined {
    return this.place().find((p) => x >= p.left && x <= p.left + p.width && y >= p.top && y <= p.top + HEIGHT)
  }

  /** The leg the pointer is on, on its pill or its line, at a point of the pane in CSS pixels. */
  legAt(x: number, y: number): LegKind | null {
    if (this.bracket?.sending) return null
    const hit = this.pillAt(x, y) ?? this.place().find((p) => Math.abs(p.y - y) <= NEAR)
    return hit?.leg.kind ?? null
  }

  /** The leg whose cross the pointer is on. */
  crossAt(x: number, y: number): LegKind | null {
    if (this.bracket?.sending) return null
    const hit = this.pillAt(x, y)
    if (!hit || hit.leg.removable === false) return null
    return x >= hit.left + hit.width - (CROSS + CROSS_GAP + PADDING / 2) ? hit.leg.kind : null
  }

  // Red from the entry to the stop, green to the take profit, under the candles
  private drawZones(target: Target) {
    const { series, bracket } = this
    if (!series || !bracket?.zones) return
    const entry = series.priceToCoordinate(bracket.average)
    if (entry === null) return
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      context.save()
      context.globalAlpha = ZONE_ALPHA
      for (const leg of bracket.legs) {
        const y = series.priceToCoordinate(leg.price)
        if (y === null) continue
        context.fillStyle = leg.kind === 'stop' ? this.colors.loss : this.colors.profit
        context.fillRect(0, Math.min(y, entry), mediaSize.width, Math.abs(y - entry))
      }
      context.restore()
    })
  }

  private draw(target: Target) {
    this.reportAnchor(this.bracket?.average ?? null)
    const bracket = this.bracket
    if (!bracket) return
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      context.save()
      context.font = font()
      context.textBaseline = 'middle'
      context.globalAlpha = bracket.sending ? 0.5 : 1
      const entry = bracket.zones ? this.series!.priceToCoordinate(bracket.average) : null
      if (entry !== null) {
        context.strokeStyle = this.colors.plain
        context.lineWidth = 1
        context.beginPath()
        context.moveTo(0, Math.round(entry) + 0.5)
        context.lineTo(mediaSize.width, Math.round(entry) + 0.5)
        context.stroke()
      }
      const placed = this.place()
      // Both legs: one will cancel the other
      if (placed.length > 1) {
        const narrowest = placed.reduce((a, b) => (b.width < a.width ? b : a))
        drawLink(context, narrowest.left + narrowest.width / 2, placed.map((p) => p.y), this.colors.plain)
      }
      for (const { leg, y, left, top, width, text } of placed) {
        const wrong = leg.refusal !== null
        const color = wrong || leg.kind === 'stop' ? this.colors.loss : this.colors.profit
        const row = Math.round(y) + 0.5
        context.strokeStyle = color
        context.lineWidth = 1.5
        context.setLineDash([2, 4])
        context.beginPath()
        context.moveTo(0, row)
        context.lineTo(mediaSize.width, row)
        context.stroke()
        context.lineWidth = 1
        context.setLineDash(wrong ? [] : [3, 2])
        context.beginPath()
        context.roundRect(left + 0.5, top + 0.5, width, HEIGHT, 4)
        context.fillStyle = wrong ? color : this.colors.background
        context.fill()
        context.stroke()
        context.setLineDash([])
        const ink = wrong ? this.colors.text : color
        context.fillStyle = ink
        context.fillText(text, left + PADDING, top + HEIGHT / 2 + 1)
        if (!bracket.sending && leg.removable !== false) drawCross(context, left + width - PADDING - CROSS + 1, top + HEIGHT / 2, ink)
      }
      context.restore()
    })
  }
}
