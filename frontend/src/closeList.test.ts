import { describe, expect, it } from "vitest";
import {
  closeRows,
  listPercent,
  openCloseList,
  selectedRow,
  stepSelection,
} from "./closeList.ts";
import type { PositionRow } from "./types.ts";

function held(id: number, value: number, qty = 10): PositionRow {
  return {
    id,
    symbol: `T${id}`,
    sec_type: "STK",
    expiry: null,
    strike: null,
    right: null,
    underlying: `T${id}`,
    qty,
    avg_price: 1,
    cost: value,
    market_value: value,
    unrealized: null,
    unrealized_pct: null,
    realized: null,
    realized_pct: null,
  };
}

const ids = (rows: PositionRow[]) => rows.map((row) => row.id);
const positions = [held(1, 100), held(2, 300), held(3, 200)];

function key(init: Partial<KeyboardEvent>): KeyboardEvent {
  return {
    key: "",
    code: "",
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    repeat: false,
    ...init,
  } as KeyboardEvent;
}

describe("openCloseList", () => {
  it("orders by market value and selects the preferred holding", () => {
    expect(openCloseList(positions, 1, 50)).toEqual({
      order: [2, 3, 1],
      selected: 1,
      percent: 50,
    });
  });

  it("selects the first with no preferred one, or one not held", () => {
    expect(openCloseList(positions, null, 100)?.selected).toBe(2);
    expect(openCloseList(positions, 9, 100)?.selected).toBe(2);
  });

  it("leaves out what is flat, and is null with nothing held", () => {
    expect(openCloseList([held(1, 100, 0), held(2, 50)], 1, 50)?.order).toEqual([2]);
    expect(openCloseList([held(1, 100, 0)], null, 50)).toBeNull();
    expect(openCloseList([], null, 50)).toBeNull();
  });
});

describe("closeRows", () => {
  const list = openCloseList(positions, null, 50)!;

  it("keeps the order it opened with as values move", () => {
    const moved = [held(1, 900), held(2, 1), held(3, 500)];
    expect(ids(closeRows(list, moved))).toEqual([2, 3, 1]);
  });

  it("drops one no longer held and puts a new one at the end", () => {
    const now = [held(5, 999), held(1, 100), held(2, 300, 0), held(3, 200), held(4, 999)];
    expect(ids(closeRows(list, now))).toEqual([3, 1, 4, 5]);
  });
});

describe("the selection", () => {
  const list = openCloseList(positions, 3, 50)!;
  const rows = closeRows(list, positions);

  it("moves with the arrows and stops at the ends", () => {
    expect(stepSelection(list, rows, 1)).toBe(1);
    expect(stepSelection(list, rows, -1)).toBe(2);
    expect(stepSelection({ ...list, selected: 1 }, rows, 1)).toBe(1);
    expect(stepSelection({ ...list, selected: 2 }, rows, -1)).toBe(2);
  });

  it("passes to no other holding when the one selected goes", () => {
    const left = closeRows(list, [held(1, 100), held(2, 300)]);
    expect(selectedRow(list, left)).toBeNull();
    expect(stepSelection(list, left, 1)).toBe(2);
    expect(stepSelection(list, left, -1)).toBe(1);
  });
});

describe("listPercent", () => {
  it("reads ⇧1–⇧9, Space, ⇧Esc and ⇧0", () => {
    expect(listPercent(key({ code: "Digit3", shiftKey: true }))).toBe(30);
    expect(listPercent(key({ key: " ", code: "Space" }))).toBe(50);
    expect(listPercent(key({ key: "Escape", code: "Escape", shiftKey: true }))).toBe(100);
    expect(listPercent(key({ code: "Digit0", shiftKey: true }))).toBe(100);
  });

  it("is none for other keys", () => {
    expect(listPercent(key({ code: "Digit3" }))).toBeNull();
    expect(listPercent(key({ code: "Digit0" }))).toBeNull();
    expect(listPercent(key({ key: "Escape", code: "Escape" }))).toBeNull();
    expect(listPercent(key({ key: "Enter", code: "Enter", shiftKey: true }))).toBeNull();
  });
});
