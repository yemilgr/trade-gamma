import { createContext, type KeyboardEvent, type PointerEvent } from "react";

// What the Positions tab is given to put its own tabs in its column's row
export type TabsHead = {
  // Where they're drawn; null until the row is there
  host: HTMLElement | null;
  // Whether Positions is in front in its column
  active: boolean;
  // One of them clicked: Positions comes in front; false for the click that ends a drag
  choose: () => boolean;
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void;
  // A key on one of them, at the first (-1) or last (1) edge or neither (0):
  // true if the row took it
  onKeyDown: (event: KeyboardEvent, edge: -1 | 0 | 1) => boolean;
};

// Given by DrawerColumns to the Positions panel
export const TabsHeadContext = createContext<TabsHead | null>(null);
