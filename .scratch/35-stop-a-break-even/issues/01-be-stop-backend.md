# 01: BE Stop in the backend

**What to build:** `POST /api/break-even-stop/{con_id}` in `closing.py` (or a module beside it), on the same single path as Close: computes the break-even (`avg_price`, snapped to the tick on the profit side), checks the market is at least one tick in profit, and either modifies the Bracket's stop legs to it or, with none, creates a GTC `STP` for the whole holding. Never refused for risk; refused while orders of other applications this client can't manage rest on the holding, while a `TRAIL` of this client rests on it, when the confirmed holding changed, or while another action runs on it. Also a read-only preview (break-even, quantity, what it will do, whether eligible) for the dialog.

**Blocked by:** none

**Status:** done

- [x] Long and short shares, and long options, get the break-even on the right side of the tick
- [x] Stop legs of the Bracket are modified, the take profit is left alone
- [x] No stop leg: a `STP` GTC for the whole holding, not `outsideRth`
- [x] Legs covering less than the holding: done, with a notice saying how much is uncovered
- [x] Market less than a tick in profit: refused with `Not in profit yet`, nothing sent
- [x] Existing own `TRAIL`: refused with `Already trailing`
- [x] Foreign order on the holding, changed holding, concurrent action: refused with its reason
- [x] The Daily Loss Limit and the Budget never block it
- [x] pytest with the fake IB (`tests/conftest.py`)
