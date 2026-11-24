# 05: Docs for the faster option opening

**What to build:** `docs/ARCHITECTURE.md` entries of `orders.py`, `options.py`, settings and the Open dialog describe the OTM-only auto selection, the 10-strikes default, the quote wait's exit and the preview's remembered pick; `CLAUDE.md` only if a gotcha is added; a line in `GLOSSARY.md` if **OTM candidates** or **Pick** become terms used in code or UI.

**Blocked by:** 02, 03, 04

**Status:** needs-triage

- [x] ARCHITECTURE entries read consistently with the code
- [x] No claim of the timings except those measured with ticket 01's log (none made)

## Resolution

`docs/ARCHITECTURE.md` was updated with each ticket (OTM candidates and 10 strikes, the quote wait's exit, the remembered pick). `GLOSSARY.md` needs nothing: *OTM*, *candidates* and *pick* are code-level words, not terms of the UI or the domain. `CLAUDE.md` adds no gotcha.
