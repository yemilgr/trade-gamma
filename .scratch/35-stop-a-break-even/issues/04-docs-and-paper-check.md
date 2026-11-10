# 04: Documentation and check in PAPER

**What to build:** `docs/ARCHITECTURE.md` entries for the new endpoints and the dialog's model; CLAUDE.md's vitest list if a new test file appears; ADR 0007 gets a pointer to 0009 where it says type is never changed; the `TODO.md` line "Stop a break-even y trailing stop" is ticked. Then check by hand in PAPER, against TWS, the three assumptions of the spec (changed `ocaGroup` on a live order, `TRAIL` on options, the warnings it raises) and record what IB did in the ADR 0009 consequences, replacing "a guess".

**Blocked by:** 01, 02, 03

**Status:** ready-for-agent

- [ ] ARCHITECTURE.md and CLAUDE.md up to date
- [ ] ADR 0007 points to 0009
- [ ] TODO.md line ticked
- [ ] BE Stop and BE Trail run in PAPER on an option and on shares (long and short)
- [ ] ADR 0009 says what IB actually accepted
