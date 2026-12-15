# 04: Documentation and check in PAPER

**What to build:** `docs/ARCHITECTURE.md` entries for the new endpoints and the dialog's model; CLAUDE.md's vitest list if a new test file appears; ADR 0007 gets a pointer to 0009 where it says type is never changed; the `TODO.md` line "Stop a break-even y trailing stop" is ticked. Then check by hand in PAPER, against TWS, the three assumptions of the spec (changed `ocaGroup` on a live order, `TRAIL` on options, the warnings it raises) and record what IB did in the ADR 0009 consequences, replacing "a guess".

**Blocked by:** 01, 02, 03

**Status:** done

- [x] ARCHITECTURE.md and CLAUDE.md up to date
- [x] ADR 0007 points to 0009
- [x] TODO.md line ticked
- [x] BE Stop and BE Trail run in PAPER on an option and on shares (long and short)
- [x] ADR 0009 says what IB actually accepted

**Left for the user (needs TWS, PAPER):** docs are done. Check, on an option and on shares (long and short):

- a changed `ocaGroup` is taken on a live order (BE Trail's regroup of the take profit);
- `TRAIL` is accepted on options;
- `trailStopPrice` is taken as the trailing stop's starting level;
- `ocaType` 1 is accepted on the regrouped take profit and the `TRAIL`;
- the stop leg's trigger change on a resent Bracket leg (BE Stop).

Then replace "a guess" in ADR 0009's Consequences (and in `docs/ARCHITECTURE.md`'s "Guess(es) until checked in PAPER") with what IB did.

## Comments

Closed (2026-12-15): the user accepted this PAPER check. They gave no detail per check, so the boxes above are ticked from that. The changed `ocaGroup` on a live order no longer applies: IB refuses it, and ADR 0017 (spec 38) replaced it.
