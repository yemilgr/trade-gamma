import { THEMES, type ThemeId } from '../theme.ts'

type Props = {
  theme: ThemeId
  onTheme: (theme: ThemeId) => void
}

/**
 * The page's theme: a row for each, with a sample of it drawn in its own
 * tokens (data-theme on the sample), whatever the page's theme is.
 */
export function ThemeList({ theme, onTheme }: Props) {
  return (
    <div className="menu-group theme-list" role="group" aria-label="Theme">
      {THEMES.map(({ id, name }) => (
        <button key={id} type="button" className="theme-row" aria-pressed={id === theme} onClick={() => onTheme(id)}>
          <span className="theme-swatch" data-theme={id} aria-hidden="true">
            <span className="theme-candle theme-candle-up" />
            <span className="theme-candle theme-candle-down" />
            <span className="theme-candle theme-candle-up" />
          </span>
          {name}
        </button>
      ))}
    </div>
  )
}
