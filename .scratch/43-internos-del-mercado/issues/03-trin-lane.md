# 03: TRIN as a second lane

**What to build:** a **TRIN** switch in the Internals group, independent of TICK's. Turned on, the NYSE TRIN (Arms index) is drawn in the same pane as its own lane, with its own scale and the candles' time axis, its history from IB and its live value, a line at 1 and faint ones at 0.5 and 2, a color of its own and its current value on the axis titled `TRIN`. With TICK and TRIN both on, two lanes; turning one off removes its lane and never leaves an empty one.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] The TRIN switch, off by default, with the same rules (SPY and QQQ only, not on 1d, remembered) and its tooltip ("NYSE TRIN (Arms index): advancing/declining ÷ up/down volume").
- [ ] TRIN's history and live line through the same paths as TICK's; the backend serves it only for SPY and QQQ.
- [ ] A lane per enabled index in one pane; the pane appears with the first and disappears with the last.
- [ ] Reference lines at 1, 0.5 and 2 and a color token of its own in every theme.
- [ ] Tests: the lanes' model with one and two lanes, TRIN's side of 1, the indicators' model for the new entry; a backend test that TRIN is requested only for SPY and QQQ.
