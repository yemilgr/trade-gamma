# 08: PAPER check

**What to build:** with TWS in PAPER, compare the order timing before and after, with the GEX cycle running on SPY and QQQ, and check that nothing the specs guard has changed. Write what happened in Comments, with the timing log's lines.

**Blocked by:** 02, 03, 04, 05, 06

**Status:** done

- [ ] Open Long of shares mid-GEX-cycle (`Throttling IB requests` in the log around it): the order reaches IB before the cycle's lines; compare the `queued=` stage with the same order before ticket 02
- [ ] Open Long outside regular hours and with the market open: price taken from the line, no snapshot in the log; with the chart on another ticker (no line): the snapshot still prices it
- [ ] Break-even stop, trailing stop, bracket, cancel and price change: the dialog closes on IB's confirmation and the orders list is right a moment after
- [ ] An order placed by hand in TWS appears within the poll's 5 s; one placed by the app appears at once
- [ ] Close and Close Half with a Bracket: the legs are cancelled, the market order sent right after; with a stop placed by hand in TWS the Close is still refused
- [ ] A burst: Open, then Close at once on the same ticker: refused or ordered exactly as before
- [ ] Never more than 45 messages in a second (the logs panel at DEBUG for one cycle)

## Comments

Closed at the user's request (2026-12-15). The boxes stay unticked: no result was given per check, and no before/after timing was recorded (the timing line is logged at DEBUG only, and the day's log has none). Seen in that day's backend log, PAPER: a Close Half of 35 IREN at 11:54 ET shrank the Bracket's two legs to 17, sent `SELL 18 @ MKT` 0.8 s later and filled, with no rejection.
