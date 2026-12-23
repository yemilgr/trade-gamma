import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  addChart,
  chartCount,
  chartRects,
  closeChart,
  keysAfterClose,
  destinationOf,
  DIVIDER,
  dividers,
  equalize,
  moveDivider,
  NO_SYNC,
  setSync,
  syncChange,
  syncHiddenInterval,
  MIN_CHART_HEIGHT,
  MIN_CHART_WIDTH,
  resize,
  saveLayout,
  splitSizes,
  LAYOUT_KINDS,
  loadLayout,
  nextActive,
  setActive,
  isEmptyChart,
  setKind,
  updateChart,
  type ChartConfig,
  type Layout,
  type LayoutKind,
  type Rect,
} from './layout.ts'
import { stubStorage } from './prefsTestStorage.ts'

afterEach(() => vi.unstubAllGlobals())

// A rectangle on a 120 × 120 area: x, y, width, height
const r = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height })

describe('the catalog', () => {
  // Each layout's charts at equal sizes on 120 × 120, by number: in reading
  // order, left to right and top to bottom, the large one first
  const RECTS: Record<LayoutKind, Rect[]> = {
    '1': [r(0, 0, 120, 120)],
    '2-cols': [r(0, 0, 60, 120), r(60, 0, 60, 120)],
    '2-rows': [r(0, 0, 120, 60), r(0, 60, 120, 60)],
    '3-cols': [r(0, 0, 40, 120), r(40, 0, 40, 120), r(80, 0, 40, 120)],
    '3-rows': [r(0, 0, 120, 40), r(0, 40, 120, 40), r(0, 80, 120, 40)],
    '1-left-2-right': [r(0, 0, 60, 120), r(60, 0, 60, 60), r(60, 60, 60, 60)],
    '2-left-1-right': [r(60, 0, 60, 120), r(0, 0, 60, 60), r(0, 60, 60, 60)],
    '1-top-2-bottom': [r(0, 0, 120, 60), r(0, 60, 60, 60), r(60, 60, 60, 60)],
    '2-top-1-bottom': [r(0, 60, 120, 60), r(0, 0, 60, 60), r(60, 0, 60, 60)],
    '2x2': [r(0, 0, 60, 60), r(60, 0, 60, 60), r(0, 60, 60, 60), r(60, 60, 60, 60)],
    '4-cols': [r(0, 0, 30, 120), r(30, 0, 30, 120), r(60, 0, 30, 120), r(90, 0, 30, 120)],
    '4-rows': [r(0, 0, 120, 30), r(0, 30, 120, 30), r(0, 60, 120, 30), r(0, 90, 120, 30)],
    '1-left-3-right': [r(0, 0, 60, 120), r(60, 0, 60, 40), r(60, 40, 60, 40), r(60, 80, 60, 40)],
    '3-left-1-right': [r(60, 0, 60, 120), r(0, 0, 60, 40), r(0, 40, 60, 40), r(0, 80, 60, 40)],
    '1-top-3-bottom': [r(0, 0, 120, 60), r(0, 60, 40, 60), r(40, 60, 40, 60), r(80, 60, 40, 60)],
    '3-top-1-bottom': [r(0, 60, 120, 60), r(0, 0, 40, 60), r(40, 0, 40, 60), r(80, 0, 40, 60)],
    '5-cols': [r(0, 0, 24, 120), r(24, 0, 24, 120), r(48, 0, 24, 120), r(72, 0, 24, 120), r(96, 0, 24, 120)],
    '5-rows': [r(0, 0, 120, 24), r(0, 24, 120, 24), r(0, 48, 120, 24), r(0, 72, 120, 24), r(0, 96, 120, 24)],
    '2-top-3-bottom': [r(0, 0, 60, 60), r(60, 0, 60, 60), r(0, 60, 40, 60), r(40, 60, 40, 60), r(80, 60, 40, 60)],
    '3-top-2-bottom': [r(0, 0, 40, 60), r(40, 0, 40, 60), r(80, 0, 40, 60), r(0, 60, 60, 60), r(60, 60, 60, 60)],
    '1-left-4-right': [r(0, 0, 60, 120), r(60, 0, 60, 30), r(60, 30, 60, 30), r(60, 60, 60, 30), r(60, 90, 60, 30)],
    '6-cols': [r(0, 0, 20, 120), r(20, 0, 20, 120), r(40, 0, 20, 120), r(60, 0, 20, 120), r(80, 0, 20, 120), r(100, 0, 20, 120)],
    '6-rows': [r(0, 0, 120, 20), r(0, 20, 120, 20), r(0, 40, 120, 20), r(0, 60, 120, 20), r(0, 80, 120, 20), r(0, 100, 120, 20)],
    '3x2': [r(0, 0, 40, 60), r(40, 0, 40, 60), r(80, 0, 40, 60), r(0, 60, 40, 60), r(40, 60, 40, 60), r(80, 60, 40, 60)],
    '2x3': [r(0, 0, 60, 40), r(60, 0, 60, 40), r(0, 40, 60, 40), r(60, 40, 60, 40), r(0, 80, 60, 40), r(60, 80, 60, 40)],
  }

  test('has 1, 2, 6, 7, 5 and 4 layouts of 1 to 6 charts', () => {
    const counts = [1, 2, 3, 4, 5, 6].map((n) => LAYOUT_KINDS.filter((kind) => chartCount(kind) === n).length)
    expect(counts).toEqual([1, 2, 6, 7, 5, 4])
  })

  test.each(Object.entries(RECTS))('%s places its charts in reading order, the large one first', (kind, rects) => {
    expect(chartCount(kind as LayoutKind)).toBe(rects.length)
    const got = chartRects(kind as LayoutKind, {}, 120, 120)
    // Thirds of 120 and fifths are not exact in floating point
    for (const [i, rect] of rects.entries()) {
      for (const key of ['x', 'y', 'width', 'height'] as const) expect(got[i][key]).toBeCloseTo(rect[key], 6)
    }
  })
})

// A chart of symbol at interval, its layers as at first
function chart(symbol: string, interval: ChartConfig['interval'] = '5m'): ChartConfig {
  return {
    symbol,
    interval,
    metric: 'VOL',
    gex: { bars: true, composite: false, metricOff: false, majors: [true, true], zeroGamma: true, expectedMove: true },
    liquidity: {
      map: true,
      bubbles: true,
      kinds: { buy: true, sell: true, mid: true, off: true },
      bubblePercentile: 0.99,
      mapFloor: 0.1,
      mapMode: 'walls',
      wallFloor: 0.6,
      wallSeconds: 60,
    },
    indicators: { vwap: false, vwapBand: false, cvd: false, rvol: false, ema9: false, ema21: false, emaCloud: false, sma20: false, sma50: false, sma200: false, previousDay: false, premarketRange: false, openingRange: false, atr: false },
    rvolMode: 'volume',
    orMinutes: 15,
    atrPercents: [25, 50, 75, 100],
    maSources: { ema9: 'current', ema21: 'current', emaCloud: 'current', sma20: 'current', sma50: 'current', sma200: 'current' },
    fillMarks: true,
    contract: null,
  }
}

const layout = (kind: LayoutKind, charts: ChartConfig[], active = 0): Layout => ({
  kind,
  charts,
  active,
  sizes: {},
  sync: NO_SYNC,
})

const symbols = (l: Layout) => l.charts.map((c) => `${c.symbol} ${c.interval}`)

describe('addChart', () => {
  test('grows by one empty chart with the settings of the one it comes from, and makes it active', () => {
    const two = layout('2-cols', [chart('SPY', '1m'), chart('QQQ', '15m')])

    const three = addChart(two, 1)!
    expect(three.kind).toBe('3-cols')
    expect(symbols(three)).toEqual(['SPY 1m', 'QQQ 15m', ' 15m'])
    expect(three.active).toBe(2)
  })

  test('successive additions keep the charts and activate each empty chart up to six', () => {
    let current = layout('1', [chart('SPY', '1m')])
    for (const kind of ['2-cols', '3-cols', '2x2', '3-top-2-bottom', '3x2']) {
      const previous = current.charts
      current = addChart(current, current.active)!
      expect(current.kind).toBe(kind)
      expect(current.charts.slice(0, -1)).toEqual(previous)
      expect(current.active).toBe(previous.length)
      expect(current.charts[current.active].symbol).toBe('')
    }
    expect(addChart(current, current.active)).toBeNull()
  })

  test('has no room past 6 charts', () => {
    expect(addChart(setKind(layout('1', [chart('SPY')]), '3x2'), 0)).toBeNull()
  })
})

describe('setKind', () => {
  test('from 4 charts to 2 lets go of the 3rd and 4th, and back to 4 makes two empty ones', () => {
    const four = layout('2x2', [chart('SPY', '1m'), chart('SPY'), chart('QQQ'), chart('SPX')])

    const two = setKind(four, '2-cols')
    expect(two.kind).toBe('2-cols')
    expect(symbols(two)).toEqual(['SPY 1m', 'SPY 5m'])

    expect(symbols(setKind(two, '1-left-3-right'))).toEqual(['SPY 1m', 'SPY 5m', ' 1m', ' 1m'])
  })

  test('from 6 charts to 2 and back to 6 the four new places are empty', () => {
    const names = ['SPY', 'QQQ', 'SPX', 'IWM', 'DIA', 'TLT']
    const six = layout('3x2', names.map((s) => chart(s, '1m')))

    const back = setKind(setKind(six, '2-cols'), '2x3')
    expect(back.charts.map((c) => c.symbol)).toEqual(['SPY', 'QQQ', '', '', '', ''])
  })

  test('from 1 chart to 3 with none kept makes two empty ones', () => {
    const three = setKind(layout('1', [chart('QQQ', '1m')]), '3-cols')

    expect(symbols(three)).toEqual(['QQQ 1m', ' 1m', ' 1m'])
    expect(three.charts.slice(1).every(isEmptyChart)).toBe(true)
    expect(three.active).toBe(0)
  })

  test('SPY, QQQ in a layout of four leaves the 3rd and 4th empty, with the active one\'s settings', () => {
    const two = layout('2-cols', [chart('SPY', '1m'), chart('QQQ', '15m')], 1)
    const four = setKind(two, '2x2')

    expect(four.charts.map((c) => c.symbol)).toEqual(['SPY', 'QQQ', '', ''])
    expect(four.charts[2].interval).toBe('15m')
    expect(four.charts[2].contract).toBeNull()
  })

  test('a copy is a chart of its own', () => {
    const two = setKind(layout('1', [chart('SPY')]), '2-rows')

    expect(updateChart(two, 1, { interval: '1m' }).charts[0].interval).toBe('5m')
    two.charts[1].gex.majors[0] = false
    expect(two.charts[0].gex.majors[0]).toBe(true)
  })

  test('the active chart left out makes the 1st one active', () => {
    const four = layout('4-cols', [chart('SPY'), chart('QQQ'), chart('SPX'), chart('AAPL')], 3)

    expect(setKind(four, '2-rows').active).toBe(0)
    expect(setKind({ ...four, active: 1 }, '2-rows').active).toBe(1)
  })
})

describe('the active chart', () => {
  const three = layout('3-rows', [chart('SPY'), chart('QQQ'), chart('SPX'), chart('AAPL')], 0)

  test('is any chart shown', () => {
    expect(setActive(three, 2).active).toBe(2)
  })

  test('is never one kept out of sight', () => {
    expect(setActive(three, 3).active).toBe(0)
    expect(setActive(three, -1).active).toBe(0)
  })

  test('moves forward and back among those shown, going round', () => {
    expect(nextActive(three, 1).active).toBe(1)
    expect(nextActive({ ...three, active: 2 }, 1).active).toBe(0)
    expect(nextActive(three, -1).active).toBe(2)
    expect(nextActive(layout('1', [chart('SPY')]), 1).active).toBe(0)
  })
})

describe('updateChart', () => {
  test('changes the ticker, the interval or a layer of one chart', () => {
    const two = layout('2-cols', [chart('SPY'), chart('QQQ')])

    const changed = updateChart(updateChart(two, 1, { symbol: 'SPX' }), 1, { metric: 'OI' })

    expect(changed.charts[1]).toEqual({ ...chart('SPX'), metric: 'OI' })
    expect(changed.charts[0]).toEqual(chart('SPY'))
    expect(two.charts[1].symbol).toBe('QQQ')
  })
})

describe('syncChange', () => {
  const three = (sync: Partial<typeof NO_SYNC>) => ({
    ...layout('2-cols', [chart('SPY'), chart('QQQ'), chart('SPX')]),
    sync: { ...NO_SYNC, ...sync },
  })

  test('with the group on, changes every chart, the hidden ones too', () => {
    const changed = syncChange(three({ interval: true }), 0, { interval: '1h' })
    expect(changed.charts.map((c) => c.interval)).toEqual(['1h', '1h', '1h'])
  })

  test('with the group off, changes only the chart asked', () => {
    const changed = syncChange(three({ indicators: true }), 1, { interval: '1h' })
    expect(changed.charts.map((c) => c.interval)).toEqual(['5m', '1h', '5m'])
  })

  test('never spreads the ticker', () => {
    const changed = syncChange(three({ interval: true, gex: true }), 0, { symbol: 'AAPL', interval: '1h' })
    expect(changed.charts.map((c) => c.symbol)).toEqual(['AAPL', 'QQQ', 'SPX'])
    expect(changed.charts.map((c) => c.interval)).toEqual(['1h', '1h', '1h'])
  })

  test('of a change in two groups spreads only the one on', () => {
    const changed = syncChange(three({ gex: true }), 2, { metric: 'OI', interval: '1h' })
    expect(changed.charts.map((c) => `${c.metric} ${c.interval}`)).toEqual(['OI 5m', 'OI 5m', 'OI 1h'])
  })

  test('spreads the layers of the GEX, liquidity and indicators groups', () => {
    const on = three({ gex: true, liquidity: true, indicators: true })
    const gex = { ...chart('X').gex, bars: false }
    const liquidity = { ...chart('X').liquidity, map: false }
    const indicators = { ...chart('X').indicators, vwap: true }
    const changed = syncChange(on, 1, { gex, liquidity, indicators, rvolMode: 'histogram', orMinutes: 30 })
    for (const c of changed.charts) {
      expect(c).toMatchObject({ gex, liquidity, indicators, rvolMode: 'histogram', orMinutes: 30 })
    }
  })

  test('reads a kept RVOL mode, the default for one it cannot read', () => {
    stubStorage(
      kept({
        kind: '2-cols',
        charts: [
          { symbol: 'SPY', rvolMode: 'candles' },
          { symbol: 'QQQ', rvolMode: 'nope' },
        ],
      }),
    )
    expect(loadLayout().charts.map((c) => c.rvolMode)).toEqual(['candles', 'volume'])
  })

  test('reads a kept opening range duration, 15 for one it cannot read', () => {
    stubStorage(
      kept({
        kind: '3-cols',
        charts: [
          { symbol: 'SPY', orMinutes: 30 },
          { symbol: 'QQQ', orMinutes: 7 },
          { symbol: 'IWM' },
        ],
      }),
    )
    expect(loadLayout().charts.map((c) => c.orMinutes)).toEqual([30, 15, 15])
  })

  test('reads whether the fill marks are drawn, on for a layout kept from before them, and spreads it with the indicators', () => {
    stubStorage(kept({ kind: '2-cols', charts: [{ symbol: 'SPY', fillMarks: false }, { symbol: 'QQQ' }] }))
    expect(loadLayout().charts.map((c) => c.fillMarks)).toEqual([false, true])
    const changed = syncChange(three({ indicators: true }), 1, { fillMarks: false })
    expect(changed.charts.map((c) => c.fillMarks)).toEqual([false, false, false])
  })

  test('reads kept ATR percents, all four for ones it cannot read, and spreads them with the indicators', () => {
    stubStorage(
      kept({
        kind: '3-cols',
        charts: [
          { symbol: 'SPY', atrPercents: [100, 50] },
          { symbol: 'QQQ', atrPercents: 'x' },
          { symbol: 'IWM' },
        ],
      }),
    )
    expect(loadLayout().charts.map((c) => c.atrPercents)).toEqual([[50, 100], [25, 50, 75, 100], [25, 50, 75, 100]])
    const sourced = syncChange(three({ indicators: true }), 1, { maSources: { ...three({}).charts[0].maSources, sma50: 'daily' } })
    for (const c of sourced.charts) expect(c.maSources.sma50).toBe('daily')
    const changed = syncChange(three({ indicators: true }), 1, { atrPercents: [75] })
    for (const c of changed.charts) expect(c.atrPercents).toEqual([75])
  })

  test('leaves the layout as it was', () => {
    const l = three({ interval: true })
    syncChange(l, 0, { interval: '1h' })
    expect(l.charts.map((c) => c.interval)).toEqual(['5m', '5m', '5m'])
  })
})

describe('setSync', () => {
  const mixed = () =>
    layout('2-cols', [chart('SPY'), { ...chart('QQQ', '1h'), metric: 'OI' }, chart('SPX')], 1)

  test('turning a group on copies the active chart\'s fields to all, but the interval of the shown ones', () => {
    const on = setSync(mixed(), 'interval', true)
    expect(on.sync).toEqual({ ...NO_SYNC, interval: true })
    expect(on.charts.map((c) => c.interval)).toEqual(['5m', '1h', '1h'])
    expect(on.charts.map((c) => c.metric)).toEqual(['VOL', 'OI', 'VOL'])
    const gex = setSync(mixed(), 'gex', true)
    expect(gex.charts.map((c) => c.metric)).toEqual(['OI', 'OI', 'OI'])
  })

  test('turning a group off only changes the switch', () => {
    const l = { ...mixed(), sync: { ...NO_SYNC, interval: true } }
    const off = setSync(l, 'interval', false)
    expect(off.sync).toEqual(NO_SYNC)
    expect(off.charts).toEqual(l.charts)
  })
})

// The fractions of the split at path, rounded so floats compare
const fractionsAt = (l: Layout, path: number[]) =>
  splitSizes(l.kind, l.sizes, path).map((f) => Math.round(f * 1e6) / 1e6)

describe('resize', () => {
  test('sets the fractions of a split, adding up to 1', () => {
    const two = resize(layout('2-cols', [chart('SPY'), chart('QQQ')]), [], [3, 1], 1000)

    expect(fractionsAt(two, [])).toEqual([0.75, 0.25])
  })

  test('keeps each chart at its least width, and the room of a divider beside it', () => {
    const two = resize(layout('2-cols', [chart('SPY'), chart('QQQ')]), [], [0.95, 0.05], 1000)

    expect(MIN_CHART_WIDTH).toBe(160)
    expect(DIVIDER).toBe(4)
    expect(fractionsAt(two, [])).toEqual([0.836, 0.164])
  })

  test('keeps each chart at its least height', () => {
    // The 2x2's rows, each of two charts side by side
    const four = layout('2x2', [chart('SPY'), chart('QQQ'), chart('SPX'), chart('AAPL')])

    expect(MIN_CHART_HEIGHT).toBe(120)
    expect(fractionsAt(resize(four, [], [0.05, 0.95], 400), [])).toEqual([0.31, 0.69])
  })

  test('keeps a stack of charts as wide as one of them must be', () => {
    const three = layout('1-left-2-right', [chart('SPY'), chart('QQQ'), chart('SPX')])

    expect(fractionsAt(resize(three, [], [0.9, 0.1], 400), [])).toEqual([0.59, 0.41])
  })

  test('takes what a chart is short of from the others, as they were', () => {
    const three = layout('3-cols', [chart('SPY'), chart('QQQ'), chart('SPX')])

    const resized = resize(three, [], [0.02, 0.49, 0.49], 1000)

    expect(fractionsAt(resized, [])).toEqual([0.164, 0.418, 0.418])
  })

  test('shares out a split too small for its charts by what each must have', () => {
    const three = layout('1-left-2-right', [chart('SPY'), chart('QQQ'), chart('SPX')])

    expect(fractionsAt(resize(three, [1], [0.9, 0.1], 200), [1])).toEqual([0.5, 0.5])
  })

  test('sets the split at its path alone, and no other layout', () => {
    const three = layout('1-left-3-right', [chart('SPY'), chart('QQQ'), chart('SPX'), chart('AAPL')])
    const sizes = { '2-cols': [[0.3, 0.7]] }

    const resized = resize({ ...three, sizes }, [1], [0.5, 0.25, 0.25], 800)

    expect(fractionsAt(resized, [1])).toEqual([0.5, 0.25, 0.25])
    expect(fractionsAt(resized, [])).toEqual([0.5, 0.5])
    expect(resized.sizes['2-cols']).toEqual([[0.3, 0.7]])
    expect(fractionsAt(setKind(resized, '2-cols'), [])).toEqual([0.3, 0.7])
    expect(fractionsAt(setKind(setKind(resized, '2-cols'), '1-left-3-right'), [1])).toEqual([0.5, 0.25, 0.25])
  })

  test('equalize shares a split out equally again', () => {
    const two = resize(layout('2-rows', [chart('SPY'), chart('QQQ')]), [], [3, 1], 1000)

    expect(fractionsAt(equalize(two, []), [])).toEqual([0.5, 0.5])
  })
})

describe('dividers', () => {
  test('are the lines between the children of each split, on its share of the area', () => {
    let four = layout('1-left-3-right', [chart('SPY'), chart('QQQ'), chart('SPX'), chart('AAPL')])
    four = resize(resize(four, [], [0.6, 0.4], 1000), [1], [0.5, 0.25, 0.25], 800)

    expect(dividers(four.kind, four.sizes)).toEqual([
      // Down the whole area, between the large one and the stack
      { path: [], index: 0, direction: 'row', x: 0.6, y: 0, length: 1, span: 1 },
      // Across the stack, between each chart and the next
      { path: [1], index: 0, direction: 'column', x: 0.6, y: 0.5, length: 0.4, span: 1 },
      { path: [1], index: 1, direction: 'column', x: 0.6, y: 0.75, length: 0.4, span: 1 },
    ])
  })

  test('of the 2x2 are a line across and one down each row, each its own', () => {
    const four = resize(
      layout('2x2', [chart('SPY'), chart('QQQ'), chart('SPX'), chart('AAPL')]),
      [1],
      [0.25, 0.75],
      1000,
    )

    expect(dividers(four.kind, four.sizes)).toEqual([
      { path: [], index: 0, direction: 'column', x: 0, y: 0.5, length: 1, span: 1 },
      { path: [0], index: 0, direction: 'row', x: 0.5, y: 0, length: 0.5, span: 1 },
      { path: [1], index: 0, direction: 'row', x: 0.25, y: 0.5, length: 0.5, span: 1 },
    ])
  })

  test('of a single chart are none', () => {
    expect(dividers('1', {})).toEqual([])
  })
})

describe('moveDivider', () => {
  test('moves the line between two charts by the pixels dragged, the others as they were', () => {
    const three = layout('3-cols', [chart('SPY'), chart('QQQ'), chart('SPX')])

    const moved = moveDivider(three, [], 0, [0.3, 0.3, 0.4], 100, 1000)

    expect(fractionsAt(moved, [])).toEqual([0.4, 0.2, 0.4])
  })

  test('stops at the least a chart beside it can be, the others as they were', () => {
    const three = layout('3-cols', [chart('SPY'), chart('QQQ'), chart('SPX')])

    expect(fractionsAt(moveDivider(three, [], 0, [0.3, 0.3, 0.4], 250, 1000), [])).toEqual([0.436, 0.164, 0.4])
    expect(fractionsAt(moveDivider(three, [], 1, [0.3, 0.3, 0.4], 300, 1000), [])).toEqual([0.3, 0.536, 0.164])
    expect(fractionsAt(moveDivider(three, [], 0, [0.3, 0.3, 0.4], -500, 1000), [])).toEqual([0.164, 0.436, 0.4])
  })
})

describe('chartRects', () => {
  test('covers the area with no overlap, whatever the sizes', () => {
    let four = layout('1-top-3-bottom', [chart('SPY'), chart('QQQ'), chart('SPX'), chart('AAPL')])
    four = resize(resize(four, [], [0.7, 0.3], 900), [1], [0.17, 0.5, 0.33], 1300)

    const rects = chartRects(four.kind, four.sizes, 1300, 900)

    const area = rects.reduce((sum, { width, height }) => sum + width * height, 0)
    expect(area).toBeCloseTo(1300 * 900)
    for (const [i, a] of rects.entries()) {
      for (const b of rects.slice(i + 1)) {
        const apart =
          a.x + a.width <= b.x + 1e-9 ||
          b.x + b.width <= a.x + 1e-9 ||
          a.y + a.height <= b.y + 1e-9 ||
          b.y + b.height <= a.y + 1e-9
        expect(apart).toBe(true)
      }
    }
  })
})


const KEY = 'trade-gamma.layout'

const kept = (value: object) => ({ [KEY]: JSON.stringify({ version: 1, ...value }) })

describe('the layout kept in the browser', () => {
  test('comes back as it was left', () => {
    const store = {}
    stubStorage(store)
    let four = layout('2x2', [chart('SPY', '1m'), { ...chart('QQQ'), metric: 'OI' }, chart('SPX'), chart('AAPL')], 2)
    four = resize(four, [1], [0.3, 0.7], 900)

    saveLayout(four)

    expect(loadLayout()).toEqual(four)
  })

  test('keeps the option contract of each chart, and drops an invalid one', () => {
    const store = {}
    stubStorage(store)
    const a = { conId: 11, name: 'SPY 06 Nov 26 650 C', symbol: 'SPY', over: 'QQQ' }
    const b = { conId: 12, name: 'SPY 06 Nov 26 640 P', symbol: 'SPY', over: 'SPY' }
    const two = layout('2-cols', [{ ...chart('SPY'), contract: a }, { ...chart('SPY'), contract: b }], 1)
    saveLayout(two)
    expect(loadLayout().charts.map((c) => c.contract)).toEqual([a, b])

    stubStorage(kept({ kind: '1', charts: [{ symbol: 'SPY', contract: { conId: 'x' } }], active: 0, sizes: {}, sync: {} }))
    expect(loadLayout().charts[0].contract).toBeNull()
  })

  test('a new slot copied from the active chart has no contract', () => {
    const target = { conId: 11, name: 'SPY C', symbol: 'SPY', over: 'SPY' }
    const grown = setKind(layout('1', [{ ...chart('SPY'), contract: target }]), '2-cols')
    expect(grown.charts.map((c) => c.contract)).toEqual([target, null])
  })

  test('keeps the sync switches, each as off if it is missing or not a boolean', () => {
    const store = {}
    stubStorage(store)
    const on = { ...layout('2-cols', [chart('SPY'), chart('QQQ')]), sync: { interval: true, indicators: false, gex: true, liquidity: false } }
    saveLayout(on)
    expect(loadLayout().sync).toEqual(on.sync)

    stubStorage(kept({ kind: '1', charts: [chart('SPY')], active: 0, sizes: {}, sync: { interval: true, gex: 'yes', liquidity: 1 } }))
    expect(loadLayout().sync).toEqual({ ...NO_SYNC, interval: true })
    stubStorage(kept({ kind: '1', charts: [chart('SPY')], active: 0, sizes: {}, sync: 'all' }))
    expect(loadLayout().sync).toEqual(NO_SYNC)
  })

  test('a layout kept before sync, and the one of before layouts, load with all off', () => {
    stubStorage(kept({ kind: '1', charts: [chart('SPY')], active: 0, sizes: {} }))
    expect(loadLayout().sync).toEqual(NO_SYNC)
    stubStorage({})
    expect(loadLayout().sync).toEqual(NO_SYNC)
  })

  test('is first the chart of before, from what this browser kept of it', () => {
    const store = {
      'trade-gamma.recents': JSON.stringify([{ symbol: 'QQQ', name: null, exchange: null, kind: 'stock' }]),
      'trade-gamma.interval': '1m',
      'trade-gamma.gex-layers': JSON.stringify({ bars: false }),
      'trade-gamma.liquidity-layers': JSON.stringify({ map: false }),
      'trade-gamma.indicators': JSON.stringify({ sma200: true }),
    }
    stubStorage(store)
    const before = { ...store }

    const first = chart('QQQ', '1m')
    expect(loadLayout()).toEqual(
      layout('1', [
        {
          ...first,
          gex: { ...first.gex, bars: false },
          liquidity: { ...first.liquidity, map: false },
          indicators: { ...first.indicators, sma200: true },
        },
      ]),
    )
    // Neither removed nor written again
    expect(store).toEqual(before)
  })

  test('is first a chart of SPY at 5m, its layers as at first, with nothing kept', () => {
    stubStorage({})
    expect(loadLayout()).toEqual(layout('1', [chart('SPY')]))
  })

  test('is the chart of before if what was kept is not a layout', () => {
    stubStorage({ [KEY]: '{"version": 2}', 'trade-gamma.interval': '15m' })
    expect(loadLayout()).toEqual(layout('1', [chart('SPY', '15m')]))
    stubStorage({ [KEY]: 'not json' })
    expect(loadLayout()).toEqual(layout('1', [chart('SPY')]))
  })

  test('takes each field it can read, and the default for each it cannot', () => {
    stubStorage(
      kept({
        kind: '2-cols',
        charts: [
          { symbol: 'QQQ', interval: '7m', metric: 'OI', gex: 'all of it', liquidity: { bubbles: false } },
          'not a chart',
          { symbol: 42, interval: '1h', metric: 'GEX', indicators: { vwap: true }, rvolMode: 'bars' },
        ],
        active: 1,
        sizes: { '2-cols': [[3, 1]], '2-rows': [[0.5, 0.5, 0.5]], nope: [[1, 1]] },
      }),
    )

    const read = loadLayout()

    expect(read.kind).toBe('2-cols')
    expect(read.charts).toEqual([
      { ...chart('QQQ'), metric: 'OI', liquidity: { ...chart('QQQ').liquidity, bubbles: false } },
      { ...chart('SPY', '1h'), indicators: { ...chart('SPY').indicators, vwap: true } },
    ])
    expect(read.active).toBe(1)
    expect(read.sizes).toEqual({ '2-cols': [[0.75, 0.25]] })
  })

  test('an unknown layout is 1 chart, and an active one out of range the 1st', () => {
    stubStorage(kept({ kind: '7-cols', charts: [chart('SPY'), chart('QQQ')], active: 1, sizes: {} }))
    expect(loadLayout()).toEqual(layout('1', [chart('SPY')]))
    stubStorage(kept({ kind: 'toString', charts: [chart('SPY')], active: 0, sizes: {} }))
    expect(loadLayout().kind).toBe('1')

    stubStorage(kept({ kind: '2-rows', charts: [chart('SPY'), chart('QQQ')], active: 7, sizes: {} }))
    expect(loadLayout().active).toBe(0)
  })

  test('fills a layout short of charts with empty ones', () => {
    stubStorage(kept({ kind: '3-rows', charts: [chart('SPY'), chart('QQQ')], active: 1, sizes: {} }))

    expect(symbols(loadLayout())).toEqual(['SPY 5m', 'QQQ 5m', ' 5m'])
  })

  test('keeps an empty chart empty, instead of making it SPY', () => {
    stubStorage(kept({ kind: '2-cols', charts: [chart('QQQ'), chart('')], active: 0, sizes: {} }))

    expect(loadLayout().charts.map((c) => c.symbol)).toEqual(['QQQ', ''])
  })

  test('is the chart of SPY at 5m if the browser keeps nothing, and is not kept', () => {
    stubStorage('throws')

    expect(loadLayout()).toEqual(layout('1', [chart('SPY')]))
    expect(() => saveLayout(layout('1', [chart('QQQ')]))).not.toThrow()
  })
})

describe('syncHiddenInterval', () => {
  const three = (on: boolean) => ({
    ...layout('2-cols', [chart('SPY'), chart('QQQ'), chart('SPX')]),
    sync: { ...NO_SYNC, interval: on },
  })

  test('with Interval on, gives the interval to the hidden charts only', () => {
    const changed = syncHiddenInterval(three(true), '15m')
    expect(changed.charts.map((c) => c.interval)).toEqual(['5m', '5m', '15m'])
  })

  test('with Interval off, changes nothing', () => {
    const before = three(false)
    expect(syncHiddenInterval(before, '15m')).toBe(before)
  })
})

describe('what two pages keep of each other', () => {
  test('is stable: a layout read and kept again is the one read, so pages never echo it for ever', () => {
    for (const kind of ['1', '2-cols', '2-rows', '3-rows', '4'] as const) {
      const old = {
        version: 3,
        kind,
        charts: [{ symbol: 'SPY' }, { symbol: 'QQQ', interval: '15m' }, { symbol: 'IWM' }, { symbol: 'DIA' }],
        active: 1,
        sizes: {},
        sync: { interval: true },
      }
      const store: Record<string, string> = { 'trade-gamma.layout': JSON.stringify(old) }
      stubStorage(store)
      const first = loadLayout()
      saveLayout(first)
      const kept = store['trade-gamma.layout']
      expect(loadLayout()).toEqual(first)
      saveLayout(loadLayout())
      expect(store['trade-gamma.layout']).toBe(kept)
    }
  })
})

describe('destinationOf', () => {
  const ticker = (symbol: string) => ({ kind: 'ticker', symbol }) as const
  const call = { conId: 7, name: "SPY Nov 21 '26 600 C", symbol: 'SPY' }
  const contract = { kind: 'contract', contract: call } as const
  const showing = (symbol: string): ChartConfig => ({ ...chart(symbol), contract: { ...call, over: symbol } })
  const asked = (l: Layout) => l.charts.map((c) => c.symbol)
  const to = (l: Layout, target: Parameters<typeof destinationOf>[1], symbols = asked(l)) =>
    destinationOf(l, target, symbols)

  test('a ticker a chart shows is that chart, made active', () => {
    const two = layout('2-cols', [chart('SPY'), chart('QQQ', '15m')])
    const found = to(two, ticker('QQQ'))
    expect([found.how, found.index, found.layout.active, found.layout.kind]).toEqual(['shown', 1, 1, '2-cols'])
    expect(found.layout.charts).toEqual(two.charts)
  })

  test('of several charts showing it, the active one, else the first', () => {
    const three = layout('3-cols', [chart('QQQ'), chart('SPY'), chart('QQQ')], 2)
    expect(to(three, ticker('QQQ')).index).toBe(2)
    expect(to({ ...three, active: 1 }, ticker('QQQ')).index).toBe(0)
  })

  test('a ticker a chart is still loading counts as shown', () => {
    const two = layout('2-cols', [chart('SPY'), chart('QQQ')])
    expect(to(two, ticker('IWM'), ['SPY', 'IWM'])).toMatchObject({ how: 'shown', index: 1 })
  })

  test('a contract a chart shows is that chart; its underlying is not', () => {
    const two = layout('2-cols', [chart('QQQ'), showing('SPY')])
    expect(to(two, contract)).toMatchObject({ how: 'shown', index: 1 })
    expect(to(two, ticker('SPY'))).toMatchObject({ how: 'added', index: 2 })
    expect(to(layout('1', [chart('SPY')]), contract)).toMatchObject({ how: 'added', index: 1 })
  })

  test('an empty chart takes it before the layout grows', () => {
    const three = layout('3-cols', [chart('SPY'), chart(''), chart('')])
    const found = to(three, ticker('QQQ'))
    expect([found.how, found.index, found.layout.active, found.layout.kind]).toEqual(['empty', 1, 1, '3-cols'])
    expect(asked(found.layout)).toEqual(['SPY', 'QQQ', ''])
  })

  test('a contract in an empty chart is kept over its underlying', () => {
    const found = to(layout('2-cols', [chart('QQQ'), chart('')]), contract)
    expect(found.layout.charts[1]).toMatchObject({ symbol: 'SPY', contract: { conId: 7, over: 'SPY' } })
  })

  test('the layout grows a chart at a time, the new one last, with the active one settings', () => {
    let current = layout('1', [chart('A', '15m')])
    const kinds: LayoutKind[] = []
    for (const symbol of ['B', 'C', 'D', 'E', 'F']) {
      const found = to(current, ticker(symbol))
      expect([found.how, found.index]).toEqual(['added', current.charts.length])
      current = found.layout
      kinds.push(current.kind)
    }
    expect(kinds).toEqual(['2-cols', '3-cols', '2x2', '3-top-2-bottom', '3x2'])
    expect(symbols(current)).toEqual(['A 15m', 'B 15m', 'C 15m', 'D 15m', 'E 15m', 'F 15m'])
    expect(current.active).toBe(5)
  })

  test('grows from any layout of that many charts', () => {
    const rows = layout('2-rows', [chart('SPY'), chart('QQQ')])
    expect(to(rows, ticker('IWM')).layout.kind).toBe('3-cols')
  })

  test('with six charts taken, it replaces the active one and the layout stays', () => {
    const six = layout('6-cols', ['A', 'B', 'C', 'D', 'E', 'F'].map((s) => chart(s)), 3)
    const found = to(six, ticker('G'))
    expect([found.how, found.index]).toEqual(['replace', 3])
    expect(found.layout).toBe(six)
  })
})

describe('closeChart', () => {
  const NAMES = ['A', 'B', 'C', 'D', 'E', 'F']
  const of = (kind: LayoutKind, active = 0) =>
    layout(kind, NAMES.slice(0, chartCount(kind)).map((s) => chart(s)), active)
  const names = (l: Layout) => l.charts.map((c) => c.symbol)

  test('every chart of every layout leaves the others, in a layout of one less', () => {
    for (const kind of LAYOUT_KINDS) {
      const before = of(kind)
      if (chartCount(kind) === 1) continue
      for (let index = 0; index < chartCount(kind); index++) {
        const { layout: after, order } = closeChart(before, index)!
        expect(chartCount(after.kind)).toBe(chartCount(kind) - 1)
        expect(names(after)).toEqual(order.map((i) => NAMES[i]))
        expect([...names(after)].sort()).toEqual(names(before).filter((_, i) => i !== index))
        expect(after.active).toBeGreaterThanOrEqual(0)
        expect(after.active).toBeLessThan(after.charts.length)
      }
    }
  })

  test('each chart stays in its place', () => {
    const grid = closeChart(of('2x2'), 3)!.layout
    // The large one is numbered first: C, below the two
    expect([grid.kind, names(grid)]).toEqual(['2-top-1-bottom', ['C', 'A', 'B']])
    expect(closeChart(of('2x2'), 0)!.layout.kind).toBe('1-top-2-bottom')
    expect(closeChart(of('1-left-2-right'), 0)!.layout.kind).toBe('2-rows')
    expect(closeChart(of('1-left-2-right'), 2)!.layout.kind).toBe('2-cols')
    expect(closeChart(of('3-cols'), 1)!.layout.kind).toBe('2-cols')
  })

  test('with no layout shaped as what is left, 3 top and 2 bottom', () => {
    const after = closeChart(of('2x3'), 2)!.layout
    expect([after.kind, names(after)]).toEqual(['3-top-2-bottom', ['A', 'B', 'D', 'E', 'F']])
  })

  test('the active chart stays active; closed, the next one is, else the one before', () => {
    const active = (l: Layout) => l.charts[l.active].symbol
    expect(active(closeChart(of('3-cols', 2), 0)!.layout)).toBe('C')
    expect(active(closeChart(of('3-cols', 1), 1)!.layout)).toBe('C')
    expect(active(closeChart(of('3-cols', 2), 2)!.layout)).toBe('B')
  })

  test("the only chart can't be closed, nor one not shown", () => {
    expect(closeChart(of('1'), 0)).toBeNull()
    expect(closeChart(of('2-cols'), 2)).toBeNull()
    expect(closeChart(of('2-cols'), -1)).toBeNull()
  })

  test("the closed chart's key goes last", () => {
    const { order } = closeChart(of('3-cols'), 1)!
    expect(keysAfterClose([0, 1, 2, 3, 4, 5], order, 1)).toEqual([0, 2, 3, 4, 5, 1])
  })
})
