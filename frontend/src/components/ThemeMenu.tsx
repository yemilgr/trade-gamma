import { themeOf, THEMES, type ThemeId } from '../theme.ts'
import { ThemeGlyph } from './icons.tsx'
import { Menu } from './Menu.tsx'

type Props = {
  theme: ThemeId
  onTheme: (theme: ThemeId) => void
}

/**
 * The page's theme: a row for each, with a sample of it drawn in its own
 * tokens (data-theme on the sample), whatever the page's theme is.
 */
export function ThemeMenu({ theme, onTheme }: Props) {
  return (
    <Menu id="theme" label="theme" icon={<ThemeGlyph />} title="Theme" summary={themeOf(theme).name}>
      {(close) => (
        <div className="menu-group theme-list">
          {THEMES.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              className="theme-row"
              aria-pressed={id === theme}
              onClick={() => {
                onTheme(id)
                close()
              }}
            >
              <span className="theme-swatch" data-theme={id} aria-hidden="true">
                <span className="theme-candle theme-candle-up" />
                <span className="theme-candle theme-candle-down" />
                <span className="theme-candle theme-candle-up" />
              </span>
              {name}
            </button>
          ))}
        </div>
      )}
    </Menu>
  )
}
