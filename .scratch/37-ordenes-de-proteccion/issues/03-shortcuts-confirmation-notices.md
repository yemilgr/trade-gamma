# 03: Shortcuts, confirmation and notices

**What to build:** Alt+S, Alt+P and Alt+Shift+S in `src/shortcut.ts` (by `event.code`, only outside text fields and dialogs) and in the shortcuts help, arming the bar from ticket 02. `onProtect` in `App.tsx` and `src/api.ts` calls the endpoints of ticket 01: PAPER sends on the click, LIVE opens the confirmation (`DialogBackdrop`, PAPER / LIVE badge, what will be done, `Yes, … on LIVE` as the second step). A refusal shows its reason as a notice; an IB rejection is pinned in the top bar. When the shortcut can't arm (no holding, wrong chart, past session) it says why.

**Blocked by:** 01, 02

**Status:** done

- [x] The three shortcuts arm the right kind and appear in the help
- [x] They don't clash with Ctrl+L/S/C/P, the Alt shortcuts already taken, or the typed ticker and interval
- [x] PAPER sends on the click; LIVE confirms with a second step; Escape or a click outside cancels without sending
- [x] Refusals and IB rejections are shown; the order lines refresh after the call
- [x] vitest for the shortcuts' matching
