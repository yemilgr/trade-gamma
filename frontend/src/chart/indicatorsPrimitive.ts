import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts'
import type { IndicatorLayers } from '../indicatorLayers.ts'
import {
  DEFAULT_INDICATOR_SETTINGS,
  INDICATORS,
  indicatorLines,
  indicatorStatuses,
  withLiveCandle,
  type Indicator,
  type IndicatorSettings,
  type IndicatorStatuses,
  type PerIndicator,
  type Segment,
} from '../indicators.ts'
import type { Interval } from '../interval.ts'
import type { Candle } from '../types.ts'

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0]

// An indicator on, with its color and its stretches over the candles
type Line = {
  indicator: Indicator
  // On the price axis, before the last value: the opening range's two are apart
  title: string
  color: string
  segments: Segment[]
  lower: Segment[]
  // The color of each stretch of a band that changes color, else all `color`
  tones: string[]
  // Instead of the indicator's dash pattern and full opacity, for one of several lines
  dash?: readonly number[]
  alpha?: number
  // A small text at the right end of the line, for the levels that are several: PDH, PDL, OR, ATR
  label?: string
}

const END_LABEL_FONT = "600 10px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
const END_LABEL_HEIGHT = 12
const END_LABEL_MARGIN = 4

type LabelBox = { left: number; right: number; y: number }

/**
 * Where a line's end label goes: right-aligned to end at the last point
 * (kept inside the plot), just above the line. None for a line with no points.
 */
export function labelAnchor(
  placed: readonly [number, number][],
  width: number,
  plotWidth: number,
): LabelBox | null {
  const last = placed.at(-1)
  if (!last) return null
  const right = Math.min(last[0], plotWidth - END_LABEL_MARGIN)
  return { left: right - width, right, y: last[1] - 3 }
}

/** The y for a label so it doesn't sit on one already placed: nudged up by a label's height. */
export function staggerLabel(box: LabelBox, taken: readonly LabelBox[]): number {
  let { y } = box
  for (let moved = true; moved; ) {
    moved = false
    for (const other of taken) {
      if (
        box.left < other.right &&
        other.left < box.right &&
        Math.abs(other.y - y) < END_LABEL_HEIGHT
      ) {
        y = other.y - END_LABEL_HEIGHT
        moved = true
      }
    }
  }
  return y
}

/**
 * The points, in media pixels, to stroke for a stretch drawn at these: a
 * lone point, which a line through it wouldn't show, as a level tick across
 * its candle, halfWidth to each side.
 */
export function strokePoints(
  points: readonly [number, number][],
  halfWidth: number,
): [number, number][] {
  if (points.length !== 1) return [...points]
  const [[x, y]] = points
  return [
    [x - halfWidth, y],
    [x + halfWidth, y],
  ]
}

/**
 * The indicators on, as thin lines over the candles and the bars' strip
 * and under the bubbles, each stretch apart; and each one's last value
 * on the price axis, with its title, in its color. They follow the chart's
 * zoom and scroll, and give the price scale nothing (no autoscaleInfo): a
 * moving average far from the price doesn't squash the candles. Whoever
 * made it hears, on each change, what each indicator draws over the candles
 * it has (the live ones too), so the dropdown says just that.
 */
export class IndicatorsPrimitive implements ISeriesPrimitive<Time> {
  // Every candle on the chart, the pre-market ones too (they place instants)
  private candles: readonly Candle[] = []
  private interval: Interval | null = null
  private on: IndicatorLayers | null = null
  private settings: IndicatorSettings = DEFAULT_INDICATOR_SETTINGS
  private colors: Partial<PerIndicator<string>> = {}
  private downColors: Partial<PerIndicator<string>> = {}
  private lines: Line[] = []
  // The relative volume at each candle's time, while RVOL is on
  private rvol = new Map<number, number>()
  private axisViews: ISeriesPrimitiveAxisView[] = []
  private chart: IChartApi | null = null
  private series: ISeriesApi<SeriesType, Time> | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPrimitivePaneView[]
  // The labels' text color, over each indicator's own
  private labelText: string
  // Hears what each indicator draws over the candles, when that changes
  private readonly onStatuses: (statuses: IndicatorStatuses) => void
  // The last it heard, to tell it only changes
  private statusesHeard: string | null = null

  constructor(labelText: string, onStatuses: (statuses: IndicatorStatuses) => void) {
    this.labelText = labelText
    this.onStatuses = onStatuses
    this.views = [{ renderer: () => ({ draw: (t) => this.draw(t) }) }]
  }

  /** The candles on the chart, in time order, as loaded, and their interval. */
  setCandles(candles: readonly Candle[], interval: Interval) {
    this.candles = candles
    this.interval = interval
    this.recompute()
  }

  /** A live candle: the one in progress, or a new one. */
  updateCandle(candle: Candle) {
    this.candles = withLiveCandle(this.candles, candle)
    this.recompute()
  }

  /** The relative volume of the candle at this time; none with RVOL off or no value there. */
  rvolAt(time: number): number | undefined {
    return this.rvol.get(time)
  }

  /** The labels' text color, from the theme. */
  setLabelText(labelText: string) {
    this.labelText = labelText
    this.requestUpdate?.()
  }

  /** Which indicators to draw, and in which colors. */
  setIndicators(
    on: IndicatorLayers,
    colors: PerIndicator<string>,
    downColors: PerIndicator<string> = colors,
  ) {
    this.on = on
    this.colors = colors
    this.downColors = downColors
    this.recompute()
  }

  /** What the indicators that have a choice are worked out with. */
  setSettings(settings: IndicatorSettings) {
    this.settings = settings
    this.recompute()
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

  priceAxisViews() {
    return this.axisViews
  }

  // The x of an instant: a candle's, or between two candles' by how far it is
  // (a crossing of two averages falls between them)
  private xOf(time: number): number | null {
    const timeScale = this.chart?.timeScale()
    if (!timeScale) return null
    const { candles } = this
    let lo = 0
    let hi = candles.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (candles[mid].time <= time) lo = mid
      else hi = mid - 1
    }
    const here = candles[lo]
    const next = candles[lo + 1]
    if (!here || here.time === time || !next || time < here.time) {
      return timeScale.timeToCoordinate(time as Time)
    }
    const x0 = timeScale.timeToCoordinate(here.time as Time)
    const x1 = timeScale.timeToCoordinate(next.time as Time)
    if (x0 === null || x1 === null) return null
    return x0 + ((x1 - x0) * (time - here.time)) / (next.time - here.time)
  }

  // All of it again on each change: at most ~7,800 candles (20 sessions at 1m)
  private recompute() {
    const { on, interval } = this
    if (interval === null) return
    // The pre-market candles (spec 30) are there only while the setting is on; each indicator takes what it needs
    const { candles } = this
    const { settings } = this
    const lines = indicatorLines(candles, interval, settings)
    const context = { ...settings, interval }
    // The band follows the VWAP: with its line off, it isn't drawn
    this.lines = INDICATORS.filter(({ id }) => on?.[id] && (id !== 'vwapBand' || on.vwap))
      .flatMap((indicator): Line[] => {
        const color = this.colors[indicator.id] ?? ''
        // The ATR levels are several lines, each with its own label and weight
        if (indicator.levels) {
          return indicator.levels(candles, context).map((level) => ({
            indicator,
            title: level.label,
            label: `${indicator.title} ${level.label}`,
            color,
            segments: level.segments,
            lower: [],
            tones: [],
            // The previous close solid, the levels dashed and the full ATR's stronger
            dash: level.percent === null ? [] : [6, 4],
            alpha: level.percent === null || level.percent === 100 ? 1 : 0.6,
          }))
        }
        // The opening range is two lines, its high and its low, each with its own label
        if (indicator.id === 'openingRange') {
          const title = `${indicator.title}H ${settings.orMinutes}`
          return [
            {
              indicator,
              title,
              label: `${indicator.title}H`,
              color,
              segments: lines[indicator.id].segments,
              lower: [],
              tones: [],
            },
            {
              indicator,
              title: `${indicator.title}L ${settings.orMinutes}`,
              label: `${indicator.title}L`,
              color,
              segments: indicator.lower?.(candles, context) ?? [],
              lower: [],
              tones: [],
            },
          ]
        }
        return [
          {
            indicator,
            title: indicator.title,
            label: indicator.id === 'pdh' || indicator.id === 'pdl' ? indicator.title : undefined,
            color,
            segments: lines[indicator.id].segments,
            lower: indicator.lower?.(candles, context) ?? [],
            tones: (indicator.tones?.(candles) ?? []).map((tone) =>
              tone === 'down' ? (this.downColors[indicator.id] ?? '') : color,
            ),
          },
        ]
      })
      .filter((line) => line.segments.length > 0)
    // A volume-bar indicator draws no line: GexChart colors its bars by it
    this.rvol = new Map(
      this.lines
        .filter((line) => line.indicator.bars)
        .flatMap((line) => line.segments.flat().map((p): [number, number] => [p.time, p.value])),
    )
    this.lines = this.lines.filter((line) => !line.indicator.bars)
    this.axisViews = this.lines
      .filter((line) => line.lower.length === 0)
      .map((line) => this.axisView(line))
    this.requestUpdate?.()
    const statuses = indicatorStatuses(lines)
    const heard = JSON.stringify(statuses)
    if (heard !== this.statusesHeard) {
      this.statusesHeard = heard
      this.onStatuses(statuses)
    }
  }

  // The last value of the last stretch, titled: `20 763.53`
  private axisView({ title, color, segments }: Line): ISeriesPrimitiveAxisView {
    const value = segments.at(-1)!.at(-1)!.value
    return {
      coordinate: () => this.series?.priceToCoordinate(value) ?? -1,
      text: () => `${title} ${this.series?.priceFormatter().format(value) ?? value}`,
      textColor: () => this.labelText,
      backColor: () => color,
      visible: () => this.series?.priceToCoordinate(value) != null,
    }
  }

  private draw(target: Target) {
    const { chart, series } = this
    if (!chart || !series || this.lines.length === 0) return
    const timeScale = chart.timeScale()
    // A lone point's tick is as wide as a candle's room, and shows at any zoom
    const halfWidth = Math.max(timeScale.options().barSpacing / 2, 2)
    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      const taken: LabelBox[] = []
      context.save()
      context.lineWidth = 1
      context.lineJoin = 'round'
      for (const { color, segments, lower, tones } of this.lines) {
        if (lower.length === 0) continue
        segments.forEach((upper, i) => {
          context.fillStyle = tones[i] ?? color
          const edge = (points: Segment) =>
            points.flatMap((p): [number, number][] => {
              const x = this.xOf(p.time)
              const y = series.priceToCoordinate(p.value)
              return x !== null && y !== null ? [[x, y]] : []
            })
          const top = edge(upper)
          const bottom = edge(lower[i] ?? []).reverse()
          if (top.length < 2 || bottom.length < 2) return
          context.beginPath()
          context.moveTo(...top[0])
          for (const point of [...top.slice(1), ...bottom]) context.lineTo(...point)
          context.closePath()
          context.fill()
        })
      }
      for (const { indicator, color, segments, lower, dash, alpha, label } of this.lines) {
        if (lower.length > 0) continue
        context.strokeStyle = color
        context.globalAlpha = alpha ?? 1
        context.setLineDash([...(dash ?? indicator.dash ?? [])])
        let ends: [number, number][] = []
        for (const segment of segments) {
          const placed: [number, number][] = []
          for (const point of segment) {
            const x = timeScale.timeToCoordinate(point.time as Time)
            const y = series.priceToCoordinate(point.value)
            if (x !== null && y !== null) placed.push([x, y])
          }
          if (placed.length > 0) ends = placed
          const stroke = strokePoints(placed, halfWidth)
          if (stroke.length === 0) continue
          context.beginPath()
          context.moveTo(...stroke[0])
          for (const point of stroke.slice(1)) context.lineTo(...point)
          context.stroke()
        }
        // The line's label, at the end of its last stretch
        if (label && ends.length > 0) {
          context.globalAlpha = 1
          context.setLineDash([])
          context.font = END_LABEL_FONT
          context.textAlign = 'left'
          context.textBaseline = 'bottom'
          context.fillStyle = color
          const anchor = labelAnchor(ends, context.measureText(label).width, mediaSize.width)
          if (anchor) {
            anchor.y = staggerLabel(anchor, taken)
            taken.push(anchor)
            context.fillText(label, anchor.left, anchor.y)
          }
        }
      }
      context.restore()
    })
  }
}
