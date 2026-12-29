// The close list's model (spec 61): the holdings a close shortcut lists, which
// is selected and how much of each would close

import { sortPositions } from "./account.ts";
import { CLOSE_ALL, CLOSE_HALF, partialPercent } from "./shortcut.ts";
import type { PositionRow } from "./types.ts";

export type CloseList = {
  // The holdings as they were ordered when the list opened, by contract
  order: number[];
  // The contract selected, which may no longer be held
  selected: number | null;
  // Of each holding: 100 closes it, 50 is Close Half
  percent: number;
};

/** What choosing a holding from a list needs, whatever is then done to it. */
export type PickList = Omit<CloseList, "percent">;

const held = (positions: PositionRow[]) =>
  positions.filter((position) => position.qty !== 0);

/**
 * The list as a shortcut opens it, on `preferred` (the active chart's holding)
 * or else the first. Null with nothing held.
 */
export function openCloseList(
  positions: PositionRow[],
  preferred: number | null,
  percent: number,
): CloseList | null {
  const order = sortPositions(held(positions)).map((position) => position.id);
  if (order.length === 0) return null;
  const selected =
    preferred !== null && order.includes(preferred) ? preferred : order[0];
  return { order, selected, percent };
}

/**
 * The holdings listed, as held now, in the order the list opened with; one
 * opened since goes at the end. Their values moving don't reorder them, so the
 * row under Enter stays put.
 */
export function closeRows(
  list: PickList,
  positions: PositionRow[],
): PositionRow[] {
  const place = (id: number) => {
    const index = list.order.indexOf(id);
    return index === -1 ? list.order.length : index;
  };
  return held(positions).sort(
    (a, b) => place(a.id) - place(b.id) || a.id - b.id,
  );
}

/** The row Enter closes: none once the one selected is no longer held, so it never passes to another. */
export function selectedRow(
  list: PickList,
  rows: PositionRow[],
): PositionRow | null {
  return rows.find((row) => row.id === list.selected) ?? null;
}

/** The selection an arrow moves to, stopping at the ends; with none, the first going down and the last going up. */
export function stepSelection(
  list: PickList,
  rows: PositionRow[],
  step: 1 | -1,
): number | null {
  if (rows.length === 0) return list.selected;
  const index = rows.findIndex((row) => row.id === list.selected);
  if (index === -1) return rows[step === 1 ? 0 : rows.length - 1].id;
  return rows[Math.min(Math.max(index + step, 0), rows.length - 1)].id;
}

/** The percent a key asks of the open list: ⇧1–⇧9 10–90, Space 50, ⇧Esc or ⇧0 all. None for another key. */
export function listPercent(event: KeyboardEvent): number | null {
  if (CLOSE_HALF.matches(event)) return 50;
  if (CLOSE_ALL.matches(event)) return 100;
  const all =
    event.code === "Digit0" &&
    event.shiftKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.repeat;
  return all ? 100 : partialPercent(event);
}
