# 01: Order timing log

**What to build:** say in the backend log where an order's time goes, so that every later ticket can be checked against numbers. One DEBUG line per Open, Close and protective order, in the logs panel, with the stages in seconds: request received, plan done, queued in the client (messages waiting ahead when it was sent), sent, first status from IB (`PreSubmitted` / `Submitted`). Also log (INFO) when the client starts and stops throttling, with the number of messages queued and how long it lasted. Spec: [../spec.md](../spec.md), user story 10.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] A `_Timing`-style helper (`orders.py` has one for option plans) shared by `Orders` and the closer, one line per order: `Open AAPL long: plan=0.210s queued=12 sent=0.004s ack=0.090s (total 0.31s)`
- [ ] The client's `throttleStart` / `throttleEnd` events logged: `Throttling IB requests: 87 queued` / `Stopped throttling after 1.9 s`
- [ ] Nothing at INFO per order that wasn't there; no change of behaviour
- [ ] pytest with the fake `ib_async.IB` (`tests/conftest.py`): the line has every stage; a throttled send reports its queue
- [ ] Docs: `docs/ARCHITECTURE.md` (orders, closing)
