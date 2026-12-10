# 01: A horizontal line's crossing pops up

**What to build:** the whole path with the simplest level. The **Alerts** menu in the top bar with the **Horizontal lines** switch, kept in the new `alerts` key of the kept state (added to `KEPT_STATE_KEYS`, heard from other clients). A pure `alerts.ts` with vitest: the crossing, rearm, baseline and grouping rules of the spec's *Cruce de un nivel*, over levels given as `{key, name, price}` per ticker, so later tickets only add levels. Watched tickers as in *Alcance*; regular session and `live` data only. The toast of kind `alert`, its text, and the rule that alerts never push an IB rejection off screen (`toasts.ts`).

**Blocked by:** none

**Status:** ready-for-agent
