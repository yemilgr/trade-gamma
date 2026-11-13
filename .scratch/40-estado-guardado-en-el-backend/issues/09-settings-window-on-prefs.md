# 09: Settings window on kept state

**What to build:** `settings.ts` stops using `localStorage` and the page's per-connection `PUT /api/settings`; it reads the overrides from `prefs` (key `settings`) and saves through `PUT /api/settings` (issue 04). The window keeps showing `env` vs `effective` and its reset targets. Remove the window's note that with no page connected the backend uses the environment alone.

**Blocked by:** 04, 05, 06

**Status:** resolved

- [ ] Saving applies live and persists across a backend restart with no page open
- [ ] The page no longer re-sends settings on `/ws` connect
- [ ] A settings change in one client shows in the other
- [ ] The 'settings not applied' top-bar notice still works with the backend down
- [ ] vitest adapted and green

## Notes

`settings.ts` reads the `settings` row through `prefs`: `loadSettings`, `saveSettings` (leaves it waiting, for a backend that is down) and `adoptSettings` (`prefs.adopt`: laid in the cache, nothing sent). `App.saveOverrides` still sends `PUT /api/settings?client_id=` first, through `SettingsQueue`, so a 422 goes back to the dialog; on success it adopts the value, with the backend down it saves it and `prefs` sends it through `PUT /api/kept-state/settings` when the backend is back. The per-connection resend is gone; each `/ws` connect only asks the trading limits again. `settings not applied` shows while `prefs` holds the `settings` key unsent. A `settings` change by another client arrives as a `kept_state` message and updates the state. `MOVED` now holds all eleven keys. Dialog text: `Saved in the backend, which uses it from startup, with no page open.`
