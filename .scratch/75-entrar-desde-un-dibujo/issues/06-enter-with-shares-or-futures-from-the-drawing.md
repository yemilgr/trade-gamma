# 06: Enter with shares or futures from the drawing

**What to build:** the button for the underlying in a position's bar, which previews the Open on the chart and sends it with Transmit. Spec: [../spec.md](../spec.md), "Botones" and "Vista previa".

**Blocked by:** 02, 05

**Status:** done

- [x] `Enter with shares` or `Enter with futures`, only on the live chart of a ticker that can be opened; a locked drawing has it too
- [x] The pending Open takes its three prices from the drawing and follows it while it is dragged; deleting the drawing discards it
- [x] Transmit, Shift+T, Shift+C and the typed quantity work as in spec 67; it waits for the backend's preview of the prices shown
- [x] The bar says that nothing cancels the entry with the app closed
- [x] With an entry waiting the drawing shows `waiting`, also after a reload, and its buttons are off with the reason
- [x] The drawing's bar still fits on the pane with its new buttons
- [x] vitest of the model

## Comments

- Tried in the browser over the tests' fake IB with shares (preview, drag, Transmit, `waiting`, cancel at the stop). Futures, a locked drawing, Shift+T / Shift+C and a reload weren't tried there; PAPER is ticket 09.
- The preview's labels sit on the drawing's own, and partly cover them.
