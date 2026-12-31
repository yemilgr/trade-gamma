import { useEffect, useState, type ReactNode } from 'react'
import { ALERT_SWITCHES, type AlertPrefs, type AlertSwitch } from '../alerts.ts'
import { notifierOf, permissionNotice, type Permission } from '../notification.ts'
import { canSpeak } from '../speech.ts'
import { useSoundBlocked } from '../useAlertSound.ts'
import { AlertsGlyph } from './icons.tsx'
import { LineSample, Menu, MenuSwitch } from './Menu.tsx'

// Each switch's sample
const SAMPLES: Record<AlertSwitch, ReactNode> = {
  zeroGamma: <LineSample color="--zero-gamma" style="dotted" />,
  majors: <LineSample color="--positive" style="dashed" />,
  vwap: <LineSample color="--indicator-vwap" style="solid" />,
  openingRange: <LineSample color="--indicator-or" style="dashed" />,
  previousDay: <LineSample color="--indicator-pd" style="dashed" />,
  premarketRange: <LineSample color="--indicator-pm" style="dashed" />,
  lines: <LineSample color="--text" style="solid" />,
  walls: <LineSample color="--text-muted" style="solid" />,
  wallsGone: <LineSample color="--text-muted" style="dashed" />,
  rvol: <LineSample color="--rvol-high" style="solid" />,
}

// What a switch needs that a ticker may not have, said under it
const NEEDS: Partial<Record<AlertSwitch, string>> = {
  premarketRange: 'Needs pre-market candles on the chart',
  zeroGamma: 'Needs GEX loaded',
  majors: 'Needs GEX loaded',
  walls: 'Needs liquidity loaded',
  wallsGone: 'Needs liquidity loaded',
}

/** The system notification's switch, which asks for the permission and says if there is none. */
function NotificationSwitch({ checked, onChange }: { checked: boolean; onChange: (on: boolean) => void }) {
  // Null until answered. Read each time the menu opens: it can be changed outside the page
  const [permission, setPermission] = useState<Permission | null>(null)
  useEffect(() => {
    notifierOf().permission().then(setPermission, () => {})
  }, [])
  const change = (on: boolean) => {
    onChange(on)
    if (!on) return
    setPermission(null)
    // Called here, in the click: a browser asks only then
    notifierOf().request().then(setPermission, () => {})
  }
  const notice = checked && permission ? permissionNotice(permission, notifierOf().desktop) : null
  return (
    <MenuSwitch checked={checked} onChange={change} sample={null}>
      <span className="menu-switch-text" title="Only while this window is hidden or not focused">
        System notification
        {notice && <span className="menu-note">{notice}</span>}
      </span>
    </MenuSwitch>
  )
}

type Props = {
  prefs: AlertPrefs
  onPrefs: (prefs: AlertPrefs) => void
}

/** What pops up an alert (spec 56): one for the whole app, a switch for each kind, and how else it is said. */
export function AlertsMenu({ prefs, onPrefs }: Props) {
  const soundBlocked = useSoundBlocked()
  return (
    <Menu id="alerts" label="Alerts" icon={<AlertsGlyph />} title="Alerts" iconOnly alignEnd>
      <fieldset className="menu-group">
        <legend>alert on</legend>
        {ALERT_SWITCHES.map(({ id, name }) => (
          <MenuSwitch
            key={id}
            checked={prefs[id]}
            onChange={(on) => onPrefs({ ...prefs, [id]: on })}
            sample={SAMPLES[id]}
          >
            <span className="menu-switch-text">
              {name}
              {NEEDS[id] && <span className="menu-note">{NEEDS[id]}</span>}
            </span>
          </MenuSwitch>
        ))}
      </fieldset>
      <fieldset className="menu-group">
        <legend>also in</legend>
        <MenuSwitch checked={prefs.premarket} onChange={(premarket) => onPrefs({ ...prefs, premarket })} sample={null}>
          <span className="menu-switch-text">
            Pre-market
            <span className="menu-note">Needs pre-market candles on the chart</span>
          </span>
        </MenuSwitch>
      </fieldset>
      <fieldset className="menu-group">
        <legend>notify with</legend>
        <MenuSwitch checked={prefs.sound} onChange={(sound) => onPrefs({ ...prefs, sound })} sample={null}>
          <span className="menu-switch-text">
            Sound
            {prefs.sound && soundBlocked && <span className="menu-note">Blocked until you click on the page</span>}
          </span>
        </MenuSwitch>
        <MenuSwitch checked={prefs.speak} onChange={(speak) => onPrefs({ ...prefs, speak })} sample={null}>
          <span className="menu-switch-text">
            Speak
            {!canSpeak() && <span className="menu-note">Not available here</span>}
          </span>
        </MenuSwitch>
        <NotificationSwitch checked={prefs.notify} onChange={(notify) => onPrefs({ ...prefs, notify })} />
      </fieldset>
    </Menu>
  )
}
