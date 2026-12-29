import { useRef, useState, type ReactNode } from 'react'
import { PALETTE, paletteHex } from '../drawingPalette.ts'
import {
  LINE_STYLES,
  LINE_WIDTHS,
  isStyleable,
  setColor,
  setStyle,
  setWidth,
  toggleLocked,
  type Drawing,
  type LineStyle,
  type Styleable,
} from '../drawings.ts'
import type { EnterButton, EnterWith } from '../drawnEntry.ts'
import type { Box } from '../chart/drawingsPrimitive.ts'
import { useDismiss } from './useDismiss.ts'

// The bar's size, in CSS pixels, which keeps it whole on the pane
const BAR_HEIGHT = 36
const BAR_WIDTH = 292
const ACTIONS_WIDTH = 108
// And what each of a position's Enter buttons adds to them
const ENTER_WIDTH = 32
const GAP = 10

const STYLE_LABEL: Record<LineStyle, string> = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' }
const DASH: Record<LineStyle, string | undefined> = { solid: undefined, dashed: '6 4', dotted: '1.5 3' }

type Menu = 'color' | 'width' | 'style'

// A line sample: its width and stroke, 28 px long
function Sample({ width, style }: { width: number; style: LineStyle }) {
  return (
    <svg width="28" height="10" aria-hidden="true">
      <line x1="1" x2="27" y1="5" y2="5" stroke="currentColor" strokeWidth={width} strokeDasharray={DASH[style]} />
    </svg>
  )
}

// The shares or futures (a share of a pie) and the options (a choice of two ways)
const ENTER_ICONS: Record<EnterWith, ReactNode> = {
  underlying: (
    <>
      <path d="M10 4a8 8 0 1 0 10 10H10z" />
      <path d="M14 2a8 8 0 0 1 8 8h-8z" />
    </>
  ),
  option: <path d="M3 12h6l6-6h5M9 12l6 6h5M17 3l3 3-3 3M17 15l3 3-3 3" />,
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

/**
 * The bar over a selected drawing: style controls where supported, then
 * duplicate, lock and delete. It sits above the drawing's box
 * (below if there's no room), kept whole on the pane. Locked drawings
 * can still be duplicated. A position's has the buttons to enter from it first
 * (spec 75), their names as tooltips.
 */
export function DrawingStyleBar({
  drawing,
  box,
  onChange,
  onStyle,
  onDuplicate,
  onDelete,
  enter = [],
  onEnter,
}: {
  drawing: Drawing
  box: Box
  onChange: (drawing: Drawing) => void
  // Hears a color, width or stroke picked (not the lock): what the next drawing of its kind starts with
  onStyle: (drawing: Styleable) => void
  onDuplicate: () => void
  onDelete: () => void
  enter?: readonly EnterButton[]
  onEnter?: (instrument: EnterWith) => void
}) {
  const [menu, setMenu] = useState<Menu | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const styled = isStyleable(drawing) ? drawing : null
  useDismiss(styled !== null && menu !== null, root, () => setMenu(null))
  const locked = drawing.locked === true
  const width = styled?.width ?? 1
  const style = styled?.style ?? 'solid'
  const barWidth = styled ? BAR_WIDTH : ACTIONS_WIDTH + enter.length * ENTER_WIDTH
  const left = Math.max(4, Math.min((box.left + box.right) / 2 - barWidth / 2, box.pane - barWidth - 4))
  const gap = styled ? GAP : 14
  const above = box.top - BAR_HEIGHT - gap
  const below = box.bottom + gap
  const bottomLimit = (box.paneHeight ?? Infinity) - BAR_HEIGHT - 4
  const top = above >= 4 ? above : Math.max(4, Math.min(below, bottomLimit))
  const toggle = (which: Menu) => setMenu(menu === which ? null : which)
  const pick = (next: Styleable) => {
    onChange(next)
    onStyle(next)
    setMenu(null)
  }
  const swatch = paletteHex(styled?.color) ?? 'var(--text)'
  return (
    <div
      ref={root}
      className="drawing-style-bar"
      role="toolbar"
      aria-label={styled ? 'Drawing style' : 'Position drawing actions'}
      style={{ left, top }}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {styled && (
        <>
          <button type="button" className="dsb-button" aria-label="Color" aria-expanded={menu === 'color'} onClick={() => toggle('color')}>
            <span className="dsb-swatch" style={{ background: swatch }} />
            <span className="dsb-caret" aria-hidden="true">▾</span>
          </button>
          <button type="button" className="dsb-button" aria-label="Width" aria-expanded={menu === 'width'} onClick={() => toggle('width')}>
            <Sample width={width} style="solid" />
            <span className="dsb-caret" aria-hidden="true">▾</span>
          </button>
          <button type="button" className="dsb-button" aria-label="Stroke" aria-expanded={menu === 'style'} onClick={() => toggle('style')}>
            <Sample width={2} style={style} />
            <span className="dsb-caret" aria-hidden="true">▾</span>
          </button>
          <span className="dsb-divider" aria-hidden="true" />
        </>
      )}
      {enter.map(({ label, instrument, reason }) => (
        <button
          key={label}
          type="button"
          className="dsb-button"
          aria-label={label}
          title={reason === null ? label : `${label}: ${reason}`}
          disabled={reason !== null}
          onClick={() => onEnter?.(instrument)}
        >
          <Icon>{ENTER_ICONS[instrument]}</Icon>
        </button>
      ))}
      <button type="button" className="dsb-button" aria-label="Duplicate" title="Duplicate" onClick={onDuplicate}>
        <Icon>
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V6a2 2 0 0 1 2-2h9" />
        </Icon>
      </button>
      <button
        type="button"
        className="dsb-button"
        aria-label={locked ? 'Unlock' : 'Lock'}
        aria-pressed={locked}
        title={locked ? 'Unlock' : 'Lock'}
        onClick={() => onChange(toggleLocked(drawing))}
      >
        <Icon>
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d={locked ? 'M8 11V8a4 4 0 0 1 8 0v3' : 'M8 11V8a4 4 0 0 1 7.5-2'} />
        </Icon>
      </button>
      <button type="button" className="dsb-button" aria-label="Delete" title={locked ? 'Unlock to delete' : 'Delete'} disabled={locked} onClick={onDelete}>
        <Icon>
          <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
        </Icon>
      </button>
      {styled && menu && (
        <div className="dsb-menu" role="menu" style={{ left: menu === 'color' ? 0 : menu === 'width' ? 44 : 88 }}>
          {menu === 'color' && (
            <div className="drawing-color-grid">
              {PALETTE.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="drawing-color-swatch"
                  style={{ background: entry.hex }}
                  aria-label={entry.label}
                  aria-pressed={styled.color === entry.id}
                  title={entry.label}
                  onClick={() => pick(setColor(styled, entry.id))}
                />
              ))}
              <button type="button" className="drawing-color-default" onClick={() => pick(setColor(styled, undefined))}>
                Default
              </button>
            </div>
          )}
          {menu === 'width' &&
            LINE_WIDTHS.map((option) => (
              <button key={option} type="button" role="menuitemradio" aria-checked={option === width} className="dsb-item" onClick={() => pick(setWidth(styled, option))}>
                <Sample width={option} style="solid" />
                {option} px
              </button>
            ))}
          {menu === 'style' &&
            LINE_STYLES.map((option) => (
              <button key={option} type="button" role="menuitemradio" aria-checked={option === style} className="dsb-item" onClick={() => pick(setStyle(styled, option))}>
                <Sample width={2} style={option} />
                {STYLE_LABEL[option]}
              </button>
            ))}
        </div>
      )}
    </div>
  )
}
