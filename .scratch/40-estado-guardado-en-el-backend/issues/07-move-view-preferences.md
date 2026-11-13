# 07: Simple view preferences onto prefs

**What to build:** move `interval.ts`, `recents.ts`, `indicatorLayers.ts`, `gexLayers.ts`, `layers.ts` (liquidity) and `theme.ts` from `localStorage` to `prefs`, keeping their `load*/save*` signatures and validation. `theme` keeps `trade-gamma.theme` in `localStorage` as the boot cache for `index.html` and writes through to the backend; on load the backend value corrects the cache and the applied theme. A remote change re-renders (subscribe).

**Blocked by:** 05, 06

**Status:** ready-for-agent

- [ ] Each module reads and writes through `prefs`; no direct `localStorage` left, except the theme's cache
- [ ] Change in one client shows in another open client
- [ ] Clearing site data and reloading restores all of them
- [ ] Theme: no flash when the cache is there; if cleared, a brief default theme then the backend's, no data lost
- [ ] The theme ids in `theme.ts` and `index.html` still match (existing test)
- [ ] Existing vitest files adapted and green
