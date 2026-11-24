# 03: End the quote wait when what can qualify has arrived

**What to build:** `Orders._quotes` no longer waits for every line to be `_sent` or for `QUOTE_SECONDS`. For the automatic choice it returns as soon as every line is *decided*: it has sent quote, volume and greeks, or it already can't qualify (a quote and volume under `OPT_MIN_VOLUME`, or a quote whose spread fails the filters whatever else arrives), and also once at least one contract qualifies and no line has changed for a short quiet period (`QUOTE_QUIET_SECONDS`, 0.3 s). `QUOTE_SECONDS` stays as the ceiling. `chain` (manual) keeps waiting for all lines, as today.

**Blocked by:** 02 (fewer, relevant lines make "decided" meaningful)

**Status:** needs-triage

- [x] With the fake `IB`, a line that never sends volume/greeks no longer holds the choice up to 3 s once the others are decided
- [x] A contract that would qualify but whose greeks are late is not dropped if they arrive inside the quiet period
- [x] The choice with all lines arriving is the same as before (same `rank` input)
- [x] The timeout path still returns what arrived; lines opened here are cancelled in every exit, including cancellation of the request
- [x] Lines already streaming by the `Chain` are still read as they are, never requested or cancelled
- [x] `docs/ARCHITECTURE.md` updated

## Notes

Don't change `reject_reason` or `rank`: reuse `reject_reason` with the partial data to decide "can't qualify", only for rules that can't be reversed by a later tick (volume only grows, so a low volume is *not* final: treat only missing-quote-after-grace and spread as final, and volume only after the quiet period). Decide the exact predicate with the ticket 01 numbers.

## Resolution

`_decided` (all sent, or a bid/ask of 0 or less: no quote, no greeks) plus a quiet period of `QUOTE_QUIET_SECONDS` = 0.3 s once a contract passes `reject_reason`. A low volume is never final, so it only ends through the quiet period. Tune the constant with ticket 01's log.
