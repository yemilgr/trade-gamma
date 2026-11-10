# 01: Protective orders in the backend

**What to build:** in `closing.py` (or a module beside it), on the same single path as Close and BE, two endpoints with a read-only preview each for the confirmation dialog:
- Stop / Take profit at a price: moves the existing stops (or take profits) of the holding to it (`_move_stops`), or creates a GTC `STP` / `LMT` for the whole holding (`_create_stop`, not `outsideRth`), in an OCA group with the other loose leg if there is one.
- Trail at a price: replaces the stops with a `TRAIL` starting at the price and trailing by `last − price`; and Stop over an existing `TRAIL` replaces it, both in the order of BE Trail (regroup the take profit, cancel and wait for IB, send, restore on failure).

Never refused for risk. Refused when the price is on the wrong side of the market, while orders of other applications this client can't manage rest on the holding, when the confirmed holding changed, while another action runs on it, or (trail) when the distance is under a tick.

**Blocked by:** none

**Status:** done

- [x] Long and short shares, and long options: stop below / take profit above the market (reversed for a short), snapped to the tick
- [x] Existing stop legs or loose `STP` are moved; with none, a `STP` GTC is created for the whole holding
- [x] Same for take profit with `LMT`
- [x] A loose stop or trail and a loose take profit end up in one OCA group (`ocaType` 1); Bracket legs are not regrouped
- [x] Trail replaces the stops, Stop replaces a `TRAIL`; a failure restores the old orders in their old groups and shows an IB rejection
- [x] Several stops moved, one rejected: the ones already moved go back to their old price
- [x] Wrong side of the market, distance under a tick, foreign order, changed holding, concurrent action: refused with its reason, nothing sent
- [x] The Daily Loss Limit and the Budget never block it
- [x] pytest with the fake IB (`tests/conftest.py`)
