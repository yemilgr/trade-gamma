# 02: The trail on the chart

**What to build:** Alt+Shift+S arms the bar with its small panel, a click places a Managed Trail, and the chart shows it move with its path. Spec: [../spec.md](../spec.md).

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] The panel offers `$` and `%`, and remembers the last values through `prefs.ts`; a click places the trail with no other step
- [ ] In `$` and `%` the click sets the distance, unless one is typed
- [ ] The line is solid in the stop color, `TRAIL 612.40 · 1.20 behind · 5`; dashed and `TRAIL paused …` while paused
- [ ] The stepped path is drawn since it was placed, while the holding is open
- [ ] LIVE asks once and says the app will move the stop by itself
- [ ] An IB `TRAIL` shows its distance and the stop color, still locked
- [ ] vitest of the pure models
