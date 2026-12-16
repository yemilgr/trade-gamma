# 02: The pending Open's model

**What to build:** the pure model of the spec's *Apertura pendiente* section in `frontend/src/pendingOpen.ts`, with vitest: starting legs, adding and removing one, dragging and snapping, the take profit following the stop with `ORDER_TP_R` until dragged, quantity and dollars during a drag, the wrong-side refusal, what the bar says, Transmit (PAPER / LIVE as spec 55), the request it makes (with `take_profit_price`, a field ticket 01 adds) and when it is discarded. Reuse `pendingBracket.ts`, `bracket.ts` and `openOrder.ts` rather than repeat them. No UI.

**Blocked by:** none

**Status:** done

## Comments

- The starting legs are the backend preview's (the settings'); only a dragged or added leg is typed in the request. Removable means added: a settings' leg stays unremovable after a drag.
- "The Risk sizes and the settings give no stop" is told by the caller (`needsStop`), since the backend refuses that preview. Ticket 03 has to work it out from the settings.
- Wrong side is measured against the entry (at it is wrong too), not the market's one-tick rule of a Bracket. No preview is asked while a leg is there.
- An added leg takes the Bracket's kept share distance; an Open doesn't write it (the spec doesn't ask).
- LIVE disarms as the pending Bracket (spec 55): an edited leg, a red leg, IB lost, a refused preview. A price move alone doesn't, though it can change the Risk's quantity.
- The failure notice is `Couldn't Open LONG SPY: …`, the dialog's title.
- `take_profit_price` is read from `OpenRequest` / `OpenPreview` (openOrder.ts), in from ticket 01.

