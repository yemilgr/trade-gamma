# 09: Final check in PAPER

**What to build:** nothing: the user checks in PAPER what the tests can't, before LIVE, and the docs are brought up to date. Spec: [../spec.md](../spec.md).

**Blocked by:** 06, 07, 08

**Status:** done

- [x] A share, a call and a put, long and short where it applies, in every mode: the line matches the order in TWS
- [x] Live moves for several minutes in a fast market: IB takes the changes with no rejection or pacing error
- [x] The same on an Underlying stop's condition
- [x] The stop fills, and the take profit beside it is cancelled
- [x] The app restarted, IB disconnected, and the stop moved in TWS meanwhile
- [x] Partial close, quantity changed and take profit added with a trail active
- [x] Pre-market and after hours with shares
- [x] `Hand to IB`, and whether its line follows IB's own moves
- [x] `docs/ARCHITECTURE.md`, `CLAUDE.md`, `README.md` and the shortcuts' help say what was built; ADR 0034's status and its "not checked" list are updated

## Comments

PAPER checks that the implementation couldn't do (no TWS), besides those above:

- [x] The desktop app's native dialog on quitting with an active trail: it shows, and `Cancel` keeps the app open
- [x] IB accepts the `%` `TRAIL` that `Hand to IB` sends
- [x] An option trailed by `ATR` or `Candles` on its premium for a long while: no pacing error from the history request made at each candle
- [x] Repeated changes of an Underlying stop's condition price: IB takes them, and the order keeps its condition
- [x] A rejected modification of a stop: whether IB leaves the order live or cancels it
- [x] The LIVE questions on screen: placing, editing, resuming and `Hand to IB`

2026-12-23: the user reported everything tried ("Todo probado"), with no detail per item; the agent didn't see the orders in IB.
