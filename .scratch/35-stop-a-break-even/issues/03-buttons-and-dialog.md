# 03: BE Stop and BE Trail buttons in the Account drawer

**What to build:** Each Holdings row gets **BE Stop** and **BE Trail** next to Close and Close Half (hover or focus, a row with no `underlying` still gets them). Disabled with the tooltip `Not in profit yet` when the last price isn't a tick past the break-even, and with `Already trailing` when the holding has a `TRAIL` of this connection; the backend decides anyway. Each opens the Close-style confirmation dialog (`DialogBackdrop`): PAPER / LIVE badge, break-even, quantity and what will be done (`Move stop to …` / `Create stop at …` / `Trail from …, … behind`), and for BE Trail that the take profit stays. LIVE asks for the confirmation of ADR 0007. No keyboard shortcut. Backend notices (uncovered quantity, refusals, IB rejection) in English.

**Blocked by:** 01, 02

**Status:** done

- [x] Both buttons on every holding row, disabled with their reason
- [x] The dialog shows the preview from the backend and sends nothing on cancel
- [x] Confirm is disabled while sending (no double send)
- [x] PAPER sends on confirm, LIVE asks first
- [x] vitest for the buttons' and the dialog's model (`src/account.ts`)
- [x] All text in English (ADR 0001)
