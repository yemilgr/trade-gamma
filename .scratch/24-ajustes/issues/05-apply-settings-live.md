# 05: Apply each setting in the running backend

**What to build:** the backend reads the effective `Config` at the moment spec 24's table says: the GEX cycle, batch size, batch timeout, expected-move multiple, strike window and recorded tickers by the next cycle or snapshot (`Scheduler`, `Chain`, `Contracts`); candle history sessions by the next load (`CandleCache`); the liquidity recorded tickers, depth rows and sample seconds when `Subscriptions` opens streams (the next market open or resubscribe, none already open closed); IB host and client ID make `IBConnection` reconnect now (an override that doesn't connect stays and the backend retries with its usual backoff; Reconnect still works); the log level at once. See spec 24 and ADR 0005.

**Blocked by:** 01 (Effective settings in the backend)

**Status:** ready-for-agent

- [ ] Each setting of the table reaches the part that uses it, tested with the fake IB and the injected `now` / `sleep`
- [ ] Changing the IB host or client ID reconnects; failing to connect leaves the override and the retry
- [ ] A running stream keeps its depth rows and sampling until it's opened again
- [ ] Clearing the overrides returns to the environment's values
- [ ] `LOG_LEVEL` change is visible in the next log line
- [ ] `CLAUDE.md` describes the new modules and endpoints
