# 06: Enter with shares or futures from the drawing

**What to build:** the button for the underlying in a position's bar, which previews the Open on the chart and sends it with Transmit. Spec: [../spec.md](../spec.md), "Botones" and "Vista previa".

**Blocked by:** 02, 05

**Status:** ready-for-agent

- [ ] `Enter with shares` or `Enter with futures`, only on the live chart of a ticker that can be opened; a locked drawing has it too
- [ ] The pending Open takes its three prices from the drawing and follows it while it is dragged; deleting the drawing discards it
- [ ] Transmit, Shift+T, Shift+C and the typed quantity work as in spec 67; it waits for the backend's preview of the prices shown
- [ ] The bar says that nothing cancels the entry with the app closed
- [ ] With an entry waiting the drawing shows `waiting`, also after a reload, and its buttons are off with the reason
- [ ] The drawing's bar still fits on the pane with its new buttons
- [ ] vitest of the model
