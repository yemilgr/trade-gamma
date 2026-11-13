# 08: Layout, account drawer, watchlist panel, toasts onto prefs

**What to build:** move `layout.ts` (with its `version`), `account.ts` (`loadDrawer/saveDrawer`), `watchlist.ts` (sidebar open and width only) and `toasts.ts` to `prefs`. Resizing the layout's dividers or the drawer must not send a request per pixel (the prefs debounce covers it). A remote `layout` change must not clobber a drag in progress on this client.

**Blocked by:** 05, 06

**Status:** ready-for-agent

- [ ] No direct `localStorage` left in these modules
- [ ] Dragging a divider sends one PUT after the drag settles
- [ ] A remote layout change arriving mid-drag is applied after the drag ends
- [ ] Reload restores layout, drawer and sidebar from the backend
- [ ] vitest adapted and green
