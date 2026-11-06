# 07: IB rejections, shortcuts help and documentation

**What to build:** A later rejection from IB (margin, etc.) of an order this app sent arrives as a fixed notice in the top bar, in English, until dismissed. The four shortcuts and the Settings entries show in the shortcuts help (`ShortcutsHelp.tsx`, `aria-keyshortcuts`). Update `CLAUDE.md` (architecture entries for the order path, the dialog, the settings and the guard) and `README`-level docs if any; confirm `GLOSSARY.md` and ADR 0006 match what shipped. Note which IB error codes were checked against TWS and which are still guesses.

**Blocked by:** 03, 04, 06

**Status:** needs-triage

- [ ] An IB rejection of our order shows in the top bar and can be dismissed
- [ ] The help lists Ctrl+L, Ctrl+S, Ctrl+C and Ctrl+P
- [ ] CLAUDE.md, GLOSSARY.md and ADR 0006 agree with the code
- [ ] vitest for the notice's model
