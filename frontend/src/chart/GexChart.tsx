import {
  CandlestickSeries,
  createChart,
  createTextWatermark,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TickMarkType,
  type HistogramData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ITextWatermarkPluginApi,
  type LogicalRange,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
  type WhitespaceData,
} from 'lightweight-charts'
import { edgeRequest, prependedCount, shiftRange } from '../earlier.ts'
import { containerResized, type Size } from './viewport'
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { useCandleCountdown } from '../components/CandleCountdown.tsx'
import { candleAt, type CrosshairPoint } from '../crosshair.ts'
import { BubbleTooltip, Tooltip, VolumeTooltip, type Placement } from '../components/Tooltip.tsx'
import {
  type PositionView,
  type Position,
  drag as dragDrawing,
  newHorizontalLine,
  newPosition,
  roundPrice,
  toggleExtended,
  isLocked,
  duplicate,
  newRectangle,
  newTrendLine,
  type Anchor,
  type Drawing,
  type Handle,
  type Hit,
  type Point,
  type Tool,
} from '../drawings.ts'
import type { IndicatorLayers } from '../indicatorLayers.ts'
import { perIndicator, rvolBucket, withLiveCandle, type IndicatorStatuses } from '../indicators.ts'
import type { AtrPercent, MaSources, OrMinutes } from '../indicators.ts'
import type { RvolMode } from '../rvolMode.ts'
import { intervalSeconds, type Interval } from '../interval.ts'
import { followSpot } from '../liveCandle.ts'
import type { MapMode } from '../layers.ts'
import { DISCARD_PENDING, isDuplicateDrag, TRANSMIT_PENDING } from '../shortcut.ts'
import type { Bubbles } from '../liquidity.ts'
import { resolveChartColors, type ChartColorOverrides } from '../chartColors.ts'
import { themeOf, type ThemeId } from '../theme.ts'
import { fontFamily, type FontId } from '../font.ts'
import {
  candleEnd,
  dayET,
  isDaily,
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
import { METRICS } from '../types.ts'
import { BubblesPrimitive } from './bubblesPrimitive.ts'
import { loadDrawingStyles, rememberStyle, withLastStyle, rememberRectangleExtension, withLastExtension } from '../drawingStyles.ts'
import { DrawingsPrimitive, type Box } from './drawingsPrimitive.ts'
import { OrderLinesPrimitive } from './orderLinesPrimitive.ts'
import { OrderBarPrimitive } from './orderBarPrimitive.ts'
import { TrailPathPrimitive, type PlacedPath } from './trailPathPrimitive.ts'
import { TrailPanel } from '../components/TrailPanel.tsx'
import { PendingBracketPrimitive, type DrawnBracket } from './pendingBracketPrimitive.ts'
import type { EntryAnchor } from './entryAnchor.ts'
import { EntryLegButtons, type EntryLegsOnChart } from '../components/EntryLegButtons.tsx'
import { PendingBracketBar, type BracketOnChart } from '../components/PendingBracketBar.tsx'
import type { LegKind } from '../bracket.ts'
import { dragLeg, legViews, type PendingBracket } from '../pendingBracket.ts'
import { legAt, missingLegs, openDrawn } from '../pendingOpen.ts'
import { enterButtons, type EnterWith } from '../drawnEntry.ts'
import { PendingOpenBar, type OpenOnChart } from '../components/PendingOpenBar.tsx'
import { FillMarksPrimitive } from './fillMarksPrimitive.ts'
import type { PlacedMark } from '../fillMarks.ts'
import { dragStarted, dropOutcome, priceDrag, type HeldEntry, type OrderLine, type PendingMove } from '../orderLines.ts'
import {
  barAt,
  refusalNotice,
  requestOf,
  type ProtectKind,
  type ProtectRequest,
  type Protection,
} from '../protectiveOrders.ts'
import { GammaZonesPrimitive } from './gammaZonesPrimitive.ts'
import { PremarketPrimitive } from './premarketPrimitive.ts'
import { EntryZonePrimitive } from './entryZonePrimitive.ts'
import { isPremarket, premarketBands } from '../premarket.ts'
import { GexProfilePrimitive } from './gexProfilePrimitive.ts'
import { HeatmapPrimitive } from './heatmapPrimitive.ts'
import { IndicatorsPrimitive } from './indicatorsPrimitive.ts'
import { ChartContextMenu } from '../components/ChartContextMenu.tsx'
import { DrawingStyleBar } from '../components/DrawingStyleBar.tsx'
import { LevelLabelsPrimitive } from './levelLabelsPrimitive.ts'
import { CountdownPrimitive } from './countdownPrimitive.ts'
import { SessionLinesPrimitive } from './sessionLinesPrimitive.ts'
import { SnapshotLinePrimitive } from './snapshotLinePrimitive.ts'
import { hasAxisLabel, hasPill, type Level } from './levels.ts'

// Live candles go straight to the chart, one by one: as state, React could
// batch two into one render and drop the first
export type GexChartHandle = {
  /** Draw an update of the candle in progress, or a new one. */
  updateCandle: (candle: Candle) => void
  /** The candles on the chart, as loaded and updated since. */
  candles: () => readonly Candle[]
  // Moves the last-price label to a price without a render
  updateSpot: (price: number) => void
  /** Back to the view as loaded, however it was scrolled, zoomed or scaled. */
  resetView: () => void
  /**
   * The crosshair of another chart: at the candle the instant falls in (none
   * if none does), and at the price if it's given (the same ticker's), else
   * only the vertical line; none once the pointer leaves it. No tooltip.
   */
  showCrosshair: (at: CrosshairPoint | null) => void
}

type Props = {
  symbol: string
  interval: Interval
  // The decimals a price is written with: a future's, from its tick (spec 71); 2 where none is given
  priceDecimals?: number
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
  // The chosen metric, which `bars` are of; without composite bars it sets
  // their colors
  metric: Metric
  // Both metrics' bars, for composite bars; null to draw `bars` alone
  composite: Record<Metric, ProfileBar[]> | null
  // Whether the bars are drawn: hidden, the candles take their strip
  barsShown: boolean
  // What IB sent of each strike's call and put, for the tooltip
  strikes: ProfileStrike[]
  // Its major levels, zero gamma and expected move, unless they're hidden
  levels: Level[]
  // The held position's entry, shaded towards its profit
  entry: HeldEntry | null
  // The bubbles of the groups of trades since the ticker loaded
  bubbles: Bubbles
  // The samples of the book since the ticker loaded, the liquidity map
  samples: BookSample[]
  // The theme: its colors are read again, on the chart as it is, when it changes
  theme: ThemeId
  // What the user changed of the theme's candle and background colors (kept, per theme)
  chartColors: ChartColorOverrides
  // The app's font, applied already: the axes and the canvas write with it
  font: FontId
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
  // How RVOL is shown, when it's on
  rvolMode: RvolMode
  // The minutes the opening range covers
  orMinutes: OrMinutes
  // The percents of the ATR the ATR levels draw
  atrPercents: readonly AtrPercent[]
  // What each moving average is worked out from, and the daily candles for "daily"
  maSources: MaSources
  dailyCandles: readonly Candle[]
  // Hears, on each change, whether each indicator draws a line over the
  // candles on the chart (the live ones too), and if not, why
  onIndicatorStatuses: (statuses: IndicatorStatuses) => void
  // The ticker's candles are on their way: the chart, empty, says so
  loading: boolean
  // The chart has no ticker yet: it says how to open one
  idle?: boolean
  // The user's drawings of the ticker, in the order they were made, and the
  // one selected
  drawings: Drawing[]
  selectedDrawing: string | null
  // The drawing tool on: with the cursor, a drawing is selected and dragged
  tool: Tool
  // Hear a drawing made with the tool on, one selected (or none, by a click
  // on nothing) and one dragged, once let go
  onDrawingCreate: (drawing: Drawing) => void
  // Whether a drawing made now would be kept and shown
  canDraw: boolean
  onDrawingSelect: (id: string | null) => void
  onDrawingChange: (drawing: Drawing) => void
  // Remove a drawing, by its id
  onDrawingRemove: (id: string) => void
  // The drawings whose entry waits at IB, the ticker a position can be entered on here (null: none) and
  // what hears its Enter button (spec 75)
  waitingDrawings: ReadonlySet<string>
  enterOn: string | null
  onEnterDrawn: (drawing: Position, instrument: EnterWith) => void
  // The right click menu's "Remove all drawings", asked of the ticker's
  onRemoveAllDrawings: () => void
  // The right click menu's "Close chart"; null for the only chart
  // Adds a chart to the layout; null with no room
  onAddChart: (() => void) | null
  onCloseChart: (() => void) | null
  // Hears where the user's pointer is on the chart, the instant and the
  // price (none in a pane under the candles', whose scale is another), to
  // show on the others; null once it leaves
  onCrosshair: (at: CrosshairPoint | null) => void
  // The view has reached the first candle loaded: earlier ones are wanted
  // (entering: it came to the edge from farther off, not moving on along it)
  onNeedEarlier: (entering: boolean) => void
  // A contract chart's order lines (spec 32), none on a ticker's, and the move
  // waiting for the account to show it, which keeps its line where it was dropped
  orderLines: OrderLine[]
  // The live price of the ticker, whatever profile is shown: what an option's
  // Underlying stop is kept on its side of while dragged; null until one is heard
  livePrice: number | null
  orderPending: readonly PendingMove[]
  // The paths of the Managed Trails' stops (spec 74), on its candles
  trailPaths: readonly PlacedPath[]
  // The fill marks (spec 33) drawn on its candles
  fillMarks: readonly PlacedMark[]
  // Hear a line dropped on a new price, and one dropped where it can't go
  onOrderMove: (line: OrderLine, price: number) => void
  onOrderRejected: (line: OrderLine, reason: string) => void
  // The quantity on a line's pill was clicked (ADR 0019)
  onOrderResize: (line: OrderLine) => void
  // A click on the label of a Managed Trail's line (spec 74): its panel
  onTrailOpen: (line: OrderLine) => void
  // The cross on a line's pill was clicked; `orderCancellable` shows it
  onOrderCancel: (line: OrderLine) => void
  orderCancellable: boolean
  // A protective order's shortcut is armed (spec 37): the order bar follows
  // the pointer, and a click on a price it may be placed at sends the request.
  // A click where it may not says why; Escape cancels
  protect: { kind: ProtectKind; protection: Protection } | null
  onProtect: (request: ProtectRequest) => void
  onProtectRefused: (text: string) => void
  onProtectCancel: () => void
  // A holding's pending Bracket (spec 55), where this chart draws it: its
  // legs are dragged and removed here, and sent from its bar
  bracket: BracketOnChart | null
  // The pending Open (spec 67), where this chart draws it: worked as a
  // pending Bracket, its entry line drawn too and its SL and TP on it
  open: OpenOnChart | null
  // The TP and SL of the holding this chart shows, on its entry line
  entryLegs: EntryLegsOnChart | null
  ref?: Ref<GexChartHandle>
}

type Chart = {
  chart: IChartApi
  series: ISeriesApi<'Candlestick'>
  volume: ISeriesApi<'Histogram'>
  // RVOL's own histogram, in a pane below the volume, while it is shown so
  rvolSeries: ISeriesApi<'Histogram'> | null
  // The CVD's line, in a pane of its own under RVOL's (or the volume's), while it is shown
  cvdSeries: ISeriesApi<'Line'> | null
  // How RVOL is shown; whether the candles hold its colors
  rvolMode: RvolMode
  candlesTinted: boolean
  watermark: ITextWatermarkPluginApi<Time>
  gammaZones: GammaZonesPrimitive
  // The pre-market hours' background band (spec 30)
  premarket: PremarketPrimitive
  entryZone: EntryZonePrimitive
  // The candles as given, the pre-market flag included (the series' data lose it), for the band
  allCandles: Candle[]
  sessionLines: SessionLinesPrimitive
  countdown: CountdownPrimitive
  profile: GexProfilePrimitive
  levelLabels: LevelLabelsPrimitive
  bubbles: BubblesPrimitive
  heatmap: HeatmapPrimitive
  indicators: IndicatorsPrimitive
  snapshotLine: SnapshotLinePrimitive
  drawings: DrawingsPrimitive
  orderLines: OrderLinesPrimitive
  orderBar: OrderBarPrimitive
  trailPaths: TrailPathPrimitive
  pendingBracket: PendingBracketPrimitive
  fillMarks: FillMarksPrimitive
  spotLine: IPriceLine | null
  // The color the spot label and its countdown have now: the candle in progress's
  spotTint: string
  levelLines: IPriceLine[]
  // Whether the crosshair is another chart's, and whether its horizontal
  // line is hidden, being another ticker's
  synced: boolean
  horizontalHidden: boolean
}

/** The crosshair's horizontal line and its price on the axis shown, or hidden. */
function showHorizontal(current: Chart, shown: boolean) {
  if (current.horizontalHidden === !shown) return
  current.horizontalHidden = !shown
  current.chart.applyOptions({ crosshair: { horzLine: { visible: shown, labelVisible: shown } } })
}

/** Another chart's crosshair, as GexChartHandle.showCrosshair says. */
function showSyncedCrosshair(current: Chart, at: CrosshairPoint | null) {
  const axis = current.drawings.axis()
  // Hidden (another chart maximized), none: one set now would be left where
  // it was once shown. Its element says, as the chart keeps its last size
  const hidden = current.chart.chartElement().offsetWidth === 0
  const candle = at && axis && !hidden ? candleAt(at.time, axis.times, axis.interval) : null
  if (!at || candle === null) {
    if (current.synced) current.chart.clearCrosshairPosition()
    current.synced = false
    showHorizontal(current, true)
    return
  }
  current.synced = true
  showHorizontal(current, at.price !== null)
  // Any price the scale has, its line hidden, for another ticker's
  const price = at.price ?? current.series.coordinateToPrice(0) ?? 0
  current.chart.setCrosshairPosition(price, candle as UTCTimestamp, current.series)
}

// The bar or bubble under the pointer, and where its tooltip goes
type Hover = Placement &
  ({ bar: ProfileBar } | { group: Group } | { volume: { time: number; value: number; rvol?: number } })

// The pointer over a part of a drawing, by what it does to it
const HANDLE_CURSORS: Record<Handle, string> = {
  body: 'move',
  point1: 'pointer',
  point2: 'pointer',
  entry: 'ns-resize',
  stop: 'ns-resize',
  target: 'ns-resize',
  end: 'ew-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
}

// How far, in pixels, the pointer may move between press and release for a click
const CLICK_PIXELS = 4

// What is drawn from one point to another: a trend line, a rectangle, or a
// measure
type TwoPointTool = 'trend' | 'rect' | 'measure'

function isTwoPointTool(tool: Tool): tool is TwoPointTool {
  return tool === 'trend' || tool === 'rect' || tool === 'measure'
}

// A trend line, rectangle or measure being drawn: where its first press was
// (CSS pixels), its two points, the second at the pointer, and how far along
// it is: its first press held (a drag draws it), let go at once (a second
// click ends it), or that second press held. A measure that's ended stays
// ('done') until the tool changes, or another is begun: it is never made
type Draft = {
  x: number
  y: number
  tool: TwoPointTool
  id: string
  points: [Point, Point]
  stage: 'first-press' | 'between-clicks' | 'second-press' | 'done'
}

/** What a draft is, as the primitive draws it: a drawing, or (a measure) none. */
function draftDrawing({ tool, id, points: [first, second] }: Draft): Drawing | null {
  if (tool === 'trend') return withLastStyle(newTrendLine(id, first, second), loadDrawingStyles())
  if (tool === 'rect') return withLastStyle(newRectangle(id, first, second), loadDrawingStyles())
  return null
}

// Gap, in pixels, between the last candle and the bars' strip
const STRIP_GAP = 8
// Candles are spaced to fill the room left of the strip, within these bounds (pixels)
const MIN_BAR_SPACING = 1
const MAX_BAR_SPACING = 12

// The volume's own price scale, hidden, and the share of the pane it's
// left at the bottom of
const VOLUME_SCALE = 'volume'
const VOLUME_HEIGHT = 0.2
// How many daily candles fit the view on load
const DAILY_VIEW_CANDLES = 60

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

// The order lines' colors from the theme: a take profit is the profit side's
// and a stop loss the loss side's, the rest the text's
function orderLineColors() {
  return {
    profit: cssColor('--positive'),
    loss: cssColor('--negative'),
    plain: cssColor('--text'),
    text: cssColor('--bg'),
    background: cssColor('--bg'),
  }
}

// A leg held by the pointer, at the raw price under it
type LegDrag = { id: number; kind: LegKind; raw: number }

// A press on the entry line's TP or SL: where on the screen, and the price
// under the pointer once it has moved far enough to be dragged
type ButtonPress = { id: number; kind: LegKind; from: { x: number; y: number }; raw: number | null }

// A pending Open as drawn, with a leg held at a price if one is
function openBracket(open: OpenOnChart, held: { kind: LegKind; raw: number } | null): DrawnBracket | null {
  const drawn = openDrawn(held ? legAt(open.pending, held.kind, held.raw) : open.pending)
  return drawn && { id: open.id, ...drawn }
}

/** The one thing pending on the chart, a Bracket or an Open, as it is drawn and worked. */
type PendingLines = {
  id: number
  // With a leg held at a price, while it is dragged
  drawn: (drag: LegDrag | null) => DrawnBracket | null
  onDrag: (kind: LegKind, raw: number) => void
  onRemove: (kind: LegKind) => void
  // Its lines are a drawing's (spec 75): the pointer goes through them to it
  fixed?: boolean
}

function bracketDrawn(pending: PendingBracket): DrawnBracket {
  const { id, average, sending } = pending
  return { id, average, sending, legs: legViews(pending) }
}

function pendingLines(bracket: BracketOnChart | null, open: OpenOnChart | null): PendingLines | null {
  if (open) {
    const { id } = open
    return {
      id,
      drawn: (drag) => openBracket(open, drag),
      fixed: open.pending.drawn !== undefined,
      onDrag: (kind, raw) => open.onDrag(id, kind, raw),
      onRemove: (kind) => open.onRemove(id, kind),
    }
  }
  if (!bracket) return null
  const { pending } = bracket
  const { id } = pending
  return {
    id,
    drawn: (drag) => bracketDrawn(drag ? dragLeg(pending, drag.kind, drag.raw) : pending),
    onDrag: (kind, raw) => bracket.onDrag(id, kind, raw),
    onRemove: (kind) => bracket.onRemove(id, kind),
  }
}

/** The SL and TP on an entry line: a pending Open's, else the holding's. */
type ButtonLegs = {
  id: number
  name: string
  kinds: readonly LegKind[]
  dragged: (kind: LegKind, raw: number) => DrawnBracket | null
  onAdd: (kind: LegKind, raw?: number) => void
}

function buttonLegs(open: OpenOnChart | null, legs: EntryLegsOnChart | null): ButtonLegs | null {
  if (open) {
    const { id, pending, onAdd } = open
    return {
      id,
      name: pending.symbol,
      kinds: missingLegs(pending),
      dragged: (kind, raw) => openBracket(open, { kind, raw }),
      onAdd,
    }
  }
  if (!legs) return null
  const { position, name, kinds, dragged, onAdd } = legs
  return {
    id: position.id,
    name,
    kinds,
    dragged: (kind, raw) => {
      const pending = dragged(kind, raw)
      return pending && bracketDrawn(pending)
    },
    onAdd,
  }
}

/** The line that follows a TP or SL being dragged, if one is. */
function buttonLine(press: ButtonPress | null, legs: ButtonLegs | null): DrawnBracket | null {
  if (!press || press.raw === null || legs?.id !== press.id) return null
  return legs.dragged(press.kind, press.raw)
}

/**
 * What is pending to the chart, with the leg held at the pointer's price; or
 * `added`, what a dragged TP or SL would make of it.
 */
function showPending(
  primitive: PendingBracketPrimitive,
  lines: PendingLines | null,
  drag: LegDrag | null,
  added: DrawnBracket | null = null,
) {
  const held = drag !== null && drag.id === lines?.id
  const drawn = added ?? lines?.drawn(held ? drag : null) ?? null
  primitive.setBracket(drawn, held || added !== null)
}

function fillMarkColors() {
  return { buy: cssColor('--positive'), sell: cssColor('--negative'), outline: cssColor('--bg') }
}

function drawingColors() {
  return {
    line: cssColor('--drawing-line'),
    rect: cssColor('--drawing-rect'),
    target: cssColor('--drawing-target'),
    stop: cssColor('--drawing-stop'),
  }
}

/** The drawings to the chart, with the one being drawn, if any, over them and selected; or the measure. */
function showDrawings(
  primitive: DrawingsPrimitive,
  drawings: readonly Drawing[],
  selected: string | null,
  draft: Draft | null,
) {
  const drawing = draft && draftDrawing(draft)
  if (drawing) primitive.setDrawings([...drawings, drawing], drawing.id, drawingColors())
  else primitive.setDrawings(drawings, draft ? null : selected, drawingColors())
  primitive.setMeasure(draft?.tool === 'measure' ? { first: draft.points[0], second: draft.points[1] } : null)
}

function watermarkLine(text: string) {
  return { text, color: cssColor('--watermark'), fontSize: 72, fontFamily: fontFamily() }
}

function bar({ time, open, high, low, close }: Candle) {
  return { time: time as UTCTimestamp, open, high, low, close }
}

/** The candle's volume bar, in its color; none where IB has no volume. */
function volumeBar(candle: Candle, relative?: number): HistogramData | WhitespaceData {
  const time = candle.time as UTCTimestamp
  if (candle.volume === null) return { time }
  const bucket = relative === undefined ? 'normal' : rvolBucket(relative)
  const color = cssColor(
    bucket === 'high'
      ? '--rvol-high'
      : bucket === 'elevated'
        ? '--rvol-elevated'
        : candle.close >= candle.open
          ? '--volume-positive'
          : '--volume-negative',
  )
  return { time, value: candle.volume, color }
}

/** The candle, its border and wick amber if its RVOL is unusual. */
function candleBar(candle: Candle, rvol?: number) {
  const base = bar(candle)
  const bucket = rvol === undefined ? 'normal' : rvolBucket(rvol)
  if (bucket === 'normal') return base
  const color = cssColor(bucket === 'high' ? '--rvol-high' : '--rvol-elevated')
  return { ...base, borderColor: color, wickColor: color }
}

/** The candle's bar in RVOL's histogram; none without a value. */
function rvolBar(candle: Candle, rvol?: number): HistogramData | WhitespaceData {
  const time = candle.time as UTCTimestamp
  if (rvol === undefined) return { time }
  const bucket = rvolBucket(rvol)
  const color = cssColor(
    bucket === 'high'
      ? '--rvol-high'
      : bucket === 'elevated'
        ? '--rvol-elevated'
        : candle.close >= candle.open
          ? '--volume-positive'
          : '--volume-negative',
  )
  return { time, value: rvol, color }
}

/** Room for a pane at index: the one there goes under it. Swapped, since IPaneApi.moveTo refuses a pane that hasn't been painted yet. */
function makePane(chart: IChartApi, index: number) {
  if (index < chart.panes().length) chart.swapPanes(index, chart.addPane().paneIndex())
}

/** The histogram's series, in a pane of its own below the volume, made if there is none. */
function rvolHistogram(current: Chart): ISeriesApi<'Histogram'> {
  if (current.rvolSeries) return current.rvolSeries
  // RVOL's pane is the one under the volume: CVD's, if there, is remade under it
  dropCvd(current)
  makePane(current.chart, 1)
  const series = current.chart.addSeries(
    HistogramSeries,
    {
      priceFormat: { type: 'custom', formatter: (value: number) => `${value.toFixed(1)}×` },
      lastValueVisible: false,
      priceLineVisible: false,
    },
    1,
  )
  series.createPriceLine({
    price: 1,
    color: cssColor('--text-muted'),
    lineWidth: 1,
    lineStyle: LineStyle.Dashed,
    axisLabelVisible: false,
    title: '',
  })
  current.chart.panes()[1]?.setStretchFactor(0.25)
  current.rvolSeries = series
  return series
}

/** CVD's value on its axis: 1.2K, -35, 3.4M. */
function compactDelta(value: number): string {
  const abs = Math.abs(value)
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`
  if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}K`
  return value.toFixed(0)
}

function dropCvd(current: Chart) {
  if (!current.cvdSeries) return
  current.chart.removeSeries(current.cvdSeries)
  current.cvdSeries = null
}

/** CVD's line, in a pane of its own under RVOL's if it is shown, else under the volume. */
function cvdLine(current: Chart, color: string): ISeriesApi<'Line'> {
  if (current.cvdSeries) {
    current.cvdSeries.applyOptions({ color })
    return current.cvdSeries
  }
  const pane = current.rvolSeries ? 2 : 1
  makePane(current.chart, pane)
  const series = current.chart.addSeries(
    LineSeries,
    {
      color,
      lineWidth: 1,
      title: 'CVD',
      priceFormat: { type: 'custom', formatter: compactDelta },
      lastValueVisible: true,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    },
    pane,
  )
  series.createPriceLine({
    price: 0,
    color: cssColor('--text-muted'),
    lineWidth: 1,
    lineStyle: LineStyle.Dashed,
    axisLabelVisible: false,
    title: '',
  })
  current.chart.panes()[pane]?.setStretchFactor(0.25)
  current.cvdSeries = series
  return series
}

/** Draw CVD's line as the indicators work it out, or take its pane away while it's off or has no points. */
function paintCvd(current: Chart) {
  const line = current.indicators.paneIndicators().find(({ indicator }) => indicator.id === 'cvd')
  const points = line?.segments[0]
  if (!line || !points || points.length === 0) {
    dropCvd(current)
    return
  }
  cvdLine(current, line.color).setData(points.map(({ time, value }) => ({ time: time as UTCTimestamp, value })))
}


/**
 * Color the volume bars, the candles or RVOL's own histogram by the candles'
 * RVOL, as the mode says, undoing the other two. Candles are the whole chart's.
 */
function paintRvol(current: Chart, candles: readonly Candle[], mode: RvolMode) {
  current.rvolMode = mode
  const rvolAt = (candle: Candle) => current.indicators.rvolAt(candle.time)
  current.volume.setData(
    candles.map((c) => volumeBar(c, mode === 'volume' ? rvolAt(c) : undefined)),
  )
  const tint = mode === 'candles' && candles.some((c) => rvolAt(c) !== undefined)
  if (tint || current.candlesTinted) {
    current.series.setData(candles.map((c) => candleBar(c, tint ? rvolAt(c) : undefined)))
    current.candlesTinted = tint
  }
  const shown = mode === 'histogram' && candles.some((c) => rvolAt(c) !== undefined)
  if (shown) {
    rvolHistogram(current).setData(candles.map((c) => rvolBar(c, rvolAt(c))))
  } else if (current.rvolSeries) {
    current.chart.removeSeries(current.rvolSeries)
    current.rvolSeries = null
  }
}

/**
 * Fit the last session's candles into the chart left of the bars' strip,
 * the last one by it; the history before them is left of the chart.
 */
function keepCandlesLeft({ chart, series, profile, allCandles }: Chart) {
  const timeScale = chart.timeScale()
  const width = timeScale.width()
  // Not laid out yet: the first size change fits them
  if (!width) return
  const strip = profile.stripWidth(width)
  // One bar more than there are, so the first one isn't cut in half
  const times = series.data().map((candle) => candle.time as number)
  // A day's candle is a session of its own: the last DAILY_VIEW_CANDLES fit
  const slots = (isDaily(times) ? DAILY_VIEW_CANDLES : lastSessionLength(allCandles)) + 1
  const barSpacing = Math.min(
    Math.max((width - strip - STRIP_GAP) / slots, MIN_BAR_SPACING),
    MAX_BAR_SPACING,
  )
  timeScale.applyOptions({ barSpacing, rightOffset: (strip + STRIP_GAP) / barSpacing })
}

/** A line before each session's first candle but the first's. */
function markSessions({ series, sessionLines, allCandles }: Chart) {
  const times = series.data().map((candle) => candle.time as number)
  // Every daily candle is a session: no line between them
  sessionLines.setStarts(isDaily(times) ? [] : sessionStarts(allCandles))
}

/** The candles' times to the bubbles, the map and the drawings, which place each instant among them. */
function placeCandleTimes({ series, bubbles, heatmap, drawings }: Chart, interval: Interval) {
  const times = series.data().map((candle) => candle.time as number)
  const ends = times.map((time) => candleEnd(time, interval))
  const candles = { times, ends, interval: intervalSeconds(interval) }
  bubbles.setCandles(candles)
  heatmap.setCandles(candles)
  drawings.setCandles(candles)
}

// An order line being dragged, and the raw price under the pointer
type HeldLine = { line: OrderLine; raw: number }

/** Draw the line dragged where it may be, with the ticker at `spot`. */
function showHeldLine(primitive: OrderLinesPrimitive, { line, raw }: HeldLine, spot: number | null) {
  const { price, outside } = priceDrag(line, raw, spot)
  primitive.setDrag({ id: line.id, price, outside: outside !== null })
}

/** The spot label's color: that of the candle in progress, up or down, as TradingView's last price. */
function spotColor({ allCandles }: Chart): string {
  const last = allCandles.at(-1)
  if (!last) return cssColor('--spot')
  return cssColor(last.close >= last.open ? '--candle-up-body' : '--candle-down-body')
}

/** Color the spot label and its countdown as the candle in progress; force: even if it hasn't changed (a new theme). */
function tintSpot(current: Chart, force = false) {
  const color = spotColor(current)
  if (!force && color === current.spotTint) return
  current.spotTint = color
  current.spotLine?.applyOptions({ color })
  current.countdown.setColor(color)
}

/** Draw candle on the chart, unless it's older than the last one there. */
function updateCandle(current: Chart, candle: Candle, interval: Interval) {
  const last = current.series.data().at(-1)?.time as number | undefined
  if (last !== undefined && candle.time < last) return
  current.indicators.updateCandle(candle)
  const before = current.allCandles.at(-1)
  current.allCandles = withLiveCandle(current.allCandles, candle)
  if (isPremarket(candle)) current.premarket.setBands(premarketBands(current.allCandles))
  const rvol = current.indicators.rvolAt(candle.time)
  const mode = current.rvolMode
  current.series.update(candleBar(candle, mode === 'candles' ? rvol : undefined))
  current.volume.update(volumeBar(candle, mode === 'volume' ? rvol : undefined))
  current.rvolSeries?.update(rvolBar(candle, rvol))
  paintCvd(current)
  tintSpot(current)
  if (last === undefined || candle.time > last) placeCandleTimes(current, interval)
  // A candle that opens a session fits it, after a line. Any other leaves
  // the view as it is: at the last candle, Lightweight Charts shifts it by
  // one (shiftVisibleRangeOnNewBar, the right offset unchanged, so clear of
  // the bars); dragged away from it, it stays put
  if (opensSession(before, candle)) {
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
  priceDecimals = 2,
  candles,
  candleStart,
  spot,
  snapshotAt,
  bars,
  metric,
  composite,
  barsShown,
  strikes,
  levels,
  entry,
  bubbles,
  samples,
  theme,
  chartColors,
  font,
  mapMode,
  mapFloor,
  wallFloor,
  wallSeconds,
  indicatorLayers,
  rvolMode,
  orMinutes,
  atrPercents,
  maSources,
  dailyCandles,
  onIndicatorStatuses,
  loading,
  idle = false,
  drawings,
  selectedDrawing,
  tool,
  onDrawingCreate,
  canDraw,
  onDrawingSelect,
  onDrawingChange,
  waitingDrawings,
  enterOn,
  onEnterDrawn,
  onDrawingRemove,
  onRemoveAllDrawings,
  onAddChart,
  onCloseChart,
  onCrosshair,
  onNeedEarlier,
  orderLines,
  livePrice,
  orderPending,
  fillMarks,
  trailPaths,
  onOrderMove,
  onOrderRejected,
  onOrderCancel,
  onOrderResize,
  onTrailOpen,
  orderCancellable,
  protect,
  onProtect,
  onProtectRefused,
  onProtectCancel,
  bracket,
  open,
  entryLegs,
  ref,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<Chart | null>(null)
  // The trend line being drawn, shown over the drawings, if any
  const draftRef = useRef<Draft | null>(null)
  const [hover, setHover] = useState<Hover | null>(null)
  // The color menu, open on a drawing right clicked, at that point of the pane
  // The selected drawing's box on the pane, which its style bar sits by
  const [drawingBox, setDrawingBox] = useState<Box | null>(null)
  // The right click menu, open at a point of the pane
  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    width: number
    height: number
    // What was under the click, to draw there; null off the price scale
    price: number | null
    point: Point | null
    view: PositionView | null
  } | null>(null)
  // Live candles are placed among the bubbles by the interval they're of
  const intervalRef = useRef(interval)
  // The theme and its color overrides as the chart is created
  const themeRef = useRef(theme)
  const chartColorsRef = useRef(chartColors)
  useEffect(() => {
    themeRef.current = theme
    chartColorsRef.current = chartColors
  }, [theme, chartColors])
  // The chart, made once, tells the latest listener
  const onIndicatorStatusesRef = useRef(onIndicatorStatuses)
  useEffect(() => {
    onIndicatorStatusesRef.current = onIndicatorStatuses
  }, [onIndicatorStatuses])
  const onNeedEarlierRef = useRef(onNeedEarlier)
  useEffect(() => {
    onNeedEarlierRef.current = onNeedEarlier
  }, [onNeedEarlier])
  // The visible range's start last heard: null after the candles change, so
  // the first range then (the fit, a shifted view) asks for nothing
  const lastFromRef = useRef<number | null>(null)
  // The candles last given, to tell an earlier tramo put in front of them
  const shownCandlesRef = useRef<readonly Candle[]>([])
  const onCrosshairRef = useRef(onCrosshair)
  useEffect(() => {
    onCrosshairRef.current = onCrosshair
  }, [onCrosshair])
  // The pointer's handlers, set up once, go by the latest drawings and tool
  const drawingPropsRef = useRef({
    drawings,
    selectedDrawing,
    tool,
    onDrawingCreate,
    onDrawingSelect,
    onDrawingChange,
  })
  // Whether the pointer holds an order line right now, and the one it drags
  const pressingOrderRef = useRef(false)
  const orderDragRef = useRef<HeldLine | null>(null)
  // The order lines' handlers go by the latest of them too
  const orderPropsRef = useRef({ livePrice, onOrderMove, onOrderRejected, onOrderCancel, onOrderResize, onTrailOpen })
  useEffect(() => {
    orderPropsRef.current = { livePrice, onOrderMove, onOrderRejected, onOrderCancel, onOrderResize, onTrailOpen }
  })
  // The armed protective order, which the pointer's handlers go by too
  const protectRef = useRef({ protect, onProtect, onProtectRefused, onProtectCancel })
  // How far down the pane its bar is, null with none
  const barHeightRef = useRef<number | null>(null)
  useEffect(() => {
    protectRef.current = { protect, onProtect, onProtectRefused, onProtectCancel }
  })
  // What is pending, which the pointer's handlers go by too, the leg held, and where its bar goes
  const lines = pendingLines(bracket, open)
  const linesRef = useRef(lines)
  const pendingOpenRef = useRef(open)
  useEffect(() => {
    linesRef.current = lines
    pendingOpenRef.current = open
  })
  const legDragRef = useRef<LegDrag | null>(null)
  // The leg held, for a pending Open's bar, whose quantity follows it
  const [heldLeg, setHeldLeg] = useState<{ kind: LegKind; raw: number } | null>(null)
  const [bracketAnchor, setBracketAnchor] = useState<EntryAnchor | null>(null)
  // The entry line's TP and SL, the one pressed, and where they go
  const buttons = buttonLegs(open, entryLegs)
  const buttonsRef = useRef(buttons)
  useEffect(() => {
    buttonsRef.current = buttons
  })
  const buttonPressRef = useRef<ButtonPress | null>(null)
  const [entryAnchor, setEntryAnchor] = useState<EntryAnchor | null>(null)
  useEffect(() => {
    drawingPropsRef.current = {
      drawings,
      selectedDrawing,
      tool,
      onDrawingCreate,
      onDrawingSelect,
      onDrawingChange,
    }
  })

  useEffect(() => {
    const initialColors = resolveChartColors(themeRef.current, chartColorsRef.current, cssColor)
    const chart = createChart(containerRef.current!, {
      autoSize: true,
      layout: {
        background: { color: resolveChartColors(themeRef.current, chartColorsRef.current, cssColor).bg },
        textColor: cssColor('--text-muted'),
        fontFamily: fontFamily(),
        // Lightweight Charts' licence asks for its logo
        attributionLogo: true,
      },
      grid: {
        vertLines: { color: cssColor('--grid') },
        horzLines: { color: cssColor('--grid') },
      },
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
      upColor: initialColors.upBody,
      downColor: initialColors.downBody,
      borderVisible: true,
      borderUpColor: initialColors.upBorder,
      borderDownColor: initialColors.downBorder,
      wickUpColor: initialColors.upWick,
      wickDownColor: initialColors.downWick,
      // The SPOT label stands for the last price
      lastValueVisible: false,
      priceLineVisible: false,
    })
    const watermark = createTextWatermark(chart.panes()[0], { lines: [] })
    const gammaZones = new GammaZonesPrimitive(cssColor('--positive-zone'), cssColor('--negative-zone'))
    series.attachPrimitive(gammaZones)
    // Under everything else: it only tints the background
    const premarket = new PremarketPrimitive(cssColor('--premarket-bg'))
    series.attachPrimitive(premarket)
    const entryZone = new EntryZonePrimitive(cssColor('--positive'))
    series.attachPrimitive(entryZone)
    // The map stops where the bars' strip starts, if they're shown
    const profile = new GexProfilePrimitive()
    const stripWidth = (paneWidth: number) => profile.stripWidth(paneWidth)
    // Over the zones, under the volume and the candles
    const heatmap = new HeatmapPrimitive(stripWidth, cssColor('--text-muted'), cssColor('--bg'))
    series.attachPrimitive(heatmap)
    const sessionLines = new SessionLinesPrimitive(cssColor('--session-line'))
    series.attachPrimitive(sessionLines)
    // In the price axis, under the SPOT label
    const countdown = new CountdownPrimitive(cssColor('--spot'))
    series.attachPrimitive(countdown)
    series.attachPrimitive(profile)
    const levelLabels = new LevelLabelsPrimitive(cssColor('--bg'))
    series.attachPrimitive(levelLabels)
    const snapshotLine = new SnapshotLinePrimitive(cssColor('--text-muted'))
    series.attachPrimitive(snapshotLine)
    // Over the candles and the levels
    const indicators = new IndicatorsPrimitive((statuses) =>
      onIndicatorStatusesRef.current(statuses),
    )
    series.attachPrimitive(indicators)
    // Behind the candles; attached after the other backgrounds, so over them
    const bubbles = new BubblesPrimitive()
    series.attachPrimitive(bubbles)
    // Last: over everything else, under the crosshair
    const drawingsPrimitive = new DrawingsPrimitive(cssColor('--bg'))
    series.attachPrimitive(drawingsPrimitive)
    // Over the drawings: an order is the more urgent thing to grab
    // A trail's path, under the order lines
    const trailPathPrimitive = new TrailPathPrimitive(orderLineColors().loss)
    series.attachPrimitive(trailPathPrimitive)
    const orderPrimitive = new OrderLinesPrimitive(orderLineColors())
    series.attachPrimitive(orderPrimitive)
    // The order bar of an armed protective order, over the order lines
    const orderBarPrimitive = new OrderBarPrimitive(orderLineColors())
    series.attachPrimitive(orderBarPrimitive)
    // A pending Bracket, over the live orders: it is what is being worked on
    const bracketPrimitive = new PendingBracketPrimitive(orderLineColors())
    series.attachPrimitive(bracketPrimitive)
    // Under the order lines' pills, over the rest
    const fillMarksPrimitive = new FillMarksPrimitive(fillMarkColors())
    series.attachPrimitive(fillMarksPrimitive)
    const current: Chart = {
      chart,
      series,
      volume,
      rvolSeries: null,
      cvdSeries: null,
      rvolMode: 'volume',
      candlesTinted: false,
      watermark,
      gammaZones,
      premarket,
      entryZone,
      allCandles: [],
      sessionLines,
      countdown,
      profile,
      levelLabels,
      bubbles,
      heatmap,
      indicators,
      snapshotLine,
      drawings: drawingsPrimitive,
      orderLines: orderPrimitive,
      orderBar: orderBarPrimitive,
      trailPaths: trailPathPrimitive,
      pendingBracket: bracketPrimitive,
      fillMarks: fillMarksPrimitive,
      spotLine: null,
      spotTint: '',
      levelLines: [],
      synced: false,
      horizontalHidden: false,
    }
    chartRef.current = current
    // A right offset applied while the chart resizes is lost: apply it after
    let frame = 0
    // The time scale also changes width with the price axis (a level's label,
    // a new profile): only a resized container fits the candles again, so
    // a recalculation neither moves the view nor undoes the user's scroll
    let fitted: Size | null = null
    const onResize = () => {
      const container = containerRef.current!
      const now = { width: container.clientWidth, height: container.clientHeight }
      if (!containerResized(fitted, now)) return
      fitted = now
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => keepCandlesLeft(current))
    }
    chart.timeScale().subscribeSizeChange(onResize)
    // The view reaching the first candle loaded asks for earlier ones
    const onRange = (range: LogicalRange | null) => {
      const { ask, entering } = edgeRequest(range, lastFromRef.current, 0)
      lastFromRef.current = range ? range.from : null
      if (ask) onNeedEarlierRef.current(entering)
    }
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange)
    // A drawing being dragged: the part grabbed, where, and as it is now
    // An order line pressed, where, and the raw price under the pointer once
    // it has moved far enough to be dragged
    // The cross on an order line's pill pressed, and where
    let crossPress: { line: OrderLine; from: { x: number; y: number } } | null = null
    // A press on the quantity of a line that can't be dragged
    let quantityPress: { line: OrderLine; from: { x: number; y: number } } | null = null
    let orderPress: { line: OrderLine; from: { x: number; y: number }; started: boolean; raw: number | null; onQuantity: boolean; onLabel: boolean } | null =
      null
    const stopOrderDrag = () => {
      orderPress = null
      orderDragRef.current = null
      pressingOrderRef.current = false
      holdChart(false)
      container.style.cursor = ''
      orderPrimitive.setDrag(null)
    }
    let dragging: { hit: Hit; from: Anchor; now: Drawing; copyId: string | null } | null = null
    // A pending leg pressed (a drag once it moves far enough), or its cross
    let legPress: { id: number; kind: LegKind; from: { x: number; y: number }; started: boolean } | null = null
    let legCrossPress: { id: number; kind: LegKind; from: { x: number; y: number } } | null = null
    const stopLegDrag = () => {
      legPress = null
      legDragRef.current = null
      setHeldLeg(null)
      holdChart(false)
      container.style.cursor = ''
    }
    // Lets go of a pressed TP or SL, and of the line that followed it
    const stopButtonDrag = () => {
      buttonPressRef.current = null
      setHeldLeg(null)
      container.style.cursor = ''
      showPending(bracketPrimitive, linesRef.current, null)
    }
    const onCrosshairMove = ({ point, time, paneIndex, sourceEvent }: MouseEventParams<Time>) => {
      // A point is in its own pane's pixels: the prices and what has a tooltip are the candles'
      const offCandles = point !== undefined && paneIndex !== undefined && paneIndex > 0
      // The user's pointer, moved or gone, is told to the other charts, and
      // takes the crosshair back from them. Lightweight Charts tells again
      // where the crosshair is, with no event, as the candles change: not
      // a move. One another chart set tells nothing, nor shows tooltips
      if (sourceEvent || !point) {
        current.synced = false
        showHorizontal(current, true)
        const at = point && drawingsPrimitive.anchorAt(point.x, point.y)
        const instant = at?.time ?? (typeof time === 'number' ? time : null)
        const price = point && !offCandles ? series.coordinateToPrice(point.y) : null
        onCrosshairRef.current(instant !== null && (price !== null || offCandles) ? { time: instant, price } : null)
      } else if (current.synced) {
        setHover(null)
        return
      }
      // A drawing under the pointer is there to be grabbed: no tooltip of
      // what's under it. Nor out of the candles' pane
      if (
        offCandles ||
        dragging ||
        draftRef.current ||
        (point && drawingsPrimitive.drawingAt(point.x, point.y))
      ) {
        setHover(null)
        return
      }
      const bar = point ? profile.barAt(point.x, point.y) : null
      // The volume histogram: the bar of the candle under the pointer, if the
      // pointer is at or under its top
      let volumeOver: { time: number; value: number; rvol?: number } | null = null
      if (point && !bar) {
        const logical = chart.timeScale().coordinateToLogical(point.x)
        const data = logical === null ? null : volume.dataByIndex(Math.round(logical))
        if (data && 'value' in data && typeof data.value === 'number') {
          const value: number = data.value
          const top = volume.priceToCoordinate(value)
          if (top !== null && point.y >= top) {
            const rvol = indicators.rvolAt(data.time as number)
            volumeOver = { time: data.time as number, value, ...(rvol !== undefined && { rvol }) }
          }
        }
      }
      // The bubbles are drawn behind the bars and the volume
      const group = point && !bar && !volumeOver ? bubbles.bubbleAt(point.x, point.y) : null
      const over = bar ? { bar } : volumeOver ? { volume: volumeOver } : group ? { group } : null
      if (!point || !over) {
        setHover(null)
        return
      }
      // Towards the middle of the chart, so the tooltip stays on it
      const pane = chart.paneSize()
      setHover({ ...over, ...point, left: point.x > pane.width / 2, above: point.y > pane.height / 2 })
    }
    chart.subscribeCrosshairMove(onCrosshairMove)

    // Drawing, and dragging what's drawn, go by the pointer on the pane
    // itself, before Lightweight Charts hears it (it listens to mousedown,
    // after pointerdown): the right offset's room past the last candle too
    const container = containerRef.current!
    // Where an event is on the pane, in CSS pixels, if it's on it
    const onPane = (event: PointerEvent) => {
      const box = container.getBoundingClientRect()
      const x = event.clientX - box.left
      const y = event.clientY - box.top
      const pane = chart.paneSize()
      return x >= 0 && y >= 0 && x <= pane.width && y <= pane.height ? { x, y } : null
    }
    // The instant and price at a point
    const pointAt = (x: number, y: number): Point | null => {
      const at = drawingsPrimitive.anchorAt(x, y)
      return at && at.time !== null ? { time: at.time, price: at.price } : null
    }
    // Neither panned nor zoomed while drawing or dragging: Lightweight
    // Charts reads these on each move
    const holdChart = (held: boolean) =>
      chart.applyOptions({ handleScroll: !held, handleScale: !held })
    // A press with a tool on, or on nothing with the cursor, to tell a
    // click from a pan once let go
    let pressed: { x: number; y: number; tool: Tool } | null = null
    // A press with a protective order armed, to tell a click (which places it)
    // from a pan (which doesn't)
    let armedPress: { x: number; y: number } | null = null
    // The order bar at the pointer's height, on the pane; none off it
    const showBar = (point: { x: number; y: number } | null) => {
      const { protect: armed } = protectRef.current
      barHeightRef.current = armed && point ? point.y : null
      const raw = armed && point ? series.coordinateToPrice(point.y) : null
      orderBarPrimitive.setBar(armed && raw !== null ? barAt(armed.kind, raw, armed.protection) : null)
      container.style.cursor = armed ? 'crosshair' : ''
    }
    const showDragged = (now: Drawing, copyId: string | null) => {
      const { drawings, selectedDrawing } = drawingPropsRef.current
      // A copy leaves the original where it was
      if (copyId) {
        drawingsPrimitive.setDrawings([...drawings, { ...now, id: copyId }], copyId, drawingColors())
        return
      }
      const shown = drawings.map((drawing) => (drawing.id === now.id ? now : drawing))
      drawingsPrimitive.setDrawings(shown, selectedDrawing, drawingColors())
    }
    const showDraft = () => {
      const { drawings, selectedDrawing } = drawingPropsRef.current
      showDrawings(drawingsPrimitive, drawings, selectedDrawing, draftRef.current)
    }
    // The line or rectangle drawn to its end: made, and no longer a draft. A
    // measure is only left as it is
    const endDraft = (draft: Draft) => {
      const drawing = draftDrawing(draft)
      if (!drawing) {
        draft.stage = 'done'
        return
      }
      draftRef.current = null
      drawingPropsRef.current.onDrawingCreate(drawing.kind === 'rect' ? withLastExtension(drawing, loadDrawingStyles()) : drawing)
    }
    // The first press of a line, rectangle or measure: its two points there,
    // the second to follow the pointer
    const startDraft = (tool: TwoPointTool, x: number, y: number) => {
      const first = pointAt(x, y)
      if (!first) return
      draftRef.current = { x, y, tool, id: crypto.randomUUID(), points: [first, first], stage: 'first-press' }
      setHover(null)
      showDraft()
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      const point = onPane(event)
      if (!point) return
      // Armed, a press is the order's, before any line or drawing
      if (protectRef.current.protect) {
        holdChart(true)
        armedPress = point
        return
      }
      const { tool: chosen, onDrawingSelect } = drawingPropsRef.current
      // With the cursor, Shift and a press measure, as in TradingView, with
      // the tool unchanged; so does the press that ends a measure begun so.
      // Any other press clears one that's ended
      let tool: Tool = chosen
      if (chosen === 'cursor' && draftRef.current?.tool === 'measure') {
        if (draftRef.current.stage === 'done') {
          draftRef.current = null
          showDraft()
        } else tool = 'measure'
      }
      if (chosen === 'cursor' && event.shiftKey) tool = 'measure'
      if (tool !== 'cursor') {
        holdChart(true)
        pressed = { ...point, tool }
        if (isTwoPointTool(tool)) {
          const draft = draftRef.current
          if (draft && draft.stage !== 'done') draft.stage = 'second-press'
          else startDraft(tool, point.x, point.y)
        }
        return
      }
      // A pending Bracket's or Open's cross and legs come before the live orders
      const pending = linesRef.current
      if (pending && !pending.fixed) {
        const cross = bracketPrimitive.crossAt(point.x, point.y)
        const leg = cross ?? bracketPrimitive.legAt(point.x, point.y)
        if (leg) {
          holdChart(true)
          setHover(null)
          if (cross) legCrossPress = { id: pending.id, kind: cross, from: point }
          else legPress = { id: pending.id, kind: leg, from: point, started: false }
          return
        }
      }
      // A pill's cross is pressed before its line: it never starts a drag
      const crossHit = orderPrimitive.crossAt(point.x, point.y)
      if (crossHit) {
        holdChart(true)
        crossPress = { line: crossHit, from: point }
        setHover(null)
        return
      }
      // An order line, if one is there, is pressed before any drawing; a
      // locked one is only looked at
      const orderHit = orderPrimitive.lineAt(point.x, point.y)
      if (orderHit) {
        const onQuantity = orderPrimitive.quantityAt(point.x, point.y)?.id === orderHit.id
        if (!orderHit.modifiable && onQuantity) {
          holdChart(true)
          quantityPress = { line: orderHit, from: point }
          return
        }
        if (orderHit.modifiable) {
          holdChart(true)
          const onLabel = Boolean(orderHit.managed) && orderPrimitive.pillAt(point.x, point.y)?.id === orderHit.id
          orderPress = { line: orderHit, from: point, started: false, raw: null, onQuantity, onLabel }
          pressingOrderRef.current = true
          setHover(null)
        }
        return
      }
      const hit = drawingsPrimitive.drawingAt(point.x, point.y)
      const from = hit && drawingsPrimitive.anchorAt(point.x, point.y)
      if (hit && from && isLocked(hit.drawing)) {
        // A locked drawing is selected, not moved
        onDrawingSelect(hit.drawing.id)
        return
      }
      if (hit && from) {
        holdChart(true)
        const copyId = isDuplicateDrag(event) ? crypto.randomUUID() : null
        dragging = { hit, from, now: hit.drawing, copyId }
        setHover(null)
        // A copy is selected once made, if it moves
        if (!copyId) onDrawingSelect(hit.drawing.id)
        return
      }
      pressed = { ...point, tool }
    }
    const onPointerMove = (event: PointerEvent) => {
      const press = buttonPressRef.current
      if (press) {
        // The button was let go where it went unheard
        if ((event.buttons & 1) === 0) {
          stopButtonDrag()
          return
        }
        const here = { x: event.clientX, y: event.clientY }
        if (press.raw === null && !dragStarted(press.from, here)) return
        // As a leg: held by its height even off the pane
        const raw = series.coordinateToPrice(here.y - container.getBoundingClientRect().top)
        if (raw === null) return
        press.raw = raw
        const added = buttonLine(press, buttonsRef.current)
        showPending(bracketPrimitive, linesRef.current, null, added)
        setHeldLeg({ kind: press.kind, raw })
        container.style.cursor = 'ns-resize'
        return
      }
      const point = onPane(event)
      if (protectRef.current.protect) {
        showBar(point)
        return
      }
      if (legPress) {
        // As an order line: held by its height even off the pane
        const box = container.getBoundingClientRect()
        const here = { x: event.clientX - box.left, y: event.clientY - box.top }
        if (!legPress.started && dragStarted(legPress.from, here)) legPress.started = true
        const raw = legPress.started ? series.coordinateToPrice(here.y) : null
        if (raw === null) return
        legDragRef.current = { id: legPress.id, kind: legPress.kind, raw }
        showPending(bracketPrimitive, linesRef.current, legDragRef.current)
        setHeldLeg(legDragRef.current)
        container.style.cursor = 'ns-resize'
        return
      }
      if (orderPress) {
        // Held by the pointer even when it leaves the pane: its height only
        const box = container.getBoundingClientRect()
        const here = { x: event.clientX - box.left, y: event.clientY - box.top }
        if (!orderPress.started && dragStarted(orderPress.from, here)) orderPress.started = true
        if (orderPress.started) {
          const raw = series.coordinateToPrice(here.y)
          if (raw === null) return
          orderPress.raw = raw
          orderDragRef.current = { line: orderPress.line, raw }
          showHeldLine(orderPrimitive, orderDragRef.current, orderPropsRef.current.livePrice)
          container.style.cursor = 'ns-resize'
        }
        return
      }
      if (dragging) {
        const to = point && drawingsPrimitive.anchorAt(point.x, point.y)
        const axis = drawingsPrimitive.axis()
        if (!to || !axis) return
        const { hit, from } = dragging
        dragging.now = dragDrawing(hit.drawing, hit.handle, from, to, axis)
        showDragged(dragging.now, dragging.copyId)
        // The pending Open entered from it follows it
        const pendingOpen = pendingOpenRef.current
        if (!dragging.copyId && pendingOpen?.pending.drawn?.id === hit.drawing.id) pendingOpen.onDrawingDrag(dragging.now)
        return
      }
      // The line, rectangle or measure being drawn: its second point at the pointer
      const draft = draftRef.current
      const second = draft && point && pointAt(point.x, point.y)
      if (draft && second && draft.stage !== 'done') {
        draft.points = [draft.points[0], second]
        showDraft()
      }
      // A cross to draw with; over a drawing, what grabbing it does
      const { tool } = drawingPropsRef.current
      const measuring = draftRef.current?.tool === 'measure'
      // An order line: a movable one resizes, a locked one says why
      const orderHit = tool === 'cursor' && !measuring && point ? orderPrimitive.lineAt(point.x, point.y) : null
      const crossHit = tool === 'cursor' && !measuring && point ? orderPrimitive.crossAt(point.x, point.y) : null
      const quantityHit =
        tool === 'cursor' && !measuring && point ? orderPrimitive.quantityAt(point.x, point.y) : null
      const trailHit = tool === 'cursor' && !measuring && point ? orderPrimitive.pillAt(point.x, point.y)?.managed : false
      container.title = crossHit
        ? 'Cancel order'
        : quantityHit
          ? 'Change quantity'
          : trailHit
            ? 'Edit trailing stop'
            : (orderHit?.lockReason ?? '')
      const overPane = tool === 'cursor' && !measuring && point !== null && linesRef.current !== null && !linesRef.current.fixed
      const legCross = overPane ? bracketPrimitive.crossAt(point.x, point.y) : null
      const leg = overPane ? bracketPrimitive.legAt(point.x, point.y) : null
      if (legCross) container.title = 'Remove leg'
      else if (leg) container.title = ''
      const hit =
        tool === 'cursor' && !measuring && !orderHit && point ? drawingsPrimitive.drawingAt(point.x, point.y) : null
      container.style.cursor = legCross
        ? 'pointer'
        : leg
        ? 'ns-resize'
        : crossHit || quantityHit
        ? 'pointer'
        : orderHit
        ? orderHit.modifiable
          ? 'ns-resize'
          : ''
        : tool !== 'cursor' || measuring
          ? 'crosshair'
          : hit && !isLocked(hit.drawing)
            ? HANDLE_CURSORS[hit.handle]
            : ''
    }
    const onPointerUp = (event: PointerEvent) => {
      const press = buttonPressRef.current
      if (press) {
        stopButtonDrag()
        // Not if the chart shows another holding by now
        const legs = buttonsRef.current
        if (legs?.id === press.id) legs.onAdd(press.kind, press.raw ?? undefined)
        return
      }
      const point = onPane(event)
      if (armedPress) {
        const from = armedPress
        armedPress = null
        holdChart(false)
        const { protect: armed, onProtect, onProtectRefused } = protectRef.current
        // A pan does nothing; so does a click once it was cancelled meanwhile
        if (!armed || !point || Math.hypot(point.x - from.x, point.y - from.y) > CLICK_PIXELS) return
        const raw = series.coordinateToPrice(point.y)
        if (raw === null) return
        const bar = barAt(armed.kind, raw, armed.protection)
        const request = requestOf(bar, armed.protection)
        if (request) onProtect(request)
        else onProtectRefused(refusalNotice(bar, armed.protection))
        return
      }
      if (legCrossPress) {
        const { id, kind, from } = legCrossPress
        legCrossPress = null
        holdChart(false)
        // A click that ends on the same cross
        if (!point || bracketPrimitive.crossAt(point.x, point.y) !== kind) return
        const lines = linesRef.current
        if (lines?.id === id && Math.hypot(point.x - from.x, point.y - from.y) <= CLICK_PIXELS) lines.onRemove(kind)
        return
      }
      if (legPress) {
        const drag = legDragRef.current
        stopLegDrag()
        // A press that never moved far does nothing; nothing is sent either way
        if (drag && linesRef.current?.id === drag.id) linesRef.current.onDrag(drag.kind, drag.raw)
        return
      }
      if (crossPress) {
        const { line, from } = crossPress
        crossPress = null
        holdChart(false)
        // A click that ends on the same cross
        const still = point && orderPrimitive.crossAt(point.x, point.y)?.id === line.id
        if (still && point && Math.hypot(point.x - from.x, point.y - from.y) <= CLICK_PIXELS) {
          orderPropsRef.current.onOrderCancel(line)
        }
        return
      }
      if (quantityPress) {
        const { line, from } = quantityPress
        quantityPress = null
        holdChart(false)
        if (point && Math.hypot(point.x - from.x, point.y - from.y) <= CLICK_PIXELS) {
          orderPropsRef.current.onOrderResize(line)
        }
        return
      }
      if (orderPress) {
        const { line, started, raw, onQuantity, onLabel } = orderPress
        stopOrderDrag()
        // A press that never moved far is a click: on the quantity it asks
        // for a new one, on a trail's label it opens its panel, elsewhere it
        // does nothing
        if (!started && onQuantity) orderPropsRef.current.onOrderResize(line)
        else if (!started && onLabel) orderPropsRef.current.onTrailOpen(line)
        if (!started || raw === null) return
        const { livePrice: spot, onOrderMove, onOrderRejected } = orderPropsRef.current
        const outcome = dropOutcome(line, raw, spot)
        if (outcome.kind === 'send') {
          // Stays where it was dropped until the account shows the new price
          orderPrimitive.setDrag({ id: line.id, price: outcome.price, outside: false })
          onOrderMove(line, outcome.price)
        } else if (outcome.kind === 'rejected') onOrderRejected(line, outcome.reason)
        return
      }
      if (dragging) {
        const { hit, now, copyId } = dragging
        dragging = null
        pendingOpenRef.current?.onDrawingDrag(null)
        holdChart(false)
        if (copyId) {
          if (now !== hit.drawing) drawingPropsRef.current.onDrawingCreate({ ...now, id: copyId })
          else {
            // Not moved: no copy, the original selected
            drawingPropsRef.current.onDrawingSelect(hit.drawing.id)
            showDraft()
          }
          return
        }
        if (now !== hit.drawing) drawingPropsRef.current.onDrawingChange(now)
        return
      }
      if (!pressed) return
      const { tool } = pressed
      const click =
        point !== null && Math.hypot(point.x - pressed.x, point.y - pressed.y) <= CLICK_PIXELS
      pressed = null
      holdChart(false)
      const { onDrawingCreate, onDrawingSelect } = drawingPropsRef.current
      if (tool === 'cursor') {
        // A click on nothing selects nothing; a pan leaves it as it was
        if (click) onDrawingSelect(null)
        return
      }
      if (isTwoPointTool(tool)) {
        const draft = draftRef.current
        if (!draft || draft.stage === 'done') return
        // A click: the second click ends it. A drag ends it where let go, as
        // does a second click away from the first (one on it, a double
        // click, would make it a dot)
        const awayFromFirst =
          point === null || Math.hypot(point.x - draft.x, point.y - draft.y) > CLICK_PIXELS
        if (draft.stage === 'first-press' && click) draft.stage = 'between-clicks'
        else if (awayFromFirst) endDraft(draft)
        else draft.stage = 'between-clicks'
        return
      }
      if (tool === 'long' || tool === 'short') {
        // In proportion to the prices on screen, as many candles of the
        // interval wide whatever the zoom
        const at = point && pointAt(point.x, point.y)
        const high = series.coordinateToPrice(0)
        const low = series.coordinateToPrice(chart.paneSize().height)
        const axis = drawingsPrimitive.axis()
        if (!at || high === null || low === null || !axis) return
        onDrawingCreate(newPosition(crypto.randomUUID(), tool, at, { low, high, interval: axis.interval }))
        return
      }
      const at = point && drawingsPrimitive.anchorAt(point.x, point.y)
      if (at) onDrawingCreate(withLastStyle(newHorizontalLine(crypto.randomUUID(), at.price), loadDrawingStyles()))
    }
    // Escape drops a measure begun with Shift, which the tool doesn't hold
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape disarms a protective order
      // What is used here is marked handled, so the page leaves a pending Bracket be
      if (event.key === 'Escape' && protectRef.current.protect) {
        event.preventDefault()
        protectRef.current.onProtectCancel()
        return
      }
      // Escape lets go of an order line, which stays where it was
      if (event.key === 'Escape' && orderPress) {
        event.preventDefault()
        stopOrderDrag()
        return
      }
      // A leg, its cross or a TP or SL held: what is pending isn't yet what is
      // on screen, so it is neither sent nor discarded from a key
      if (
        (legPress || legCrossPress || buttonPressRef.current) &&
        (TRANSMIT_PENDING.matches(event) || DISCARD_PENDING.matches(event))
      ) {
        event.preventDefault()
        return
      }
      // So with a TP or SL pressed, which adds nothing then
      if (event.key === 'Escape' && buttonPressRef.current) {
        event.preventDefault()
        stopButtonDrag()
        return
      }
      // So with a pending leg
      if (event.key === 'Escape' && legPress) {
        event.preventDefault()
        stopLegDrag()
        showPending(bracketPrimitive, linesRef.current, null)
        return
      }
      if (event.key !== 'Escape' || draftRef.current?.tool !== 'measure') return
      event.preventDefault()
      draftRef.current = null
      showDraft()
    }
    // A double click on a rectangle stretches it across the pane, or back
    const onDoubleClick = (event: MouseEvent) => {
      const { tool, onDrawingChange } = drawingPropsRef.current
      if (tool !== 'cursor' || draftRef.current) return
      const box = container.getBoundingClientRect()
      const hit = drawingsPrimitive.drawingAt(event.clientX - box.left, event.clientY - box.top)
      if (hit && (hit.drawing.kind === 'rect' || hit.drawing.kind === 'trend')) {
        const drawing = toggleExtended(hit.drawing)
        if (drawing.kind === 'rect') rememberRectangleExtension(drawing.extended === true)
        onDrawingChange(drawing)
      }
    }
    container.addEventListener('pointerdown', onPointerDown, { capture: true })
    // A right click on a drawing selects it; anywhere else opens the chart menu
    const onContextMenu = (event: MouseEvent) => {
      const { tool, onDrawingSelect } = drawingPropsRef.current
      if (tool !== 'cursor' || draftRef.current) return
      const box = container.getBoundingClientRect()
      const hit = drawingsPrimitive.drawingAt(event.clientX - box.left, event.clientY - box.top)
      event.preventDefault()
      if (!hit) {
        const x = event.clientX - box.left
        const y = event.clientY - box.top
        const high = series.coordinateToPrice(0)
        const low = series.coordinateToPrice(chart.paneSize().height)
        const axis = drawingsPrimitive.axis()
        setContextMenu({
          x,
          y,
          width: box.width,
          height: box.height,
          price: drawingsPrimitive.anchorAt(x, y)?.price ?? null,
          point: pointAt(x, y),
          view: high === null || low === null || !axis ? null : { low, high, interval: axis.interval },
        })
        return
      }
      setContextMenu(null)
      onDrawingSelect(hit.drawing.id)
    }
    container.addEventListener('dblclick', onDoubleClick)
    container.addEventListener('contextmenu', onContextMenu)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', stopButtonDrag)

    return () => {
      container.removeEventListener('pointerdown', onPointerDown, { capture: true })
      container.removeEventListener('dblclick', onDoubleClick)
      container.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', stopButtonDrag)
      window.removeEventListener('keydown', onKeyDown)
      cancelAnimationFrame(frame)
      chart.unsubscribeCrosshairMove(onCrosshairMove)
      chart.timeScale().unsubscribeSizeChange(onResize)
      chart.remove()
      chartRef.current = null
    }
  }, [])

  // After the effect that makes the chart (effects run in order), which they
  // use: a chart that isn't there yet crashed the mount
  useEffect(() => {
    const current = chartRef.current
    if (!current) return
    current.orderLines.setLines(orderLines)
    current.orderLines.setCancellable(orderCancellable)
    // The line is where it was dropped until the account shows the new price,
    // then where the account has it (what held it at the drop gives way)
    current.orderLines.setPending(orderPending.map((move) => ({ ...move, outside: false })))
  }, [orderLines, orderPending, orderCancellable])
  useEffect(() => {
    chartRef.current?.trailPaths.setPaths(trailPaths)
  }, [trailPaths])
  useEffect(() => {
    chartRef.current?.fillMarks.setMarks(fillMarks)
  }, [fillMarks])
  const bracketShown = bracket?.pending ?? null
  const openShown = open?.pending ?? null
  useEffect(() => {
    const current = chartRef.current
    if (!current) return
    const added = buttonLine(buttonPressRef.current, buttonsRef.current)
    // The ref has this render's by now: its effect ran first
    showPending(current.pendingBracket, linesRef.current, legDragRef.current, added)
  }, [bracketShown, openShown])
  // A new one is brought into view, even if the price axis was dragged
  const pendingId = lines?.id ?? null
  useEffect(() => {
    if (pendingId !== null) chartRef.current?.series.priceScale().applyOptions({ autoScale: true })
  }, [pendingId])
  useEffect(() => {
    const current = chartRef.current
    current?.pendingBracket.setAnchorListener(setBracketAnchor)
    current?.entryZone.setAnchorListener(setEntryAnchor)
    return () => {
      current?.pendingBracket.setAnchorListener(null)
      current?.entryZone.setAnchorListener(null)
    }
  }, [])
  // Disarmed (a click placed it, Escape, another chart): the bar goes, and
  // the cursor is the pane's again. Armed anew, it waits for the pointer
  useEffect(() => {
    const current = chartRef.current
    if (!current) return
    // The same one with the market or the account moved: judged again where it is
    if (!protect) barHeightRef.current = null
    const raw = barHeightRef.current === null ? null : current.series.coordinateToPrice(barHeightRef.current)
    current.orderBar.setBar(protect && raw !== null ? barAt(protect.kind, raw, protect.protection) : null)
    if (containerRef.current) containerRef.current.style.cursor = protect ? 'crosshair' : ''
  }, [protect])
  useEffect(() => {
    if (!pressingOrderRef.current) chartRef.current?.orderLines.setDrag(null)
  }, [orderPending])
  // The limit of an Underlying stop moves with the price, the pointer still
  useEffect(() => {
    const current = chartRef.current
    if (current && orderDragRef.current) showHeldLine(current.orderLines, orderDragRef.current, livePrice)
  }, [livePrice])

  // Another theme or font: the colors read again and given to the chart as it is,
  // which neither reloads nor moves the view. The ones the data effects
  // below read each time they run have theme among their dependencies
  useEffect(() => {
    const current = chartRef.current!
    const colors = resolveChartColors(theme, chartColors, cssColor)
    const background = colors.bg
    const muted = cssColor('--text-muted')
    const grid = cssColor('--grid')
    current.chart.applyOptions({
      layout: { background: { color: background }, textColor: muted, fontFamily: fontFamily() },
      grid: { vertLines: { color: grid }, horzLines: { color: grid } },
      rightPriceScale: { borderColor: cssColor('--border') },
      timeScale: { borderColor: cssColor('--border') },
    })
    current.series.applyOptions({
      upColor: colors.upBody,
      downColor: colors.downBody,
      borderUpColor: colors.upBorder,
      borderDownColor: colors.downBorder,
      wickUpColor: colors.upWick,
      wickDownColor: colors.downWick,
    })
    // Each bar holds its own color; the chart's own candles, live ones included
    current.volume.setData(current.allCandles.map((c) => volumeBar(c)))
    current.gammaZones.setColors(cssColor('--positive-zone'), cssColor('--negative-zone'))
    current.premarket.setColor(cssColor('--premarket-bg'))
    current.entryZone.setColor(cssColor('--positive'))
    current.heatmap.setRamp(themeOf(theme).ramp)
    current.heatmap.setLabelColors(muted, background)
    current.sessionLines.setColor(cssColor('--session-line'))
    current.levelLabels.setLabelText(background)
    current.snapshotLine.setColor(muted)
    current.drawings.setLabelText(background)
    current.orderLines.setColors(orderLineColors())
    current.orderBar.setColors(orderLineColors())
    current.trailPaths.setColor(orderLineColors().loss)
    current.pendingBracket.setColors(orderLineColors())
    current.fillMarks.setColors(fillMarkColors())
    tintSpot(current, true)
  }, [theme, chartColors, font])

  useEffect(() => {
    chartRef.current!.series.applyOptions({
      priceFormat: { type: 'price', precision: priceDecimals, minMove: 10 ** -priceDecimals },
    })
  }, [priceDecimals])

  useEffect(() => {
    const current = chartRef.current!
    const added = prependedCount(shownCandlesRef.current, candles)
    shownCandlesRef.current = candles
    lastFromRef.current = null
    const range = added > 0 ? current.chart.timeScale().getVisibleLogicalRange() : null
    current.series.setData(candles.map(bar))
    current.volume.setData(candles.map((c) => volumeBar(c)))
    current.allCandles = candles
    current.premarket.setBands(premarketBands(candles))
    markSessions(current)
    placeCandleTimes(current, intervalRef.current)
    tintSpot(current)
    if (range) {
      // An earlier tramo: the same candles stay in view, nothing refitted
      current.chart.timeScale().setVisibleLogicalRange(shiftRange(range, added))
    } else {
      keepCandlesLeft(current)
    }
  }, [candles])

  // The indicators' notices name the interval, which changes with the
  // candles but while a ticker loads, with none
  useEffect(() => {
    chartRef.current!.indicators.setCandles(candles, interval)
  }, [candles, interval])

  useEffect(() => {
    intervalRef.current = interval
    placeCandleTimes(chartRef.current!, interval)
  }, [interval])

  // A day's candle holds a whole session's trades and book: the bubbles and
  // the map are intraday, and draw nothing at 1d
  useEffect(() => {
    chartRef.current!.bubbles.setBubbles(interval === '1d' ? { groups: [], maxVolume: 0 } : bubbles, {
      buy: cssColor('--bubble-buy'),
      sell: cssColor('--bubble-sell'),
      mid: cssColor('--bubble-mid'),
      off: cssColor('--bubble-off'),
    })
  }, [bubbles, theme, interval])

  useEffect(() => {
    chartRef.current!.heatmap.setSamples(interval === '1d' ? [] : samples)
  }, [samples, interval])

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
    const downColors = perIndicator(({ downColor, color }) => cssColor(downColor ?? color))
    chartRef.current!.indicators.setIndicators(indicatorLayers, colors, downColors)
  }, [indicatorLayers, theme])

  useEffect(() => {
    chartRef.current!.indicators.setSettings({ orMinutes, atrPercents, maSources })
  }, [orMinutes, atrPercents, maSources])

  useEffect(() => {
    chartRef.current!.indicators.setDailyCandles(dailyCandles)
  }, [dailyCandles])

  // RVOL's colors or histogram; after the effects that hand the indicators
  // their candles and layers, which work it out
  useEffect(() => {
    paintRvol(chartRef.current!, candles, rvolMode)
    paintCvd(chartRef.current!)
  }, [candles, interval, indicatorLayers, theme, rvolMode])

  // Another ticker's prices: fit them again, even if the axis was dragged
  // (which turns autoscale off for good)
  useEffect(() => {
    chartRef.current!.series.priceScale().applyOptions({ autoScale: true })
  }, [symbol])

  useImperativeHandle(
    ref,
    () => ({
      updateSpot: (price) => {
        chartRef.current?.spotLine?.applyOptions({ price })
        chartRef.current?.countdown.setPrice(price)
      },
      updateCandle: (candle) => {
        if (chartRef.current) updateCandle(chartRef.current, candle, intervalRef.current)
      },
      candles: () => chartRef.current?.allCandles ?? [],
      resetView: () => {
        if (chartRef.current) resetView(chartRef.current)
      },
      showCrosshair: (at) => {
        if (chartRef.current) showSyncedCrosshair(chartRef.current, at)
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
        color: spotColor(current),
        lineVisible: false,
        axisLabelVisible: true,
        title: symbol,
      })
    }
  }, [spot, symbol])

  // The candle in progress goes with the spot label: IB's candle stream
  // only sends it every few seconds, and not at all if it died asleep
  useEffect(() => {
    const current = chartRef.current!
    if (spot === null) return
    const last = current.allCandles.at(-1)
    const moved = last && followSpot(last, spot, Date.now() / 1000, candleEnd(last.time, intervalRef.current))
    if (moved) updateCandle(current, moved, intervalRef.current)
  }, [spot])

  // The candle's countdown, `03:12`, under the SPOT label
  const countdown = useCandleCountdown(candleStart, interval)
  useEffect(() => {
    chartRef.current!.countdown.setText(spot === null ? null : countdown)
    chartRef.current!.countdown.setPrice(spot)
  }, [countdown, spot])

  useEffect(() => {
    // The candle the snapshot falls in: the last that started at or before it
    const candle = candles.findLast((candle) => snapshotAt !== null && candle.time <= snapshotAt)
    chartRef.current!.snapshotLine.setTime(candle ? (candle.time as UTCTimestamp) : null)
  }, [snapshotAt, candles])

  // None while loading, so only the notice is in the middle
  useEffect(() => {
    const lines = loading || idle ? [] : [watermarkLine(`${symbol} ${interval}`)]
    chartRef.current!.watermark.applyOptions({ lines })
  }, [symbol, interval, loading, idle, theme, font])

  useEffect(() => {
    const segments = (metric: Metric, bars: ProfileBar[]) => ({
      bars,
      colors: {
        positive: cssColor(BAR_COLORS[metric].positive),
        negative: cssColor(BAR_COLORS[metric].negative),
      },
    })
    chartRef.current!.profile.setBars(
      bars,
      // VOL on the edge and OI at the tip, whichever the metric
      composite
        ? METRICS.map((each) => segments(each, composite[each]))
        : [segments(metric, bars)],
    )
  }, [bars, metric, composite, theme])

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
        // The major levels' labels are in their pills, not again on the axis; the entry's isn't wanted
        axisLabelVisible: hasAxisLabel(level),
        // A pill's text isn't said again by the axis, over the GEX bars
        title: hasPill(level) ? '' : level.title,
      }),
    )
    // The background is tinted on each side of the zero gamma, while it's shown
    const zeroGamma = levels.find((level) => level.kind === 'zero-gamma')
    current.gammaZones.setZeroGamma(zeroGamma?.price ?? null)
    // The major levels and the expected move have a pill at the left edge
    current.levelLabels.setLabels(
      levels
        .filter(hasPill)
        .map((level) => ({
          price: level.price,
          text: level.label,
          color: cssColor(level.color),
        })),
    )
  }, [levels, theme])

  useEffect(() => {
    chartRef.current!.entryZone.setEntry(entry)
  }, [entry])

  useEffect(() => {
    showDrawings(chartRef.current!.drawings, drawings, selectedDrawing, draftRef.current)
  }, [drawings, selectedDrawing, theme])

  useEffect(() => {
    chartRef.current!.drawings.setWaiting(waitingDrawings)
  }, [waitingDrawings])

  // The selected drawing's box, followed as the chart pans and zooms
  useEffect(() => {
    const primitive = chartRef.current!.drawings
    primitive.setBoxListener(setDrawingBox)
    return () => primitive.setBoxListener(null)
  }, [])

  // A cross over the chart while a tool is on. A line, rectangle or measure
  // half drawn, or a measure ended, goes with its tool: Escape, another tool
  // or another ticker leave nothing
  useEffect(() => {
    containerRef.current!.style.cursor = tool === 'cursor' ? '' : 'crosshair'
    if (draftRef.current && draftRef.current.tool !== tool) {
      draftRef.current = null
      const { drawings, selectedDrawing } = drawingPropsRef.current
      showDrawings(chartRef.current!.drawings, drawings, selectedDrawing, null)
    }
  }, [tool])

  // A bar of the profile shown, not of one since replaced; or a bubble's group
  const hoveredBar = hover && 'bar' in hover && bars.includes(hover.bar) ? hover : null
  const hoveredGroup = hover && 'group' in hover && bubbles.groups.includes(hover.group) ? hover : null

  const hoveredVolume = hover && 'volume' in hover ? hover : null

  // A pending Open's SL and TP go on its own entry line
  const buttonAnchor = open ? bracketAnchor : entryAnchor

  return (
    <div className="gex-chart">
      <div className="gex-chart-canvas" ref={containerRef} />
      {protect?.kind === 'trail' && protect.protection.trail && (
        <TrailPanel
          settings={protect.protection.trail}
          startText={protect.protection.trailStart ?? ''}
          chart={protect.protection.trailChart ?? '5m'}
          chosen={protect.protection.trailInterval ?? ''}
        />
      )}
      {(() => {
        const target = drawings.find((drawing) => drawing.id === selectedDrawing)
        if (!target || !drawingBox || tool !== 'cursor') return null
        return (
          <DrawingStyleBar
            key={target.id}
            drawing={target}
            box={drawingBox}
            onChange={onDrawingChange}
            onStyle={rememberStyle}
            onDuplicate={() => {
              const copy = duplicate(target, crypto.randomUUID(), intervalSeconds(interval))
              onDrawingCreate(copy)
            }}
            onDelete={() => onDrawingRemove(target.id)}
            {...(target.kind === 'long' || target.kind === 'short'
              ? {
                  enter: enterButtons({ symbol: enterOn, kind: target.kind, waiting: waitingDrawings.has(target.id) }),
                  onEnter: (instrument: EnterWith) => onEnterDrawn(target, instrument),
                }
              : {})}
          />
        )
      })()}
      {contextMenu && (
        <ChartContextMenu
          at={contextMenu}
          pane={contextMenu}
          hasDrawings={drawings.length > 0}
          here={
            canDraw && contextMenu.price !== null
              ? {
                  price: roundPrice(contextMenu.price),
                  onLine: () =>
                    onDrawingCreate(
                      withLastStyle(newHorizontalLine(crypto.randomUUID(), contextMenu.price!), loadDrawingStyles()),
                    ),
                  onPosition:
                    contextMenu.point && contextMenu.view
                      ? (kind) =>
                          onDrawingCreate(newPosition(crypto.randomUUID(), kind, contextMenu.point!, contextMenu.view!))
                      : null,
                }
              : null
          }
          onResetView={() => chartRef.current && resetView(chartRef.current)}
          onRemoveAll={onRemoveAllDrawings}
          onAddChart={onAddChart}
          onCloseChart={onCloseChart}
          onClose={() => setContextMenu(null)}
        />
      )}
      {/* Not over a press that places an order or draws; gone once the entry is off the pane */}
      {buttons && !protect && tool === 'cursor' && buttonAnchor && buttonAnchor.y >= 0 && buttonAnchor.y <= buttonAnchor.height && (
        <EntryLegButtons
          legs={buttons}
          {...buttonAnchor}
          onPress={(kind, event) => {
            if (event.button !== 0) return
            // No focus nor text selection from the drag
            event.preventDefault()
            const from = { x: event.clientX, y: event.clientY }
            buttonPressRef.current = { id: buttons.id, kind, from, raw: null }
          }}
        />
      )}
      {bracket && bracketAnchor && <PendingBracketBar bracket={bracket} {...bracketAnchor} />}
      {open && <PendingOpenBar open={open} held={heldLeg} anchor={bracketAnchor} />}
      {idle && (
        <div className="chart-loading chart-idle" role="status">
          No ticker — type a symbol to open one
        </div>
      )}
      {loading && (
        <div className="chart-loading" role="status">
          loading {symbol}…
        </div>
      )}
      {hoveredVolume && <VolumeTooltip
          {...hoveredVolume.volume}
          x={hoveredVolume.x}
          y={hoveredVolume.y}
          left={hoveredVolume.left}
          above={hoveredVolume.above}
        />}
      {hoveredGroup && <BubbleTooltip {...hoveredGroup} />}
      {hoveredBar && (
        <Tooltip
          {...hoveredBar}
          composite={
            composite && {
              VOL: composite.VOL.find((bar) => bar.strike === hoveredBar.bar.strike),
              OI: composite.OI.find((bar) => bar.strike === hoveredBar.bar.strike),
            }
          }
          sides={strikes.find((entry) => entry.strike === hoveredBar.bar.strike)}
        />
      )}
    </div>
  )
}
