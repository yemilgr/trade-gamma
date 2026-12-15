// The Market Internals Score's pane (spec 65), the last one under the
// candles': the score as a histogram in its tones, its signal and, if asked
// for, a line for each component. It draws what internals.ts worked out, when
// told to: nothing here follows the price.

import {
  HistogramSeries,
  LineSeries,
  LineStyle,
  type AutoscaleInfo,
  type HistogramData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type LineData,
  type UTCTimestamp,
  type WhitespaceData,
} from 'lightweight-charts'
import {
  MIS_COMPONENTS,
  MIS_NEUTRAL,
  MIS_THRESHOLD,
  type CandlePoint,
  type MisComponent,
  type ScoreSession,
  type Tone,
} from '../internals.ts'
import type { Interval } from '../interval.ts'
import { drawOn, formatScore } from '../mis.ts'

export type MisColors = Record<Tone | 'signal' | MisComponent | 'threshold' | 'neutral' | 'zero', string>

// The pane's height, of the candles'
const HEIGHT = 0.3

// The scale's levels: a trend day's, dashed, and a mixed market's band, dotted
const LEVELS = [
  { score: 0, style: LineStyle.Solid, color: 'zero' },
  { score: MIS_NEUTRAL, style: LineStyle.Dotted, color: 'neutral' },
  { score: -MIS_NEUTRAL, style: LineStyle.Dotted, color: 'neutral' },
  { score: MIS_THRESHOLD, style: LineStyle.LargeDashed, color: 'threshold' },
  { score: -MIS_THRESHOLD, style: LineStyle.LargeDashed, color: 'threshold' },
] as const

// The whole scale, whatever the score: its levels are always in sight
const wholeScale = (): AutoscaleInfo => ({ priceRange: { minValue: -100, maxValue: 100 } })

const LINE_OPTIONS = {
  lastValueVisible: false,
  priceLineVisible: false,
  crosshairMarkerVisible: false,
  autoscaleInfoProvider: wholeScale,
  priceFormat: { type: 'custom', formatter: formatScore, minMove: 1 },
} as const

type Drawn<Data> = Data | WhitespaceData

export class MisPane {
  private readonly chart: IChartApi
  private readonly score: ISeriesApi<'Histogram'>
  private readonly signal: ISeriesApi<'Line'>
  private readonly levels: IPriceLine[]
  private components: Record<MisComponent, ISeriesApi<'Line'>> | null = null
  private colors: MisColors
  // The time of the last point on the chart, null with none
  private drawn: number | null = null

  constructor(chart: IChartApi, colors: MisColors) {
    this.chart = chart
    this.colors = colors
    const pane = chart.addPane()
    this.score = pane.addSeries(HistogramSeries, {
      title: 'MIS',
      priceFormat: { type: 'custom', formatter: formatScore, minMove: 1 },
      autoscaleInfoProvider: wholeScale,
      // The score now, on the axis
      lastValueVisible: true,
      priceLineVisible: false,
    })
    this.score.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.06 } })
    this.levels = LEVELS.map(({ score, style, color }) =>
      this.score.createPriceLine({
        price: score,
        color: colors[color],
        lineWidth: 1,
        lineStyle: style,
        axisLabelVisible: false,
        title: '',
      }),
    )
    this.signal = pane.addSeries(LineSeries, { ...LINE_OPTIONS, color: colors.signal, lineWidth: 2 })
    pane.setStretchFactor(HEIGHT)
  }

  /** The theme's colors, and whether the components have lines: seen once it's drawn anew. */
  setLook(colors: MisColors, components: boolean) {
    this.colors = colors
    LEVELS.forEach(({ color }, i) => this.levels[i].applyOptions({ color: colors[color] }))
    this.signal.applyOptions({ color: colors.signal })
    if (!components && this.components) {
      for (const id of MIS_COMPONENTS) this.chart.removeSeries(this.components[id])
      this.components = null
    } else if (components && !this.components) {
      const pane = this.score.getPane()
      const line = (id: MisComponent) =>
        pane.addSeries(LineSeries, { ...LINE_OPTIONS, color: colors[id], lineWidth: 1 })
      this.components = { tick: line('tick'), add: line('add'), vold: line('vold'), trin: line('trin') }
    } else if (this.components) {
      for (const id of MIS_COMPONENTS) this.components[id].applyOptions({ color: colors[id] })
    }
  }

  /** Draw the session on the chart's candles: what changed from a minute on, or all of it (null). */
  draw(session: ScoreSession, interval: Interval, candles: readonly { time: number }[], from: number | null) {
    const { anew, points } = drawOn(session, interval, candles, { drawn: this.drawn, from })
    if (anew) {
      this.score.setData(points.map((point) => this.bar(point)))
      this.signal.setData(points.map(signalPoint))
      for (const id of this.componentIds()) this.components![id].setData(points.map((point) => componentPoint(point, id)))
      this.drawn = null
    } else {
      for (const point of points) {
        this.score.update(this.bar(point))
        this.signal.update(signalPoint(point))
        for (const id of this.componentIds()) this.components![id].update(componentPoint(point, id))
      }
    }
    this.drawn = points.at(-1)?.time ?? this.drawn
  }

  /** Empty, before other candles come: a point left without its candle would be a bar of its own. */
  clear() {
    if (this.drawn === null) return
    this.score.setData([])
    this.signal.setData([])
    for (const id of this.componentIds()) this.components![id].setData([])
    this.drawn = null
  }

  /** Take it off the chart, the pane with its last series. */
  remove() {
    for (const id of this.componentIds()) this.chart.removeSeries(this.components![id])
    this.chart.removeSeries(this.signal)
    this.chart.removeSeries(this.score)
  }

  private componentIds(): readonly MisComponent[] {
    return this.components ? MIS_COMPONENTS : []
  }

  private bar({ time, score, tone }: CandlePoint): Drawn<HistogramData> {
    return score === null || tone === null ? whitespace(time) : { time: at(time), value: score, color: this.colors[tone] }
  }
}

const at = (time: number) => time as UTCTimestamp
const whitespace = (time: number): WhitespaceData => ({ time: at(time) })

function linePoint(time: number, value: number | null): Drawn<LineData> {
  return value === null ? whitespace(time) : { time: at(time), value }
}

const signalPoint = ({ time, signal }: CandlePoint) => linePoint(time, signal)

function componentPoint({ time, components }: CandlePoint, id: MisComponent) {
  const value = components[id]
  return linePoint(time, value === null ? null : 100 * value)
}
