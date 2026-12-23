# 09: Final check in PAPER

**What to build:** nothing: the user checks in PAPER what the tests can't, before LIVE, and the docs are brought up to date. Spec: [../spec.md](../spec.md).

**Blocked by:** 06, 07, 08

**Status:** ready-for-human

- [ ] A share, a call and a put, long and short where it applies, in every mode: the line matches the order in TWS
- [ ] Live moves for several minutes in a fast market: IB takes the changes with no rejection or pacing error
- [ ] The same on an Underlying stop's condition
- [ ] The stop fills, and the take profit beside it is cancelled
- [ ] The app restarted, IB disconnected, and the stop moved in TWS meanwhile
- [ ] Partial close, quantity changed and take profit added with a trail active
- [ ] Pre-market and after hours with shares
- [ ] `Hand to IB`, and whether its line follows IB's own moves
- [ ] `docs/ARCHITECTURE.md`, `CLAUDE.md`, `README.md` and the shortcuts' help say what was built; ADR 0034's status and its "not checked" list are updated
