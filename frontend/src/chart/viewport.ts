export interface Size {
  width: number
  height: number
}

/**
 * Whether the chart's container is another size than the one the view was
 * last fitted for. The time scale also changes width when the price axis
 * does (a level's label, a new profile's strikes), which must leave the
 * view, and the user's own scroll and zoom, alone.
 */
export function containerResized(fitted: Size | null, now: Size): boolean {
  return !fitted || fitted.width !== now.width || fitted.height !== now.height
}
