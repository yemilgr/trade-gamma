# 03: Docs and PAPER check

**What to build:** ADR 0011 (a live order's OCA group is never revised; orders are born grouped and the partner is replaced), amending 0009 and 0010 where they say "regroup the take profit" and where their consequences list "IB takes a changed `ocaGroup`" as a guess; `docs/ARCHITECTURE.md` (the `closing.py` entry: `_regroup` / `_ungroup` gone, the new helper, `FakeIB`'s rule); `TODO.md`. Then check the spec's assumptions in PAPER with TWS and write down what IB did.

**Blocked by:** 01, 02

**Status:** needs-triage

- [ ] ADR 0011 written; 0009 and 0010 point at it
- [ ] `ARCHITECTURE.md` describes the helper and the rule
- [ ] `TODO.md` has the feature, to be ticked once PAPER is checked
- [ ] PAPER: a new order is accepted in a group that has a live order, and in one whose others were cancelled
- [ ] PAPER: `STP` and `LMT` in one group cancel each other (also closes spec 37's open check)
- [ ] PAPER: whether a Bracket's legs already exclude each other
- [ ] PAPER: a copy of a Bracket leg without `parentId` is accepted
- [ ] The ADR's consequences corrected with what PAPER showed
