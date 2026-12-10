import type {
  AutoscaleInfo,
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts'
import type { LegKind } from '../bracket.ts'
import type { LegView } from '../pendingBracket.ts'
import { CROSS, drawCross, FONT, HEIGHT, MARGIN, PADDING, textWidth, type OrderLineColors } from './orderLinesPrimitive.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

/** What is drawn of a pending Bracket: its legs and the entry it is measured from. */
export type DrawnBracket = {
  id: number
  average: number
  legs: readonly LegView[]
  // Nothing can be dragged or removed while it is sent
  sending: boolean
}

/** Where the entry is on the pane, in CSS pixels, and the pane's height. */
export type EntryAnchor = { y: number; height: number }

const NEAR = 4
const CROSS_GAP = 6

type Placed = { leg: LegView; y: number; left: number; top: number; width: number; text: string }

/**
 * A pending Bracket (spec 55, ADR 0022): a dotted line per leg with a pill of
 * its own, dash bordered, at the right end, `SL 95.00 · −5.0% · −$25`, and a
 * cross that removes it. A leg on the wrong side of the market is filled red,
 * with the reason. The price scale takes the legs in, so they are in view; it
 * only grows while the Bracket is there, so a dropped line stays put.
 */
export class PendingBracketPrimitive implements ISeriesPrimitive<Time> {
  private bracket: DrawnBracket | null = null
  private extent: { id: number; min: number; max: number } | null = null
  private anchorListener: ((anchor: EntryAnchor | null) => void) | null = null
  private lastAnchor: EntryAnchor | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private chart: IChartApi | null = null
  private requestUpdate: (() => void) | null = null
  private colors: OrderLineColors
  private readonly views: readonly IPrimitivePaneView[]

  constructor(colors: OrderLineColors) {
    this.colors = colors
    this.views = [{ zOrder: () => 'top', renderer: () => ({ draw: (target) => this.draw(target) }) }]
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

  /** Told where the entry is when it moves, so the page's bar can follow pans and zooms. */
  setAnchorListener(listener: ((anchor: EntryAnchor | null) => void) | null) {
    this.anchorListener = listener
    this.lastAnchor = null
    this.requestUpdate?.()
  }

  attached({ chart, series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.chart = chart
    this.series = series
    this.requestUpdate = requestUpdate
  }

  detached() {
    this.chart = null
    this.series = null
    this.requestUpdate = null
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
      const width = textWidth(text) + 2 * PADDING + CROSS + CROSS_GAP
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
    return hit && x >= hit.left + hit.width - (CROSS + CROSS_GAP + PADDING / 2) ? hit.leg.kind : null
  }

  private reportAnchor() {
    if (!this.anchorListener || !this.series || !this.chart) return
    const y = this.bracket ? this.series.priceToCoordinate(this.bracket.average) : null
    const anchor = y === null ? null : { y: Math.round(y), height: this.chart.paneSize().height }
    const last = this.lastAnchor
    if (anchor === last || (anchor && last && anchor.y === last.y && anchor.height === last.height)) return
    this.lastAnchor = anchor
    this.anchorListener(anchor)
  }

  private draw(target: Target) {
    this.reportAnchor()
    const bracket = this.bracket
    if (!bracket) return
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      context.save()
      context.font = FONT
      context.textBaseline = 'middle'
      context.globalAlpha = bracket.sending ? 0.5 : 1
      for (const { leg, y, left, top, width, text } of this.place()) {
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
        if (!bracket.sending) drawCross(context, left + width - PADDING - CROSS + 1, top + HEIGHT / 2, ink)
      }
      context.restore()
    })
  }
}
