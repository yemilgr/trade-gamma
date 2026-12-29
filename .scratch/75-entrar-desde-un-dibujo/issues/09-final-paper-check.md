# 09: Final PAPER check

**What to build:** a check of the whole feature from the app, in PAPER. Spec: [../spec.md](../spec.md).

**Blocked by:** 05, 08

**Status:** ready-for-human

- [ ] Shares: a long and a short, each with the entry on both sides of the price
- [ ] An index future, by day and overnight
- [ ] A call and a put, each on both sides; the stop fires in one and the target in another
- [ ] The estimated premium and delta against those at the fill, written down
- [ ] The entry is cancelled at the stop and at the target, and at the Daily Loss Limit with a low one set
- [ ] With the option held, the cross on its target removes only the target: the order stays with its stop condition alone (checked in TWS), the app takes the change, and the stop still fires
- [ ] A restart with an entry waiting: its lines, its drawing's `waiting` and its cancelling go on
- [ ] The app closed: the entry fills and its stop is active at IB
- [ ] An entry left to expire at the end of the session leaves no order behind
- [ ] The two clicks of LIVE as they look on screen, with nothing sent
