# 02: Candles are grouped by the session they carry

**What to build:** the frontend asks one place which session a candle belongs to: the session it carries, if the backend sends one, else its ET date, as today. Indicators, the premarket's model and the alerts stop working the session out from the ET date themselves. Nothing changes for any ticker today, since no candle carries a session yet. Ticker 04 then gives a future's candles their session (a Globex session runs from 18:00 ET and is dated by the day it ends), and every layer groups them right with no further change. Spec: [../spec.md](../spec.md), "Sesiones y velas".

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] A candle may carry its session's date; the frontend's candle type says so
- [ ] One function gives a candle's session: the one it carries, else its ET date
- [ ] Indicators (VWAP, RVOL, opening range, previous day's levels, ATR's previous close), the premarket's bands and the alerts group candles through it
- [ ] Places that group instants that aren't candles (the replay, the companion, the market internals) are left as they are
- [ ] vitest: candles carrying a session that differs from their ET date (20:00 ET Monday in Tuesday's session) are grouped by the session they carry, for the VWAP's restart, the RVOL's days and the premarket's bands
- [ ] The existing suites pass untouched
