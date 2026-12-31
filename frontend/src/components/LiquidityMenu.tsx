import {
  BUBBLE_PERCENTILES,
  MAP_FLOORS,
  MAP_MODES,
  WALL_FLOORS,
  WALL_SECONDS,
  type Layers,
  type MapMode,
} from '../layers.ts'
import { BUBBLE_KINDS, heatColor, type BubbleKind } from '../liquidity.ts'
import { themeOf, type ThemeId } from '../theme.ts'
import { BUBBLES, LIQUIDITY_MAP } from '../shortcut.ts'
import { LiquidityGlyph } from './icons.tsx'
import { Menu, MenuSwitch } from './Menu.tsx'

// The map's sample: the theme's ramp, from faint to full
function rampSample(theme: ThemeId): string {
  const { ramp } = themeOf(theme)
  return `linear-gradient(to right, ${[0.1, 0.4, 0.7, 1].map((intensity) => heatColor(intensity, ramp)).join(', ')})`
}

// A name as the menu writes it: the tooltips say them lower case
const capitalized = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

// 99.5, not 99.49999999999999
function percentLabel(fraction: number): string {
  return (Math.round(fraction * 1000) / 10).toLocaleString('en-US')
}

// 15 s, 1 min
function durationLabel(seconds: number): string {
  return seconds < 60 ? `${seconds} s` : `${seconds / 60} min`
}

type Props = {
  layers: Layers
  // The page's theme, whose ramp the map's sample shows
  theme: ThemeId
  onLayers: (layers: Layers) => void
}

/**
 * All about the liquidity in one place: the map, as walls or points, and the
 * bubbles, which kinds of bubble, and from where each shows.
 */
export function LiquidityMenu({ layers, theme, onLayers }: Props) {
  const walls = layers.mapMode === 'walls'
  const shown = [layers.map && (walls ? 'walls' : 'map'), layers.bubbles && 'bubbles'].filter(Boolean)

  return (
    <Menu
      id="liquidity"
      label="Liquidity"
      icon={<LiquidityGlyph />}
      title={`Liquidity: ${shown.join(' and ') || 'off'} · map ${LIQUIDITY_MAP.hint} · bubbles ${BUBBLES.hint}`}
      buttonClassName={shown.length === 0 ? 'menu-button-off' : undefined}
      summary="Liquidity"
      keyShortcuts={`${LIQUIDITY_MAP.keys} ${BUBBLES.keys}`}
    >
      <fieldset className="menu-group">
        <legend>Show</legend>
        <MenuSwitch
          checked={layers.map}
          onChange={(map) => onLayers({ ...layers, map })}
          sample={<span className="menu-ramp" style={{ background: rampSample(theme) }} />}
          hint={LIQUIDITY_MAP.hint}
        >
          Map
        </MenuSwitch>
        <MenuSwitch
          checked={layers.bubbles}
          onChange={(bubbles) => onLayers({ ...layers, bubbles })}
          sample={<span className="menu-bubble menu-bubble-buy" />}
          hint={BUBBLES.hint}
        >
          Bubbles
        </MenuSwitch>
      </fieldset>
      <fieldset className="menu-group" disabled={!layers.bubbles}>
        <legend>Bubbles of</legend>
        {(Object.keys(BUBBLE_KINDS) as BubbleKind[]).map((kind) => (
          <MenuSwitch
            key={kind}
            checked={layers.kinds[kind]}
            onChange={(on) => onLayers({ ...layers, kinds: { ...layers.kinds, [kind]: on } })}
            sample={<span className={`menu-bubble menu-bubble-${kind}`} />}
          >
            {capitalized(BUBBLE_KINDS[kind])}
          </MenuSwitch>
        ))}
      </fieldset>
      <div className="menu-row">
        <label htmlFor="bubble-percentile">Bubbles from</label>
        <select
          id="bubble-percentile"
          value={layers.bubblePercentile}
          disabled={!layers.bubbles}
          onChange={(event) => onLayers({ ...layers, bubblePercentile: Number(event.target.value) })}
        >
          {BUBBLE_PERCENTILES.map((percentile) => (
            <option key={percentile} value={percentile}>
              p{percentLabel(percentile)}
            </option>
          ))}
        </select>
      </div>
      <div className="menu-row">
        <label htmlFor="map-mode">Map as</label>
        <select
          id="map-mode"
          value={layers.mapMode}
          disabled={!layers.map}
          onChange={(event) => onLayers({ ...layers, mapMode: event.target.value as MapMode })}
        >
          {(Object.keys(MAP_MODES) as MapMode[]).map((mode) => (
            <option key={mode} value={mode}>
              {capitalized(MAP_MODES[mode])}
            </option>
          ))}
        </select>
      </div>
      {walls ? (
        <>
          <div className="menu-row">
            <label htmlFor="wall-floor">Walls from</label>
            <select
              id="wall-floor"
              value={layers.wallFloor}
              disabled={!layers.map}
              onChange={(event) => onLayers({ ...layers, wallFloor: Number(event.target.value) })}
            >
              {WALL_FLOORS.map((floor) => (
                <option key={floor} value={floor}>
                  {percentLabel(floor)} %
                </option>
              ))}
            </select>
          </div>
          <div className="menu-row">
            <label htmlFor="wall-seconds">Walls held</label>
            <select
              id="wall-seconds"
              value={layers.wallSeconds}
              disabled={!layers.map}
              onChange={(event) => onLayers({ ...layers, wallSeconds: Number(event.target.value) })}
            >
              {WALL_SECONDS.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {durationLabel(seconds)}
                </option>
              ))}
            </select>
          </div>
        </>
      ) : (
        <div className="menu-row">
          <label htmlFor="map-floor">Map from</label>
          <select
            id="map-floor"
            value={layers.mapFloor}
            disabled={!layers.map}
            onChange={(event) => onLayers({ ...layers, mapFloor: Number(event.target.value) })}
          >
            {MAP_FLOORS.map((floor) => (
              <option key={floor} value={floor}>
                {percentLabel(floor)} %
              </option>
            ))}
          </select>
        </div>
      )}
    </Menu>
  )
}
