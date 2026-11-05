# 4. The watchlist is kept in the backend

Date: 2026-11-05 · Status: accepted

## Context

Everything the browser remembers lives in `localStorage` (ADR 0002): view preferences, whose loss costs a few clicks. The watchlist (spec 23) is the user's own list of tickers, built over time, and the desktop app (TradeKit) keeps `localStorage` apart from the browser's, by bundle id and origin.

## Decision

The watchlist is one ordered list of symbols in the backend's SQLite (`Store`), behind a REST API that needs no IB: `GET /api/watchlist`, `PUT /api/watchlist/{symbol}` (adds it, or moves it to a position) and `DELETE /api/watchlist/{symbol}`. Whether the sidebar is open and its width stay in `localStorage`: they are view preferences.

## Considered options

- **`localStorage`**: less work, but the list would be lost with the site's data and would differ between the browser and TradeKit.

## Consequences

- A change made while the backend is down stays on screen with the notice "watchlist not saved" and is retried once it is back, as the drawings are.
- The list backs up and moves with `GEX_DB_PATH`.
- Prices are not stored: the list is only symbols and their order.
