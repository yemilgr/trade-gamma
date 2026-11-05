# 03: Live quotes

**What to build:** while the sidebar is open, each row shows Last, Chg and Chg%: the last price, its change from the previous close and the change over that close, in `en-US` with 2 decimals, a true minus (`−`), `--positive` / `--negative` (no colour for zero). `/ws` accepts `watch_watchlist` (sent on opening the sidebar and on connect) and `unwatch_watchlist` (closing it); while watched, the backend holds one Level 1 line per symbol through `Subscriptions.hold_level_1` / `release_level_1`, sharing the chart's if one exists, and releases them when nobody watches. Rows are not `active()`: they never trigger GEX or liquidity cycles. A `watchlist` message `{quotes: [{symbol, last, prev_close, subscribed}]}` goes at once and on each change, at most one a second. Outside regular hours the last values are shown. Symbols added or removed while watched are held or released.

**Blocked by:** 01 (Watchlist sidebar with a stored list)

**Status:** ready-for-agent

- [ ] Opening the sidebar opens the lines; closing it cancels the ones nobody else holds
- [ ] A symbol that is also on a chart shares its single Level 1 line; closing the sidebar doesn't cancel the chart's
- [ ] Watching adds no ticker to `active()`
- [ ] Messages are rate-limited to one a second and the first goes at once
- [ ] Formats and tones are pure and covered in vitest; subscription sharing and rate limit in pytest with the fake IB
