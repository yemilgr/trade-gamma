# 01: Quote the expirations one at a time

**What to build:** with `OPT_STAGE_EXPIRATIONS` on (settings table, off by default), `Orders._plan_option` quotes the nearest expiration's candidates first (`_quotes` with the same `qualifies` early cut); if `rank` finds one, it is chosen; otherwise the next expiration's candidates are quoted and ranked. The pick remembered (spec 48 ticket 04), the manual `chain` and a `con_id` request are unchanged. The refusal's tally covers every contract quoted.

**Blocked by:** a measurement with the market open (spec 48 ticket 01's log): drop the ticket if `quotes` is already fast.

**Status:** wontfix

- [ ] Off: the same 20 lines and the best of both expirations, as today
- [ ] On, the first expiration has a qualifying contract: only its lines are requested (fake `IB` counts `reqMktData`) and it is chosen even if the second would rank better
- [ ] On, none of the first qualifies: the second's lines are requested and ranked
- [ ] On, none of either qualifies: the refusal tallies both
- [ ] With `OPT_ALLOW_0DTE` false it has nothing to stage (one expiration)
- [ ] The new setting is in the settings table, `.env.example` and `docs/ARCHITECTURE.md`

## Comments

Not built (2026-12-15): the user doesn't need it. The measurement it waited for was never taken. Reopen it if choosing an option's contract feels slow.
