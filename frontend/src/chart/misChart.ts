// The market panel's chart (spec 68): the score (spec 65) as a histogram in
// its tones, its signal and, if asked for, a line for each component, by the
// minute on a time axis of its own with the whole session always in view. It
// draws what internals.ts worked out, when told to: nothing here follows the
// price.

import {
  CrosshairMode,
  createChart,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type AutoscaleInfo,
  type HistogramData,
  type IChartApi,
  type IPanePrimitive,
  type IPanePrimitivePaneView,
  type IPriceLine,
  type ISeriesApi,
  type LineData,
  type UTCTimestamp,
  type MouseEventParams,
  type PaneAttachedParameter,
  type Time,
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
import { candleAt } from '../crosshair.ts'
import { drawOn, formatScore, sessionMinutes, type MisNotice } from '../mis.ts'
import { MINUTE } from '../replay.ts'
import { timeET } from '../time.ts'

export type MisColors = Record<Tone | 'signal' | MisComponent | 'threshold' | 'neutral' | 'zero' | 'text' | 'panel', string>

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

const cssColor = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** The theme's colors of the score. */
export function misColors(): MisColors {
  return {
    up: cssColor('--mis-up'),
    'fading-up': cssColor('--mis-fading-up'),
    down: cssColor('--mis-down'),
    'fading-down': cssColor('--mis-fading-down'),
    warm: cssColor('--mis-warm'),
    signal: cssColor('--mis-signal'),
    tick: cssColor('--mis-tick'),
    add: cssColor('--mis-add'),
    vold: cssColor('--mis-vold'),
    threshold: cssColor('--text-muted'),
    text: cssColor('--text'),
    panel: cssColor('--panel'),
    neutral: cssColor('--session-line'),
    zero: cssColor('--border'),
  }
}

const NOTICE_FONT = 12
const NOTICE_PADDING = { x: 10, y: 6 }

/** A line of text in a box in the middle of a pane, over what it draws. */
class NoticePrimitive implements IPanePrimitive<Time> {
  private said: { text: string; fontFamily: string; colors: MisColors } | null = null
  private requestUpdate: (() => void) | null = null
  private readonly views: readonly IPanePrimitivePaneView[] = [
    {
      zOrder: () => 'top',
      renderer: () => ({
        draw: (target) => {
          const said = this.said
          if (!said) return
          target.useMediaCoordinateSpace(({ context, mediaSize }) => {
            context.font = `500 ${NOTICE_FONT}px ${said.fontFamily}`
            const width = Math.min(context.measureText(said.text).width + 2 * NOTICE_PADDING.x, mediaSize.width)
            const height = NOTICE_FONT + 2 * NOTICE_PADDING.y
            context.beginPath()
            context.roundRect((mediaSize.width - width) / 2, (mediaSize.height - height) / 2, width, height, 6)
            context.fillStyle = said.colors.panel
            context.fill()
            context.strokeStyle = said.colors.zero
            context.stroke()
            context.fillStyle = said.colors.text
            context.textAlign = 'center'
            context.textBaseline = 'middle'
            context.fillText(said.text, mediaSize.width / 2, mediaSize.height / 2, width - 2 * NOTICE_PADDING.x)
          })
        },
      }),
    },
  ]

  attached({ requestUpdate }: PaneAttachedParameter<Time>) {
    this.requestUpdate = requestUpdate
  }

  detached() {
    this.requestUpdate = null
  }

  paneViews() {
    return this.views
  }

  say(said: NoticePrimitive['said']) {
    this.said = said
    this.requestUpdate?.()
  }
}

export class MisChart {
  private readonly chart: IChartApi
  // Nothing but the session's minutes, so the axis has them all before they come
  private readonly grid: ISeriesApi<'Line'>
  private readonly score: ISeriesApi<'Histogram'>
  private readonly signal: ISeriesApi<'Line'>
  private readonly levels: IPriceLine[]
  private readonly notice = new NoticePrimitive()
  private components: Record<MisComponent, ISeriesApi<'Line'>> | null = null
  private colors: MisColors = misColors()
  private minutes: readonly { time: number }[] = []
  private times: number[] = []
  // The time of the last point on the chart, null with none
  private drawn: number | null = null
  // Whether the crosshair is a chart's
  private synced = false

  /** In container; onCrosshair hears the instant under the user's pointer, null once it's left. */
  constructor(container: HTMLElement, onCrosshair: (time: number | null) => void) {
    this.chart = createChart(container, {
      autoSize: true,
      // The whole session, always: nothing to scroll or zoom
      handleScroll: false,
      handleScale: false,
      crosshair: { mode: CrosshairMode.Normal },
      timeScale: {
        timeVisible: true,
        // All its minutes in a narrow window too
        minBarSpacing: 0.1,
        shiftVisibleRangeOnNewBar: false,
        tickMarkFormatter: (time: Time) => timeET(time as number),
      },
      localization: { timeFormatter: (time: Time) => timeET(time as number) },
    })
    this.grid = this.chart.addSeries(LineSeries, { ...LINE_OPTIONS })
    this.score = this.chart.addSeries(HistogramSeries, {
      title: 'MIS',
      priceFormat: { type: 'custom', formatter: formatScore, minMove: 1 },
      autoscaleInfoProvider: wholeScale,
      // The score now, on the axis
      lastValueVisible: true,
      priceLineVisible: false,
    })
    this.score.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.06 } })
    this.levels = LEVELS.map(({ score, style }) =>
      this.score.createPriceLine({
        price: score,
        lineWidth: 1,
        lineStyle: style,
        axisLabelVisible: false,
        title: '',
      }),
    )
    this.signal = this.chart.addSeries(LineSeries, { ...LINE_OPTIONS, lineWidth: 2 })
    this.chart.panes()[0].attachPrimitive(this.notice)
    this.chart.timeScale().subscribeSizeChange(() => this.showAll())
    this.chart.subscribeCrosshairMove(({ point, time, sourceEvent }: MouseEventParams<Time>) => {
      // Lightweight Charts tells again where the crosshair is, with no event,
      // as the data change: not a move
      if (!sourceEvent && point) return
      this.synced = false
      this.chart.applyOptions({ crosshair: { horzLine: { visible: true, labelVisible: true } } })
      onCrosshair(point && typeof time === 'number' ? time : null)
    })
  }

  /** The theme's colors and font, and whether the components have lines: seen once it's drawn anew. */
  setLook(fontFamily: string, components: boolean) {
    const colors = misColors()
    this.colors = colors
    this.chart.applyOptions({
      layout: {
        background: { color: colors.panel },
        textColor: cssColor('--text-muted'),
        fontFamily,
        // The charts above carry it
        attributionLogo: false,
      },
      grid: { vertLines: { color: cssColor('--grid') }, horzLines: { color: cssColor('--grid') } },
      rightPriceScale: { borderColor: colors.zero },
      timeScale: { borderColor: colors.zero },
    })
    LEVELS.forEach(({ color }, i) => this.levels[i].applyOptions({ color: colors[color] }))
    this.signal.applyOptions({ color: colors.signal })
    if (!components && this.components) {
      for (const id of MIS_COMPONENTS) this.chart.removeSeries(this.components[id])
      this.components = null
    } else if (components && !this.components) {
      const line = (id: MisComponent) =>
        this.chart.addSeries(LineSeries, { ...LINE_OPTIONS, color: colors[id], lineWidth: 1 })
      this.components = { tick: line('tick'), add: line('add'), vold: line('vold') }
    } else if (this.components) {
      for (const id of MIS_COMPONENTS) this.components[id].applyOptions({ color: colors[id] })
    }
  }

  /** Say something over it, in setLook's colors, or nothing. With no score now, the axis hasn't the last one either. */
  setNotice(notice: MisNotice | null, fontFamily: string) {
    this.notice.say(notice && { text: notice.text, fontFamily, colors: this.colors })
    this.score.applyOptions({ lastValueVisible: notice === null || notice.scored })
  }

  /** Draw the session: what changed from a minute on, or all of it (null). */
  draw(session: ScoreSession, from: number | null) {
    const another = this.times[0] !== session.open || this.times.length * MINUTE !== session.close - session.open
    if (another) {
      this.clear()
      this.minutes = sessionMinutes(session.open, session.close)
      this.times = this.minutes.map(({ time }) => time)
      this.grid.setData(this.minutes.map(({ time }) => whitespace(time)))
    }
    const { anew, points } = drawOn(session, '1m', this.minutes, { drawn: this.drawn, from })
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
    this.showAll()
  }

  /** No session to show: an empty axis. */
  clear() {
    this.grid.setData([])
    this.score.setData([])
    this.signal.setData([])
    for (const id of this.componentIds()) this.components![id].setData([])
    this.minutes = []
    this.times = []
    this.drawn = null
  }

  /** Another chart's crosshair: its vertical line at the minute of an instant, nothing for one out of the session. */
  showCrosshair(time: number | null) {
    const minute = time === null ? null : candleAt(time, this.times, MINUTE)
    if (minute === null) {
      if (this.synced) this.chart.clearCrosshairPosition()
      this.synced = false
      return
    }
    this.synced = true
    this.chart.applyOptions({ crosshair: { horzLine: { visible: false, labelVisible: false } } })
    // Any price the scale has, its line hidden
    this.chart.setCrosshairPosition(this.score.coordinateToPrice(0) ?? 0, at(minute), this.score)
  }

  remove() {
    this.chart.remove()
  }

  /** Every minute in view: fitContent would stop at the last one with a value, the rest off its right. */
  private showAll() {
    if (this.times.length) this.chart.timeScale().setVisibleLogicalRange({ from: -0.5, to: this.times.length - 0.5 })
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
