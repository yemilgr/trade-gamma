# 10: Architecture, CLAUDE.md and leftovers

**What to build:** update `docs/ARCHITECTURE.md` entries (`store.py`, `api.py`, `settings.py`, `prefs.ts`, each migrated module), `CLAUDE.md` (the `npm test` list and any `localStorage` mention), `docs/SPEC.md` references to `localStorage` if any. Grep the repo for leftover `trade-gamma.` `localStorage` keys and for the old 'in the browser' wording in the settings window and glossary.

**Blocked by:** 07, 08, 09

**Status:** ready-for-agent

- [ ] `grep -rn localStorage frontend/src` finds only `prefs.ts`'s migration and the theme's boot cache
- [ ] The docs describe the new flow and nothing still says preferences live in the browser
