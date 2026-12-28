# 08: The lines of a waiting entry

**What to build:** the entry, stop and target of a waiting entry are drawn on the ticker's chart, dragged and cancelled there, an option's too. Spec: [../spec.md](../spec.md), "Líneas".

**Blocked by:** 04, 06, 07

**Status:** ready-for-agent

- [ ] An option's lines name its contract; its stop and target are two lines of one order
- [ ] The entry can't be dragged across the live price, its stop or its target; the backend refuses it too
- [ ] A drag changes only that price, never the quantity
- [ ] Cancelling the entry's line cancels the whole Open; the target's, once the option is held, takes out only the target
- [ ] The drawing and the lines can be told apart where they coincide
- [ ] `docs/ARCHITECTURE.md`, `docs/SPEC.md` and `CLAUDE.md` are up to date
