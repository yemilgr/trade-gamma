# 01: Barras compuestas VOL + OI

**What to build:** the whole of [the spec](../spec.md): the `composite` GEX layer and its **composite bars** switch, the two-segment bars, the two-column tooltip, the tests the spec lists and the docs it says to update.

**Blocked by:** none

**Status:** done

## Comments

Implemented as specced, with tests for `gexLayers` and `segmentLengths`. The 1 px minimum is one device pixel (as the bars' was), a tiny VOL segment takes it from the OI one, and only a tiny OI segment lengthens the bar. The drawing and the tooltip were checked in a throwaway page with made-up data, not in the running app against IB.
