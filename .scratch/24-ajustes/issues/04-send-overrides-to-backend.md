# 04: Send the overrides to the backend

**What to build:** `App` sends the whole set of overrides with `PUT /api/settings` each time `/ws` connects (even empty) and each time **Save** is pressed, through a queue like `DrawingsQueue` (`SettingsQueue`: of the changes, only the last waits). With the backend down, **Save** still stores them and the top bar shows "settings not applied" until they're sent, retried when the backend is back. A 422 stores nothing and shows the error under its field. See spec 24 and ADR 0005.

**Blocked by:** 01 (Effective settings in the backend), 03 (The Settings dialog)

**Status:** ready-for-agent

- [ ] Opening the page sends the kept overrides once `/ws` connects, empty set included
- [ ] Saving with the backend down: stored, "settings not applied" shown, sent on reconnect
- [ ] A 4xx refusal for good is not retried and its field shows the error; a 5xx or no backend is retried
- [ ] Two quick saves send only the last
- [ ] vitest for the queue
