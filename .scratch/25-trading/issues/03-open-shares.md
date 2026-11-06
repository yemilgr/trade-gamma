# 03: Open Long / Open Short of shares

**What to build:** Ctrl+L and Ctrl+S open the Open dialog on the active chart's ticker (spec 25, "Atajos" and "Diálogo de Apertura"); the backend previews and places the order. Backend: `POST /api/orders/preview` and `POST /api/orders` for a share Open (side, symbol, quantity or none, from `../trade-kit` `open_equity_position` and `_place_bracket`), applying every rule of "Reglas" (daily loss limit reached / unconfigured / unverifiable, opposite holding, no cash for the Budget, index ticker, one in flight), entry at ask (long) / bid (short), blank quantity = `floor(Budget / entry)`, Bracket with the optional SL/TP, `LMT` or `MKT`. Frontend: `shortcut.ts` entries (Ctrl only, not in text fields or with a selection or a dialog open, `preventDefault`), `components/OpenDialog.tsx` on `DialogBackdrop` with the PAPER / LIVE badge, preview, quantity, Confirm disabled while sending, Escape cancels, refusals shown under the form.

**Blocked by:** 01, 02

**Status:** done

- [x] Ctrl+L / Ctrl+S open the dialog; ⌘ doesn't; nothing in a text field or over a selection
- [x] The preview shows entry, quantity and cost without sending anything
- [x] Confirm places the parent and its SL/TP legs, transmitting only the last, and closes the dialog once IB accepts
- [x] Each rule of "Reglas" refuses with its reason in English; an index refuses shares
- [x] A second Open while one is in flight is refused; Confirm can't double-send
- [x] pytest with the fake IB and injected `now`; vitest for `shortcut.ts` and the dialog's model
- [x] CLAUDE.md, GLOSSARY.md if a term shifts
