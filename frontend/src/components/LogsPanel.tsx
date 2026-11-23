import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import {
  clampLogsWidth,
  LEVELS,
  logText,
  logTime,
  visibleEntries,
  type LogEntry,
  type LogLevel,
} from '../logs.ts'

type Props = {
  entries: LogEntry[]
  width: number
  level: LogLevel
  wrap: boolean
  onLevel: (level: LogLevel) => void
  onWrap: (wrap: boolean) => void
  // The width the edge was dragged to, once the pointer is let go
  onWidth: (width: number) => void
  onClear: () => void
  onClose: () => void
}

// Pixels a key press moves the panel's edge, and how near the bottom still follows new entries
const KEY_STEP = 16
const BOTTOM_SLACK = 24

function useWindowWidth(): number {
  const [width, setWidth] = useState(window.innerWidth)
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return width
}

/**
 * The backend's logs (spec 47), right of the charts: the entries from the
 * chosen level up, filtered by a text, following the newest unless the user
 * scrolled up or paused it.
 */
export function LogsPanel({
  entries,
  width,
  level,
  wrap,
  onLevel,
  onWrap,
  onWidth,
  onClear,
  onClose,
}: Props) {
  const windowWidth = useWindowWidth()
  const [dragged, setDragged] = useState<number | null>(null)
  const drag = useRef<{ startX: number; startWidth: number } | null>(null)
  const shown = clampLogsWidth(dragged ?? width, windowWidth)
  const [search, setSearch] = useState('')
  const [paused, setPaused] = useState(false)
  // Entries seen when paused: later ones wait
  const [frozen, setFrozen] = useState<LogEntry[] | null>(null)
  const [following, setFollowing] = useState(true)
  const [copied, setCopied] = useState(false)
  const list = useRef<HTMLDivElement>(null)

  const source = paused && frozen ? frozen : entries
  const visible = useMemo(() => visibleEntries(source, level, search), [source, level, search])
  const waiting = paused && frozen ? entries.length - frozen.length : 0

  useEffect(() => {
    const element = list.current
    if (following && !paused && element) element.scrollTop = element.scrollHeight
  }, [visible, following, paused])

  const togglePause = () => {
    setPaused((before) => !before)
    setFrozen((before) => (before ? null : entries))
  }
  const onScroll = () => {
    const element = list.current
    if (!element) return
    setFollowing(element.scrollHeight - element.scrollTop - element.clientHeight <= BOTTOM_SLACK)
  }
  const toBottom = () => {
    setFollowing(true)
    const element = list.current
    if (element) element.scrollTop = element.scrollHeight
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(logText(visible))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    } catch {
      // The clipboard can be refused; nothing to copy to
    }
  }

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startX: event.clientX, startWidth: shown }
  }
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    const { startX, startWidth } = drag.current
    setDragged(clampLogsWidth(startWidth + startX - event.clientX, windowWidth))
  }
  const endDrag = () => {
    if (!drag.current) return
    drag.current = null
    if (dragged !== null) onWidth(dragged)
    setDragged(null)
  }
  const keyResize = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowLeft' ? KEY_STEP : event.key === 'ArrowRight' ? -KEY_STEP : 0
    if (step === 0) return
    event.preventDefault()
    onWidth(clampLogsWidth(shown + step, windowWidth))
  }

  return (
    <aside
      className="logs"
      aria-label="Backend logs"
      style={{ width: shown }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <div
        className="logs-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize backend logs"
        tabIndex={0}
        onKeyDown={keyResize}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      />
      <div className="logs-head">
        <span>Backend logs</span>
        <span className="logs-count">
          {visible.length}/{source.length}
        </span>
        <button type="button" className="logs-button" aria-label="Close backend logs" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="logs-tools">
        <select
          className="logs-level"
          aria-label="Least level shown"
          value={level}
          onChange={(event) => onLevel(event.target.value as LogLevel)}
        >
          {LEVELS.map((one) => (
            <option key={one} value={one}>
              {one === 'DEBUG' ? 'DEBUG +' : `${one} +`}
            </option>
          ))}
        </select>
        <input
          className="logs-search"
          type="search"
          placeholder="Filter text or logger"
          aria-label="Filter logs"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <button
          type="button"
          className="logs-button"
          aria-pressed={paused}
          title={paused ? 'Resume' : 'Pause'}
          onClick={togglePause}
        >
          {paused ? `Resume${waiting > 0 ? ` (${waiting})` : ''}` : 'Pause'}
        </button>
        <button type="button" className="logs-button" aria-pressed={wrap} onClick={() => onWrap(!wrap)}>
          Wrap
        </button>
        <button type="button" className="logs-button" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" className="logs-button" onClick={onClear}>
          Clear
        </button>
      </div>
      <div className={`logs-list${wrap ? ' logs-wrap' : ''}`} ref={list} onScroll={onScroll} role="log" aria-live="off">
        {visible.length === 0 ? (
          <div className="logs-empty">{source.length === 0 ? 'No logs yet' : 'No logs match'}</div>
        ) : (
          visible.map((entry) => (
            <div key={entry.id} className={`logs-row logs-${entry.level.toLowerCase()}`}>
              <span className="logs-time">{logTime(entry.ts)}</span>
              <span className="logs-lvl">{entry.level.slice(0, 4)}</span>
              <span className="logs-logger">{entry.logger}</span>
              <span className="logs-message">{entry.message}</span>
            </div>
          ))
        )}
      </div>
      {!following && !paused && (
        <button type="button" className="logs-jump" onClick={toBottom}>
          Jump to latest
        </button>
      )}
    </aside>
  )
}
