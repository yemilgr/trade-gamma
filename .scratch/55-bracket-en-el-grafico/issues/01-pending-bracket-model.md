# 01: The pending Bracket's model

**What to build:** the pure model of the spec's pending Bracket (sections *Iniciar*, *Bracket pendiente*, *Transmit*, *Backend*), with vitest: which legs it starts with, their starting prices, dragging and snapping, adding and removing a leg, percent and dollar result and the quantity they are for, the side refusal against a moving market, when it is discarded or a leg drops out, what the Transmit bar says, and which request Transmit makes (`/api/bracket` or `/api/protect`). Reuses from `bracket.ts` what the spec names; nothing is deleted yet (the dialog still uses it). No UI.

**Blocked by:** none

**Status:** done

## Comments

Model in `frontend/src/pendingBracket.ts`. Decided here:

- "The holding has a leg" is any live order of the account on the closing side, from any application: `STP`, `STP LMT`, `TRAIL`, `TRAIL LIMIT` are the stop, `LMT` the take profit; legs of an Open not filled don't count. At opening, a leg the preview reports counts too.
- A short option, a fractional holding or no market price refuse the pending Bracket in the page (the Bracket preview calls the first two eligible).
- While sending, the account neither drops legs nor discards: a refused order shows there for a moment. It applies on `sendFailed`.
- A stale or unavailable account changes nothing and blocks Transmit (`IB is not connected`).
- A single leg beside an existing order blocks Transmit (`Checking…`) and shows no dollars until the protect preview answers; a failed preview blocks with its reason until the legs are edited. The preview is asked again only when the existing orders change, not on a drag.
- The resend note has no count when the new leg covers the whole holding (`Resends the stop`).
- LIVE's second click is labelled `Confirm LIVE`; any change of the legs or the orders asks for the first again, a market move doesn't.
- A leg dragged to a distance that is not positive (a stop locking profit) keeps the distance remembered before.
