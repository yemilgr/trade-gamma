# 06: One-time import of localStorage

**What to build:** in the boot gate of issue 05, for each of the eleven `trade-gamma.*` keys present in `localStorage`: if the backend has no value for it, `PUT` it (parsed JSON; `theme` and `interval` are plain strings, wrap or store as JSON strings consistently with their modules); then remove the local copy, except `trade-gamma.theme`, which stays as the boot cache. Backend values always win.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Fresh backend + a populated `localStorage`: every key lands in the backend and is removed locally
- [ ] Backend already holds a key: local copy is dropped, backend value kept
- [ ] An unparsable local value is dropped, not imported
- [ ] The import happens before the modules read their state, so nothing flashes
- [ ] vitest
