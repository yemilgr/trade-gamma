# 05: Cancelling a waiting entry whose plan is spoiled

**What to build:** the backend cancels a waiting entry when the price reaches its stop or its target first, and all of them when the Daily Loss Limit is reached, with no page open. Spec: [../spec.md](../spec.md), "Mientras espera".

**Blocked by:** 02, 03, 04

**Status:** done

- [x] The price goes through `Level1Lines`, for each underlying with an entry waiting and only while there is one
- [x] The levels are read from the live orders, so a dragged leg counts at its new price
- [x] An option sent without a target is still cancelled at the drawing's: the entry has to keep it somewhere
- [x] An entry partly filled is never cancelled; one that fills while being cancelled is no error
- [x] At the Daily Loss Limit no order that protects a holding is touched
- [x] After a restart or a reconnection it goes on, by the price then
- [x] Only the app's own waiting entries, of the connected account
- [x] Each cancel is told to the page with its reason; an entry that expires isn't shown as a rejection

## Comments

- Every option's waiting entry carries its target in the stop's order (ticket 04), and one that comes back with a condition lost is never sent: there is no option without a target to keep elsewhere.
- The price counts in any session, the pre-market too (the spec's "the price touches the stop or the target").
- IB's codes for a cancel of an order already filled (161, 10147, 10148) are guesses until ticket 09.
- A price is judged only once the line is quoted (an index's by its last): a first tick can be another session's last.
- If IB drops between a cancel and its answer, the cancel is asked again if the entry is still there; if the cancel had taken effect, the page isn't told.
