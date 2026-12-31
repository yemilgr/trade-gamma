import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  fitColumns,
  moveTab,
  resizeColumns,
  selectTab,
  stepTab,
  type ActivityTab,
  type DrawerColumn,
  type DrawerState,
  type TabTarget,
} from "../account.ts";
import { TabsHeadContext, type TabsHead } from "./tabsHead.ts";

type Props = {
  state: DrawerState;
  onArrange: (change: (before: DrawerState) => DrawerState) => void;
  names: Record<ActivityTab, string>;
  // Shown beside a tab's name; null for none
  counts: Record<ActivityTab, number | null>;
  // What a tab's panel holds; Positions has tabs of its own, in the row
  panel: (tab: Exclude<ActivityTab, "positions">) => ReactNode;
  positions: ReactNode;
  // At the end of the rightmost column's tabs
  actions: ReactNode;
};

type Drag = { tab: ActivityTab; x: number; y: number; target: TabTarget | null };

// Pixels the pointer moves before a press on a tab is a drag
const DRAG_START = 4;
// Pixels a key press moves a column's edge
const KEY_STEP = 16;

/**
 * The drawer's tabs in one to three columns: a tab is dragged onto a side of a
 * column for one of its own, or among another's tabs to share it (Alt+Shift+←/→
 * from the keyboard), and the edges between columns are dragged. Where the
 * columns don't fit they show as one, where nothing is moved.
 */
export function DrawerColumns({ state, onArrange, names, counts, panel, positions, actions }: Props) {
  // Where the position tabs are drawn
  const [host, setHost] = useState<HTMLElement | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(Infinity);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // The columns while an edge is being dragged
  const [resized, setResized] = useState<DrawerColumn[] | null>(null);
  const columns = fitColumns(resized ? { ...state, columns: resized } : state, width);
  // Shown as one because they don't fit: what is kept is left as it is
  const folded = columns.length < state.columns.length;

  const [drag, setDrag] = useState<Drag | null>(null);
  // Ends the drag under way, so it doesn't outlive the drawer
  const endDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => endDrag.current?.(), []);
  // The click that follows a drag let go on its own tab must not choose it
  const justDragged = useRef(false);

  // Where the pointer would leave the tab; null where that changes nothing
  const targetAt = (tab: ActivityTab, x: number, y: number): TabTarget | null => {
    const element = document.elementFromPoint(x, y);
    const column = element?.closest<HTMLElement>("[data-drawer-column]");
    if (!column || !root.current?.contains(column)) return null;
    const index = Number(column.dataset.drawerColumn);
    let target: TabTarget;
    if (element?.closest(".account-activity-head")) {
      const tabs = [...column.querySelectorAll<HTMLElement>("[data-drawer-tab]")];
      const at = tabs.findIndex((button) => {
        const box = button.getBoundingClientRect();
        return x < box.left + box.width / 2;
      });
      target = { kind: "join", column: index, at: at < 0 ? tabs.length : at };
    } else {
      const box = column.getBoundingClientRect();
      target = { kind: "split", column: index, side: x < box.left + box.width / 2 ? "left" : "right" };
    }
    return moveTab(state, tab, target) === state ? null : target;
  };

  // The pointer is followed on the window: the tab is left as soon as it moves
  const startDrag = (event: PointerEvent<HTMLButtonElement>, tab: ActivityTab) => {
    if (event.button !== 0 || folded) return;
    endDrag.current?.();
    const { pointerId, clientX: startX, clientY: startY } = event;
    let moved = false;
    let cancelled = false;
    const onMove = (next: globalThis.PointerEvent) => {
      if (next.pointerId !== pointerId || cancelled) return;
      const { clientX: x, clientY: y } = next;
      if (!moved && Math.hypot(x - startX, y - startY) < DRAG_START) return;
      moved = true;
      setDrag({ tab, x, y, target: targetAt(tab, x, y) });
    };
    const onUp = (next: globalThis.PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      const target =
        next.type === "pointerup" && moved && !cancelled ? targetAt(tab, next.clientX, next.clientY) : null;
      if (moved) {
        justDragged.current = true;
        // The click, if there is one, comes before this runs
        setTimeout(() => (justDragged.current = false));
      }
      stop();
      if (target) onArrange((before) => moveTab(before, tab, target));
    };
    const onKey = (next: globalThis.KeyboardEvent) => {
      if (next.key !== "Escape" || !moved || cancelled) return;
      next.preventDefault();
      next.stopPropagation();
      cancelled = true;
      setDrag(null);
    };
    const stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey, true);
      endDrag.current = null;
      setDrag(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey, true);
    endDrag.current = stop;
  };

  const focusTab = (tab: ActivityTab) =>
    requestAnimationFrame(() => {
      const element =
        tab === "positions"
          ? root.current?.querySelector<HTMLElement>('[data-drawer-slot] [aria-selected="true"]')
          : document.getElementById(`activity-tab-${tab}`);
      element?.focus();
    });

  const keyTab = (event: KeyboardEvent, column: DrawerColumn, tab: ActivityTab) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    if (event.altKey && event.shiftKey) {
      if (folded) return;
      event.preventDefault();
      onArrange((before) => stepTab(before, tab, step));
      focusTab(tab);
      return;
    }
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    const next = column.tabs[(column.tabs.indexOf(tab) + step + column.tabs.length) % column.tabs.length];
    onArrange((before) => selectTab(before, next));
    focusTab(next);
  };

  const headOf = (column: DrawerColumn): TabsHead => ({
    host,
    active: column.active === "positions",
    choose: () => {
      if (justDragged.current) return false;
      onArrange((before) => selectTab(before, "positions"));
      return true;
    },
    onPointerDown: (event) => startDrag(event, "positions"),
    onKeyDown: (event, edge) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      const moving = event.altKey && event.shiftKey;
      if (step === 0 || !(moving || (edge === step && column.tabs.length > 1))) return false;
      keyTab(event, column, "positions");
      return true;
    },
  });

  // The pixels of the two columns beside an edge
  const widthsAt = (left: number): [number, number] => {
    const of = (index: number) =>
      root.current?.querySelector<HTMLElement>(`[data-drawer-column="${index}"]`)?.offsetWidth ?? 0;
    return [of(left), of(left + 1)];
  };
  const resize = useRef<{ left: number; startX: number; widths: [number, number] } | null>(null);
  const startResize = (event: PointerEvent<HTMLDivElement>, left: number) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    resize.current = { left, startX: event.clientX, widths: widthsAt(left) };
  };
  const moveResize = (event: PointerEvent) => {
    if (!resize.current) return;
    const { left, startX, widths } = resize.current;
    setResized(resizeColumns(state.columns, left, widths, event.clientX - startX));
  };
  const endResize = () => {
    if (!resize.current) return;
    resize.current = null;
    if (resized) onArrange((before) => ({ ...before, columns: resized }));
    setResized(null);
  };
  const keyResize = (event: KeyboardEvent, left: number) => {
    const delta = event.key === "ArrowRight" ? KEY_STEP : event.key === "ArrowLeft" ? -KEY_STEP : 0;
    if (delta === 0) return;
    event.preventDefault();
    const widths = widthsAt(left);
    onArrange((before) => ({ ...before, columns: resizeColumns(before.columns, left, widths, delta) }));
  };

  const target = drag?.target ?? null;
  return (
    <div className="account-columns" ref={root} data-dragging={drag ? true : undefined}>
      {columns.map((column, index) => (
        <Fragment key={index}>
          {index > 0 && (
            <div
              className="account-column-resize"
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize columns"
              tabIndex={0}
              onPointerDown={(event) => startResize(event, index - 1)}
              onPointerMove={moveResize}
              onPointerUp={endResize}
              onPointerCancel={endResize}
              onKeyDown={(event) => keyResize(event, index - 1)}
            />
          )}
          <div
            className="account-activity"
            style={{ flexGrow: column.width }}
            data-drawer-column={index}
            data-drop={target?.kind === "split" && target.column === index ? target.side : undefined}
          >
            <div
              className="account-activity-head"
              data-drop-join={target?.kind === "join" && target.column === index ? true : undefined}
            >
              <div className="account-tabs" role="tablist" aria-label="Activity">
                {column.tabs.map((tab, at) => {
                  const count = counts[tab];
                  const insert =
                    target?.kind === "join" && target.column === index
                      ? target.at === at
                        ? "before"
                        : target.at === column.tabs.length && at === column.tabs.length - 1
                          ? "after"
                          : undefined
                      : undefined;
                  if (tab === "positions") {
                    return (
                      <div
                        key={tab}
                        ref={setHost}
                        role="presentation"
                        className="account-tabs-positions"
                        data-drawer-tab
                        data-drawer-slot
                        data-insert={insert}
                      />
                    );
                  }
                  return (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      id={`activity-tab-${tab}`}
                      data-drawer-tab
                      data-insert={insert}
                      aria-selected={column.active === tab}
                      aria-controls={`activity-panel-${index}`}
                      tabIndex={column.active === tab ? 0 : -1}
                      className="account-tab"
                      title={folded ? undefined : "Drag to a side for a column of its own · Alt+Shift+←/→"}
                      onPointerDown={(event) => startDrag(event, tab)}
                      onClick={() => {
                        if (!justDragged.current) onArrange((before) => selectTab(before, tab));
                      }}
                      onKeyDown={(event) => keyTab(event, column, tab)}
                    >
                      {names[tab]}
                      {count !== null && (
                        <span className="account-tab-count" data-empty={count === 0 || undefined}>
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {index === columns.length - 1 && <div className="account-activity-actions">{actions}</div>}
            </div>
            {/* Positions stays while another is in front: its tabs are in the row */}
            <div
              id={`activity-panel-${index}`}
              role={column.active === "positions" ? undefined : "tabpanel"}
              aria-labelledby={column.active === "positions" ? undefined : `activity-tab-${column.active}`}
              className="account-activity-body"
            >
              {column.tabs.includes("positions") && (
                <TabsHeadContext key="positions" value={headOf(column)}>
                  {positions}
                </TabsHeadContext>
              )}
              {column.active !== "positions" && <Fragment key={column.active}>{panel(column.active)}</Fragment>}
            </div>
          </div>
        </Fragment>
      ))}
      {drag && (
        <div className="account-tab-drag" style={{ left: drag.x + 12, top: drag.y + 12 }}>
          {names[drag.tab]}
        </div>
      )}
    </div>
  );
}
