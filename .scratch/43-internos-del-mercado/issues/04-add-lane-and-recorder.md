# 04: ADD as a lane, with the recorder

**What to build:** an **ADD** switch in the Internals group. ADD is NYSE advancing issues minus declining issues. IB documents `AD-NYSE` as sending advancing in `bid` and declining in `ask`, so ADD is their difference. IB has no history for it, so the backend records a sample every 5 s into SQLite while it is connected with the market open and SPY or QQQ loaded by some client (not when the switch is turned on), keeps only the current session, and leaves a gap on a drop. The lane shows one point per candle (the last sample of each), a line at 0, the value on the axis titled `ADD`, and a note that the series starts when the recording did. **Built against IB's documented fields and unverified: with the user's current subscription `AD-NYSE` sends no `bid` or `ask`**; ticket 08 verifies it.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] The ADD switch (rules as TICK's, tooltip "NYSE ADD: advancing minus declining issues") and its lane with a line at 0.
- [ ] A recorder that stores a sample every 5 s in the `Store`, in a background task like the book's samples; it starts with the market open and SPY or QQQ loaded, stops outside the regular session, keeps only the current session, and a store failure (`OSError`, `sqlite3.Error`) is a WARNING.
- [ ] A drop leaves a gap, not interpolation; the lane notes that the series starts when the recording did.
- [ ] With no `bid` or `ask` (what IB sends today) the line records nothing and the lane says "no data from IB" (the general notice is ticket 07's; here the lane must not crash or draw zeros).
- [ ] Tests with a fake `IB` that sends `bid`/`ask` as documented: samples per 5 s, start and stop conditions, the gap, the per-candle point, the WARNING on a store failure.
