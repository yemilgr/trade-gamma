# 03: The pending Open on the chart

**What to build:** with `order_ticket` = `chart`, Open Long / Open Short of shares (not calls, puts, nor the auto shortcuts) put the pending Open of ticket 02 on the active chart: lines, zones, leg labels, **SL** / **TP** buttons, the bar, dragging, the backend preview and Transmit. Includes ADR 0027 (amends 0022), and `docs/ARCHITECTURE.md`, `CLAUDE.md` and `GLOSSARY.md` (in Spanish) updated.

**Blocked by:** 01, 02

**Status:** done

## Comments

- The pending Open shares the pending Bracket's primitive, pointer handlers, SL / TP buttons and Transmit row; only its bar is its own, left of the chart so it doesn't cover the legs' pills.
- The choice of dialog or chart is read from the settings as last heard (on connect, on save and as an Open starts), not asked at the shortcut. If another page changes the stop or Risk settings, the first pending Open may be refused for having no stop; Escape and the shortcut again works.
- With no live quote at all, a pending Open that needs a born stop stays `Checking…`.
- IB's rejection popups show for it as for a pending Bracket, next to the `Couldn't Open …` notice: hiding them could hide a rejected leg of an Open IB took.
- Calls, puts and the Ctrl+Shift shortcuts drop a pending Open (another Apertura).
- `CLAUDE.md`'s overview was not edited (an agent's task can't authorize it): the sentence is in the hand-off.
- Checked in a browser against a fake backend (PAPER, pre-market): long, short, drag, wrong side, SL / TP added, born stop, refusal, dialog setting, Transmit's three orders. Not there: LIVE's two clicks, a contract or past-session chart, an IB rejection.
