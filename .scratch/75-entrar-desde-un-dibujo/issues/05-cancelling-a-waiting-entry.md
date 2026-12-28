# 05: Cancelling a waiting entry whose plan is spoiled

**What to build:** the backend cancels a waiting entry when the price reaches its stop or its target first, and all of them when the Daily Loss Limit is reached, with no page open. Spec: [../spec.md](../spec.md), "Mientras espera".

**Blocked by:** 02, 03, 04

**Status:** ready-for-agent

- [ ] The price goes through `Level1Lines`, for each underlying with an entry waiting and only while there is one
- [ ] The levels are read from the live orders, so a dragged leg counts at its new price
- [ ] An option sent without a target is still cancelled at the drawing's: the entry has to keep it somewhere
- [ ] An entry partly filled is never cancelled; one that fills while being cancelled is no error
- [ ] At the Daily Loss Limit no order that protects a holding is touched
- [ ] After a restart or a reconnection it goes on, by the price then
- [ ] Only the app's own waiting entries, of the connected account
- [ ] Each cancel is told to the page with its reason; an entry that expires isn't shown as a rejection
