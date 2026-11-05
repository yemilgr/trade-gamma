import {
  chartCount,
  chartRects,
  LAYOUT_KINDS,
  LAYOUT_NAMES,
  MAX_CHARTS,
  SYNC_GROUPS,
  type LayoutKind,
  type Sync,
  type SyncGroup,
} from '../layout.ts'
import { Menu, MenuSwitch } from './Menu.tsx'

type Props = {
  kind: LayoutKind
  onKind: (kind: LayoutKind) => void
  // Which settings the charts share, and turning one on or off
  sync: Sync
  onSync: (group: SyncGroup, on: boolean) => void
}

const SYNC_NAMES: Record<SyncGroup, string> = {
  interval: 'Interval',
  indicators: 'Indicators',
  gex: 'GEX',
  liquidity: 'Liquidity',
}

// The icons' size, in pixels, and the room between two of their charts
const WIDTH = 18
const HEIGHT = 14
const GAP = 1.5

/** A layout's icon, its charts at equal sizes as outlines, drawn from its own tree. */
export function LayoutIcon({ kind }: { kind: LayoutKind }) {
  const rects = chartRects(kind, {}, WIDTH, HEIGHT)
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} aria-hidden="true">
      {rects.map((rect, chart) => (
        <rect
          key={chart}
          x={rect.x + GAP / 2}
          y={rect.y + GAP / 2}
          width={rect.width - GAP}
          height={rect.height - GAP}
          rx="1"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
        />
      ))}
    </svg>
  )
}

// The layouts by how many charts they show, a row each
const ROWS = Array.from({ length: MAX_CHARTS }, (_, i) => i + 1).map((count) => ({
  count,
  kinds: LAYOUT_KINDS.filter((kind) => chartCount(kind) === count),
}))

/**
 * The layout: its button the icon of the one shown, its panel the catalog
 * in four rows, by how many charts, the one shown marked; choosing one
 * applies it and closes the panel.
 */
export function LayoutMenu({ kind, onKind, sync, onSync }: Props) {
  return (
    <Menu
      id="layout"
      label="layout"
      icon={<LayoutIcon kind={kind} />}
      title="Layout"
      summary={<span className="visually-hidden">{LAYOUT_NAMES[kind]}</span>}
      panelClassName="menu-panel-layouts"
    >
      {(close) => (
        <>
          {ROWS.map(({ count, kinds }) => (
            <div key={count} className="menu-layouts" role="group" aria-label={`${count} chart${count > 1 ? 's' : ''}`}>
              <span className="menu-layouts-count" aria-hidden="true">
                {count}
              </span>
              {kinds.map((option) => (
                <button
                  type="button"
                  key={option}
                  className="menu-layout"
                  title={LAYOUT_NAMES[option]}
                  aria-label={LAYOUT_NAMES[option]}
                  aria-pressed={option === kind}
                  onClick={() => {
                    onKind(option)
                    close()
                  }}
                >
                  <LayoutIcon kind={option} />
                </button>
              ))}
            </div>
          ))}
          {chartCount(kind) > 1 && (
            <fieldset className="menu-group">
              <legend>Sync charts</legend>
              {SYNC_GROUPS.map((group) => (
                <MenuSwitch key={group} checked={sync[group]} sample={null} onChange={(on) => onSync(group, on)}>
                  {SYNC_NAMES[group]}
                </MenuSwitch>
              ))}
            </fieldset>
          )}
        </>
      )}
    </Menu>
  )
}
