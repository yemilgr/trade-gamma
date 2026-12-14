/**
 * A button pressed with the pointer doesn't take the focus, so the replay's
 * Space goes on playing and pausing instead of pressing it again.
 */
export const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault()
