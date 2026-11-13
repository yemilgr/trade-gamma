# 09: Settings window on kept state

**What to build:** `settings.ts` stops using `localStorage` and the page's per-connection `PUT /api/settings`; it reads the overrides from `prefs` (key `settings`) and saves through `PUT /api/settings` (issue 04). The window keeps showing `env` vs `effective` and its reset targets. Remove the window's note that with no page connected the backend uses the environment alone.

**Blocked by:** 04, 05, 06

**Status:** ready-for-agent

- [ ] Saving applies live and persists across a backend restart with no page open
- [ ] The page no longer re-sends settings on `/ws` connect
- [ ] A settings change in one client shows in the other
- [ ] The 'settings not applied' top-bar notice still works with the backend down
- [ ] vitest adapted and green
