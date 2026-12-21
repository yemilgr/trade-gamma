# 04: Size the Open by the Risk and the margin

**What to build:** a blank quantity on an index future is sized by the Risk at its stop, capped by the Budget and the available funds counted in margin, or by the Budget alone with no Risk. Ctrl+Shift+L and Ctrl+Shift+S send it without confirmation. The margin of one contract comes from a what-if order, asked for when the chart shows the future so that the entry doesn't wait. Spec: [../spec.md](../spec.md), "Margen", "Reglas de una Apertura" and "Ajustes"; what IB answers: ticket 01.

**Blocked by:** 01, 03

**Status:** ready-for-agent

- [ ] `fut_budget_percent` and `fut_risk_percent` in the Futures tab, with their environment values
- [ ] One place sends the what-if, always marked, through `answers.answered`; it's never counted, shown or reported as an order
- [ ] The margin is asked for in the background when a chart shows an index future, kept 5 minutes per contract, side and account mode, and waited for 3 s at most by a preview
- [ ] Risk: `floor(risk / (distance × multiplier))`, capped by the Budget and by the available funds over the margin, the strictest; `cap` tells which, and the dialog says `capped by available funds`
- [ ] With no Risk the Budget sizes it by its margin; with neither, it's refused asking for a quantity
- [ ] A Risk that can't cover one contract is refused naming the micro (`try MNQ1!`), and no micro when it is one
- [ ] Unknown margin (none, not positive, no answer): refused for a blank quantity with a Budget; sent uncapped with a Risk and no Budget; `Margin N/A` for a typed one
- [ ] The dialog shows the margin, and warns when a typed quantity loses more than the Risk (`16× your Risk`) without blocking Confirm
- [ ] The log has the sizing's line, as in shares, with points, multiplier and contracts
- [ ] pytest, with the fake IB answering what-ifs, and vitest of the live sizing
