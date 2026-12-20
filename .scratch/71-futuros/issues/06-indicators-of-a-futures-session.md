# 06: Indicators of a future's session

**What to build:** a future's chart reads its day the way futures traders do:
- **VWAP**: restarts at 18:00 ET.
- **Moving averages and RVOL**: count the overnight.
- **Opening range**: starts at 9:30 ET, as a stock's.
- **Overnight range (ONH/ONL)**: drawn where the premarket range would be, with crossing alerts once the regular session opens.
- **Previous day's high and low, previous close and ATR**: from each session's 9:30 to 16:00 ET candles, of that day's front contract. IB's daily bars with `useRTH` run to 17:00 ET, so they don't serve.

Spec: [../spec.md](../spec.md), "Sesiones y velas"; glossary **Overnight**, **Rango del overnight (ONH / ONL)**.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] The VWAP of a future restarts at its session's first candle (18:00 ET); a stock's is unchanged
- [ ] Moving averages and RVOL of a future count its overnight candles; RVOL compares a time of day across Globex sessions
- [ ] The opening range of a future starts at 9:30 ET, and is drawn only if the interval shown covers it exactly, as today
- [ ] ONH/ONL: the high and low of the overnight candles before the regular open of the session; drawn and watched as the PMH/PML are, labelled `ONH`/`ONL`; a future has no PMH/PML
- [ ] The previous day's high and low, the previous close (the 16:00 ET close) and the ATR of a future come from each session's 9:30 to 16:00 ET candles of that day's front contract, not from IB's daily bars
- [ ] The alerts of a future know the session of now, not its ET date: `Crossings` and `Walls` turn their day at 18:00 ET, not at midnight, mid-session (today they reset at midnight and miss a crossing across it); `showsPremarket` and `candleLevels`' "reaches today" compare with that session (ticket 02 left them on the ET date)
- [ ] A stock's indicators are unchanged
- [ ] vitest: the VWAP's restart at 18:00, the opening range from 9:30, ONH/ONL and their crossings after the open, the previous close at 16:00 with candles to 17:00 after it
- [ ] pytest through the endpoints, if what the ATR needs of a future is served by a new path: 15 sessions of `MNQ1!` reduced to 9:30–16:00
- [ ] `docs/ARCHITECTURE.md`'s indicators entry covers a future's session
