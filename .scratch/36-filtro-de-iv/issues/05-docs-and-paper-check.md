# 05: Documentation and check in PAPER

**What to build:** `docs/ARCHITECTURE.md` entries for `iv_context.py`, `options.py`, `orders.py` and the settings; the glossary terms **IV Rank**, **IV / HV** and **Filtro de IV**; CLAUDE.md's vitest list if a new test file appears. Then check by hand in PAPER, against TWS, the assumptions of the spec: that both history types return daily bars for an ETF, a stock and an index (SPX, NDX); that they don't starve `candles.py` of historical-data requests; the error IB gives without the subscription; and whether 0.70 and 1.5 are sensible defaults. Record what IB did.

**Blocked by:** 01, 02, 03, 04

**Status:** ready-for-human

- [ ] ARCHITECTURE.md, GLOSSARY.md and CLAUDE.md up to date
- [ ] Both histories checked in PAPER on an ETF, a stock and an index
- [ ] What IB actually did recorded in the spec, replacing the assumptions
