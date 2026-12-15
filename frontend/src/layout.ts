// The layout: the page split into 1 to 6 charts (spec 17), each with its
// ticker, interval and layers, one of them active. Pure but for loadLayout
// and saveLayout, which keep it in the browser.

import {
  DEFAULT_ATR_PERCENTS,
  DEFAULT_MA_SOURCES,
  DEFAULT_OR_MINUTES,
  atrPercentsOf,
  maSourcesOf,
  orMinutesOf,
  type AtrPercent,
  type MaSources,
  type OrMinutes,
} from './indicators.ts'
import { DEFAULT_RVOL_MODE, rvolModeOf, type RvolMode } from './rvolMode.ts'
import { gexLayersOf, loadGexLayers, type GexLayers } from './gexLayers.ts'
import { indicatorLayersOf, loadIndicatorLayers, type IndicatorLayers } from './indicatorLayers.ts'
import type { RowTarget } from './account.ts'
import { contractOfChart, contractTargetOf, type ChartContract } from './contractChart.ts'
import { INTERVALS, loadInterval, type Interval } from './interval.ts'
import { layersOf, loadLayers, type Layers } from './layers.ts'
import { prefs } from './prefs.ts'
import { loadRecents } from './recents.ts'
import type { Metric } from './types.ts'

// A split's children side by side (row) or stacked (column)
export type Direction = 'row' | 'column'

// A split of the area among its children, or a chart's place in it: the
// chart's number, from 0, is its index in the layout's charts
export type Split = { direction: Direction; children: Node[] }
export type Slot = { chart: number }
export type Node = Split | Slot

export type Rect = { x: number; y: number; width: number; height: number }

const row = (...children: Node[]): Split => ({ direction: 'row', children })
const column = (...children: Node[]): Split => ({ direction: 'column', children })
const slots = (...charts: number[]): Slot[] => charts.map((chart) => ({ chart }))

// Each layout's tree, in the selector's order. Its charts are numbered in
// reading order, left to right and top to bottom, the large one first
export const CATALOG = {
  '1': { chart: 0 },
  '2-cols': row(...slots(0, 1)),
  '2-rows': column(...slots(0, 1)),
  '3-cols': row(...slots(0, 1, 2)),
  '3-rows': column(...slots(0, 1, 2)),
  '1-left-2-right': row({ chart: 0 }, column(...slots(1, 2))),
  '2-left-1-right': row(column(...slots(1, 2)), { chart: 0 }),
  '1-top-2-bottom': column({ chart: 0 }, row(...slots(1, 2))),
  '2-top-1-bottom': column(row(...slots(1, 2)), { chart: 0 }),
  '2x2': column(row(...slots(0, 1)), row(...slots(2, 3))),
  '4-cols': row(...slots(0, 1, 2, 3)),
  '4-rows': column(...slots(0, 1, 2, 3)),
  '1-left-3-right': row({ chart: 0 }, column(...slots(1, 2, 3))),
  '3-left-1-right': row(column(...slots(1, 2, 3)), { chart: 0 }),
  '1-top-3-bottom': column({ chart: 0 }, row(...slots(1, 2, 3))),
  '3-top-1-bottom': column(row(...slots(1, 2, 3)), { chart: 0 }),
  '5-cols': row(...slots(0, 1, 2, 3, 4)),
  '5-rows': column(...slots(0, 1, 2, 3, 4)),
  '2-top-3-bottom': column(row(...slots(0, 1)), row(...slots(2, 3, 4))),
  '3-top-2-bottom': column(row(...slots(0, 1, 2)), row(...slots(3, 4))),
  '1-left-4-right': row({ chart: 0 }, column(...slots(1, 2, 3, 4))),
  '6-cols': row(...slots(0, 1, 2, 3, 4, 5)),
  '6-rows': column(...slots(0, 1, 2, 3, 4, 5)),
  '3x2': column(row(...slots(0, 1, 2)), row(...slots(3, 4, 5))),
  '2x3': column(row(...slots(0, 1)), row(...slots(2, 3)), row(...slots(4, 5))),
} satisfies Record<string, Node>

export type LayoutKind = keyof typeof CATALOG

export const LAYOUT_KINDS = Object.keys(CATALOG) as LayoutKind[]

// Each layout's name, the selector's tooltip
export const LAYOUT_NAMES: Record<LayoutKind, string> = {
  '1': '1 chart',
  '2-cols': '2 charts side by side',
  '2-rows': '2 charts stacked',
  '3-cols': '3 charts side by side',
  '3-rows': '3 charts stacked',
  '1-left-2-right': '1 left, 2 right',
  '2-left-1-right': '2 left, 1 right',
  '1-top-2-bottom': '1 top, 2 bottom',
  '2-top-1-bottom': '2 top, 1 bottom',
  '2x2': '2 × 2 grid',
  '4-cols': '4 charts side by side',
  '4-rows': '4 charts stacked',
  '1-left-3-right': '1 left, 3 right',
  '3-left-1-right': '3 left, 1 right',
  '1-top-3-bottom': '1 top, 3 bottom',
  '3-top-1-bottom': '3 top, 1 bottom',
  '5-cols': '5 charts side by side',
  '5-rows': '5 charts stacked',
  '2-top-3-bottom': '2 top, 3 bottom',
  '3-top-2-bottom': '3 top, 2 bottom',
  '1-left-4-right': '1 left, 4 right',
  '6-cols': '6 charts side by side',
  '6-rows': '6 charts stacked',
  '3x2': '3 × 2 grid',
  '2x3': '2 × 3 grid',
}

export function isSplit(node: Node): node is Split {
  return 'children' in node
}

function countSlots(node: Node): number {
  return isSplit(node) ? node.children.reduce((sum, child) => sum + countSlots(child), 0) : 1
}

/** How many charts the layout shows. */
export function chartCount(kind: LayoutKind): number {
  return countSlots(CATALOG[kind])
}

// A split's place in its layout's tree: the index of each child on the way
// to it from the root
export type Path = number[]

/** The layout's splits, root first and each before its children: the order of its sizes. */
export function splitPaths(kind: LayoutKind): Path[] {
  const paths: Path[] = []
  const walk = (node: Node, path: Path) => {
    if (!isSplit(node)) return
    paths.push(path)
    node.children.forEach((child, i) => walk(child, [...path, i]))
  }
  walk(CATALOG[kind], [])
  return paths
}

// The fractions of each split of a layout, in splitPaths' order, each
// adding up to 1; by layout, a layout with none at equal sizes
export type Sizes = Partial<Record<LayoutKind, number[][]>>

const equal = (n: number) => Array.from({ length: n }, () => 1 / n)

/** The fractions of the split at path of kind's tree: those kept, else equal. */
export function splitSizes(kind: LayoutKind, sizes: Sizes, path: Path): number[] {
  const at = splitPaths(kind).findIndex((p) => samePath(p, path))
  const split = nodeAt(kind, path)
  const n = split && isSplit(split) ? split.children.length : 0
  const kept = sizes[kind]?.[at]
  return kept?.length === n ? kept : equal(n)
}

function samePath(a: Path, b: Path): boolean {
  return a.length === b.length && a.every((step, i) => step === b[i])
}

/** The node at path of kind's tree, or undefined if there's none. */
export function nodeAt(kind: LayoutKind, path: Path): Node | undefined {
  let node: Node | undefined = CATALOG[kind]
  for (const step of path) node = node && isSplit(node) ? node.children[step] : undefined
  return node
}

// Each node of kind's tree, its path and where it goes on a width × height
// area, its splits at the fractions in sizes (equal for one it has none
// for), root first and each split before its children. Each child starts
// where the one before it ends, so they cover the split with no gaps
function placeNodes(
  kind: LayoutKind,
  sizes: Sizes,
  width: number,
  height: number,
  visit: (node: Node, path: Path, area: Rect) => void,
) {
  const place = (node: Node, path: Path, area: Rect) => {
    visit(node, path, area)
    if (!isSplit(node)) return
    const fractions = splitSizes(kind, sizes, path)
    const horizontal = node.direction === 'row'
    const start = horizontal ? area.x : area.y
    const extent = horizontal ? area.width : area.height
    let before = 0
    node.children.forEach((child, i) => {
      const from = i === 0 ? start : start + extent * before
      before += fractions[i]
      const to = i === node.children.length - 1 ? start + extent : start + extent * before
      place(
        child,
        [...path, i],
        horizontal
          ? { x: from, y: area.y, width: to - from, height: area.height }
          : { x: area.x, y: from, width: area.width, height: to - from },
      )
    })
  }
  place(CATALOG[kind], [], { x: 0, y: 0, width, height })
}

/**
 * Where each of kind's charts goes on a width × height area, by number, its
 * splits at the fractions in sizes (equal for a split it has none for).
 * Each starts where the one before it ends, so they cover it with no gaps.
 */
export function chartRects(kind: LayoutKind, sizes: Sizes, width: number, height: number): Rect[] {
  const rects: Rect[] = []
  placeNodes(kind, sizes, width, height, (node, _path, area) => {
    if (!isSplit(node)) rects[node.chart] = area
  })
  return rects
}

// The line between the children index and index + 1 of the split at path,
// as fractions of the layout's area: down it at x from y (a split of
// charts side by side, a row) or across it at y from x (stacked, a
// column), length long; span is how much of the area's width (a row) or
// height (a column) the split takes, to tell its pixels by
export type Divider = {
  path: Path
  index: number
  direction: Direction
  x: number
  y: number
  length: number
  span: number
}

/** The lines between the children of each of kind's splits, root first and each split before its children. */
export function dividers(kind: LayoutKind, sizes: Sizes): Divider[] {
  const lines: Divider[] = []
  placeNodes(kind, sizes, 1, 1, (node, path, area) => {
    if (!isSplit(node)) return
    const row = node.direction === 'row'
    const fractions = splitSizes(kind, sizes, path)
    let before = 0
    for (let index = 0; index < fractions.length - 1; index++) {
      before += fractions[index]
      lines.push({
        path,
        index,
        direction: node.direction,
        x: row ? area.x + area.width * before : area.x,
        y: row ? area.y : area.y + area.height * before,
        length: row ? area.height : area.width,
        span: row ? area.width : area.height,
      })
    }
  })
  return lines
}

// What's kept of a chart: its ticker, its interval and its layers. Its view
// (live, a past session or profile) isn't: each opens live
export type ChartConfig = {
  symbol: string
  interval: Interval
  metric: Metric
  gex: GexLayers
  liquidity: Layers
  indicators: IndicatorLayers
  // How RVOL is shown, when it's on
  rvolMode: RvolMode
  // The minutes the opening range covers, when it's on
  orMinutes: OrMinutes
  // The percents of the ATR the ATR levels draw, when they're on
  atrPercents: readonly AtrPercent[]
  // What each moving average is worked out from: the candles shown or the daily ones
  maSources: MaSources
  // Whether the fill marks (spec 33) are drawn
  fillMarks: boolean
  // Whether the Market Internals Score's panel is shown (spec 65)
  mis: boolean
  // The option contract the chart shows instead of its ticker's candles (spec 31), kept with it
  contract: ChartContract | null
}

/** A chart with no ticker yet, as the ones a bigger layout adds. */
export const isEmptyChart = (chart: { symbol: string }): boolean => chart.symbol === ''

// The most charts a layout has
export const MAX_CHARTS = 6 // MAX_SUBSCRIPTIONS in backend/src/api.py

export type Layout = {
  kind: LayoutKind
  // As many as kind shows, in its order
  charts: ChartConfig[]
  // The index of the active chart, always one shown
  active: number
  sizes: Sizes
  // Which groups of a chart's settings a change spreads to every chart (spec 22)
  sync: Sync
}

// The groups of a chart's settings that can be synchronised
export type SyncGroup = 'interval' | 'indicators' | 'gex' | 'liquidity'
export type Sync = Record<SyncGroup, boolean>

// The fields of ChartConfig each group has; the ticker is in none
const SYNC_FIELDS: Record<SyncGroup, (keyof ChartConfig)[]> = {
  interval: ['interval'],
  indicators: ['indicators', 'rvolMode', 'orMinutes', 'atrPercents', 'maSources', 'fillMarks', 'mis'],
  gex: ['metric', 'gex'],
  liquidity: ['liquidity'],
}

export const SYNC_GROUPS = Object.keys(SYNC_FIELDS) as SyncGroup[]

export const NO_SYNC = Object.fromEntries(SYNC_GROUPS.map((group) => [group, false])) as Sync

/** The fields of group that source has. */
function groupFields(source: Partial<ChartConfig>, group: SyncGroup): Partial<ChartConfig> {
  const fields: Partial<ChartConfig> = {}
  for (const field of SYNC_FIELDS[group]) {
    if (field in source) Object.assign(fields, { [field]: source[field] })
  }
  return fields
}

/**
 * Layout as kind: the charts it shows stay (the first ones, if it shows fewer)
 * and the new places are empty charts (no ticker, the active one's settings).
 * The active one left out makes the 1st active.
 */
export function setKind(layout: Layout, kind: LayoutKind): Layout {
  const count = chartCount(kind)
  // Only the charts the layout shows stay: those a smaller layout hid are let go of,
  // and each new place is an empty chart, never a chart from before
  const charts = layout.charts.slice(0, Math.min(count, chartCount(layout.kind)))
  while (charts.length < count) charts.push({ ...structuredClone(layout.charts[layout.active]), symbol: '', contract: null })
  return { ...layout, kind, charts, active: layout.active < count ? layout.active : 0 }
}

/** Layout with the chart at index active, if it's one shown. */
export function setActive(layout: Layout, index: number): Layout {
  const shown = Number.isInteger(index) && index >= 0 && index < chartCount(layout.kind)
  return shown ? { ...layout, active: index } : layout
}

/** Layout with the chart step charts on from the active one active, going round those shown. */
export function nextActive(layout: Layout, step: number): Layout {
  const count = chartCount(layout.kind)
  return { ...layout, active: (((layout.active + step) % count) + count) % count }
}

// The layout a chart is added to, by how many it has: the next one's
const GROWN: Partial<Record<number, LayoutKind>> = {
  1: '2-cols',
  2: '3-cols',
  3: '2x2',
  4: '3-top-2-bottom',
  5: '3x2',
}

/**
 * Layout grown by one empty chart, with the settings of the chart at from and
 * active (the chart menu's "New chart"); null with no room.
 */
export function addChart(layout: Layout, from: number): Layout | null {
  const count = chartCount(layout.kind)
  const grown = GROWN[count]
  return grown ? setActive(setKind(setActive(layout, from), grown), count) : null
}

/** The tree without the chart's slot, a split left with one child being that child; null if none is left. */
function without(node: Node, chart: number): Node | null {
  if (!isSplit(node)) return node.chart === chart ? null : node
  const children = node.children.flatMap((child) => without(child, chart) ?? [])
  return children.length > 1 ? { ...node, children } : (children[0] ?? null)
}

/** Whether two trees split the area alike, whatever their charts' numbers. */
function sameShape(a: Node, b: Node): boolean {
  if (!isSplit(a) || !isSplit(b)) return !isSplit(a) && !isSplit(b)
  return (
    a.direction === b.direction &&
    a.children.length === b.children.length &&
    a.children.every((child, i) => sameShape(child, b.children[i]))
  )
}

/** The tree's chart numbers, in the order its slots come. */
function slotCharts(node: Node): number[] {
  return isSplit(node) ? node.children.flatMap(slotCharts) : [node.chart]
}

// The layout of 5 charts when no layout is shaped as what is left: closing
// one of the 2 × 3 grid
const NO_SHAPE: LayoutKind = '3-top-2-bottom'

/**
 * Layout without the chart at index: the layout shaped as what is left of
 * its tree, each chart staying in its place. order says the index each of
 * the new charts had. The active one stays so; if it was the one closed, the
 * next in order is, else the one before. Null with one chart (it can't be
 * closed) or an index not shown.
 */
export function closeChart(layout: Layout, index: number): { layout: Layout; order: number[] } | null {
  const count = chartCount(layout.kind)
  if (count < 2 || !Number.isInteger(index) || index < 0 || index >= count) return null
  const left = without(CATALOG[layout.kind], index)!
  const shaped = LAYOUT_KINDS.find((kind) => sameShape(CATALOG[kind], left))
  const rest = Array.from({ length: count }, (_, i) => i).filter((i) => i !== index)
  let order = rest
  if (shaped) {
    const from = slotCharts(left)
    order = []
    slotCharts(CATALOG[shaped]).forEach((chart, i) => {
      order[chart] = from[i]
    })
  }
  const active = layout.active === index ? rest[Math.min(index, rest.length - 1)] : layout.active
  return {
    layout: {
      ...layout,
      kind: shaped ?? NO_SHAPE,
      charts: order.map((i) => layout.charts[i]),
      active: order.indexOf(active),
    },
    order,
  }
}

/**
 * Each place's chart key after closeChart gave order: the charts left keep
 * theirs, and the closed one's goes last, so a chart added later is new.
 */
export function keysAfterClose(keys: readonly number[], order: readonly number[], index: number): number[] {
  return [...order.map((i) => keys[i]), ...keys.slice(order.length + 1), keys[index]]
}

// Where a ticker or contract clicked goes: the chart already showing it, an
// empty one, one the layout grows by, or with no room the active one
export type Destination = {
  how: 'shown' | 'empty' | 'added' | 'replace'
  index: number
  // Layout with that chart active, and for an empty or added one the target
  // on it; to replace, the layout as it was (the chart loads it as any other)
  layout: Layout
}

/**
 * Where target goes, asked being the ticker each chart shows or is loading
 * ('' for an empty one). A chart shows a ticker if it has it and no
 * contract, and a contract if it has that one; of several, the active one,
 * else the first.
 */
export function destinationOf(layout: Layout, target: RowTarget, asked: readonly string[]): Destination {
  const shown = layout.charts.slice(0, chartCount(layout.kind))
  const shows = (index: number): boolean => {
    const contract = contractOfChart(shown[index])
    if (target.kind === 'contract') return contract?.conId === target.contract.conId
    return contract === null && asked[index] === target.symbol
  }
  const found = shows(layout.active) ? layout.active : shown.findIndex((_, index) => shows(index))
  if (found >= 0) return { how: 'shown', index: found, layout: setActive(layout, found) }

  const symbol = target.kind === 'contract' ? target.contract.symbol : target.symbol
  const contract = target.kind === 'contract' ? { ...target.contract, over: symbol } : null
  const open = (how: 'empty' | 'added', into: Layout, index: number): Destination => ({
    how,
    index,
    layout: setActive(updateChart(into, index, { symbol, contract }), index),
  })
  const empty = shown.findIndex((chart, index) => asked[index] === '' && contractOfChart(chart) === null)
  if (empty >= 0) return open('empty', layout, empty)
  const grown = GROWN[shown.length]
  if (grown) return open('added', setKind(layout, grown), shown.length)
  return { how: 'replace', index: layout.active, layout }
}

/** Layout with the chart at index changed: its ticker, interval or a layer. */
export function updateChart(layout: Layout, index: number, change: Partial<ChartConfig>): Layout {
  if (!(index in layout.charts)) return layout
  const charts = layout.charts.map((chart, i) => (i === index ? { ...chart, ...change } : chart))
  return { ...layout, charts }
}

/**
 * Layout with the chart at index changed as updateChart does, and the fields
 * of change in a group that's on given to every chart too, hidden ones
 * included. The ticker and the fields of a group that's off are the one's.
 */
export function syncChange(layout: Layout, index: number, change: Partial<ChartConfig>): Layout {
  if (!(index in layout.charts)) return layout
  const shared: Partial<ChartConfig> = {}
  for (const group of SYNC_GROUPS) {
    if (layout.sync[group]) Object.assign(shared, groupFields(change, group))
  }
  const charts = layout.charts.map((chart, i) => ({
    ...chart,
    ...(i === index ? change : {}),
    ...structuredClone(shared),
  }))
  return { ...layout, charts }
}

/**
 * Layout with the interval given to the charts hidden by its kind, if
 * Interval is on. The shown ones take it by loading it, so one that fails
 * keeps its own.
 */
export function syncHiddenInterval(layout: Layout, interval: Interval): Layout {
  if (!layout.sync.interval) return layout
  const shown = chartCount(layout.kind)
  const charts = layout.charts.map((chart, i) => (i < shown ? chart : { ...chart, interval }))
  return { ...layout, charts }
}

/**
 * Layout with group on or off. Turning it on gives every chart the active
 * one's fields of the group, but for the interval of the charts shown, which
 * take it by loading it (so one that fails keeps its own); turning it off
 * only changes the switch.
 */
export function setSync(layout: Layout, group: SyncGroup, on: boolean): Layout {
  const sync = { ...layout.sync, [group]: on }
  if (!on) return { ...layout, sync }
  const fields = groupFields(layout.charts[layout.active], group)
  const shown = chartCount(layout.kind)
  const charts = layout.charts.map((chart, i) =>
    group === 'interval' && i < shown ? chart : { ...chart, ...structuredClone(fields) },
  )
  return { ...layout, charts, sync }
}

// The least a chart is, in pixels, however a split is dragged
export const MIN_CHART_WIDTH = 160
export const MIN_CHART_HEIGHT = 120

// The room between two charts, in pixels, a divider's: a chart's place
// gives up half of it on each side another chart is
export const DIVIDER = 4

/**
 * The least node can be along direction: a chart's place its least and
 * the room of a divider, a split's charts side by side added up, stacked
 * the widest.
 */
function minExtent(node: Node, direction: Direction): number {
  if (!isSplit(node)) return (direction === 'row' ? MIN_CHART_WIDTH : MIN_CHART_HEIGHT) + DIVIDER
  const mins = node.children.map((child) => minExtent(child, direction))
  return node.direction === direction ? mins.reduce((a, b) => a + b, 0) : Math.max(...mins)
}

/**
 * Fractions as near those wanted as lets each child have its least, of a
 * split extent pixels long: a child short of it gets it, from the others
 * in the shares they had. A split too short for them all shares it out by
 * what each must have.
 */
function clamp(wanted: number[], mins: number[], extent: number): number[] {
  const least = mins.reduce((a, b) => a + b, 0)
  if (least >= extent) return mins.map((min) => min / least)
  const shares = wanted.map((w) => (Number.isFinite(w) && w > 0 ? w : 0))
  if (!shares.some((share) => share > 0)) shares.fill(1)
  const fixed = new Set<number>()
  for (;;) {
    const free = extent - [...fixed].reduce((sum, i) => sum + mins[i], 0)
    const weight = shares.reduce((sum, share, i) => (fixed.has(i) ? sum : sum + share), 0)
    const pixels = shares.map((share, i) => (fixed.has(i) ? mins[i] : (share / weight) * free))
    const short = pixels.flatMap((px, i) => (!fixed.has(i) && px < mins[i] ? [i] : []))
    if (short.length === 0) return pixels.map((px) => px / extent)
    for (const i of short) fixed.add(i)
  }
}

/** Layout with the split at path at fractions, as given. */
function withSizes(layout: Layout, path: Path, fractions: number[]): Layout {
  const kind = layout.kind
  const paths = splitPaths(kind)
  const all = paths.map((p) => (samePath(p, path) ? fractions : splitSizes(kind, layout.sizes, p)))
  return { ...layout, sizes: { ...layout.sizes, [kind]: all } }
}

/**
 * Layout with the split at path of its layout at fractions near sizes (any
 * positive numbers, in its children's order), none of its charts under
 * MIN_CHART_WIDTH × MIN_CHART_HEIGHT, the split extent pixels long (its
 * width if its children are side by side, else its height). Another
 * layout's sizes stay as they were.
 */
export function resize(layout: Layout, path: Path, sizes: number[], extent: number): Layout {
  const split = nodeAt(layout.kind, path)
  if (!split || !isSplit(split) || sizes.length !== split.children.length) return layout
  const mins = split.children.map((child) => minExtent(child, split.direction))
  return withSizes(layout, path, clamp(sizes, mins, extent))
}

/**
 * Layout with the line between the children index and index + 1 of the
 * split at path dragged delta pixels on (right or down) from where it was
 * when the drag began, when the split's fractions were start and its
 * length extent pixels: those two children change, the others stay as
 * they were, each stopping at its least.
 */
export function moveDivider(
  layout: Layout,
  path: Path,
  index: number,
  start: number[],
  delta: number,
  extent: number,
): Layout {
  const split = nodeAt(layout.kind, path)
  if (!split || !isSplit(split) || start.length !== split.children.length) return layout
  if (!(index >= 0 && index + 1 < start.length) || !(extent > 0)) return layout
  // As far as either of the two can go without going under its least
  const before = start[index] * extent
  const after = start[index + 1] * extent
  const least = minExtent(split.children[index], split.direction)
  const most = after - minExtent(split.children[index + 1], split.direction)
  const moved = Math.min(Math.max(delta, least - before), most)
  const sizes = [...start]
  sizes[index] = (before + moved) / extent
  sizes[index + 1] = (after - moved) / extent
  return resize(layout, path, sizes, extent)
}

/** Layout with the split at path of its layout shared out equally. */
export function equalize(layout: Layout, path: Path): Layout {
  const split = nodeAt(layout.kind, path)
  if (!split || !isSplit(split)) return layout
  return withSizes(layout, path, equal(split.children.length))
}

// Where this browser keeps the layout, and the version of what it keeps
const KEY = 'layout'
const VERSION = 1

/**
 * The chart of before layouts: the last ticker loaded (else SPY), the
 * interval and layers this browser kept, and VOL. What it kept stays.
 */
function chartOfBefore(): ChartConfig {
  return {
    symbol: loadRecents()[0]?.symbol ?? 'SPY',
    interval: loadInterval(),
    metric: 'VOL',
    gex: loadGexLayers(),
    liquidity: loadLayers(),
    indicators: loadIndicatorLayers(),
    rvolMode: DEFAULT_RVOL_MODE,
    orMinutes: DEFAULT_OR_MINUTES,
    atrPercents: DEFAULT_ATR_PERCENTS,
    maSources: DEFAULT_MA_SOURCES,
    fillMarks: true,
    mis: false,
    contract: null,
  }
}

type Kept = Record<string, unknown>

const isKept = (value: unknown): value is Kept => typeof value === 'object' && value !== null

/** The chart value is, each field it has no valid value for as at first; null if it isn't one. */
function chartOf(value: unknown): ChartConfig | null {
  if (!isKept(value) || Array.isArray(value)) return null
  const { symbol, interval, metric } = value
  const gex = gexLayersOf(value.gex)
  return {
    // An empty chart (no ticker) stays empty; only a non-string is SPY
    symbol: typeof symbol === 'string' ? symbol.trim().toUpperCase() : 'SPY',
    interval: INTERVALS.includes(interval as Interval) ? (interval as Interval) : '5m',
    // Composite bars are of VOL (pressMetric)
    metric: metric === 'OI' && !gex.composite ? 'OI' : 'VOL',
    gex,
    liquidity: layersOf(value.liquidity),
    indicators: indicatorLayersOf(value.indicators),
    rvolMode: rvolModeOf(value.rvolMode),
    orMinutes: orMinutesOf(value.orMinutes),
    atrPercents: atrPercentsOf(value.atrPercents),
    maSources: maSourcesOf(value.maSources),
    fillMarks: value.fillMarks !== false,
    mis: value.mis === true,
    contract: contractTargetOf(value.contract),
  }
}

/** The sizes value has of each layout that are its splits' fractions, each adding up to 1. */
function sizesOf(value: unknown): Sizes {
  if (!isKept(value)) return {}
  const sizes: Sizes = {}
  for (const kind of LAYOUT_KINDS) {
    const kept = value[kind]
    const paths = splitPaths(kind)
    if (!Array.isArray(kept) || kept.length !== paths.length) continue
    const valid = paths.every((path, i) => {
      const split = nodeAt(kind, path) as Split
      const fractions: unknown = kept[i]
      return (
        Array.isArray(fractions) &&
        fractions.length === split.children.length &&
        fractions.every((f) => typeof f === 'number' && Number.isFinite(f) && f > 0)
      )
    })
    if (!valid) continue
    sizes[kind] = (kept as number[][]).map((fractions) => {
      const sum = fractions.reduce((a, b) => a + b, 0)
      return fractions.map((f) => f / sum)
    })
  }
  return sizes
}

/** The switches value has, each off unless it's true. */
function syncOf(value: unknown): Sync {
  const kept = isKept(value) ? value : {}
  return Object.fromEntries(SYNC_GROUPS.map((group) => [group, kept[group] === true])) as Sync
}

/**
 * The layout this browser kept, each field it has no valid value for as at
 * first: a chart's interval 5m, a layer as its own loader has it, an
 * unknown layout 1 chart, an active chart not shown the 1st. With none (a
 * private window, or before layouts), the chart of before, alone.
 */
export function loadLayout(): Layout {
  const kept = prefs.get(KEY)
  const charts =
    isKept(kept) && kept.version === VERSION && Array.isArray(kept.charts)
      ? kept.charts.flatMap((chart) => chartOf(chart) ?? []).slice(0, MAX_CHARTS)
      : []
  if (!isKept(kept) || charts.length === 0) {
    return { kind: '1', charts: [chartOfBefore()], active: 0, sizes: {}, sync: NO_SYNC }
  }
  const kind = LAYOUT_KINDS.includes(kept.kind as LayoutKind) ? (kept.kind as LayoutKind) : '1'
  const active = typeof kept.active === 'number' && Number.isInteger(kept.active) ? kept.active : 0
  return setKind(
    { kind, charts, active: active >= 0 && active < charts.length ? active : 0, sizes: sizesOf(kept.sizes), sync: syncOf(kept.sync) },
    kind,
  )
}

/** Keeps the layout in this browser, if it lets it be kept. */
export function saveLayout(layout: Layout) {
  prefs.set(KEY, { version: VERSION, ...layout })
}
