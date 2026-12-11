# 06: A recommendation about a holding pops up and sounds

**What to build:** toast and sound for `Take partial`, `Close` and `Move stop`, with the alerts' rules in `toasts.ts` (never pushes an IB rejection off screen). The other actions stay in the panel.

**Blocked by:** 04

**Status:** done

## Comments

- Done 2026-12-11. The popup goes through the alerts' own path (`noticeAlert`), so it follows their Sound and notification switches too.
- Not seen popping up in the running app: that needs an answer over live data (ticket 09).
