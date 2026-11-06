# 06: Refresh everything when settings are saved

**What to build:** Saving settings changes what's on screen at once, with no browser refresh or TradeKit restart. See "Aplicación inmediata" in spec 24 (this supersedes "next cycle / next market open / next load" of ticket 05 and the line of ADR 0005's consequences about them). Backend: an applied change that alters the effective `Config` refreshes each affected consumer (a new GEX cycle now, liquidity streams reopened with the new rows and sampling, the candles cache's cover dropped so the next load brings the new history, the strike windows forgotten), and sends a `settings` message over `/ws` to every client. Frontend: on that message, and after an accepted Save with changed effective settings, `comebacks` goes up so each chart reloads its candles, session, profile and liquidity, keeping what is on screen while it loads.

**Blocked by:** None (01-05 are merged)

**Status:** ready-for-agent

- [ ] Changing candle history sessions and saving shows the new number of sessions without refreshing
- [ ] Changing depth rows or sample seconds reopens the open streams with the new values (market open)
- [ ] Changing a GEX setting or the recorded tickers starts a cycle now
- [ ] A set equal to the one in force, or a change of only the log level, refreshes nothing
- [ ] Other connected pages also reload on the `settings` message
- [ ] pytest with the fake IB and injected `now` / `sleep`; vitest for the frontend's decision
- [ ] CLAUDE.md and ADR 0005's consequences updated
