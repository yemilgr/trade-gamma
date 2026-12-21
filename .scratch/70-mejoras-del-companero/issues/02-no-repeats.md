# 02: The companion doesn't repeat itself

**What to build:** the briefing tells the model what it already said and what the user did since, and the backend folds a recommendation that repeats the last one of the ticker into the existing card instead of a new row, without announcing it again. Spec: [../spec.md](../spec.md), *No repetir*.

**Blocked by:** 01

Status: resolved

- [x] `previous_recommendations` gains each one's holding and how many times it was repeated
- [x] The briefing carries the ticker's executions since the oldest of those (time, buy or sell, contract, price; no quantity)
- [x] The instructions say what to do with them: don't repeat advice that still stands, don't change it without a rule
- [x] A repeat: same action, rule and holding (or none, for entries) as the ticker's last recommendation, with no execution of the ticker since. The price moving doesn't count
- [x] A repeat updates the existing row and card: a count, the last time (`CLOSE ×9 since 09:42`), the last `why`; the journal still measures it from the first time, with its prices; the call's row notes it
- [x] An execution of the ticker breaks the chain
- [x] Voice, popup and notification only for a new card; a repeat only updates the card in the panel; two clients see the same card updated
- [x] pytest (what is and isn't a repeat, the chain broken by an execution) and vitest (the card updated in place, nothing read aloud)
- [x] Docs: `docs/ARCHITECTURE.md` for the modules touched, and `CLAUDE.md`'s test list if a module with tests is added

## Answer

The backend adds the ticker's `executions` to each briefing (from the `fill` table) and records each answer inside the one-at-a-time lock, folding a repeat into its row (`times`, `last_time`, last `why`; the call's row has `repeated`). The page updates the card in place (`×9 since 09:42`, `last 10:12`) and announces nothing.

- The model now says which `holding` (its `contract`) a Take partial, Close or Move stop is about; the backend fills it in when there is only one.
- "The ticker's last recommendation" is taken per holding (entries, per no holding), and as the whole of the last answer about it: otherwise the advice on two holdings, or a Take partial with a Move stop, would alternate and never fold.
- A call that only repeats has no card of its own, so the day's calls count it among the silent ones.
- Not checked with the real model or an open market.
