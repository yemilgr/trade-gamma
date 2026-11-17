# 06: Internals summary in the chart's header

**What to build:** an **Internals summary** switch in the Internals group, independent of the pane, that puts the current value of each internal that is enabled in the header of every chart of SPY or QQQ (`TICK +412  TRIN 0.82  ADD +1,203  VOLD +85M`), colored by band or sign, with `—` for one with no value or outside the regular session. It works without the pane and its values come from the same live lines. It replaces the TODO's "Franja de internals".

**Blocked by:** 03, 04, 05

**Status:** ready-for-agent

- [ ] The switch, off by default, remembered, offered on SPY and QQQ only.
- [ ] The header lists only the internals enabled in the group, with the colors of the pane's bands (TICK, TRIN) and the sign for ADD and VOLD.
- [ ] `—` outside the regular session and when a value is missing, never a stale number.
- [ ] Works with the pane off, and the menu's summary mentions it when on.
- [ ] Tests: the header's model (which internals, their format and color, `—`).
