# 02: An entry of shares or futures at a price

**What to build:** the backend previews and places an Open of shares or of an index future that waits at a given price, with its stop and its take profit. No page yet. Spec: [../spec.md](../spec.md), "Órdenes" and "Reglas de riesgo".

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] `LMT` or `STP` by the side of the price, in both directions; the entry `DAY`, its legs GTC
- [ ] The quantity, the caps, the loss at the stop and the futures' margin are worked out from the drawn entry
- [ ] The settings' order type, stop loss and take profit don't count; a stop and a target are required
- [ ] Refused with the price past the stop or the target, or with the entry on another side than previewed
- [ ] Shares follow ADR 0026 in the pre-market and the post-market; a future is refused while closed
- [ ] The entry's `orderRef` carries the drawing's id; a second one for the same drawing is refused; `fills.py` still marks it as an Open
- [ ] A waiting entry counts as its holding in the opposite-direction rule, for every Open
- [ ] Without an entry price every Open is as before
