# 02: Preview, notice and dialog say what is resent

**What to build:** the previews of Stop / Take profit / Trail (`GET /api/protect/{con_id}`) and BE Trail / BE Stop add `resends` (the orders that will be cancelled and sent again in the group: `["take profit"]`, empty when none), computed without sending anything. The success notice says so (`Stop at 4.10; the take profit was resent in the same OCA group`). The LIVE confirmation (spec 37 ticket 03, ADR 0007) lists them (`The take profit is resent`). Texts in English.

**Blocked by:** 01

**Status:** done

- [x] `resends` in each preview, equal to what the action then cancels and sends, and `[]` for a move or a first order
- [x] The notice names what was resent
- [x] The LIVE dialog shows the line; PAPER sends on the click as before
- [x] vitest for the model that builds the lines and notices; pytest for the preview
