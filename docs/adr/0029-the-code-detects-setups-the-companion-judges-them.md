# 29. The code detects the playbook's setups; the companion judges them

Date: 2026-12-20 · Status: accepted

## Context

The companion (spec 57, ADR 0024) was woken by every alert and asked to find the playbook's entries (E1–E4) in 60 raw candles, and to work out the entry, stop and target itself. Its journal showed a model that repeated itself and stayed silent without a trace; a spike with local models (spec 70) showed stops on the wrong side of the entry. Claude got the arithmetic right, but the rules are measurable: the playbook was rewritten (2026-12-19/20) with numbers for touching a level, the confirmation candle, the stop, the target and when a setup expires.

## Decision

- Detectors in the page, a pure TypeScript module beside `alerts.ts`, find E1–E4, apply N1 and N2 as filters and G1/G2/N3 as context, and work out the prices of a confirmed setup (entry, stop, target) and its invalidation by the playbook's formulas.
- A confirmed setup wakes the companion. The model accepts it, with a confidence and a reason, or rejects it; it never changes the prices.
- Level crossings, walls and RVOL stop waking the companion; they remain alerts for the user. The holdings' wakes stay, and an invalidated recommendation that backs a holding (S3) and S4's hour are added.
- A recommendation's invalidation is data (`{level, side}`), evaluated live by the page.
- The model may still propose an entry no detector confirmed, marked as such; a rule with no detector is still looked for by the model in the candles.

## Considered options

- **The model finds and prices setups (as before)**: no code per rule, but each crossing is a call, and every entry's prices depend on the model reading candles right.
- **Detectors only as hints** (the model still works out the prices): keeps the arithmetic errors this decision removes.
- **A rule language in the playbook** that the detectors read: the user could add detectors, but it is a language to design and keep; the fixed rules come first.
- **Detectors in the backend**: they would run without the page, but the page already has the levels, walls and drawings, and the companion only runs with the page open.

## Consequences

- A change to a rule's text doesn't change its detector: the playbook says which rules have one.
- The same detectors run, with no model, over every recorded session (spec 70's test bench), so the playbook's numbers can be measured before trusting them live.
- Far fewer automatic calls: only confirmed setups and the holdings' events.
- A smaller or local model may be enough to judge a setup it no longer has to find (spec 70, L3), to be measured again.
