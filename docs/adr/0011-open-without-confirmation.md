# 11. Four shortcuts open a trade and send it without a click on Confirm

Date: 2026-11-10 · Status: accepted · Amends 0006 in "orders are confirmed in a dialog with a preview"

## Context

ADR 0006 has every Open go through a dialog with a preview and a Confirm. Ctrl+L / S / C / P open it; the user still has to click. For a fast entry they want the same dialog and calculations, sent at once.

## Decision

- Ctrl+Shift+L (Long), Ctrl+Shift+S (Short), Ctrl+Shift+C (Buy Call) and Ctrl+Shift+P (Buy Put) open the Open dialog in **auto** mode: it asks for the preview with a blank quantity (the Budget's) and, for an option, the backend's own contract (a manual selection is not shown), and places the order the moment the preview is valid and the PAPER / LIVE badge is known.
- The dialog keeps its preview, badge and a **Cancel** (Escape and a click outside too) while the preview loads; once the order is in flight it can't be cancelled, as before. A refusal stays on screen, with Cancel, and is not retried.
- Same guards as the manual shortcuts (Ctrl only, never ⌘; no text field, selection or dialog open). The backend path, its risk limits and the Daily Loss Limit are unchanged. Ctrl+L / S / C / P keep their Confirm.

## Considered options

- **Replacing the manual shortcuts**: removes the chance to review before sending.
- **A countdown before sending**: safer on LIVE, but the user asked for it to be immediate.
- **A setting to skip Confirm**: one switch for every Open, no way to choose per entry.

## Consequences

- A wrong keypress on LIVE sends a real order; the backend limits and Cancel before the preview resolves are what stand in the way.
- Ctrl+Shift+C / P are the browser's devtools / private window in some browsers; they work in TradeGamma's window.
