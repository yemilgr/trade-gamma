# 01: Resent orders keep everything

**What to build:** an order the app sends again (a partner adopted into a new OCA group, a leg shrunk by Close Half, a changed quantity, one put back after a failure) keeps its conditions and its reference. Today the copy made to send an order again drops both, and a conditional market sell without its condition sells at once. What counts as a holding's stop is decided in one place, so that a third kind can be added to it. Nothing the user sees changes. Spec: [../spec.md](../spec.md), "La orden"; ADR [0028](../../../docs/adr/0028-an-options-stop-can-watch-the-underlying.md).

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Every copy of an order that is sent again carries its conditions (and what IB needs with them) and its reference
- [ ] The copy has conditions of its own: changing them leaves the resting order as it was
- [ ] An order resent as a Close (the Close's reference) is still told from a take profit, and an Open's from its legs, so that the fill marks don't change
- [ ] Each place that asks whether a resting order is the holding's stop, trailing stop or take profit asks the same one
- [ ] pytest through the endpoints against the fake IB, with a conditional order resting on a holding: adopted beside a new take profit, shrunk, resized and put back, its condition is there each time
- [ ] The existing suites pass untouched
