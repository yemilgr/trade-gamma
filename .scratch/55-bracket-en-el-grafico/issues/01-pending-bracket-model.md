# 01: The pending Bracket's model

**What to build:** the pure model of the spec's pending Bracket (sections *Iniciar*, *Bracket pendiente*, *Transmit*, *Backend*), with vitest: which legs it starts with, their starting prices, dragging and snapping, adding and removing a leg, percent and dollar result and the quantity they are for, the side refusal against a moving market, when it is discarded or a leg drops out, what the Transmit bar says, and which request Transmit makes (`/api/bracket` or `/api/protect`). Reuses from `bracket.ts` what the spec names; nothing is deleted yet (the dialog still uses it). No UI.

**Blocked by:** none

**Status:** ready-for-agent
