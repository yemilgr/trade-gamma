# 04: Open `MNQ1!` with its Globex session

**What to build:** typing `MNQ1!` in the launcher opens a chart of MNQ's continuous future (its own Futures tab comes with ticket 05). The backend:
- checks the root is a product by qualifying its `ContFuture`, then picks the front `FUT` from the product's months by the roll rule (the nearest month with more than 5 sessions left before its last trading day);
- serves that contract's candles, each with its session (18:00 to 17:00 ET, dated by the day it ends);
- marks the overnight candles, those outside 9:30 to 16:00 ET (IB's `liquidHours`, 9:30 to 17:00, aren't used).

The chart shows the overnight on the premarket's background band whatever the premarket setting says. Its live candle comes from the front `FUT`. Its prices go to the product's tick, and it says when the future is closed. The GEX and liquidity controls aren't offered.

The history is the front contract's only; stitching across rolls comes with ticket 07. Spec: [../spec.md](../spec.md), "Identidad", "Sesiones y velas" and "Formato"; ADRs [0030](../../../docs/adr/0030-futures-are-continuous-tickers-with-a-1-suffix.md) and [0031](../../../docs/adr/0031-futures-history-is-stitched-unadjusted.md) (the roll rule). What IB answers: [../ib-futures.md](../ib-futures.md).

**Blocked by:** 02

**Answer:** `backend/src/futures.py` (ticker, front month, session and overnight, decimals), `Contracts.underlying(symbol, future=True)` (charting only; anything else gets an `UnknownTicker`, so orders, GEX and the chain can't name a future), `CandleCache.mark` (session and overnight on served candles), `GET /api/future/{symbol}`; in the page `futures.ts`, `isPremarket` counting `overnight`, the chart's decimals, closed notice and hidden controls. Not checked by hand against TWS (an open `MNQ1!` chart, `CL1!`'s error 354). The watchlist's quotes of a future and the Account's click are ticket 08; the launcher's futures rows are ticket 05; ONH/ONL and the indicators' use of the session are ticket 06; stitching across rolls is ticket 07.

**Status:** done

- [x] A ticker ending in `1!` is a continuous future, recognised in one place in the backend and one in the frontend
- [x] The backend resolves `ROOT1!` to the front `FUT` of a CME Group product in USD (CME, CBOT, NYMEX, COMEX), beside the resolver of stocks and indices; an unknown root, or one outside CME Group or in another currency, is the 404 of an unknown ticker
- [x] The front month is the nearest one with more than 5 sessions left before its last trading day, those sessions counted from its `tradingHours`; only the months of the product's own exchange count (IB repeats ES under `QBALGO`)
- [x] No streaming line or historical request ever goes to the `CONTFUT` itself; the live candle and quote go to the front `FUT` through `Level1Lines`
- [x] `/api/candles/MNQ1!` serves the front contract's candles of the whole electronic session, each with its session's date, those outside 9:30 to 16:00 ET marked overnight; open and close from `tradingHours`, read in the contract's time zone (`US/Central` on CME), with `CLOSED` days and early closes
- [x] The overnight candles are always served and shown, on the premarket's band, which can cross midnight and has two stretches per session (before the regular open, after the regular close); the premarket setting doesn't apply to a future
- [x] A stock's candles are served as today
- [x] The chart shows the future closed from 17:00 to 18:00 ET, over the weekend and on holidays, from IB's sessions; the top bar's market status is unchanged
- [x] Prices (axis, legend, levels) carry as many decimals as the product's minimum tick needs, at most 6; no 32nds
- [x] Loading a future's GEX or liquidity answers 409, as an index's liquidity does; the chart doesn't offer those controls, nor the companion, recording, replay or trading
- [x] A future's drawings, layout and recents are kept under `ROOT1!` and come back after a restart; `ES1!` and `ES` never share anything
- [x] The fake IB qualifies a `ContFuture` (and refuses an unknown root), lists a product's `FUT` months with `tradingHours` in the contract's zone, minimum tick and multiplier, and serves their bars
- [x] pytest through the endpoints: the candles of `MNQ1!` with their sessions and marks; the next month as front 5 sessions before the last trading day; no request to the `CONTFUT`; the live line on the `FUT`; 409 on loading GEX or liquidity; 404 on an unknown root
- [x] vitest: the overnight bands across midnight, a session's two stretches, the decimals from a tick
- [x] `docs/ARCHITECTURE.md` describes the continuous future's resolver and the session and overnight marks on candles
