# 07: BE Trail, Hand to IB and quitting

**What to build:** BE Trail becomes a Managed Trail, a button turns one into IB's `TRAIL`, and the desktop app warns on quitting. Spec: [../spec.md](../spec.md).

**Blocked by:** 03

**Status:** done

- [x] BE Trail starts at the average price with the same distance as before, managed by the app
- [x] `Hand to IB` sends a `TRAIL` from the level now, through `_swap`; if IB turns it down the stop is put back and the trail goes on
- [x] `$` and `%` keep their distance; the other modes take the distance there is then
- [x] Not offered while it waits to start or on an Underlying stop, saying why
- [x] The desktop app asks before quitting with a trail active; with none, it quits as now
