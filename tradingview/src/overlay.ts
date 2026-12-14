// The layer over the chart's pane where the bars are drawn. It takes no clicks, so the chart
// keeps its own; the tooltip follows the pointer from a listener on the page.

import { barAt, type BarRect } from './bars'
import { PALETTE, type Theme } from './theme'

export class Overlay {
  private readonly layer = document.createElement('div')
  private readonly tooltip = document.createElement('div')
  private rects: BarRect[] = []
  private drawnKey = ''
  private readonly onMove = (event: MouseEvent) => this.hover(event)

  constructor() {
    this.layer.dataset.tradegamma = 'bars'
    Object.assign(this.layer.style, {
      position: 'absolute',
      inset: '0',
      // Over the candles, under TradingView's own popups and the pill
      zIndex: '4',
      pointerEvents: 'none',
      overflow: 'hidden',
    })
    Object.assign(this.tooltip.style, {
      position: 'absolute',
      display: 'none',
      zIndex: '11',
      padding: '3px 6px',
      borderRadius: '4px',
      font: '11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, sans-serif',
      // A composite bar's has a line per metric
      whiteSpace: 'pre',
      transform: 'translateY(-100%)',
      pointerEvents: 'none',
    })
    document.addEventListener('mousemove', this.onMove, { passive: true })
  }

  /** Draw the bars on pane, unless they're already drawn there with the same key: rects() is
   * only worked out when something changed */
  draw(pane: HTMLElement | null, rects: () => BarRect[], key: string, theme: Theme) {
    if (!pane) {
      this.clear()
      return
    }
    this.tooltip.style.background = PALETTE[theme].surface
    this.tooltip.style.color = PALETTE[theme].text
    if (this.layer.parentElement !== pane) {
      pane.append(this.layer, this.tooltip)
      this.drawnKey = ''
    }
    if (key === this.drawnKey) return
    this.drawnKey = key
    this.rects = rects()
    this.layer.replaceChildren(
      ...this.rects.map((rect) => {
        // The segments from the pane's edge leftwards
        const bar = document.createElement('div')
        Object.assign(bar.style, {
          position: 'absolute',
          right: '0',
          display: 'flex',
          flexDirection: 'row-reverse',
          top: `${rect.y - rect.thickness / 2}px`,
          width: `${rect.width}px`,
          height: `${rect.thickness}px`,
        })
        bar.append(
          ...rect.segments.map((segment) => {
            const part = document.createElement('div')
            Object.assign(part.style, { width: `${segment.width}px`, background: segment.color })
            return part
          }),
        )
        return bar
      }),
    )
  }

  clear() {
    if (!this.drawnKey) return
    this.rects = []
    this.drawnKey = ''
    this.layer.replaceChildren()
    this.tooltip.style.display = 'none'
  }

  /** Off the page for good: its chart is no longer drawn on */
  remove() {
    document.removeEventListener('mousemove', this.onMove)
    this.rects = []
    this.layer.remove()
    this.tooltip.remove()
  }

  private hover(event: MouseEvent) {
    const pane = this.layer.parentElement
    if (!pane || !this.rects.length) return
    const box = pane.getBoundingClientRect()
    const x = event.clientX - box.left
    const y = event.clientY - box.top
    const inside = x >= 0 && y >= 0 && x <= box.width && y <= box.height
    const rect = inside ? barAt(this.rects, x, y, box.width) : null
    if (!rect) {
      this.tooltip.style.display = 'none'
      return
    }
    this.tooltip.textContent = rect.tooltip
    this.tooltip.style.display = 'block'
    // Left of the pointer, as the bars reach in from the right
    this.tooltip.style.right = `${box.width - x + 12}px`
    this.tooltip.style.top = `${rect.y - 6}px`
  }
}
