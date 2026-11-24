# 01: Log how long each stage of an option plan takes

**What to build:** `Orders._plan_option` logs at DEBUG (visible in the backend logs panel) one line per plan with the durations of its stages: spot, session + window of contracts (`contracts.options`, and whether it came from the cache), `_quotes` (contracts requested, lines already streaming, lines that had sent everything when it returned, whether it ended by timeout) and `rank`. `chain` logs the same. Nothing changes in behaviour.

**Blocked by:** none

**Status:** needs-triage

- [x] One DEBUG line per `preview`, `place` and `chain` of an option with the stage durations and the counts above
- [x] No log line carries the account number or balances
- [x] Tests with the fake `IB` check the line's fields (stage names, counts), not the durations' values
- [x] `docs/ARCHITECTURE.md` entry of `orders.py` mentions it

## Notes

Use `time.monotonic()`. Purpose: have real before/after numbers for tickets 02 to 04 and for spec 49 against a paper account.
