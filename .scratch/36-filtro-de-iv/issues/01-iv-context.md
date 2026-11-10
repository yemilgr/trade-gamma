# 01: `IvContext` and its cache

**What to build:** `backend/src/iv_context.py`: `IvContext(rank, ratio, iv, hv)` and `IvHistory.of(underlying)`. IV Rank from the last year's daily `OPTION_IMPLIED_VOLATILITY` bars (`(IV − min) / (max − min)`, 0 if max = min); IV / HV from the last `HISTORICAL_VOLATILITY` bar (none if HV <= 0). A measure without data is `None`. Requests go through `answers.answered` (30 s). Cache per underlying `conId`, TTL 1 hour, cleared when IB reconnects; simultaneous calls for one underlying share one request in flight.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] IV Rank and IV / HV computed from the bars, including max = min and HV <= 0
- [ ] Missing or unanswered history gives `None` for that measure, never raises
- [ ] Cached for an hour; cleared on reconnect; concurrent calls share one request
- [ ] pytest with the fake IB (`tests/conftest.py`)
