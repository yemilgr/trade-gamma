# 06: Close and Close Half from the Account drawer

**What to build:** Each Holdings row gets **Close** and **Close Half** buttons (on hover or focus; a row with no `underlying` still gets them: they act on the holding). Each opens a confirmation dialog with the quantity that will close and the PAPER / LIVE badge; no keyboard shortcut. Backend, from `../trade-kit` (`close_position`, `close_half_position`, `_shrink_bracket_legs`, `_refuse_if_outside_legs`, `_manageable`): Close cancels the Bracket and flattens with `MKT`; Close Half closes half rounded up after shrinking the Brackets (newest first), a single share or contract is a Close; refused only while orders of other applications this client can't manage rest on the holding, or the confirmed holding no longer matches. Never refused for risk.

**Blocked by:** 01

**Status:** done

- [x] Close flattens a long and a short, cancelling its Bracket first
- [x] Close Half closes `ceil(qty / 2)` and shrinks the Brackets; with one unit it's a Close
- [x] The Daily Loss Limit never blocks either
- [x] A foreign order on the holding refuses with its reason, nothing sent
- [x] A holding that changed since the dialog opened is refused
- [x] pytest with the fake IB; vitest for the dialog's model
- [x] CLAUDE.md and ADR 0003/0006 cross-references updated
