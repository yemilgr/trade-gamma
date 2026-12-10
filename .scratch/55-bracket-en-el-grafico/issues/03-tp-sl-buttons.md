# 03: TP and SL buttons on the entry line

**What to build:** the spec's *Iniciar*, second bullet: **TP** / **SL** buttons on the entry line for the legs the holding lacks; a click adds the leg at the remembered distance, a drag leaves it where it is dropped; with a pending Bracket open they add to it. `docs/ARCHITECTURE.md` updated.

**Blocked by:** 02

**Status:** done

## Comments

`components/EntryLegButtons.tsx`, wired in `App.entryLegsOfChart` and `GexChart`; `entryKinds`, `openAsked` and `draggedLeg` added to the model. Decided here:

- No button for a leg already pending (its line is there to drag), nor with the account stale, the entry off the pane, a protective order armed or a drawing tool on.
- Each button has a fixed place and the Transmit bar starts past both, so a double click can't reach another button or Transmit.
- Adding to the pending Bracket from another chart of the same instrument moves it to that chart.
- While a drag has no pending Bracket yet, the line drawn is measured against the account; the Bracket itself comes from the backend's preview on release.
- Escape during the drag adds nothing.
- A short option or a fractional holding shows the buttons, and a click says why not, as the row's **Bracket** button does.

Checked in a browser against a fake backend. The spec's PAPER checks are open.
