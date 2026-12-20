# 02: The companion doesn't repeat itself

**What to build:** the briefing tells the model what it already said and what the user did since, and the backend folds a recommendation that repeats the last one of the ticker into the existing card instead of a new row, without announcing it again. Spec: [../spec.md](../spec.md), *No repetir*.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] `previous_recommendations` gains each one's holding and how many times it was repeated
- [ ] The briefing carries the ticker's executions since the oldest of those (time, buy or sell, contract, price; no quantity)
- [ ] The instructions say what to do with them: don't repeat advice that still stands, don't change it without a rule
- [ ] A repeat: same action, rule and holding (or none, for entries) as the ticker's last recommendation, with no execution of the ticker since. The price moving doesn't count
- [ ] A repeat updates the existing row and card: a count, the last time (`CLOSE ×9 since 09:42`), the last `why`; the journal still measures it from the first time, with its prices; the call's row notes it
- [ ] An execution of the ticker breaks the chain
- [ ] Voice, popup and notification only for a new card; a repeat only updates the card in the panel; two clients see the same card updated
- [ ] pytest (what is and isn't a repeat, the chain broken by an execution) and vitest (the card updated in place, nothing read aloud)
- [ ] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added
