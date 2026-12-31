// The chart's right click menu (draw at the price clicked, reset the view, remove all drawings, add a chart, close the chart): where it opens

export const MENU_WIDTH = 200
export const MENU_HEIGHT = 224

/** Where the menu's corner goes: at the click, moved back in when it would run past the pane's right or bottom edge. */
export function menuPosition(
  at: { x: number; y: number },
  pane: { width: number; height: number },
): { left: number; top: number } {
  return {
    left: Math.max(0, Math.min(at.x, pane.width - MENU_WIDTH)),
    top: Math.max(0, Math.min(at.y, pane.height - MENU_HEIGHT)),
  }
}
