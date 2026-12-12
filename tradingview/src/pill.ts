// The status pill, in the top right corner of the active chart's pane

import type { Status, Tone } from './status'

const INK: Record<Tone, string> = {
  ok: '#3fb68b',
  muted: '#9aa0a6',
  warn: '#f0b429',
  error: '#e05561',
}

export class Pill {
  private readonly element = document.createElement('div')
  private readonly text = document.createElement('span')
  private readonly button = document.createElement('button')

  constructor(onLoad: () => void) {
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
    Object.assign(this.button.style, {
      font: 'inherit',
      color: '#131722',
      background: INK.warn,
      border: 'none',
      borderRadius: '8px',
      padding: '1px 8px',
      cursor: 'pointer',
    })
    this.button.addEventListener('click', onLoad)
    // The chart under it mustn't take the clicks
    for (const kind of ['pointerdown', 'mousedown', 'wheel', 'contextmenu']) {
      this.element.addEventListener(kind, (event) => event.stopPropagation())
    }
    this.element.append(this.text, this.button)
  }

  show(status: Status, pane: HTMLElement | null) {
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
  }

  remove() {
    this.element.remove()
  }
}
