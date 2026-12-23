# 03: Edit a trail, and start it at a price

**What to build:** a click on the label opens the panel to edit, pause and resume; the trail can wait for a price before it starts; the line can be dragged. Spec: [../spec.md](../spec.md).

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] `Start: At price` keeps the stop fixed until the price is reached; once started it never goes back
- [ ] The start price is a dashed line that can be dragged, on the profit side of the market
- [ ] Dragging the trail changes the distance in `$` and `%`, also away from the market; the wrong side of the market is refused
- [ ] The label opens the panel; a click on its quantity or its X does what it does now
- [ ] LIVE asks for each edit and each drag
