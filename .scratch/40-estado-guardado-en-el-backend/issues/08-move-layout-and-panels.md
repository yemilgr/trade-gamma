# 08: Layout, account drawer, watchlist panel, toasts onto prefs

**What to build:** move `layout.ts` (with its `version`), `account.ts` (`loadDrawer/saveDrawer`), `watchlist.ts` (sidebar open and width only) and `toasts.ts` to `prefs`. Resizing the layout's dividers or the drawer must not send a request per pixel (the prefs debounce covers it). A remote `layout` change must not clobber a drag in progress on this client.

**Blocked by:** 05, 06

**Status:** resolved

- [ ] No direct `localStorage` left in these modules
- [ ] Dragging a divider sends one PUT after the drag settles
- [ ] A remote layout change arriving mid-drag is applied after the drag ends
- [ ] Reload restores layout, drawer and sidebar from the backend
- [ ] vitest adapted and green

## Notes

`layout`, `account` (the drawer), `watchlist` (the sidebar) and `toasts` read and write `prefs`; their keys are in `MOVED`. Deviation from the third criterion: a remote change to a key that waits to be sent here is not applied afterwards, it is dropped (`prefs.hear`), because this page's value is newer and is what the backend ends with (last write wins, ADR 0013). A drag therefore is never clobbered, and one PUT is sent after it settles (debounce, `prefs.test.ts`).
