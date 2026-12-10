# 02: Preview on the chart, Transmit, and no more dialog

**What to build:** from the holding row's **Bracket** button and the menu's **Create Bracket**, the pending Bracket of ticket 01 on the instrument's chart (opened if needed): dashed draggable lines with ✕, red on the wrong side, the Transmit bar (PAPER one click, LIVE two), Escape, the discard rules, the disabled button and menu entry with both legs on, refusal and ineligibility notices. `BracketDialog`, its CSS and the slider part of `bracket.ts` are deleted. `docs/ARCHITECTURE.md` and the `npm test` list in `CLAUDE.md` updated.

**Blocked by:** 01

**Status:** done

## Comments

`chart/pendingBracketPrimitive.ts`, `components/PendingBracketBar.tsx`, wired in `App.tsx`; `chartFor`, `settlePlaced` and `drawnOn` added to the model. Decided here:

- The bar sits at the left of the pane at the entry's height, with the PAPER / LIVE badge.
- The legs are taken into the price autoscale, which only grows while the Bracket is there; a new one turns autoscale on.
- A leg on the wrong side is a filled red pill with the reason (a stop is red already).
- Besides the armed order bar, a drawing tool, a selected drawing and a drag take their Escape before the Bracket's. The Escapes the chart uses (disarm, letting go a drag, dropping a measure) no longer count as the first of a double Escape.
- Starting a Bracket puts the drawing tool away; another can't be started while one is being sent.

Checked in a browser against a fake backend. The spec's PAPER checks are open.
