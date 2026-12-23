# 01: Place an Underlying stop from the underlying's chart

**What to build:** Alt+S on a ticker's chart puts a stop at a price of the ticker on an option already held. Spec: [../spec.md](../spec.md); ADR 0033.

**Blocked by:** None

**Status:** done

- [x] `POST` and `GET /api/protect/{con_id}` take the kind `underlying_stop`: created, moved, or in place of the holding's other orders, which are put back if IB turns it down
- [x] Refused, with nothing cancelled: the wrong side, no price of the underlying, a sold option, shares, a holding that changed or filled meanwhile
- [x] The list with several holdings, the bar with what it replaces, the LIVE question and the notices
- [x] pytest against the fake IB and vitest of the models
- [x] Docs: ADR 0033, `docs/ARCHITECTURE.md`, `GLOSSARY.md`, `README.md`
- [x] In PAPER, with the user (steps in Comments)

## Comments

- **To check in PAPER** (the user, market open, with this version running; 2 contracts):
  1. Buy a call with no Underlying stop, with the settings' stop and take profit. On the underlying's chart press ⌥S: the bar follows the cursor and says `replaces stop and take profit`. Click a little under the price.
  2. In TWS there is one order on the contract: a `MKT` sell, GTC, for the 2, conditioned on the underlying `≤` the price. The stop and the take profit are gone.
  3. ⌥S again at another price: the same order, with the new price.
  4. Close Half: the order is left for 1, with its condition.
  5. Let the underlying cross it: IB sells the one left.
  6. The same with a put, over the price (`≥`).
  7. With a call and a put of the same ticker held, ⌥S opens the list; Enter arms the bar for the one selected.
- 2026-12-23: the user tried it and accepted it ("sí funciona"), with no detail per step; the agent didn't see the orders in IB.
