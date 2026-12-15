# 08: Verify ADD and VOLD with real data

**What to build:** nothing new unless the check fails. Once the user has a subscription that delivers `AD-NYSE` and `VOL-NYSE` (on 2026-11-17 the NYSE Global Index Feed gave TICK and TRIN but no `bid` or `ask` for these two; IB's FAQ also names the *US Securities Snapshot and Futures Value Bundle*, and it is not known whether that one is needed), run the probe again with the market open, compare ADD and VOLD in the app with the values TWS shows, and fix tickets 04 and 05 if IB sends the fields differently from its docs (which field carries advancing and declining issues, up and down volume, whether the values are cumulative or per update, their sign and units).

**Blocked by:** 04, 05, and the user having the subscription

**Status:** wontfix

- [ ] The user has subscribed to whatever delivers `AD-NYSE` and `VOL-NYSE`, and says so.
- [ ] With the market open, the probe prints `bid` and `ask` for both indices.
- [ ] ADD and VOLD in the app match TWS's within a few seconds, during at least one session.
- [ ] If not, the mapping or the units are corrected in 04 and 05 with tests that reproduce what IB really sends.
- [ ] The spec's "unverified" notes and the glossary's "todavía no se muestra" are removed.

## Comments

Closed (2026-12-15) at the user's decision: ADD and VOLD left the app on 2026-11-19 with the rest of spec 43 (`ea3d19f`), so there is nothing in it to check. The question about IB's data is answered for the Market Internals Score in [65/01](../../65-puntuacion-de-internos/issues/01-comprobar-ad-y-vol.md): with the subscriptions in place, IB sends both, with advancing issues or up volume in `bid` and declining issues or down volume in `ask`, as its docs say.
