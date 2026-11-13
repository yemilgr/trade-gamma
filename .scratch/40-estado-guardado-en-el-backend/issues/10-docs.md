# 10: Architecture, CLAUDE.md and leftovers

**What to build:** update `docs/ARCHITECTURE.md` entries (`store.py`, `api.py`, `settings.py`, `prefs.ts`, each migrated module), `CLAUDE.md` (the `npm test` list and any `localStorage` mention), `docs/SPEC.md` references to `localStorage` if any. Grep the repo for leftover `trade-gamma.` `localStorage` keys and for the old 'in the browser' wording in the settings window and glossary.

**Blocked by:** 07, 08, 09

**Status:** resolved

- [ ] `grep -rn localStorage frontend/src` finds only `prefs.ts`'s migration and the theme's boot cache
- [ ] The docs describe the new flow and nothing still says preferences live in the browser

## Notes

`docs/ARCHITECTURE.md`: new entries for `kept_state.py` and for `prefs.ts` / `prefsBoot.ts` / `prefsMigration.ts` / `prefsTestStorage.ts`; the entries of `settings.py`, `settings.ts`, the toasts, interval, layout, drawer, sidebar, indicators, recents and theme now say where they keep their state. `CLAUDE.md`'s test list has the new modules. `docs/SPEC.md` (Spanish) says *Estado guardado* where it said `localStorage`, but for the theme's copy. The ADRs are left as they were written, with the notes of 0013. `grep -rn localStorage frontend/src` finds only `prefsBoot.ts`, `prefsMigration.ts`, the theme's copy in `theme.ts` and comments.
