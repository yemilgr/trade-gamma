// Where a dialog dragged by its handle goes, apart from React and the DOM
// (components/DialogBackdrop.tsx)

// What of a dialog is grabbed to move it: its title, or its header
export const HANDLE = '[data-dialog-handle]'

// What in a handle keeps doing what it does when clicked, rather than drag
export const CONTROLS = 'button, input, select, textarea, a[href], [role="option"], [contenteditable]'

// How much of a dialog's width stays on screen, at either side or at the bottom
export const VISIBLE = 48

// How far a dialog is from where it opens, in CSS pixels
export type Offset = { x: number; y: number }

// Where a dialog is on screen, as getBoundingClientRect gives it
export type Rect = { left: number; top: number; width: number }

export type Viewport = { width: number; height: number }

// Whether a mousedown on this element starts a drag: on a handle, not on a
// control in it
export function startsDrag(target: Element): boolean {
  return target.closest(HANDLE) !== null && target.closest(CONTROLS) === null
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

/**
 * The offset of a dialog moved `dx`, `dy` from where the drag started (at
 * `start`, the dialog at `rect` then), kept on screen: its top never above
 * the window's (so its handle can be grabbed again) and at least `VISIBLE`
 * pixels of it in the window's width and above its bottom.
 */
export function dragOffset({
  start,
  dx,
  dy,
  rect,
  viewport,
}: {
  start: Offset
  dx: number
  dy: number
  rect: Rect
  viewport: Viewport
}): Offset {
  // Where the dialog opens, without any offset
  const left = rect.left - start.x
  const top = rect.top - start.y
  return {
    x: clamp(start.x + dx, VISIBLE - rect.width - left, viewport.width - VISIBLE - left),
    y: clamp(start.y + dy, -top, viewport.height - VISIBLE - top),
  }
}
