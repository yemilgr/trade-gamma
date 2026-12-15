# 07: Check with the market open

**What to build:** nothing; the spec's *Por comprobar*, by hand with TWS and an open market, in the browser and in the built `TradeGamma.app`. Record what was seen under `## Comments`, adjust the 0.05 % / 60 s rearm if needed, and mark the TODO item.

**Blocked by:** 02, 04, 05, 06

**Status:** done

## Comments

Also to check: in the desktop app, that putting the Mac to sleep retakes the alerts and that merely hiding the window for a while does not (the 90 s hidden-page threshold of `useSleep` was not measured there). What tickets 05 and 06 left unverified is in their comments.

Closed (2026-12-15): the user accepted this check, with no detail per item (the 0.05 % / 60 s rearm, the desktop app's sound and notifications, the Mac asleep). The rearm stays as it was.
