# 02: Candles are grouped by the session they carry

**What to build:** the frontend asks one place which session a candle belongs to: the session it carries, if the backend sends one, else its ET date, as today. Indicators, the premarket's model and the alerts stop working the session out from the ET date themselves. Nothing changes for any ticker today, since no candle carries a session yet. Ticker 04 then gives a future's candles their session (a Globex session runs from 18:00 ET and is dated by the day it ends), and every layer groups them right with no further change. Spec: [../spec.md](../spec.md), "Sesiones y velas".

**Blocked by:** None (can start immediately)

**Answer:** `Candle.session` (an ISO date) and `candleSession` in `frontend/src/time.ts`. The indicators, `premarketBands`, `time.ts`'s `lastSessionLength` / `sessionStarts` / `opensSession`, and through them `GexChart`'s session lines and view and the alerts' candle levels and RVOL, all group candles by it. What compares an instant with now (the alerts' "is it today", `Crossings` and `Walls`, the replay, the companion, the internals) stays on the ET date. For a future, that is left to ticket 06.

**Status:** done

- [x] A candle may carry its session's date; the frontend's candle type says so
- [x] One function gives a candle's session: the one it carries, else its ET date
- [x] Indicators (VWAP, RVOL, opening range, previous day's levels, ATR's previous close), the premarket's bands and the alerts group candles through it
- [x] Places that group instants that aren't candles (the replay, the companion, the market internals) are left as they are
- [x] vitest: candles carrying a session that differs from their ET date (20:00 ET Monday in Tuesday's session) are grouped by the session they carry, for the VWAP's restart, the RVOL's days and the premarket's bands
- [x] The existing suites pass untouched
