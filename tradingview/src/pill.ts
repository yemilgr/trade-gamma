// The status pill, in the top right corner of the active chart's pane, with the chip that switches
// the profile between VOL, OI and both

import { metricsLabel, nextMetrics, type Settings } from './settings'
import type { Status } from './status'
import { PALETTE, type Theme } from './theme'

const BUTTON = {
  font: 'inherit',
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
      font: '11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, sans-serif',
      whiteSpace: 'nowrap',
      pointerEvents: 'auto',
      userSelect: 'none',
    })
    Object.assign(this.text.style, { overflow: 'hidden', textOverflow: 'ellipsis' })
    this.button.textContent = 'Load'
    this.button.title = "Load this ticker's GEX in TradeGamma"
    Object.assign(this.button.style, BUTTON)
    this.button.addEventListener('click', onLoad)
    Object.assign(this.chip.style, { ...BUTTON, fontWeight: '600' })
    this.chip.addEventListener('click', onMetric)
    // The chart under it mustn't take the clicks
    for (const kind of ['pointerdown', 'mousedown', 'wheel', 'contextmenu']) {
      this.element.addEventListener(kind, (event) => event.stopPropagation())
    }
    this.element.append(this.chip, this.text, this.button)
  }

  /** drawn: the metrics of the profile drawn, which the chip switches; null when none is */
  show(status: Status, pane: HTMLElement | null, drawn: Pick<Settings, 'metric' | 'composite'> | null, theme: Theme) {
    const palette = PALETTE[theme]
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
    this.element.style.background = palette.surface
    this.element.style.color = palette.tones[status.tone]
    this.element.style.borderColor = palette.tones[status.tone]
    // The buttons' text on their own color: the light theme's are dark enough for white
    const ink = theme === 'light' ? '#ffffff' : '#131722'
    this.button.style.background = palette.tones.warn
    this.button.style.color = ink
    this.button.style.display = status.canLoad ? '' : 'none'
    this.chip.style.display = drawn ? '' : 'none'
    if (drawn) {
      const { VOL, OI } = palette.majors
      this.chip.textContent = metricsLabel(drawn)
      // Composite: both metrics' colors, half each
      this.chip.style.background = drawn.composite
        ? `linear-gradient(90deg, ${VOL.positive} 50%, ${OI.positive} 50%)`
        : palette.majors[drawn.metric].positive
      this.chip.style.color = ink
      this.chip.title = `Show ${metricsLabel(nextMetrics(drawn))}'s profile`
    }
  }

  remove() {
    this.element.remove()
  }
}
