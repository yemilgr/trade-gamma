// The status pill, in the top right corner of the active chart's pane, with the chip that switches
// the profile between VOL and OI

import type { Metric } from './protocol'
import { otherMetric } from './settings'
import type { Status, Tone } from './status'

const INK: Record<Tone, string> = {
  ok: '#3fb68b',
  muted: '#9aa0a6',
  warn: '#f0b429',
  error: '#e05561',
}

/** Each metric's color, as its positive bars */
const METRIC_INK: Record<Metric, string> = { VOL: '#3fb68b', OI: '#4d84f0' }

const BUTTON = {
  font: 'inherit',
  color: '#131722',
  border: 'none',
  borderRadius: '8px',
  padding: '1px 8px',
  cursor: 'pointer',
}

export class Pill {
  private readonly element = document.createElement('div')
  private readonly text = document.createElement('span')
  private readonly button = document.createElement('button')
  private readonly chip = document.createElement('button')

  constructor(onLoad: () => void, onMetric: () => void) {
    this.element.dataset.tradegamma = 'status'
    Object.assign(this.element.style, {
      position: 'absolute',
      top: '8px',
      right: '8px',
      zIndex: '10',
      display: 'flex',
      alignItems: 'center',
      gap: '6px',
      // Clear of the legend, at the top left, on a narrow chart; the whole text is its tooltip
      maxWidth: '50%',
      padding: '3px 8px',
      borderRadius: '10px',
      border: '1px solid',
      background: 'rgba(19, 23, 34, 0.85)',
      font: '11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, sans-serif',
      whiteSpace: 'nowrap',
      pointerEvents: 'auto',
      userSelect: 'none',
    })
    Object.assign(this.text.style, { overflow: 'hidden', textOverflow: 'ellipsis' })
    this.button.textContent = 'Load'
    this.button.title = "Load this ticker's GEX in TradeGamma"
    Object.assign(this.button.style, { ...BUTTON, background: INK.warn })
    this.button.addEventListener('click', onLoad)
    Object.assign(this.chip.style, { ...BUTTON, fontWeight: '600' })
    this.chip.addEventListener('click', onMetric)
    // The chart under it mustn't take the clicks
    for (const kind of ['pointerdown', 'mousedown', 'wheel', 'contextmenu']) {
      this.element.addEventListener(kind, (event) => event.stopPropagation())
    }
    this.element.append(this.chip, this.text, this.button)
  }

  /** metric: the profile drawn, which the chip switches; null when none is */
  show(status: Status, pane: HTMLElement | null, metric: Metric | null) {
    if (pane && this.element.parentElement !== pane) pane.append(this.element)
    if (!pane) {
      // No pane to sit on: over the page, so the reason still shows
      if (this.element.parentElement !== document.body) document.body.append(this.element)
      this.element.style.position = 'fixed'
    } else {
      this.element.style.position = 'absolute'
    }
    this.text.textContent = status.text
    this.element.title = status.text
    this.element.style.color = INK[status.tone]
    this.element.style.borderColor = INK[status.tone]
    this.button.style.display = status.canLoad ? '' : 'none'
    this.chip.style.display = metric ? '' : 'none'
    if (metric) {
      this.chip.textContent = metric
      this.chip.style.background = METRIC_INK[metric]
      this.chip.title = `Show ${otherMetric(metric)}'s profile`
    }
  }

  remove() {
    this.element.remove()
  }
}
