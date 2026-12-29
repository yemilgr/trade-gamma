# 08: The lines of a waiting entry

**What to build:** the entry, stop and target of a waiting entry are drawn on the ticker's chart, dragged and cancelled there, an option's too. Spec: [../spec.md](../spec.md), "Líneas".

**Blocked by:** 04, 06, 07

**Status:** done

- [x] An option's lines name its contract; its stop and target are two lines of one order
- [x] The entry can't be dragged across the live price, its stop or its target; the backend refuses it too
- [x] A drag changes only that price, never the quantity
- [x] Cancelling the entry's line cancels the whole Open; the target's, once the option is held, takes out only the target
- [x] The drawing and the lines can be told apart where they coincide
- [x] `docs/ARCHITECTURE.md`, `docs/SPEC.md` and `CLAUDE.md` are up to date

## Comments

- Tried in the browser over the tests' fake IB: an option's three lines, a refused and a taken drag of the entry, the cancel dialog. Removing only the target wasn't tried there, and IB has never been sent that change: PAPER is ticket 09.
