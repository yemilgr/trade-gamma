# 04: PAPER check

**What to build:** with TWS in PAPER, place real stock Opens that exercise the spec and check that what IB holds matches what the dialog previewed. Write what happened in Comments.

**Blocked by:** 02, 03

**Status:** ready-for-human

- [ ] Open Long with a typed Stop price and a blank quantity, Risk on: quantity, SL and TP legs in TWS match the preview
- [ ] Open Short the same way (legs on the other side)
- [ ] A tight stop that the Budget caps: the preview and the log say so, and the quantity placed is the capped one
- [ ] Ctrl+Shift+L with Risk on and `Stop loss %` set: sized from the percent stop and sent at once; with no `Stop loss %`: refused and nothing sent
- [ ] A stop typed off the tick is placed on the tick and IB accepts the leg
- [ ] With `MKT`, note how far the fill was from the previewed entry (the loss at the stop is approximate)
