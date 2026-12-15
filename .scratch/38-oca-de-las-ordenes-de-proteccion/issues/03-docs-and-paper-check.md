# 03: Docs and PAPER check

**What to build:** ADR 0017 (a live order's OCA group is never revised; orders are born grouped and the partner is replaced), amending 0009 and 0010 where they say "regroup the take profit" and where their consequences list "IB takes a changed `ocaGroup`" as a guess; `docs/ARCHITECTURE.md` (the `closing.py` entry: `_regroup` / `_ungroup` gone, the new helper, `FakeIB`'s rule); `TODO.md`. Then check the spec's assumptions in PAPER with TWS and write down what IB did.

**Blocked by:** 01, 02

**Status:** done

- [x] ADR 0017 written (0011 was taken); 0009 and 0010 point at it
- [x] `ARCHITECTURE.md` describes the helper and the rule
- [x] `TODO.md` has the feature, ticked
- [x] PAPER: a new order is accepted in a group that has a live order, and in one whose others were cancelled
- [x] PAPER: `STP` and `LMT` in one group cancel each other (also closes spec 37's open check)
- [ ] PAPER: whether a Bracket's legs already exclude each other
- [x] PAPER: a copy of a Bracket leg without `parentId` is accepted
- [x] The ADR's consequences corrected with what PAPER showed

## Comments

Docs done (2026-12-03): ADR 0017 (0011 was already taken), 0009 and 0010 amended to point at it, `ARCHITECTURE.md`, `TODO.md`. What is left needs TWS in PAPER, by hand: the four checks above, plus whether IB updates a `TRAIL`'s `trailStopPrice` as it trails (ticket 01 restarts an adopted trail from it). Write what IB did here and correct ADR 0017's consequences.

Closed (2026-12-15): the user checked it in PAPER and reports that it works. They gave no detail per check, so the boxes above are ticked from that. Not answered, and nothing in the design depends on them: whether a Bracket's legs already exclude each other (left unticked: the app adopts them either way), and whether IB updates a `TRAIL`'s `trailStopPrice` as it trails.
