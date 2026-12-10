import type { ReactNode } from 'react'
import { ALERT_SWITCHES, type AlertPrefs, type AlertSwitch } from '../alerts.ts'
import { useSoundBlocked } from '../useAlertSound.ts'
import { AlertsGlyph } from './icons.tsx'
import { LineSample, Menu, MenuSwitch } from './Menu.tsx'

// Each switch's sample
const SAMPLES: Record<AlertSwitch, ReactNode> = {
  lines: <LineSample color="--text" style="solid" />,
}

type Props = {
  prefs: AlertPrefs
  onPrefs: (prefs: AlertPrefs) => void
}

/** What pops up an alert (spec 56): one for the whole app, a switch for each kind. */
export function AlertsMenu({ prefs, onPrefs }: Props) {
  const soundBlocked = useSoundBlocked()
  return (
    <Menu id="alerts" label="Alerts" icon={<AlertsGlyph />} title="Alerts" summary="Alerts">
      <fieldset className="menu-group">
        <legend>alert on</legend>
        {ALERT_SWITCHES.map(({ id, name }) => (
          <MenuSwitch
            key={id}
            checked={prefs[id]}
            onChange={(on) => onPrefs({ ...prefs, [id]: on })}
            sample={SAMPLES[id]}
          >
            {name}
          </MenuSwitch>
        ))}
      </fieldset>
      <fieldset className="menu-group">
        <legend>notify with</legend>
        <MenuSwitch checked={prefs.sound} onChange={(sound) => onPrefs({ ...prefs, sound })} sample={null}>
          <span className="menu-switch-text">
            Sound
            {prefs.sound && soundBlocked && <span className="menu-note">Blocked until you click on the page</span>}
          </span>
        </MenuSwitch>
      </fieldset>
    </Menu>
  )
}
