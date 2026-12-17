# 6. The app trades, under risk limits the backend enforces

Date: 2026-11-06 · Status: accepted · Supersedes 0003 in "the account is read-only"

## Context

ADR 0003 kept the IB connection `readonly=True` so an order was impossible by construction, leaving trading to trade-kit. The user now wants Open Long / Open Short of shares and option purchases (calls and puts), Close and Close Half, from the app, with the rules trade-kit already has (Budget, Daily Loss Limit, Brackets).

## Decision

- The connection is no longer read-only. Every order goes through one backend path that applies the rules below; the frontend only asks and shows.
- Rules, in the backend: an Open is refused when the Daily Loss Limit is reached, can't be checked (net liquidation unknown or ≤ 0) or isn't configured; when a holding in the opposite direction exists (same underlying: shares, calls and puts count by the way they bet; a Buy Call / Buy Put ignores options held long, so a call and a put, at any strike, may be held together); and, when sized from the Budget, when there is no cash or not one share or contract fits. A Close or Close Half is never refused for risk, only while orders of other applications that this client can't manage rest on the holding.
- Paper/live guard, as trade-kit: with a paper and a live port listening, don't connect; a port's mode that disagrees with the account id (`D…` is paper) disconnects with an error.
- Option Opens are purchases only. Contract selection is automatic (trade-kit's ranking) or manual (the first two expirations' chain), a setting; the Budget, the limit and the contract filters (volume, spread, delta) apply in both: a contract picked by hand that fails one is refused (since 2026-12-16; before, it was only marked).
- Orders are confirmed in a dialog with a preview, showing PAPER / LIVE. Nothing is written to SQLite: not the orders, not the account (0003 still holds there).
- The Budget, the Daily Loss Limit, the order type, SL %, TP % and the selection mode are settings (spec 24, ADR 0005), in a Trading section.

## Considered options

- **Staying read-only and leaving trading to trade-kit**: safest, but two apps for one workflow.
- **A daily Budget pool**: not what trade-kit does and needs spent-so-far tracking; the per-Open Budget plus the loss limit bound the risk without it.
- **Enforcing the limits in the frontend**: another browser or the desktop app would bypass them.

## Consequences

- A bug or a wrong click can now move real money; the confirmation, the guard and the backend rules are what stand between them.
- The settings live in the browser (0005): a new browser has none, so nothing opens until the Daily Loss Limit is set.
- Close and Close Half live in `backend/src/closing.py` (`POST /api/close/{con_id}`), outside the risk rules by design; the Account drawer's holdings rows carry their buttons (spec 25, ticket 06).
- A rejection IB sends after an Open returned (margin, say) reaches the page as an `order_rejected` message, shown in the top bar until dismissed (`backend/src/rejections.py`).
- One IB sends for any order of the Bracket before it takes the entry refuses the Open with IB's reason and cancels the whole Bracket, unless the entry has filled (`backend/src/sent_bracket.py`, since 2026-12-17): left in TWS untransmitted, the entry is a click away from a position with no stop.
- Selling options short, Telegram signals and recording orders would each need a new decision.
- IB error codes: none has been checked against TWS yet. Guesses: that 202 (cancelled) and 2000-2199 (warnings) are not rejections, 10089 / 10092 (no subscription) and 10190 / 309 (limit) of the liquidity streams, and the off-exchange and auction lists.
