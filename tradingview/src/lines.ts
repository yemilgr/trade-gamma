// The level lines, drawn as TradingView's own price lines (createPositionLine): they move with the
// chart by themselves and put their price on the scale. A level kept from one profile to the next
// keeps its line, moved; the lines go with the active chart when a layout's active chart changes.
// On a dark chart the label is the level's color on a dark box; on a light one, white on a box of
// its color, which reads better on white than a colored text.

import type { Level, LineStyle } from './levels'
import type { Theme } from './theme'
import { createPriceLine, type TvApi, activeChart, type TvPriceLine } from './tv'

const STYLES: Record<LineStyle, number> = { solid: 0, dotted: 1, dashed: 2 }
/** The share of the chart the line runs right of its text: the text sits at the chart's left */
const LINE_LENGTH = 97

export class Lines {
  private lines = new Map<string, TvPriceLine>()
  private chartId: string | null = null
  private drawn = ''
  private wanted: { levels: Level[]; theme: Theme } | null = null
  private syncing = false

  /** Draw levels on the active chart (none to take the lines away); a call while one is drawing waits for it */
  show(api: TvApi, levels: Level[], theme: Theme) {
    this.wanted = { levels, theme }
    if (!this.syncing) void this.sync(api)
  }

  private async sync(api: TvApi) {
    this.syncing = true
    try {
      while (this.wanted) {
        const { levels, theme } = this.wanted
        this.wanted = null
        await this.draw(api, levels, theme)
      }
    } finally {
      this.syncing = false
    }
  }

  private async draw(api: TvApi, levels: Level[], theme: Theme) {
    const active = activeChart(api)
    if (!active) return
    if (active.id !== this.chartId) {
      this.removeAll()
      this.chartId = active.id
    }
    const signature = JSON.stringify([levels, theme])
    if (signature === this.drawn) return
    this.drawn = signature
    const wanted = new Set(levels.map((level) => level.key))
    for (const [key, line] of this.lines) {
      if (wanted.has(key)) continue
      line.remove()
      this.lines.delete(key)
    }
    for (const level of levels) {
      let line = this.lines.get(level.key)
      if (!line) {
        const created = await createPriceLine(active.chart)
        if (!created) continue
        line = created
        this.lines.set(level.key, line)
      }
      style(line, level, theme)
    }
  }

  private removeAll() {
    for (const line of this.lines.values()) {
      try {
        line.remove()
      } catch {
        // Its chart is gone already
      }
    }
    this.lines.clear()
    this.drawn = ''
  }
}

function style(line: TvPriceLine, level: Level, theme: Theme) {
  const light = theme === 'light'
  line
    .setPrice(level.price)
    .setText(level.text)
    .setQuantity('')
    .setExtendLeft(true)
    .setLineLength(LINE_LENGTH, 'percentage')
    .setLineColor(level.color)
    .setLineStyle(STYLES[level.style])
    .setLineWidth(1)
    .setBodyTextColor(light ? '#ffffff' : level.color)
    .setBodyBorderColor(level.color)
    .setBodyBackgroundColor(light ? level.color : 'rgba(19, 23, 34, 0.9)')
    .setBodyFont('bold 11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, sans-serif')
    .setQuantityBorderColor(level.color)
    .setQuantityBackgroundColor(level.color)
}
