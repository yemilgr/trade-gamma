# 02: Trading settings

**What to build:** Six new settings in a **Trading** section of the Settings dialog and in `FIELDS` / `SETTINGS` (spec 24, ADR 0005): `ORDER_BUDGET_PERCENT`, `DAILY_LOSS_PERCENT`, `ORDER_TYPE`, `ORDER_SL_PERCENT`, `ORDER_TP_PERCENT`, `OPT_SELECTION`. Ranges and defaults in "Ajustes" of spec 25. `Config.from_env` reads them (unset or unparsable percents are `None`); `GET`/`PUT /api/settings` carry them; the trading code reads the effective `Config` at each order. No consumer needs a refresh on change.

**Blocked by:** None

**Status:** needs-triage

- [ ] The dialog shows the Trading section with the environment value as placeholder, Reset and notes
- [ ] Out-of-range overrides are a 422 with their field, and an invalid one blocks Save
- [ ] An empty override of an optional percent clears it; unset means disabled for SL/TP
- [ ] A change of only these fields refreshes no chart and sends no `settings` message that reloads them (`reloadsCharts`)
- [ ] pytest and vitest
- [ ] CLAUDE.md (`settings.py`, `settings.ts`, `config.py`) updated
