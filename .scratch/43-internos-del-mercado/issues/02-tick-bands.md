# 02: TICK reference lines and color by band

**What to build:** the TICK lane shows faint lines at 0 and ±600, and its line changes color by band: above +600, between 0 and +600, between −600 and 0, below −600, so a trend-day extreme stands out. The colors are tokens of every theme, apart from the GEX levels' and the other indicators'.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Faint lines at 0, +600 and −600 in the TICK lane.
- [ ] The line's color by band, correct at exactly 0, ±600 and past them.
- [ ] New color tokens for the four bands in every theme (`theme.ts`, `index.html`'s ids stay the same), distinct from the GEX and the other indicators.
- [ ] Tests: the band of a value at 0, ±600, past them and a missing value.
