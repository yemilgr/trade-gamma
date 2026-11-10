# 04: Docs and PAPER check

**What to build:** update `docs/ARCHITECTURE.md` (the closing / order lines / shortcuts entries) and `CLAUDE.md` (the vitest list and the order-bar mention), tick `TODO.md`, and add the follow-up for cancelling a loose protective order from its pill. Then check the assumptions of the spec in PAPER with TWS and write down what IB did.

**Blocked by:** 01, 02, 03

**Status:** docs done; the PAPER checks need TWS and are still open

- [x] `ARCHITECTURE.md` and `CLAUDE.md` describe the new modules and shortcuts
- [x] `TODO.md` has the feature (to be ticked once PAPER is checked) and the × to cancel as a new item
- [ ] PAPER: IB accepts a `TRAIL` on options
- [ ] PAPER: a loose `STP` and `LMT` in one OCA group cancel each other
- [ ] PAPER: replacing a stop by a trail, and back, never leaves two live
- [ ] PAPER: the default trigger method on options behaves as expected
- [ ] ADR 0010's consequences are corrected with what PAPER showed
