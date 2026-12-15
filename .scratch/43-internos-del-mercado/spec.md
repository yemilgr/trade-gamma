# 43 — Market internals (TICK and TRIN)

Date: 2026-11-17 · Status: implemented (tickets 01–07, 09) and removed on 2026-11-19 (`ea3d19f`) because it slowed the charts down; 08 wontfix. Spec 65 takes the internals up again

Vocabulary: [`GLOSSARY.md`](../../GLOSSARY.md) (**market internals**, **TICK**, **TRIN**, **ADD**, **VOLD**, **indicator**, **interval**, **session**). Model: [`12-indicadores`](../12-indicadores/spec.md) and RVOL's / CVD's own panes ([`42-cvd`](../42-cvd/spec.md)). Replaces the TODO items "Internos del mercado como indicador" and "Franja de internals".

## Problem Statement

A trader of SPY and QQQ reads the GEX map against the price, but not against the market's internals: whether the NYSE's stocks are ticking up or down, and whether volume backs the advance. Today they open another platform for NYSE TICK and TRIN, and cannot see them on the same time axis as the candles and the GEX levels.

## Solution

A new group in the Indicators menu, **Internals**, with four switches, **TICK**, **TRIN**, **ADD** and **VOLD**, off by default and offered only when the chart's ticker is **SPY or QQQ**. Both read the NYSE (QQQ too: the user trades both against the NYSE's internals). Turned on, they are drawn in **one pane** under the candles, split into stacked **lanes**, one per switch that is on, each with its own scale and the candles' time axis. The TICK lane has reference lines at 0 and ±600 and a color by band; the TRIN lane has one at 1 and faint ones at 0.5 and 2. The group also has **ADD** and **VOLD** switches (lanes with a reference line at 0). A second, independent switch, **Internals summary**, puts the current values in the chart's header (`TICK +412  TRIN 0.82  ADD +1,203  VOLD +85M`), colored by band, with or without the pane.

Their history comes from IB (`reqHistoricalData`, `TRADES`, on `TICK-NYSE` and `TRIN-NYSE`), so a chart opened mid-session is complete; the live value comes from the Level 1 line of each index. They exist only in the regular session (09:30–16:00 ET).

**ADD and VOLD are built too, switchable like the others, but against IB's documented fields and not yet verified with real data**: with the user's current IB subscription (NYSE Global Index Feed) `AD-NYSE` and `VOL-NYSE` send no data (see Further Notes). Until a subscription delivers it, their lanes show the notice "no data from IB". IB has no history for them, so the backend records a sample of each every 5 s in SQLite and the lanes start where the recording did. Ticket 08 verifies them against real data.

## User Stories

1. As a trader, I want an **Internals** group in the Indicators menu with a **TICK** and a **TRIN** switch, so that I enable each on its own.
2. As a trader, I want both off the first time, so that the chart doesn't fill with panes I didn't ask for.
3. As a trader, I want the switches offered only on SPY and QQQ, and disabled with the note "SPY and QQQ only" on any other ticker, so that I know they exist and why they aren't available there.
4. As a trader, I want the switch to keep its state when I visit another ticker and come back, so that I don't turn it on again.
5. As a trader, I want one pane under the candles (under RVOL and CVD when those are on) for all the internals I enabled, so that I don't get a pane per index.
6. As a trader, I want the pane split into stacked lanes, one per enabled index, each with its own scale, so that TICK (±1000) and TRIN (about 0.5–2) don't squash each other.
7. As a trader, I want the lanes to share the candles' time axis and crosshair, so that I read TICK and TRIN at the candle I point at.
8. As a trader, I want the pane to appear with one lane if I enable one switch, and to lose a lane when I disable it, so that it never holds an empty lane.
9. As a trader, I want the TICK lane to show faint lines at 0 and ±600, so that I see when it reaches a trend day's levels.
10. As a trader, I want the TICK line to change color by band (above +600, between 0 and +600, between −600 and 0, below −600), so that an extreme stands out.
11. As a trader, I want the TRIN lane to show a line at 1 and faint ones at 0.5 and 2, so that I see when volume backs the buyers (below 1) or the sellers (above 1) and when it's extreme.
12. As a trader, I want each lane's current value on its axis with its title (`TICK`, `TRIN`), so that I read it without the cursor.
13. As a trader, I want one point per candle of the interval shown (the value at the candle's close), and the live candle's point to move with the live value, so that it agrees with the candles.
14. As a trader, I want the history to be there when I open the chart mid-session, so that I don't wait for the app to collect it.
15. As a trader, I want the lanes empty before 09:30 ET and after 16:00 ET, so that the pre-market's values aren't mixed with the session's.
16. As a trader, I want a gap, not an interpolated line, where IB dropped or data is missing, so that I don't see a value that didn't exist.
17. As a trader, I want the lanes to follow the interval I choose, so that they are always the ones of the candles I see.
18. As a trader on the daily interval, I want the switches disabled with "not on 1d", so that I'm not shown a one-point-per-day line of an intraday measure.
19. As a trader looking at an option contract's chart, I want no internals offered, so that the contract's candles don't compete with a market measure.
20. As a trader looking at a past session or profile, I want the lanes to show that session's values, so that I can compare an earlier day.
21. As a trader, I want an **Internals summary** switch, independent from the two above, that puts the current TICK and TRIN in the chart's header, colored by band, so that I read them without the pane.
22. As a trader, I want the summary to show `—` for an index whose value is missing or outside the regular session, so that it doesn't show a stale number as current.
23. As a trader, I want the summary to list only the indices I enabled in the Internals group, so that it matches the pane.
24. As a trader, I want a notice in the pane when the account has no data for the index (no subscription or IB unavailable), instead of an empty lane, so that I know what to fix.
25. As a trader, I want the menu's summary to include the Internals that are on, so that I know what's on without opening it.
26. As a trader, I want the page to remember which switches are on through the kept state, in every chart of a layout that shows them, so that they are still on after a reload.
27. As a trader, I want the colors to be tokens of every theme, apart from the GEX levels and the other indicators', so that I don't confuse a TICK band with a gamma level.
28. As a trader, I want the page to work as before if the state can't be kept, with all off.
29. As a trader, I want a tooltip on each entry ("NYSE TICK: stocks up-ticking minus down-ticking", "NYSE TRIN (Arms index): advancing/declining ÷ up/down volume", "NYSE ADD: advancing minus declining issues", "NYSE VOLD: up volume minus down volume"), so that I know what they are.
30. As a trader, I want **ADD** and **VOLD** switches that work like TICK and TRIN's, each with a lane and a line at 0, so that I can enable them already and have them when my subscription delivers the data.
31. As a trader, I want VOLD's values in millions (`+85M`), so that I read them at a glance.
32. As a trader, I want ADD and VOLD recorded by the app while it runs on SPY or QQQ with the market open, even before I enable them, so that opening the pane mid-session doesn't lose what came before.
33. As a trader, I want a note in the ADD and VOLD lanes that the series starts when the recording did, so that I don't take a short series for a complete one.
34. As a trader without data for ADD or VOLD, I want the switch to work and the lane to say "no data from IB", so that I know it is the subscription and not the app.

## Implementation Decisions

- **Data, not computed from the candles**: unlike the other indicators these come from IB and are fetched by the backend. TICK and TRIN are the NYSE indices `Index('TICK-NYSE', 'NYSE', 'USD')` and `Index('TRIN-NYSE', 'NYSE', 'USD')` (conIds 26718738 and 26718743 at the time of the probe). `Contracts` gets a way to resolve them that is not a ticker the user can load.
- **History**: `reqHistoricalData(…, whatToShow='TRADES', useRTH=False)` at the chart's interval, through `answers.answered` (30 s), like the candles; the bars' `close` is the value. Checked on 2026-11-17 at 5 minutes (78 bars for the previous session on both); whether IB answers at 1 minute and 15 seconds, and how far back, is **to be checked** while building.
- **Live**: a Level 1 line per index through `Level1Lines` (ib_async keeps one Ticker per contract; never a second `reqMktData`). `last` is the value. The line is held while any client shows a chart of SPY or QQQ with an internal enabled, and released with the last one. The live candle's point is `last`.
- **Transport**: history goes in the ticker's snapshot or its own endpoint, live values over the existing `/ws` stream, like the live candle. Exact shape in the ticket that builds it.
- **Only SPY and QQQ** (lifted by spec 46: any ticker now): the frontend decided it from the ticker; the backend refused the request for any other symbol, so the rule is not only a UI one.
- **Sessions**: values outside 09:30–16:00 ET are dropped in the backend (the pre-market's `-2` at 09:23 would otherwise draw).
- **Pane**: a sub-pane under RVOL's and CVD's like theirs, created when any internal is on. Lanes are series with their own price scale inside it (so no extra panes and no shared axis); a lane is removed when its switch goes off. Reference lines as price lines. If Lightweight Charts' pane API can't give each lane its own scale in one pane, the fallback is the stacked sub-panes of spec 42 grouped under one entry; to settle while building.
- **Colors**: new tokens in every theme for TICK's four bands and for TRIN's, not shared with the GEX or the other indicators.
- **Summary**: a switch of its own in the same group, drawn in the chart's header; the values come from the same live line, so it works without the pane.
- **Indicators model** (`indicators.ts`): the group `Internals` and its entries with name, axis title, tooltip and notices (`SPY and QQQ only`, `not on 1d`); off by default; the state follows the other indicators' kept state (`indicatorLayers.ts`, `prefs.ts`), never `localStorage`.
- **ADD and VOLD**: `AD-NYSE` and `VOL-NYSE` through the same `Level1Lines`. Per IB's docs, `AD-NYSE` sends advancing issues in `bid` and declining in `ask`, so ADD = `bid − ask`; `VOL-NYSE` sends up volume in `bid` and down volume in `ask` (unchanged volume in `bidSize`), so VOLD = `bid − ask`. **Unverified**: with the market open, neither sent `bid` nor `ask` in 30 s (only an empty volume tick). The code is written to the documented mapping and tested with a fake `IB` that sends it; ticket 08 checks it against real data and corrects it.
- **Recording**: IB has no history for them (`HMDS query returned no data`), so a backend recorder takes a sample of ADD and VOLD every 5 s (about 4,700 rows per index per session) into the `Store` (SQLite), in a background task like the book's samples, with an `OSError` / `sqlite3.Error` a WARNING. It starts when the backend is connected with the market open and SPY or QQQ loaded by some client, not when a switch is turned on; only the current session is kept, and a drop leaves a gap. The chart reads the samples back as one point per candle (the last sample of each).
- **No new IB subscription needed for TICK and TRIN**: the NYSE Global Index Feed (USD 2/month) that the user took is the one that delivers TICK and TRIN. The first probe, without it, answered error 354 (live) and 162 (history).
- Docs: `docs/ARCHITECTURE.md` (the modules above), `GLOSSARY.md` (already updated), and the TODO's two items marked done or reduced to what's left.

## Testing Decisions

- A good test drives the public behavior of a module, not how it gets there.
- **Frontend seams (vitest)**: the indicators' model (the group and its notices: SPY/QQQ only, not on 1d, off by default); a pure model for the lanes (the band of a TICK value at 0, ±600 and past them; TRIN's side of 1; the point of each candle from the bars; a missing value is a gap; values outside the session produce none; the live point replacing the last).
- **ADD and VOLD**: with a fake `IB` that sends `bid` and `ask` as IB documents them, the recorder stores one sample per 5 s, starts with the market open and SPY or QQQ loaded (not with a switch), stops outside the session and leaves a gap on a drop; a store failure is a WARNING, not a crash; the points per candle are the last sample of each; VOLD formats in millions. With no `bid` or `ask` (what IB sends today) the lane reports "no data from IB".
- **Backend (pytest, fake `ib_async.IB`)**: history is requested for `TICK-NYSE` and `TRIN-NYSE` only for SPY and QQQ and refused for any other symbol; the line is opened once for several clients and cancelled with the last (`Level1Lines`); a value outside the regular session is dropped; a request IB leaves unanswered ends through `answers.answered`; an account with no permission (error 354 / 162) gives the notice, not a crash.
- The pane isn't tested automatically, as RVOL's and CVD's; it is checked by hand in the running app (lane order, reference lines, bands' colors, axis values, switching ticker and interval, TWS closed).

## Out of Scope

- **Getting ADD and VOLD's data**: subscribing to whatever delivers it (see Further Notes) is the user's, not this spec's. Ticket 08 is the check once they have it.
- **NASDAQ's internals** (`TICK-NASD`; `AD-NASD` and `VOL-NASD` returned nothing), and a NYSE/NASDAQ selector for QQQ. Not subscribed, and unclear how much it adds over NYSE for QQQ.
- **An approximation of ADD or VOLD computed from the watchlist or a basket**, if the data never arrives.
- TICK's per-bar high and low (the line shows only the close), TRIN's contrarian signals, divergence against SPY, alerts.
- The top **app** bar (it holds the market session indicator, spec of its own): the summary lives in each chart's header.
- AMEX's TICK, the VIX.

## Further Notes

- **Probe findings (2026-11-17, TWS port 7497, before and after the subscription)**: without the feed, all four NYSE indices answered 354 / 162; with it, `TICK-NYSE` and `TRIN-NYSE` gave live values and 5-minute history. A first attempt after subscribing gave 162 "Trading TWS session is connected from a different IP address": another session of the same user held the live data until the Gateway was restarted and the other session closed.
- **ADD and VOLD, 2026-11-17, market open**: `AD-NYSE` and `VOL-NYSE` returned no `bid` or `ask` in 30 s, only an empty volume tick, and no history, while `TICK-NYSE` and `TRIN-NYSE` did. IB's FAQ names two alternatives for NYSE statistics, the Global Index Feed or the *US Securities Snapshot and Futures Value Bundle*; it is **not known** whether ADD and VOLD need the second. The user may try it and the probe be run again (`scratchpad/probe3.py`, not in the repo).
- IB serves live data to one session per user: with TWS and the Gateway both logged in, one of them gets none.
- Spec 42's choice, a line with a zero reference and its value on the axis, is followed here; TICK is a line (not a histogram) so that the band color reads as a line's.
- Tickets in `issues/`: 01 TICK lane end to end; 02 TICK references and colors; 03 TRIN lane; 04 ADD lane and the recorder; 05 VOLD lane; 06 summary in the header; 07 states with no data and edge cases; 08 verify ADD and VOLD with real data (for the user); 09 docs.

> **Quitado (2026-11-19):** los market internals se eliminaron de la app (frontend, backend y tabla `internal_sample`) porque ralentizaban los gráficos. Este spec queda como historia.
