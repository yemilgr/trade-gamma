# 4. The watchlist is kept in the backend

Date: 2026-11-05 · Status: accepted

> Amended by 0013: view preferences now live in the backend too.

## Context

Everything the browser remembers lives in `localStorage` (ADR 0002): view preferences, whose loss costs a few clicks. The watchlist (spec 23) is the user's own list of tickers, built over time, and the desktop app (TradeGamma) keeps `localStorage` apart from the browser's, by bundle id and origin.

## Decision

The watchlist is one ordered list of symbols in the backend's SQLite (`Store`), behind a REST API: `GET /api/watchlist` and `DELETE /api/watchlist/{symbol}` need no IB, and `PUT /api/watchlist/{symbol}` (adds it, or moves it to a position) needs it only for a new symbol, which it validates with IB (404 if IB doesn't know the ticker, 503 if IB is down or silent, 409 "Watchlist full" at 30 symbols). The live quotes are not REST: while the sidebar is open they are streamed over `/ws` as `watchlist` messages. Whether the sidebar is open and its width stay in `localStorage`: they are view preferences.

## Considered options

- **`localStorage`**: less work, but the list would be lost with the site's data and would differ between the browser and TradeGamma.

## Consequences

- A change made while the backend is down stays on screen with the notice "watchlist not saved" and is retried once it is back, as the drawings are.
- The list backs up and moves with `DB_PATH`.
- Prices are not stored: the list is only symbols and their order.
