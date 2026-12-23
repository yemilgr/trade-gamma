# 02: The trail on the chart

**What to build:** Alt+Shift+S arms the bar with its small panel, a click places a Managed Trail, and the chart shows it move with its path. Spec: [../spec.md](../spec.md).

**Blocked by:** 01

**Status:** done

- [x] The panel offers `$` and `%`, and remembers the last values through `prefs.ts`; a click places the trail with no other step
- [x] In `$` and `%` the click sets the distance, unless one is typed
- [x] The line is solid in the stop color, `TRAIL 612.40 · 1.20 behind · 5`; dashed and `TRAIL paused …` while paused
- [x] The stepped path is drawn since it was placed, while the holding is open
- [x] LIVE asks once and says the app will move the stop by itself
- [x] An IB `TRAIL` shows its distance and the stop color, still locked
- [x] vitest of the pure models
