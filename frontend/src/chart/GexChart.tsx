import {
  CandlestickSeries,
  createChart,
  createTextWatermark,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  TickMarkType,
  type HistogramData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ITextWatermarkPluginApi,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
  type WhitespaceData,
} from 'lightweight-charts'
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { CandleCountdown } from '../components/CandleCountdown.tsx'
import { Legend } from '../components/Legend.tsx'
import { BubbleTooltip, Tooltip, type Placement } from '../components/Tooltip.tsx'
import type { IndicatorLayers } from '../indicatorLayers.ts'
import { perIndicator, type IndicatorStatuses } from '../indicators.ts'
import { intervalSeconds, type Interval } from '../interval.ts'
import type { MapMode } from '../layers.ts'
import type { Bubbles } from '../liquidity.ts'
import {
  dayET,
  lastSessionLength,
  opensSession,
  sessionStarts,
  timeET,
} from '../time.ts'
import type {
  BookSample,
  Candle,
  Group,
  Metric,
  ProfileBar,
  ProfileStrike,
} from '../types.ts'
import { BubblesPrimitive } from './bubblesPrimitive.ts'
import { GammaZonesPrimitive } from './gammaZonesPrimitive.ts'
import { GexProfilePrimitive } from './gexProfilePrimitive.ts'
import { HeatmapPrimitive } from './heatmapPrimitive.ts'
import { IndicatorsPrimitive } from './indicatorsPrimitive.ts'
import { LevelLabelsPrimitive } from './levelLabelsPrimitive.ts'
import { SessionLinesPrimitive } from './sessionLinesPrimitive.ts'
import { SnapshotLinePrimitive } from './snapshotLinePrimitive.ts'
import type { Level } from './levels.ts'

// Live candles go straight to the chart, one by one: as state, React could
// batch two into one render and drop the first
export type GexChartHandle = {
  /** Draw an update of the candle in progress, or a new one. */
  updateCandle: (candle: Candle) => void
  /** Back to the view as loaded, however it was scrolled, zoomed or scaled. */
  resetView: () => void
}

type Props = {
  symbol: string
  interval: Interval
  // The history's candles as loaded; updates come through ref
  candles: Candle[]
  // The start, in Unix seconds, of the candle in progress, its countdown
  // shown: none with the market closed, nor in a past session
  candleStart: number | null
  spot: number | null
  // When the profile shown was taken, in Unix seconds, if it isn't the live
  // one: a vertical line marks the candle it falls in
  snapshotAt: number | null
  // The GEX profile's bars, in strike order; none until it loads
  bars: ProfileBar[]
  // What the bars are of, which sets their colors
  metric: Metric
  // Whether the bars are drawn: hidden, the candles take their strip
  barsShown: boolean
  // What IB sent of each strike's call and put, for the tooltip
  strikes: ProfileStrike[]
  // Its major levels, zero gamma and expected move, unless they're hidden
  levels: Level[]
  // The bubbles of the groups of trades since the ticker loaded
  bubbles: Bubbles
  // The samples of the book since the ticker loaded, the liquidity map
  samples: BookSample[]
  // The liquidity map as its walls or as points
  mapMode: MapMode
  // The intensity under which the map's points are not painted
  mapFloor: number
  // The share of the scale a wall's size is from
  wallFloor: number
  // The seconds a wall is held at least
  wallSeconds: number
  // Which indicators are drawn over the candles
  indicatorLayers: IndicatorLayers
  // Hears, on each change, whether each indicator draws a line over the
  // candles on the chart (the live ones too), and if not, why
  onIndicatorStatuses: (statuses: IndicatorStatuses) => void
  // The ticker's candles are on their way: the chart, empty, says so
  loading: boolean
  ref?: Ref<GexChartHandle>
}

type Chart = {
  chart: IChartApi
  series: ISeriesApi<'Candlestick'>
  volume: ISeriesApi<'Histogram'>
  watermark: ITextWatermarkPluginApi<Time>
  gammaZones: GammaZonesPrimitive
  sessionLines: SessionLinesPrimitive
  profile: GexProfilePrimitive
  levelLabels: LevelLabelsPrimitive
  bubbles: BubblesPrimitive
  heatmap: HeatmapPrimitive
  indicators: IndicatorsPrimitive
  snapshotLine: SnapshotLinePrimitive
  spotLine: IPriceLine | null
  levelLines: IPriceLine[]
}

// The bar or bubble under the pointer, and where its tooltip goes
type Hover = Placement & ({ bar: ProfileBar } | { group: Group })

// Gap, in pixels, between the last candle and the bars' strip
const STRIP_GAP = 8
// Candles are spaced to fill the room left of the strip, within these bounds (pixels)
const MIN_BAR_SPACING = 1
const MAX_BAR_SPACING = 12

// The volume's own price scale, hidden, and the share of the pane it's
// left at the bottom of
const VOLUME_SCALE = 'volume'
const VOLUME_HEIGHT = 0.2

// At 1 px, LineStyle.Dashed (2 on, 2 off) looks dotted
const LEVEL_LINE_STYLES: Record<Level['style'], LineStyle> = {
  dashed: LineStyle.LargeDashed,
  dotted: LineStyle.Dotted,
  'sparse-dotted': LineStyle.SparseDotted,
}

// The CSS variables with each metric's bar colors: OI's apart from VOL's
const BAR_COLORS: Record<Metric, { positive: string; negative: string }> = {
  VOL: { positive: '--bar-positive', negative: '--bar-negative' },
  OI: { positive: '--oi-bar-positive', negative: '--oi-bar-negative' },
}

function cssColor(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

function watermarkLine(text: string) {
  return { text, color: cssColor('--watermark'), fontSize: 72 }
}

function bar({ time, open, high, low, close }: Candle) {
  return { time: time as UTCTimestamp, open, high, low, close }
}

/** The candle's volume bar, in its color; none where IB has no volume. */
function volumeBar(candle: Candle): HistogramData | WhitespaceData {
  const time = candle.time as UTCTimestamp
  if (candle.volume === null) return { time }
  const color = cssColor(candle.close >= candle.open ? '--volume-positive' : '--volume-negative')
  return { time, value: candle.volume, color }
}

/**
 * Fit the last session's candles into the chart left of the bars' strip,
 * the last one by it; the history before them is left of the chart.
 */
function keepCandlesLeft({ chart, series, profile }: Chart) {
  const timeScale = chart.timeScale()
  const width = timeScale.width()
  // Not laid out yet: the first size change fits them
  if (!width) return
  const strip = profile.stripWidth(width)
  // One bar more than there are, so the first one isn't cut in half
  const slots = lastSessionLength(series.data().map((candle) => candle.time as number)) + 1
  const barSpacing = Math.min(
    Math.max((width - strip - STRIP_GAP) / slots, MIN_BAR_SPACING),
    MAX_BAR_SPACING,
  )
  timeScale.applyOptions({ barSpacing, rightOffset: (strip + STRIP_GAP) / barSpacing })
}

/** A line before each session's first candle but the first's. */
function markSessions({ series, sessionLines }: Chart) {
  sessionLines.setStarts(sessionStarts(series.data().map((candle) => candle.time as number)))
}

/** The candles' times to the bubbles, which place each group among them. */
function placeBubbles({ series, bubbles, heatmap }: Chart, interval: Interval) {
  const times = series.data().map((candle) => candle.time as number)
  bubbles.setCandles(times, intervalSeconds(interval))
  heatmap.setCandles(times, intervalSeconds(interval))
}

/** Draw candle on the chart, unless it's older than the last one there. */
function updateCandle(current: Chart, candle: Candle, interval: Interval) {
  const last = current.series.data().at(-1)?.time as number | undefined
  if (last !== undefined && candle.time < last) return
  current.series.update(bar(candle))
  current.volume.update(volumeBar(candle))
  current.indicators.updateCandle(candle)
  if (last === undefined || candle.time > last) placeBubbles(current, interval)
  // A candle that opens a session fits it, after a line. Any other leaves
  // the view as it is: at the last candle, Lightweight Charts shifts it by
  // one (shiftVisibleRangeOnNewBar, the right offset unchanged, so clear of
  // the bars); dragged away from it, it stays put
  if (opensSession(last, candle.time)) {
    markSessions(current)
    keepCandlesLeft(current)
  }
}

/** The prices fitted again, and the last session left of the bars, scrolled to its last candle. */
function resetView(current: Chart) {
  current.series.priceScale().applyOptions({ autoScale: true })
  // Its right offset also scrolls the chart back to it
  keepCandlesLeft(current)
}

export function GexChart({
  symbol,
  interval,
  candles,
  candleStart,
  spot,
  snapshotAt,
  bars,
  metric,
  barsShown,
  strikes,
  levels,
  bubbles,
  samples,
  mapMode,
  mapFloor,
  wallFloor,
  wallSeconds,
  indicatorLayers,
  onIndicatorStatuses,
  loading,
  ref,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<Chart | null>(null)
  const [hover, setHover] = useState<Hover | null>(null)
  // Live candles are placed among the bubbles by the interval they're of
  const intervalRef = useRef(interval)
  // The chart, made once, tells the latest listener
  const onIndicatorStatusesRef = useRef(onIndicatorStatuses)
  useEffect(() => {
    onIndicatorStatusesRef.current = onIndicatorStatuses
  }, [onIndicatorStatuses])

  useEffect(() => {
    const chart = createChart(containerRef.current!, {
      autoSize: true,
      layout: {
        background: { color: cssColor('--bg') },
        textColor: cssColor('--text-muted'),
        // Lightweight Charts' licence asks for its logo
        attributionLogo: true,
      },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      // The default, Magnet, pins the horizontal line to the candle's close
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: cssColor('--border') },
      timeScale: {
        borderColor: cssColor('--border'),
        timeVisible: true,
        tickMarkFormatter: (time: Time, type: TickMarkType) =>
          type === TickMarkType.Time ? timeET(time as number) : dayET(time as number),
      },
      localization: {
        timeFormatter: (time: Time) => `${dayET(time as number)} ${timeET(time as number)}`,
      },
    })
    // Added first, so the candles are drawn over it
    const volume = chart.addSeries(HistogramSeries, {
      priceScaleId: VOLUME_SCALE,
      priceFormat: { type: 'volume' },
      lastValueVisible: false,
      priceLineVisible: false,
    })
    chart.priceScale(VOLUME_SCALE).applyOptions({
      scaleMargins: { top: 1 - VOLUME_HEIGHT, bottom: 0 },
    })
    const series = chart.addSeries(CandlestickSeries, {
      upColor: cssColor('--positive'),
      downColor: cssColor('--negative'),
      borderVisible: false,
      wickUpColor: cssColor('--positive'),
      wickDownColor: cssColor('--negative'),
      // The SPOT label stands for the last price
      lastValueVisible: false,
      priceLineVisible: false,
    })
    const watermark = createTextWatermark(chart.panes()[0], { lines: [] })
    const gammaZones = new GammaZonesPrimitive(cssColor('--positive-zone'), cssColor('--negative-zone'))
    series.attachPrimitive(gammaZones)
    // The map and the bubbles stop where the bars' strip starts, if they're shown
    const profile = new GexProfilePrimitive()
    const stripWidth = (paneWidth: number) => profile.stripWidth(paneWidth)
    // Over the zones, under the volume and the candles
    const heatmap = new HeatmapPrimitive(stripWidth, cssColor('--text-muted'), cssColor('--bg'))
    series.attachPrimitive(heatmap)
    const sessionLines = new SessionLinesPrimitive(cssColor('--session-line'))
    series.attachPrimitive(sessionLines)
    series.attachPrimitive(profile)
    const levelLabels = new LevelLabelsPrimitive(cssColor('--bg'))
    series.attachPrimitive(levelLabels)
    const snapshotLine = new SnapshotLinePrimitive(cssColor('--text-muted'))
    series.attachPrimitive(snapshotLine)
    // Over the candles and the levels, under the bubbles
    const indicators = new IndicatorsPrimitive(stripWidth, cssColor('--bg'), (statuses) =>
      onIndicatorStatusesRef.current(statuses),
    )
    series.attachPrimitive(indicators)
    const bubbles = new BubblesPrimitive(stripWidth)
    series.attachPrimitive(bubbles)
    const current: Chart = {
      chart,
      series,
      volume,
      watermark,
      gammaZones,
      sessionLines,
      profile,
      levelLabels,
      bubbles,
      heatmap,
      indicators,
      snapshotLine,
      spotLine: null,
      levelLines: [],
    }
    chartRef.current = current
    // A right offset applied while the chart resizes is lost: apply it after
    let frame = 0
    const onResize = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => keepCandlesLeft(current))
    }
    chart.timeScale().subscribeSizeChange(onResize)
    const onCrosshairMove = ({ point }: MouseEventParams<Time>) => {
      // The bubbles are drawn over the candles, and where they're cut off
      // there are the bars
      const group = point ? bubbles.bubbleAt(point.x, point.y) : null
      const bar = point ? profile.barAt(point.x, point.y) : null
      const over = group ? { group } : bar ? { bar } : null
      if (!point || !over) {
        setHover(null)
        return
      }
      // Towards the middle of the chart, so the tooltip stays on it
      const pane = chart.paneSize()
      setHover({ ...over, ...point, left: point.x > pane.width / 2, above: point.y > pane.height / 2 })
    }
    chart.subscribeCrosshairMove(onCrosshairMove)
    return () => {
      cancelAnimationFrame(frame)
      chart.unsubscribeCrosshairMove(onCrosshairMove)
      chart.timeScale().unsubscribeSizeChange(onResize)
      chart.remove()
      chartRef.current = null
    }
  }, [])

  useEffect(() => {
    const current = chartRef.current!
    current.series.setData(candles.map(bar))
    current.volume.setData(candles.map(volumeBar))
    markSessions(current)
    placeBubbles(current, intervalRef.current)
    keepCandlesLeft(current)
  }, [candles])

  // The indicators' notices name the interval, which changes with the
  // candles but while a ticker loads, with none
  useEffect(() => {
    chartRef.current!.indicators.setCandles(candles, interval)
  }, [candles, interval])

  useEffect(() => {
    intervalRef.current = interval
    placeBubbles(chartRef.current!, interval)
  }, [interval])

  useEffect(() => {
    chartRef.current!.bubbles.setBubbles(bubbles, {
      buy: cssColor('--bubble-buy'),
      sell: cssColor('--bubble-sell'),
      mid: cssColor('--bubble-mid'),
      off: cssColor('--bubble-off'),
    })
  }, [bubbles])

  useEffect(() => {
    chartRef.current!.heatmap.setSamples(samples)
  }, [samples])

  useEffect(() => {
    chartRef.current!.heatmap.setMinIntensity(mapFloor)
  }, [mapFloor])

  useEffect(() => {
    chartRef.current!.heatmap.setMode(mapMode)
  }, [mapMode])

  useEffect(() => {
    chartRef.current!.heatmap.setWallOptions({ floor: wallFloor, minSeconds: wallSeconds })
  }, [wallFloor, wallSeconds])

  useEffect(() => {
    const colors = perIndicator(({ color }) => cssColor(color))
    chartRef.current!.indicators.setIndicators(indicatorLayers, colors)
  }, [indicatorLayers])

  // Another ticker's prices: fit them again, even if the axis was dragged
  // (which turns autoscale off for good)
  useEffect(() => {
    chartRef.current!.series.priceScale().applyOptions({ autoScale: true })
  }, [symbol])

  useImperativeHandle(
    ref,
    () => ({
      updateCandle: (candle) => {
        if (chartRef.current) updateCandle(chartRef.current, candle, intervalRef.current)
      },
      resetView: () => {
        if (chartRef.current) resetView(chartRef.current)
      },
    }),
    [],
  )

  useEffect(() => {
    const current = chartRef.current!
    if (spot === null) {
      if (current.spotLine) current.series.removePriceLine(current.spotLine)
      current.spotLine = null
    } else if (current.spotLine) {
      current.spotLine.applyOptions({ price: spot, title: symbol })
    } else {
      // Only its label on the axis, titled with the ticker, as `SPY 763.53`
      current.spotLine = current.series.createPriceLine({
        price: spot,
        color: cssColor('--spot'),
        lineVisible: false,
        axisLabelVisible: true,
        title: symbol,
      })
    }
  }, [spot, symbol])

  useEffect(() => {
    // The candle the snapshot falls in: the last that started at or before it
    const candle = candles.findLast((candle) => snapshotAt !== null && candle.time <= snapshotAt)
    chartRef.current!.snapshotLine.setTime(candle ? (candle.time as UTCTimestamp) : null)
  }, [snapshotAt, candles])

  // None while loading, so only the notice is in the middle
  useEffect(() => {
    const lines = loading ? [] : [watermarkLine(`${symbol} ${interval}`)]
    chartRef.current!.watermark.applyOptions({ lines })
  }, [symbol, interval, loading])

  useEffect(() => {
    const colors = BAR_COLORS[metric]
    chartRef.current!.profile.setBars(bars, {
      positive: cssColor(colors.positive),
      negative: cssColor(colors.negative),
    })
  }, [bars, metric])

  // Hidden bars give their strip to the candles, and the strikes no longer
  // stretch the price scale
  useEffect(() => {
    const current = chartRef.current!
    current.profile.setShown(barsShown)
    keepCandlesLeft(current)
  }, [barsShown])

  useEffect(() => {
    const current = chartRef.current!
    for (const line of current.levelLines) current.series.removePriceLine(line)
    current.levelLines = levels.map((level) =>
      current.series.createPriceLine({
        price: level.price,
        color: cssColor(level.color),
        lineWidth: 1,
        lineStyle: LEVEL_LINE_STYLES[level.style],
        // The major levels' labels are in their pills, not again on the axis
        axisLabelVisible: level.kind !== 'major',
        title: level.title,
      }),
    )
    // The background is tinted on each side of the zero gamma, while it's shown
    const zeroGamma = levels.find((level) => level.kind === 'zero-gamma')
    current.gammaZones.setZeroGamma(zeroGamma?.price ?? null)
    // The major levels also have a pill at the left edge, as in the reference
    current.levelLabels.setLabels(
      levels
        .filter((level) => level.kind === 'major')
        .map((level) => ({
          price: level.price,
          text: level.label,
          color: cssColor(level.color),
        })),
    )
  }, [levels])

  // A bar of the profile shown, not of one since replaced; or a bubble's group
  const hoveredBar = hover && 'bar' in hover && bars.includes(hover.bar) ? hover : null
  const hoveredGroup = hover && 'group' in hover && bubbles.groups.includes(hover.group) ? hover : null

  return (
    <div className="gex-chart">
      <div className="gex-chart-canvas" ref={containerRef} />
      <Legend levels={levels.filter((level) => level.kind === 'major')} />
      {candleStart !== null && <CandleCountdown start={candleStart} interval={interval} />}
      {loading && (
        <div className="chart-loading" role="status">
          cargando {symbol}…
        </div>
      )}
      {hoveredGroup && <BubbleTooltip {...hoveredGroup} />}
      {hoveredBar && (
        <Tooltip
          {...hoveredBar}
          sides={strikes.find((entry) => entry.strike === hoveredBar.bar.strike)}
        />
      )}
    </div>
  )
}
