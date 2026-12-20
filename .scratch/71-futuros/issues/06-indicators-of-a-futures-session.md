# 06: Indicators of a future's session

**What to build:** a future's chart reads its day the way futures traders do:
- **VWAP**: restarts at 18:00 ET.
- **Moving averages and RVOL**: count the overnight.
- **Opening range**: starts at the first regular candle (9:30 ET for ES and NQ, the product's own open for CL or GC).
- **Overnight range (ONH/ONL)**: drawn where the premarket range would be, with crossing alerts once the regular session opens.
- **Previous day's high and low, previous close and ATR**: from the regular hours' daily bars of each day's front contract.

Spec: [../spec.md](../spec.md), "Sesiones y velas"; glossary **Overnight**, **Rango del overnight (ONH / ONL)**.

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] The VWAP of a future restarts at its session's first candle (18:00 ET); a stock's is unchanged
- [ ] Moving averages and RVOL of a future count its overnight candles; RVOL compares a time of day across Globex sessions
- [ ] The opening range of a future starts at its session's first unmarked candle, and is drawn only if the interval shown covers it exactly, as today
- [ ] ONH/ONL: the high and low of the overnight candles before the regular open of the session; drawn and watched as the PMH/PML are, labelled `ONH`/`ONL`; a future has no PMH/PML
- [ ] The previous day's high and low, the previous close and the ATR of a future come from the regular hours' daily bars of the front contract of each day
- [ ] A stock's indicators are unchanged
- [ ] vitest: the VWAP's restart at 18:00, the opening range from a 9:30 open and from another product's open, ONH/ONL and their crossings after the open, the previous close from regular daily bars
- [ ] pytest through the endpoints, if the daily bars of a future are served by a new path: the regular hours' daily bars of `MNQ1!`
- [ ] `docs/ARCHITECTURE.md`'s indicators entry covers a future's session
