# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Local dashboard that plots the gamma exposure (GEX) map of any optionable ticker (ETFs, stocks, indices) over its candlestick chart, from Interactive Brokers data via [ib_async](https://ib-async.readthedocs.io/). Backend: FastAPI. Frontend: React + Vite + TypeScript with Lightweight Charts. The design is in `docs/SPEC.md` (Spanish), modelled on `docs/reference.png`.

## Setup & Running

Needs TWS or IB Gateway running with the API enabled. The backend tries ports 7497 and 7496 (TWS), then 4002 and 4001 (Gateway); there is no port setting.

`./app.sh start | stop | restart | status` runs both servers below in the background (pids and logs in `.run/`) and opens the browser; `start --no-open` doesn't. Stopping sends SIGTERM, which `uv` and `npm` pass on, so the backend leaves IB cleanly; uvicorn cancels a request still in flight after 5 s (`timeout_graceful_shutdown` in `main.py`).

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
```

## Architecture

- **`backend/main.py`**: entry point. Builds everything inside `asyncio.run`, so uvicorn and ib_async share one event loop (never `util.patchAsyncio()` / `nest_asyncio`). Keeps ib_async's own logs at WARNING unless `LOG_LEVEL=DEBUG`: its INFO logs every account position.
- **`backend/src/config.py`**: `Config.from_env()` reads `backend/.env`; real environment variables win.
- **`backend/src/ib_conn.py`**: `IBConnection`. `connect()` probes the candidate ports and connects read-only (`readonly=True`, `fetchFields=StartupFetchNONE`) to the first listening one. `keep_connected()` reconnects whenever the connection ends, waiting 1, 2, 4… s (at most 60) between failed attempts. `start()` runs it in the background and returns once the first attempt has finished; `stop()` cancels it before disconnecting, since ib_async's `disconnect()` also fires `disconnectedEvent`. `on_status` listeners hear each change of `status` (`IbStatus`: `connected` / `disconnected`).
- **`backend/src/api.py`**: `create_app(connection)`. The lifespan calls `connection.start()` / `stop()`, so the app serves with a known IB status. The lifespan also starts and stops the `Scheduler`. `GET /api/health` (`ib` and `market`); `GET /api/candles/{symbol}` (`?date=` for a past session: ends at its 16:00 ET close, not kept up to date); `GET /api/profile/{symbol}` (`gex.profile` of `Scheduler.snapshot_now`: a `Chain` snapshot taken now in regular hours, outside them the latest recorded one without asking IB for options, or if none a frozen one taken and recorded; or with `?snapshot=latest|<id>` of a recorded one, served without IB; 404 `{"error"}` if none); `GET /api/sessions/{symbol}` (the dates with recordings); `GET /api/profiles/{symbol}?date=` (`Store.profiles`, today's by default); an `UnknownTicker` is a 404 `{"error"}`, a `spot.NotSubscribed` a 403, and a `NoSpot` or `NoHours` a 503. `/ws` sends a `status` message (`ib`, `market`) on connect and on every change of either, and hands each `subscribe` message to `Subscriptions`.
- **`backend/src/contracts.py`**: `Contracts.underlying(symbol)` resolves a ticker to an `Index` (SPX on CBOE, NDX on NASDAQ, RUT on RUSSELL: `INDICES`) or else `Stock(symbol, 'SMART', 'USD')`, or raises `UnknownTicker`. `options(underlying, spot, session)` lists each of the first two expirations with one `reqContractDetails` per trading class (SMART, multiplier 100: any of a stock's, SPY also lists an adjusted `2SPY`; an index's two only, SPX and SPXW), far quicker than qualifying each strike. IB dates the indices' AM-settled monthlies (trading class named like the index) by their last trading day, so `expiration_of(option)` is the day after for those (`am_settled(option)`): they merge into the next day's PM series, and drop out on that day. It keeps the contracts for the session in a ±2 × window band (unless IB failed to list one: ib_async answers an error with no details), fetched again once the window reaches past it, and returns a `StrikeWindow`: the expirations, and the contracts within ±window of the spot. `in_regular_hours(underlying, now)` reads the underlying's `liquidHours` (`ContractDetails.liquidSessions()`), fetched once per session; `session(underlying, now)` is the date of the latest session to have opened (so the 1st expiration changes at the open, not at the close or midnight), else the last weekday before today (a holiday that day isn't known).
- **`backend/src/chain.py`**: `Chain.snapshot(symbol)` → `models.Snapshot`; callers asking for a ticker already being taken share it. The session is `Contracts.session`'s (so it can raise `NoHours`). The spot comes from a `reqTickers` snapshot: ib_async keeps one request id per ticker, so a second streaming line on the underlying would take over a `SpotStream`'s. Options are requested in batches of `GEX_BATCH_SIZE`, one batch at a time for all tickers. ib_async keeps one `Ticker` per contract, so a batch clears the fields it reads before IB answers. ib_async also sends 45 messages a second at most, so a batch waits `GEX_BATCH_TIMEOUT` from the last new field (gamma, volume, OI) rather than from the request. A batch asks for frozen data (`reqMarketDataType(2)`), back to 1 once it's cancelled: live during regular hours, the data at the close outside them, when live lines bring no greeks (frozen ones bring no OI). The snapshot is `frozen` if IB marks any line so (`Ticker.marketDataType`). A contract's IV is its model's, else the mean of the bid's and the ask's (an IV of 0 is none); one with an IV but no gamma from IB gets `gex.black_scholes_gamma` (`gamma_source` `bs`), expiring at the open for an AM series, and one with neither is discarded (gamma `None`). A spot IB refuses as not subscribed, sending no price (error 354 for an index without its data), raises `spot.NotSubscribed`.
- **`backend/src/gex.py`**: pure, over `models.py`. `profile(snapshot)` is the §7.8 profile, both metrics: the bars and zero gamma of the 1st expiration, and the majors of each (one entry per expiration, in order, `null` for a sign it has no net of); the volume, OI and IV of each 1st-expiration strike (`strikes`, discarded contracts too, trading classes added up as in the bars), and `discarded`, the count of both expirations'.
- **`backend/src/store.py`**: `Store(path)`, the SQLite recordings of §7.6: `save(snapshot)` → id, `load(symbol, id | "latest")` → `Snapshot` (with its `id`) or `None`, `sessions(symbol)`, `profiles(symbol, session)` ("último" and, for each :00/:15/:30/:45 ET from the first snapshot's to the last's, the last snapshot at or before it). Raw contract data only, discarded contracts with gamma `NULL`: the profile is worked out when read (`gex.profile`). Each call opens its own connection in `asyncio.to_thread`; the folder of `GEX_DB_PATH` and the tables are created on first use.
- **`backend/src/scheduler.py`**: `Scheduler.run()` cycles every `GEX_CYCLE_SECONDS` (a cycle that takes longer is followed at once, with a WARNING): each ticker of the watchlist (`GEX_WATCHLIST`, with no client needed, and not dropped when its clients leave) and each active one, one after another, gets a `Chain` snapshot in its regular hours (outside them only if it has no recording: one frozen snapshot, `Scheduler.record`), recorded in the `Store` and sent to its subscribers as a `profile` message (its `snapshot_id` the recorded one). A ticker whose last client leaves stops being waited for (`Subscriptions.on_inactive`), so one IB never answers for doesn't hold up the others; an IB failure on one is a WARNING. `market` is SPY's regular hours (`MARKET_CLOCK`), checked by `start()` and each cycle; `on_market` listeners hear each change. `now` and `sleep` are injected, so tests drive it on a `Clock` (`tests/conftest.py`).
- **`backend/src/subscriptions.py`**: `Subscriptions`, what each `/ws` client is subscribed to (one ticker at one interval). `active()` are the tickers with a client, `send(symbol, message)` reaches a ticker's clients, and `on_inactive` listeners hear a ticker's last client leave. Clients share one `SpotStream` per ticker (`spot.py`) and one `CandleStream` per (ticker, interval) (`candles.py`); each is cancelled when its last client leaves. Both are `streams.Stream`s, whose `catch_up()` messages go to each new listener: the current spot, and the last two candles (the client loaded the rest over REST, and since then the last one may have changed or closed).
- **`backend/src/candles.py`**: bars are requested with `formatDate=2`, so their dates are UTC; candle `time` is Unix seconds and the frontend formats it in ET. A `keepUpToDate` subscription starts with the request, so a `CandleStream` closed before IB answers cancels it once IB does. IB answers each cancel with "Error 162 … query cancelled", which ib_async logs as an ERROR.
- **`frontend/src/ws.ts`**: `useBackendSocket(subscription, onLive)` holds the one `/ws` connection: it sends `subscribe` whenever the ticker or interval changes (and on open), hands `spot` / `candle` / `profile` messages to `onLive`, and returns the indicator's state (`ConnectionStatus`: `active`, `ib-disconnected`, `no-backend`). No reconnect yet (ticket 11).
- **`frontend/src/chart/GexChart.tsx`**: Lightweight Charts, created once; props drive it through effects, except live candles, which `App` hands to its `updateCandle` handle (as state, React could batch two into one render and drop the first). The candles are fitted into the left half (`barSpacing` and `rightOffset`, in bars) on each load, each new candle and after each resize, on the next animation frame, because a right offset applied during a resize is lost.
- **`frontend/src/chart/gexProfilePrimitive.ts`**: the GEX bars, a series primitive drawn at `priceToCoordinate(strike)` out of an axis at 50% of the pane; its `autoscaleInfo` stretches the price scale to every strike. `barAt(x, y)` hit-tests the bars as last drawn: `GexChart` asks it on each crosshair move and shows the bar's `components/Tooltip.tsx`.
- **`frontend/src/chart/levels.ts`**: `profileLevels(metric, metricProfile)`, the major levels and zero gamma as `Level`s. `GexChart` draws each as a price line with its title on the axis; the majors also get a pill at the left edge (`levelLabelsPrimitive.ts`, side by side where they'd overlap) and a chip in the legend (`components/Legend.tsx`). At 1 px Lightweight Charts' `Dashed` looks dotted, so dashed levels use `LargeDashed`.
- **`frontend/src/App.tsx`**: asks for the profile each time a ticker is loaded (Enter), not on an interval change, keeping the last one on screen while the next loads, and replaces it with each cycle's `profile` message for the loaded ticker, unless the view is frozen: a past **sesión** (candles by REST with `date`, no live candles; its profile is the last recorded) or a past **perfil** (`?snapshot=<id>`, its own SPOT, and a vertical line, `chart/snapshotLinePrimitive.ts`, at the candle it falls in). "último" of today resumes the live view; VOL/OI switches bars and levels without asking again, and the **líneas** button hides the levels (SPOT stays). Notices "cierre" for a frozen profile, "descartados: N" when N > 0, and "sin datos de VOL/OI" when the metric has no bar to draw.
- **`frontend/vite.config.ts`**: the dev server proxies `/api` and `/ws` to `127.0.0.1:API_PORT`, read from `backend/.env` (or the environment) like the backend does.

## Agent skills

### Issue tracker

Issues live as local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default label vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` + `docs/adr/` at the repo root (until `GLOSSARY.md` exists, the glossary is `docs/SPEC.md` §2). See `docs/agents/domain.md`.
