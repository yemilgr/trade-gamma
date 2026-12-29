import type { ReactNode } from 'react'
import type { Tool } from '../drawings.ts'
import { HIDE_DRAWINGS, HLINE_TOOL, LONG_TOOL, RECT_TOOL, SHORT_TOOL, TREND_TOOL, type Shortcut } from '../shortcut.ts'
import { Icon } from './icons.tsx'

type Props = {
  tool: Tool
  // Whether the ticker has drawings to remove
  hasDrawings: boolean
  // While a ticker loads, or its drawings couldn't be loaded: nothing to draw on
  disabled: boolean
  onTool: (tool: Tool) => void
  // Whether every drawing is hidden, and what hides or shows them
  hidden: boolean
  onToggleHidden: () => void
  onRemoveAll: () => void
}

// Each tool's button, in order, the cursor first
const TOOLS: { tool: Tool; name: string; shortcut?: Shortcut; icon: ReactNode }[] = [
  {
    tool: 'cursor',
    name: 'Cursor',
    icon: <path d="M6 3.5v13l3.6-3.4 2.4 5.4 2.2-1-2.4-5.3 5-.2z" fill="currentColor" />,
  },
  {
    tool: 'hline',
    name: 'Horizontal line',
    shortcut: HLINE_TOOL,
    icon: (
      <>
        <path d="M2.5 11h15" stroke="currentColor" strokeWidth="1.5" />
        <rect x="8" y="8.5" width="5" height="5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </>
    ),
  },
  {
    tool: 'trend',
    name: 'Trend line',
    shortcut: TREND_TOOL,
    icon: (
      <>
        <path d="M5.6 14.4l8.8-8.8" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="4.5" cy="15.5" r="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="15.5" cy="4.5" r="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </>
    ),
  },
  {
    tool: 'rect',
    name: 'Rectangle',
    shortcut: RECT_TOOL,
    icon: (
      <rect x="3.5" y="5" width="13" height="10" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.5" />
    ),
  },
  // A ruler between two points; what it measures is never kept
  {
    tool: 'measure',
    name: 'Measure',
    icon: (
      <>
        <rect x="3.5" y="6" width="13" height="8" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M10 2.5v15M7.8 4.8 10 2.5l2.2 2.3M7.8 15.2 10 17.5l2.2-2.3" fill="none" stroke="currentColor" strokeWidth="1.3" />
      </>
    ),
  },
  // A position's two boxes, the target's larger, above its entry for a
  // long one and below it for a short one
  {
    tool: 'long',
    name: 'Long position',
    shortcut: LONG_TOOL,
    icon: (
      <>
        <rect x="3.5" y="3.5" width="13" height="8" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <rect x="3.5" y="11.5" width="13" height="5" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.5" />
      </>
    ),
  },
  {
    tool: 'short',
    name: 'Short position',
    shortcut: SHORT_TOOL,
    icon: (
      <>
        <rect x="3.5" y="3.5" width="13" height="5" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.5" />
        <rect x="3.5" y="8.5" width="13" height="8" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </>
    ),
  },
]

/**
 * The drawing tools, in a narrow column left of the chart: a button per
 * tool, the one on pressed, and at the foot one that removes all of the
 * ticker's drawings.
 */
export function DrawingToolbar({ tool, hasDrawings, disabled, onTool, hidden, onToggleHidden, onRemoveAll }: Props) {
  return (
    <nav className="drawing-toolbar" aria-label="Drawing tools">
      {TOOLS.map(({ tool: each, name, shortcut, icon }) => {
        const label = shortcut ? `${name} · ${shortcut.hint}` : name
        return (
          <button
            key={each}
            type="button"
            className="drawing-tool"
            aria-label={name}
            aria-pressed={tool === each}
            aria-keyshortcuts={shortcut?.keys}
            title={label}
            disabled={disabled}
            onClick={() => onTool(each)}
          >
            <Icon>{icon}</Icon>
          </button>
        )
      })}
      <button
        type="button"
        className="drawing-tool"
        aria-label="Hide drawings"
        aria-pressed={hidden}
        aria-keyshortcuts={HIDE_DRAWINGS.keys}
        title={`${hidden ? 'Show' : 'Hide'} drawings · ${HIDE_DRAWINGS.hint}`}
        disabled={disabled}
        onClick={onToggleHidden}
      >
        <Icon>
          <path
            d="M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle cx="10" cy="10" r="2.2" fill="currentColor" />
          {hidden && <path d="M3.5 16.5l13-13" stroke="currentColor" strokeWidth="1.6" />}
        </Icon>
      </button>
      <button
        type="button"
        className="drawing-tool drawing-tool-remove"
        aria-label="Remove all drawings"
        title="Remove all drawings"
        disabled={disabled || !hasDrawings}
        onClick={onRemoveAll}
      >
        <Icon>
          <path
            d="M4 6h12M8 6V4h4v2M6 6l.8 10.5h6.4L14 6M8.5 9v5M11.5 9v5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </Icon>
      </button>
    </nav>
  )
}
