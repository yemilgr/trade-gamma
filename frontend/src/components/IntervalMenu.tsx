import { INTERVAL_GROUPS, type Interval } from '../interval.ts'
import { TYPED_INTERVAL } from '../shortcut.ts'
import { CandlesGlyph } from './icons.tsx'
import { Menu } from './Menu.tsx'

type Props = {
  interval: Interval
  onInterval: (interval: Interval) => void
}

/**
 * The candles' interval: every one, in minutes and in hours, the one shown
 * marked; choosing one closes the panel. At its foot, that one can be typed.
 */
export function IntervalMenu({ interval, onInterval }: Props) {
  return (
    <Menu id="interval" label="candles" icon={<CandlesGlyph />} title="Candles" summary={interval}>
      {(close) => (
        <>
          {INTERVAL_GROUPS.map((group) => (
            <fieldset key={group.label} className="menu-group menu-intervals">
              <legend>{group.label}</legend>
              <div className="menu-interval-grid">
                {group.intervals.map((option) => (
                  <button
                    type="button"
                    key={option}
                    aria-pressed={option === interval}
                    onClick={() => {
                      onInterval(option)
                      close()
                    }}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
          <div className="menu-foot">
            type a number · <kbd>{TYPED_INTERVAL.hint}</kbd>
          </div>
        </>
      )}
    </Menu>
  )
}
