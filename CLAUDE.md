# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Local dashboard that plots the gamma exposure (GEX) map of any optionable ticker (ETFs, stocks, indices) over its candlestick chart, from Interactive Brokers data via [ib_async](https://ib-async.readthedocs.io/). It also trades (spec 25, ADR 0006): Open Long / Open Short of shares, Buy Call / Buy Put, Close and Close Half, from a backend path that enforces the risk limits; shares and index futures can be set and sent on their chart (specs 67 and 72), and calls and puts on their underlying's, with a stop and a take profit at prices of it (spec 79, ADR 0039), shares can be sized by what they lose at their stop (spec 51), and calls and puts by what a contract is estimated to lose at theirs (spec 69); it can also move a holding's stop to break-even or trail it from there (ADR 0009), with a Managed Trail, a stop the backend moves behind the price (spec 74, ADR 0034; `Hand to IB` turns one into IB's `TRAIL`, and a future's BE Trail still sends one), and place a stop, a take profit or a trailing stop by a shortcut and a click on the chart (spec 37, ADR 0010), send or discard what is previewed on the chart with Shift+T / Shift+C (ADR 0035: no second press in LIVE), and change a live order's quantity from its line or the orders list (spec 53, ADR 0019); a call or a put can be bought with its stop at a price of the underlying, an IB conditional market sell that must never be sent without its condition (spec 69, ADR 0028), and that stop can be put on an option already held from its underlying's chart (spec 73, ADR 0033), and so can a take profit at a price of the underlying, in the same order (spec 76, ADR 0037); a drawn position can send an Open that waits at IB for its entry, with shares, futures, calls or puts, its lines dragged and cancelled on the chart (spec 75, ADR 0036); it opens index futures (ES, NQ, RTY, YM, their micros and nanos) long and short too, always with a stop, sized by their margin, with settings of their own, manages a futures holding on its continuous future's chart and tells of one left in the old month at a roll, which it never closes or rolls (spec 72, ADR 0032); the IB connection is not read-only. Backend: FastAPI. Frontend: React + Vite + TypeScript with Lightweight Charts. The design is in `docs/SPEC.md` (Spanish), modelled on `docs/reference.png`.

**The UI is in English** (`docs/adr/0001-ui-in-english.md`): every text the user sees (labels, menus, notices, errors, tooltips, `aria-label`s, the shortcuts' descriptions) and dates and numbers formatted `en-US`, with times on a 24-hour ET clock (`Oct 24, 15:44:12 ET`). Write new UI text in English even when the request, the spec or the glossary is in Spanish: `docs/SPEC.md` and `GLOSSARY.md` stay in Spanish, and the UI strings they quote are the old Spanish ones.

It keeps a trading journal (spec 77, ADR 0038): every execution of the account, for good, shown as trades flat to flat with their win rate, average R and P&L by hour of entry and by setup (⌥J, the top bar's button, or `Journal` in the account drawer), as a list, on a month's calendar (spec 78) or as a performance curve beside the S&P 500 and the Nasdaq-100, over the capital the user enters (spec 82, ADR 0041).

It has a Trading Brake (spec 80, ADR 0040): two optional rules, a pause after some losses in a row and a most of Opens a day, over the whole account's day, that refuse Opens and never a Close; in LIVE a looser value applies from the next ET day.

It also has a trading companion (spec 57, ADR 0024): an AI panel that judges a ticker's market data against the user's playbook through their Claude Code subscription. It only advises; its engine must keep having no tools.

## Setup & Running

Needs TWS or IB Gateway running with the API enabled. The backend tries ports 7497 and 7496 (TWS), then 4002 and 4001 (Gateway); there is no port setting.

`./app.sh start | stop | restart | status` runs both servers below in the background (pids and logs in `.run/`) and opens the browser; `start --no-open` doesn't. `start --prod` (and `restart --prod`, which builds before stopping anything) runs `npm run build` and only the backend, which serves `frontend/dist` at its own port (`main.py --frontend DIR`), with no Vite; the mode is kept in `.run/mode` until `stop`. Stopping sends SIGTERM, which `uv` and `npm` pass on, so the backend leaves IB cleanly; uvicorn cancels a request still in flight after 5 s (`timeout_graceful_shutdown` in `main.py`).

`./build-app.sh [major]` builds the desktop app, TradeGamma (`.scratch/16-app-de-escritorio/spec.md`): `dist/TradeGamma.app`, copied over the last one to `/Applications/TradeGamma.app` (`ditto`) once tagged, which it refuses to do with TradeGamma running (`pgrep -x`); opening it starts the backend and shows the built frontend in a window of its own; closing it or ⌘Q stops the backend, asking first while a Managed Trail is active. Each build is a new version, `major.minor`: the latest tag `v<major>.<minor>` with its minor bumped (0.1 with none), or with `major` the next major's `.0`; written to `.build/VERSION` for the bundle (`desktop.version()`, the window's title `TradeGamma 0.3`) and its `Info.plist`, and tagged (annotated, saying so if built with uncommitted changes) once the build succeeds. It runs `npm run build`, makes the icon from `favicon.svg` and runs PyInstaller (`backend/TradeGamma.spec`, the `desktop` dependency group) into `dist/`, its work in `.build/`. Its bundle id is `local.tradegamma` (`desktop.BUNDLE_ID`), which WebKit keeps the window's storage by. Unpacked: `uv run --group desktop desktop.py` in `backend`, after `npm run build`.

```bash
# Backend: Python 3.13 via uv, on 127.0.0.1:8000
cd backend
uv sync
cp .env.example .env    # IB_HOST, IB_CLIENT_ID (11, not trade-kit's 1), API_PORT…
uv run main.py
uv run pytest           # tests drive the backend against a fake ib_async.IB (tests/conftest.py)

# Frontend: Vite dev server on 127.0.0.1:5173, proxying /api and /ws to the backend
cd frontend
npm install
npm run dev
npm run typecheck       # tsc -b (the root tsconfig only holds project references)
npm run lint
npm test                # vitest: the kept state (src/prefs.ts, src/prefsBoot.ts, src/prefsMigration.ts), the intervals and what the interval dialog reads of what's typed (src/interval.ts), the account drawer's formats, notices and kept state and the break-even buttons' model (src/account.ts), a Bracket's legs and the distances kept (src/bracket.ts), the pending Bracket and where it goes on the charts (src/pendingBracket.ts), the pending Open of shares on the chart (src/pendingOpen.ts) and of options on their underlying's (src/pendingOption.test.ts), entering from a drawn position (src/drawnEntry.ts), a futures holding's name, tick and multiplier and what its continuous future's chart draws of it (src/tick.ts, src/futuresHoldings.test.ts), which futures can be opened (src/futures.ts), the holdings' tabs (src/positionTabs.ts), the P&L flash's steps, what flashes and where (src/pnlFlash.ts), the close list (src/closeList.ts), the order lines' model (src/orderLines.ts), what changing an order's quantity involves (src/orderQuantity.ts), the protective orders' bar (src/protectiveOrders.ts), the Managed Trail's panel settings, request, edits and stepped path (src/trail.ts), an option's stop on its underlying's chart (src/underlyingStop.ts), the fill marks' model (src/fillMarks.ts) and triangle (src/chart/fillMarksPrimitive.ts), the ticker launcher's model (src/launcher.ts), the trading journal's figures, periods, groups and a trade's setup (src/tradeJournal.ts), its calendar and the look kept (src/journalCalendar.ts), its performance curve, the indexes' and the drawdown (src/performanceCurve.ts), the Trading Brake's texts and what tightens it (src/brake.ts), the shortcuts (src/shortcut.ts), the times (src/time.ts), the market's session, its next change and its clock (src/marketStatus.ts), the liquidity model and its walls (src/liquidity.ts), its layers (src/layers.ts) and notices (src/liquidityStatus.ts), the GEX's layers (src/gexLayers.ts), lines (src/chart/levels.ts) and major bars (src/chart/gexProfilePrimitive.ts), the candle an instant falls in for the crosshair on every chart (src/crosshair.ts), the indicators (src/indicators.ts), which are on (src/indicatorLayers.ts) and their stroke (src/chart/indicatorsPrimitive.ts), the Market Internals Score, from the minutes to each candle's point (src/internals.ts), its session in progress (src/internalsFeed.ts) and what's shown of it, in the market panel too (src/mis.ts), how far the price is from the GEX's major levels (src/marketRead.ts), those of the past sessions on the charts (src/pastInternals.ts) and what a replay knows of them (src/replayInternals.ts), the pre-market's candles, bands and intervals (src/premarket.ts) and its band's spans (src/chart/premarketPrimitive.ts), the drawings, where their instants fall, a new position, its drags and its labels (src/drawings.ts) and what of them waits to be saved (src/drawingsSync.ts), the last style of each kind (src/drawingStyles.ts), the socket's (src/ws.ts), the watchlist's model and its queue of changes (src/watchlist.ts) and its quotes (src/quotes.ts), what a replay knows at each instant (src/replay.ts), the layout's model (src/layout.ts) what's of each ticker, its messages dealt out (src/tickerData.ts), the alerts' crossings, rearm, levels (those of the candles too, worked out at most once a second), new walls, RVOL, texts, switches, watched charts and source chart (src/alerts.ts) and their sound (src/alertSound.ts), the voice that says them and reads the companion's cards (src/speech.ts), the test bench's simulation and figures (src/bench.ts), the sample the model is asked about and what it is asked with (src/benchSample.ts) and its arguments and tables (src/benchText.ts), the trading companion's briefing, cards, popups, journal's rows and day's summary (src/companion.ts) and what wakes it (src/companionEvents.ts), whether each recommendation still stands and the panel's order (src/cardStates.ts), the setup detectors (src/detectors.ts), what the panel says of them (src/setupPanel.ts) and which wake the companion or back its entries (src/setupWakes.ts), which popups fit (src/toasts.ts), where a dragged dialog goes (src/dialogDrag.ts), their system notification (src/notification.ts) the app's font (src/font.ts) and the themes (src/theme.ts, its ids the same as the ones in index.html's script)

# The test bench (spec 70): the setup detectors over the recorded sessions, against a running backend
npm run bench -- QQQ SPY   # --list, --interval 5m, --set stopMargin=0.1, a date for one session; --help
# --sample [count] also asks the model about a random sample (100): spends the user's subscription, only the user runs it

# Whether the price respects the liquidity walls, over the recorded books (.scratch/09-mapa-de-liquidez/medicion-muros.md); takes some 15 minutes
npm run walls -- QQQ SPY
```

The TradingView extension (spec 59), in `tradingview/`, shows the backend's GEX on tradingview.com's charts in Chrome:

```bash
cd tradingview
npm install
npm run build          # into tradingview/dist/: chrome://extensions → Developer mode → Load unpacked
npm run watch          # rebuilds on each change; reload the extension and the tab
npm run typecheck
npm test               # vitest: the symbol's ticker (src/symbol.ts), the times (src/time.ts), the backend's answers (src/backend.ts), the status pill (src/status.ts), the GEX bars (src/bars.ts), the level lines (src/levels.ts), the settings (src/settings.ts), the light and dark looks (src/theme.ts), the chart intervals it shows on (src/intervals.ts) and what it has of each ticker on the charts (src/tickers.ts)
```

`tradingview/pine/trade-gamma-gex.pine` is the same profile as a Pine v6 indicator, with no backend: paste it into TradingView's Pine editor. It repeats `backend/src/gex.py`'s formulas, so change both.

## Architecture

The module-by-module reference (backend, frontend, how each spec's feature is built) is in `docs/ARCHITECTURE.md`. It is long: read the entries for the module you are about to change (grep it by file name) before editing, and keep it up to date when you change a module's behaviour.

Cross-cutting gotchas:

- uvicorn and ib_async share one event loop, started in `main.py`'s `asyncio.run`. Never `util.patchAsyncio()` / `nest_asyncio`.
- ib_async keeps one `Ticker` and one request id per contract: a second streaming line, or a batch that clears fields, can take over another consumer's, leaving a line open at IB that nobody can cancel. Every `reqMktData` goes through `Level1Lines` (the GEX's `Chain` and the orders' quotes too), and every request that must be answered through `answers.answered` / `all_open_orders`, as the architecture doc describes.
- Write a historical request's `endDateTime` with `ib_conn.ib_end_time` (UTC): IB refuses `… US/Eastern` for SPX (error 10314).
- The `IB`'s client is `PriorityClient` (`ib_conn.make_ib`, ADR 0018): orders jump the 45-a-second request queue, the GEX paces its requests. Build an `IB` through `make_ib()`, never `IB()`.
- Place or modify an order through `protective.send`, and copy one to send again with `protective.duplicate` or `identity_of`: an underlying stop without its condition is an immediate market sell.
- Ask the tick of an instrument of `ticks.tick_rule` (`tick.ts` in the page), never write `0.01`: a future's comes from IB, and without it nothing is sent.
- Every IB request a snapshot depends on goes through `answers.answered` (30 s): IB can leave one unanswered for ever.
- The IB connection is not read-only (ADR 0006); orders go through the backend path that enforces the risk limits.
- Outside regular hours IB only works `LMT` and `STP LMT` orders of shares, with `outsideRth` (spec 66, ADR 0026): send one through `market_session.outside_rth`, never a bare `STP` or `MKT`.
- IB error codes (10089, 10092, 10190, 10197, 309, 202, 399, 10167, 2000-2199, 2109 and the 399 of a held order) and `OFF_EXCHANGES` / `AUCTION_WORDS` are guesses until checked against TWS.
- The UI is in English (ADR 0001) even though `docs/SPEC.md` and `GLOSSARY.md` are in Spanish.
- Everything the page remembers (settings' overrides, theme, layout, layers, interval, recents, toasts, drawer, holdings' tabs, sidebar) is the kept state, in the backend's SQLite (ADR 0013): read and write it through `frontend/src/prefs.ts`, never `localStorage` (the theme's copy for `index.html` is the one exception).

## Agent skills

### Issue tracker

Issues live as local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default label vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.
