# 2. Drawings are kept in the backend

Date: 2026-10-30 · Status: accepted

> Amended by 0013: view preferences now live in the backend too.
> Amended by 0014: a contract's drawings are kept under `opt:<conId>`, not a ticker.

## Context

Everything else the browser remembers lives in `localStorage`: the recent tickers, the interval, the GEX's and the liquidity's layers, the indicators on. Those are view preferences: losing them costs a few clicks. Drawings (spec 15: horizontal lines, trend lines, long and short positions) are the user's own work on a ticker's chart, kept for days or weeks.

## Decision

Drawings are kept in the backend's SQLite (`Store`, the same database as the recordings), behind a REST API that needs no IB: `GET /api/drawings/{symbol}`, `PUT` and `DELETE /api/drawings/{symbol}/{id}`, and `DELETE /api/drawings/{symbol}` for all of a ticker's. The browser makes each drawing's id, so a save retried after the backend comes back is the same write. They are not synced live between tabs: the last save of a drawing wins.

## Considered options

- **`localStorage`**, like the rest. Less work, and no backend needed, but drawings would be lost with the site's data (clearing it, or a private window) and stay in one browser and one origin: a change of port (`127.0.0.1:5173` vs a build served elsewhere) would leave them behind.

## Consequences

- A drawing made or changed while the backend is down stays on screen with the notice "drawings not saved", and is saved once the status is `active` again.
- Drawings back up and move with `DB_PATH`, like the recordings.
- View preferences stay in `localStorage`: this decision is about the user's work, not settings.
