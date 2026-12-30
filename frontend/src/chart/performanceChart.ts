// The journal's performance chart (spec 82): a line for the account and one
// for each index shown, by date, the whole period always in view. It draws
// what performanceCurve.ts worked out.

import {
  createChart,
  LineSeries,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type LineData,
  type Time,
  type WhitespaceData,
} from 'lightweight-charts'
import type { IndexId } from '../performanceCurve.ts'
import { sessionLabelOf } from '../time.ts'

export type CurveId = 'you' | IndexId
export type Line = { id: CurveId; name: string; values: readonly (number | null)[] }

// The date under the pointer, by its place in them, and where it is in the chart's width
export type Hover = { index: number; x: number; width: number }

const COLORS: Record<CurveId, string> = { you: '--curve-you', SPY: '--curve-spy', QQQ: '--curve-qqq' }

const cssColor = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

export class PerformanceChart {
  private readonly chart: IChartApi
  private readonly series = new Map<CurveId, ISeriesApi<'Line'>>()
  private zero: IPriceLine | null = null
  private count = 0

  /** onHover hears the date under the pointer, null once it's left. */
  constructor(container: HTMLElement, onHover: (at: Hover | null) => void) {
    this.chart = createChart(container, {
      autoSize: true,
      // The whole period, always: nothing to scroll or zoom
      handleScroll: false,
      handleScale: false,
      timeScale: { minBarSpacing: 0.01 },
      // The box says each line's value
      crosshair: { horzLine: { visible: false, labelVisible: false } },
      localization: { locale: 'en-US', timeFormatter: (time: Time) => sessionLabelOf(time as string) },
    })
    this.chart.timeScale().subscribeSizeChange(() => this.showAll())
    this.chart.subscribeCrosshairMove(({ point, logical }) =>
      onHover(
        point && logical !== undefined && logical >= 0 && logical < this.count
          ? { index: logical, x: point.x, width: container.clientWidth }
          : null,
      ),
    )
  }

  /** The lines, one value for each date, drawn anew in the theme's colors and font. */
  draw(dates: readonly string[], lines: readonly Line[], format: (value: number) => string, fontFamily: string) {
    const border = cssColor('--border')
    this.chart.applyOptions({
      layout: {
        background: { color: cssColor('--panel') },
        textColor: cssColor('--text-muted'),
        fontFamily,
        // The charts behind carry it
        attributionLogo: false,
      },
      grid: { vertLines: { color: cssColor('--grid') }, horzLines: { color: cssColor('--grid') } },
      rightPriceScale: { borderColor: border },
      timeScale: { borderColor: border },
    })
    for (const [id, series] of this.series) {
      if (lines.some((line) => line.id === id)) continue
      this.chart.removeSeries(series)
      this.series.delete(id)
    }
    this.count = dates.length
    for (const { id, name, values } of lines) {
      let series = this.series.get(id)
      if (!series) {
        series = this.chart.addSeries(LineSeries, { lineWidth: 2, priceLineVisible: false })
        this.series.set(id, series)
        if (id === 'you') {
          this.zero = series.createPriceLine({ price: 0, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' })
        }
      }
      series.applyOptions({
        color: cssColor(COLORS[id]),
        title: name,
        priceFormat: { type: 'custom', formatter: format, minMove: 0.01 },
      })
      series.setData(
        dates.map((time, n): LineData | WhitespaceData => {
          const value = values[n]
          return value === null ? { time } : { time, value }
        }),
      )
    }
    this.zero?.applyOptions({ color: cssColor('--text-muted') })
    this.showAll()
  }

  remove() {
    this.chart.remove()
  }

  private showAll() {
    if (this.count) this.chart.timeScale().setVisibleLogicalRange({ from: -0.5, to: this.count - 0.5 })
  }
}
