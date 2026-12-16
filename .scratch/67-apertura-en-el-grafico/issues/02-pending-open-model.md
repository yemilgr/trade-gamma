# 02: The pending Open's model

**What to build:** the pure model of the spec's *Apertura pendiente* section in `frontend/src/pendingOpen.ts`, with vitest: starting legs, adding and removing one, dragging and snapping, the take profit following the stop with `ORDER_TP_R` until dragged, quantity and dollars during a drag, the wrong-side refusal, what the bar says, Transmit (PAPER / LIVE as spec 55), the request it makes (with `take_profit_price`, a field ticket 01 adds) and when it is discarded. Reuse `pendingBracket.ts`, `bracket.ts` and `openOrder.ts` rather than repeat them. No UI.

**Blocked by:** none

**Status:** ready-for-agent
