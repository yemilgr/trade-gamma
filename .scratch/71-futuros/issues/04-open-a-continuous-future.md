# 04: Open `MNQ1!` with its Globex session

**What to build:** typing `MNQ1!` in the launcher opens a chart of MNQ's continuous future (its own Futures tab comes with ticket 05). The backend:
- qualifies the root's `ContFuture` to the front `FUT`;
- serves that contract's candles, each with its session (18:00 to 17:00 ET, dated by the day it ends);
- marks the overnight candles, those outside its regular hours (IB's `liquidHours`).

The chart shows the overnight on the premarket's background band whatever the premarket setting says. Its live candle comes from the front `FUT`. Its prices go to the product's tick, and it says when the future is closed. The GEX and liquidity controls aren't offered.

The history is the front contract's only; stitching across rolls comes with ticket 07. Spec: [../spec.md](../spec.md), "Identidad", "Sesiones y velas" and "Formato"; ADR [0030](../../../docs/adr/0030-futures-are-continuous-tickers-with-a-1-suffix.md).

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] A ticker ending in `1!` is a continuous future, recognised in one place in the backend and one in the frontend
- [ ] The backend resolves `ROOT1!` to the front `FUT` of a CME Group product in USD (CME, CBOT, NYMEX, COMEX), beside the resolver of stocks and indices; an unknown root, or one outside CME Group or in another currency, is the 404 of an unknown ticker
- [ ] No streaming line or historical request ever goes to the `CONTFUT` itself; the live candle and quote go to the front `FUT` through `Level1Lines`
- [ ] `/api/candles/MNQ1!` serves the front contract's candles of the whole electronic session, each with its session's date, the overnight ones marked; regular hours from `liquidHours`, open and close from `tradingHours`
- [ ] The overnight candles are always served and shown, on the premarket's band, which can cross midnight and has two stretches per session (before the regular open, after the regular close); the premarket setting doesn't apply to a future
- [ ] A stock's candles are served as today
- [ ] The chart shows the future closed from 17:00 to 18:00 ET, over the weekend and on holidays, from IB's sessions; the top bar's market status is unchanged
- [ ] Prices (axis, legend, levels) carry as many decimals as the product's minimum tick needs, at most 6; no 32nds
- [ ] Loading a future's GEX or liquidity answers 409, as an index's liquidity does; the chart doesn't offer those controls, nor the companion, recording, replay or trading
- [ ] A future's drawings, layout and recents are kept under `ROOT1!` and come back after a restart; `ES1!` and `ES` never share anything
- [ ] The fake IB qualifies a `ContFuture` to a front `FUT`, gives `FUT` details with `liquidHours`, `tradingHours`, minimum tick and multiplier, and serves its bars
- [ ] pytest through the endpoints: the candles of `MNQ1!` with their sessions and marks; no request to the `CONTFUT`; the live line on the `FUT`; 409 on loading GEX or liquidity; 404 on an unknown root
- [ ] vitest: the overnight bands across midnight, a session's two stretches, the decimals from a tick
- [ ] `docs/ARCHITECTURE.md` describes the continuous future's resolver and the session and overnight marks on candles
