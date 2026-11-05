# 04: Failure states of the quotes

**What to build:** the sidebar behaves under failure. IB down: prices turn grey and the sidebar says "stale: showing the last values heard" (the backend resends the last quotes as `stale` on `interrupt()` and opens the lines again on `resubscribe()`). A symbol IB refuses as not subscribed (error 354, typical of an index without data) shows `--` in Last and Chg with the tooltip "No market data subscription", without affecting the other rows. Backend down: the last known list stays visible and add/remove/reorder changes queue and retry, with "watchlist not saved" (spec 23).

**Blocked by:** 03 (Live quotes)

**Status:** ready-for-agent

- [ ] IB drop → grey prices and the stale notice; IB back → live again without reopening the sidebar
- [ ] A 354 on one symbol leaves the others live and that row `--` with its tooltip
- [ ] Backend gone and back: the list shows throughout and queued changes are saved in order
- [ ] Tests with the fake IB for stale and 354; vitest for the notices
