# 04: Size the Open by the Risk and the margin

**What to build:** a blank quantity on an index future is sized by the Risk at its stop, capped by the Budget and the available funds counted in margin, or by the Budget alone with no Risk. Ctrl+Shift+L and Ctrl+Shift+S send it without confirmation. The margin of one contract comes from a what-if order, asked for when the chart shows the future so that the entry doesn't wait. Spec: [../spec.md](../spec.md), "Margen", "Reglas de una Apertura" and "Ajustes"; what IB answers: ticket 01.

**Blocked by:** 01, 03

**Answer:** `margins.py` keeps the what-if's margin and commission; `protective.what_if` is the only one that sends one. A blank quantity sized by the Budget alone is capped by the available funds too. The margin overnight and the what-if against IB itself are still to be checked in PAPER (tickets 01 and 08).

**Status:** done

- [x] `fut_budget_percent` and `fut_risk_percent` in the Futures tab, with their environment values
- [x] One place sends the what-if, always marked, through `answers.answered`; it's never counted, shown or reported as an order
- [x] When the account can't hold the contract IB answers the what-if with its margin and a 201 too ([../ib-futures-orders.md](../ib-futures-orders.md)): the margin counts, and the 201 isn't shown as a rejection
- [x] The margin is asked for in the background when a chart shows an index future, kept 5 minutes per contract, side and account mode, and waited for 3 s at most by a preview
- [x] Risk: `floor(risk / (distance × multiplier))`, capped by the Budget and by the available funds over the margin, the strictest; `cap` tells which, and the dialog says `capped by available funds`
- [x] With no Risk the Budget sizes it by its margin; with neither, it's refused asking for a quantity
- [x] When not one contract fits, by the Risk, the Budget or the available funds, the refusal names the largest smaller size that would, counting a tenth of the loss and the margin for each size down (`try MNQ1!`, `try NNQ1!`); none when none fits or it is the nano
- [x] Unknown margin (none, not positive, no answer): refused for a blank quantity with a Budget; sent uncapped with a Risk and no Budget; `Margin N/A` for a typed one
- [x] The dialog shows the margin, and warns when a typed quantity loses more than the Risk (`16× your Risk`) without blocking Confirm
- [x] The dialog shows, beside the loss at the stop, about what the commissions of opening and closing the quantity come to (`Loss at stop $80.00 + about $1.22 in commissions`), from the same what-if; nothing when IB gave none. It counts in no sizing nor warning, and follows the quantity live
- [x] The log has the sizing's line, as in shares, with points, multiplier and contracts
- [x] pytest, with the fake IB answering what-ifs, and vitest of the live sizing
