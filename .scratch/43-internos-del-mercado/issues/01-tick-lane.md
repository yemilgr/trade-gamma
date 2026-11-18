# 01: TICK in its own lane, end to end

**What to build:** the **Internals** group in the Indicators menu with a **TICK** switch. Turned on, on SPY or QQQ, a pane under the candles draws the NYSE TICK as a line, one point per candle of the interval shown, the live value moving the last point, and its current value on the axis titled `TICK`. History comes from IB, so a chart opened mid-session is complete; values outside 09:30–16:00 ET aren't drawn. The backend only serves it for SPY and QQQ. This is the tracer bullet: it also settles two open points of the spec (below).

**Blocked by:** None (can start immediately)

**Status:** resolved

- [ ] The Internals group exists, with a TICK switch off by default and remembered through the kept state (`prefs.ts`, never `localStorage`).
- [ ] On any ticker but SPY and QQQ the switch is disabled with "SPY and QQQ only", on the daily interval with "not on 1d", and it is not offered on an option contract's chart; its stored state survives visiting such a ticker.
- [ ] The backend refuses the internals' history and live line for any symbol but SPY and QQQ.
- [ ] TICK history is fetched at the chart's interval through `answers.answered`; the live value comes through `Level1Lines` (one line shared by every client, cancelled with the last).
- [ ] Values outside the regular session are dropped; the pre-market and after-hours draw nothing.
- [ ] The line follows the interval, a past session or profile, and goes away with the ticker.
- [ ] Settled and written in the spec or the ticket's notes: whether IB answers TICK's history at 1 minute and 15 seconds and how far back; and whether Lightweight Charts gives each lane its own scale inside one pane or the fallback (stacked sub-panes grouped under one entry) is needed.
- [ ] Tests: the indicators' model (group, notices, off by default), the lanes' model (a point per candle, live point, nothing outside the session), and backend tests with the fake `ib_async.IB` (refusal of other symbols, one shared line).
- [ ] Checked by hand in the running app: pane position under RVOL and CVD, axis value, switching ticker and interval.

## Comments

Built on main (a351167). Still open from this ticket: the "checked by hand in the running app" item (market was closed). 01 findings: IB answers TICK history at 15 s / 1 min / 5 min / 1 h (depth seen: 3 / 10 / 20 / 30 sessions); one scale per lane in one pane does not work in Lightweight Charts v5, so one sub-pane per lane.
