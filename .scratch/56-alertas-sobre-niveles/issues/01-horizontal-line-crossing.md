# 01: A horizontal line's crossing pops up

**What to build:** the whole path with the simplest level. The **Alerts** menu in the top bar with the **Horizontal lines** switch, kept in the new `alerts` key of the kept state (added to `KEPT_STATE_KEYS`, heard from other clients). A pure `alerts.ts` with vitest: the crossing, rearm, baseline and grouping rules of the spec's *Cruce de un nivel*, over levels given as `{key, name, price}` per ticker, so later tickets only add levels. Watched tickers as in *Alcance*; regular session and `live` data only. The toast of kind `alert`, its text, and the rule that alerts never push an IB rejection off screen (`toasts.ts`).

**Blocked by:** none

**Status:** done

## Comments

- Pieces: `alerts.ts` (pure), `useAlerts.ts` (the hook `App` feeds each `spot` message), `AlertsMenu.tsx`. To add a level: a switch in `ALERT_SWITCHES`, its sample in `AlertsMenu`, its levels in `alertLevels` from a new field of `LevelSources`. `watchedCharts` gives index and interval for the Gráfico fuente (ticket 03). Sound and System notification (02, 06) are not kinds of alert: add them to `AlertPrefs` apart from `ALERT_SWITCHES`, with their own defaults.
- "Datos `live`" is read as IB connected: no spot message says its data type, and the backend never asks for delayed data.
- The regular session is IB's market hours (`/api/market-hours`: holidays and half days), the fixed 9:30-16:00 until they answer. The status message's `market` is not used: it only changes on a GEX cycle.
- The backend sends a spot only when the price changes, so a ticker quiet for 60 s took its sides again with the next price and a crossing at that price was missed. Ticket 03 removed that rule.
- A level that moved takes the side of the last price, so a price that passes where VWAP has just moved to still alerts.
- Only a real sleep starts the alerts over (`useSleep`), not the window coming back after being hidden. A hidden page's sleep under 90 s is not told apart from its held back timers.
- A horizontal line is called `line` in the popup (`SPY crossed above line 600.50 · 10:42:07 ET`).
- An alert popup pushed out by the 5 limit is dropped. Fills and rejections still wait for room.
- `Menu` no longer reads its label twice when the button's text is the label.
