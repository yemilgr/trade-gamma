# 07: Simple view preferences onto prefs

**What to build:** move `interval.ts`, `recents.ts`, `indicatorLayers.ts`, `gexLayers.ts`, `layers.ts` (liquidity) and `theme.ts` from `localStorage` to `prefs`, keeping their `load*/save*` signatures and validation. `theme` keeps `trade-gamma.theme` in `localStorage` as the boot cache for `index.html` and writes through to the backend; on load the backend value corrects the cache and the applied theme. A remote change re-renders (subscribe).

**Blocked by:** 05, 06

**Status:** resolved

- [ ] Each module reads and writes through `prefs`; no direct `localStorage` left, except the theme's cache
- [ ] Change in one client shows in another open client
- [ ] Clearing site data and reloading restores all of them
- [ ] Theme: no flash when the cache is there; if cleared, a brief default theme then the backend's, no data lost
- [ ] The theme ids in `theme.ts` and `index.html` still match (existing test)
- [ ] Existing vitest files adapted and green

## Notes

`interval`, `recents`, `indicators`, `gex-layers`, `liquidity-layers` and `theme` read and write `prefs`; their keys are in `MOVED`. The theme's `localStorage` copy (`trade-gamma.theme`) is written by `saveTheme`, by the remote handler and at the page start (`prefsBoot`), from the backend's value. `prefs.set` does nothing for a value the cache already holds and `prefs.subscribeRemote` reports only changes that didn't come from this page, which `App` lays in its state: that is what stops two pages echoing each other. Module tests use `prefsTestStorage.ts`, which lays old-format strings into `prefs` and mirrors writes back.
