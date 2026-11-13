# 05: Frontend prefs module and boot gate

**What to build:** `src/prefs.ts` as in the spec: one `GET /api/kept-state` before mount into a cache; sync `get/set/remove`; subscribers; debounced per-key write with this page's `client_id`; `kept_state` messages from `src/ws.ts` update the cache; failed writes show the "not saved" notice and retry on reconnect; an error screen with retry if the first read fails. Also a fake for vitest.

**Blocked by:** 01, 02

**Status:** resolved

- [ ] The app does not mount until the cache is filled
- [ ] `set` is visible to `get` at once; the backend gets one PUT per key per debounce window
- [ ] A remote `kept_state` message updates the cache and subscribers; this page's own writes are not echoed back
- [ ] With the backend down: change stays, notice shows, retried on reconnect
- [ ] vitest for the cache, the debounce, the retry queue and the ws handling
- [ ] Nothing else reads `localStorage` yet (issues 06–08 migrate the keys)

## Notes

`src/prefs.ts` (`KeptState`, the `prefs` singleton, `CLIENT_ID`, `prefs.seed(...)` for tests, which also stops it sending), `src/prefsBoot.ts` (`loadPrefs`, called by `main.tsx` before mount, retrying every 2 s with a notice), `ws.ts` (opens `/ws?client_id=`, hands `kept_state` to `prefs.hear`, `prefs.refresh()` on each open), `api.ts` (`fetchKeptState`, `keepState`, `forgetKeptState`), top bar notice `preferences not saved`. Not browser-tested against a live IB session; vitest + typecheck + lint green.
