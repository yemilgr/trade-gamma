import { createPortal } from "react-dom";
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import type { ContractTarget } from "../contractChart.ts";
import {
  breakEvenDisabled,
  breakEvenTrailDisabled,
  formatAmount,
  formatQty,
  oldMonthMark,
  instrumentName,
  positionDirection,
  positionTarget,
  sortPositions,
  type PositionAction,
} from "../account.ts";
import {
  addTab,
  allTabs,
  closeTab,
  GENERAL,
  MAX_TAB_NAME,
  movePosition,
  positionsIn,
  renameTab,
  selectTab,
  type PositionTab,
  type PositionTabs,
} from "../positionTabs.ts";
import { bracketDisabled } from "../pendingBracket.ts";
import { stopNow } from "../underlyingStop.ts";
import type { PnlFlash } from "../pnlFlash.ts";
import type { OrderRow, PositionRow } from "../types.ts";
import { InstrumentRow, Pnl } from "./accountRows.tsx";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { ContractText } from "./ContractText.tsx";
import {
  BracketGlyph,
  BreakEvenStopGlyph,
  BreakEvenTrailGlyph,
  CloseGlyph,
  CloseHalfGlyph,
} from "./icons.tsx";
import { PositionMenu } from "./PositionMenu.tsx";

// Pixels the pointer moves before a press on a row is a drag, not a click
const DRAG_START = 4;

// A holding's row's buttons, in order
const ROW_ACTIONS = [
  { kind: "close", label: "Close", Glyph: CloseGlyph },
  { kind: "half", label: "Close Half", Glyph: CloseHalfGlyph },
  { kind: "be-stop", label: "BE Stop", Glyph: BreakEvenStopGlyph },
  { kind: "be-trail", label: "BE Trail", Glyph: BreakEvenTrailGlyph },
  { kind: "bracket", label: "Bracket", Glyph: BracketGlyph },
] as const;

type Drag = {
  row: PositionRow;
  x: number;
  y: number;
  // The tab under the pointer, if it's one the row isn't already on
  over: string | null;
};
import { TabsHeadContext, type TabsHead } from "./tabsHead.ts";

type Props = {
  positions: PositionRow[];
  // The steps of P&L just reached (spec 81), oldest first
  pnlFlashes: readonly PnlFlash[];
  orders: OrderRow[];
  // The Managed Trails: a holding with one is not trailed again
  trails: readonly { con_id: number }[];
  tabs: PositionTabs;
  onTabs: (change: (before: PositionTabs) => PositionTabs) => void;
  onLoad: (symbol: string, ownChart: boolean) => void;
  onLoadContract: (contract: ContractTarget, ownChart: boolean) => void;
  onPositionAction: (action: PositionAction) => void;
  // Whether the question to close a tab is open, so the page's keys wait for it
  onDialog: (open: boolean) => void
;
};

/**
 * The holdings, sorted into tabs (spec 54): a row is dragged to a tab's name,
 * or moved from its right click menu. General is always there; the others are
 * made, renamed and closed, a closed one's holdings going back to General.
 */
export function PositionsPanel({
  positions,
  pnlFlashes,
  orders,
  trails,
  tabs,
  onTabs,
  onLoad,
  onLoadContract,
  onPositionAction,
  onDialog,
}: Props) {
  // Its tabs are drawn in its column's row (DrawerColumns)
  const head = useContext(TabsHeadContext)!;
  // The holding whose menu a right click opened, and where
  const [menu, setMenu] = useState<{ row: PositionRow; x: number; y: number } | null>(null);
  // The tab whose name is being typed
  const [editing, setEditing] = useState<string | null>(null);
  // The tab asked about before it's closed
  const [closingId, setClosingId] = useState<string | null>(null);
  const closing = tabs.tabs.find((tab) => tab.id === closingId) ?? null;
  // Closed meanwhile (from another page): nothing left to ask about
  if (closingId !== null && closing === null) setClosingId(null);
  const asking = closing !== null;
  useEffect(() => {
    onDialog(asking);
    return () => onDialog(false);
  }, [asking, onDialog]);

  const shown = positionsIn(positions, tabs, tabs.active);
  const names = allTabs(tabs);
  const countOf = (id: string) => positionsIn(positions, tabs, id).length;

  // The two animations take turns, so a second flash restarts it with the row (and its drag) in place
  const flashClass = (conId: number) => {
    const flash = pnlFlashes.findLast(({ position }) => position.id === conId);
    return flash ? `account-row-flash-${flash.serial % 2} pnl-flash-${flash.tone}` : null;
  };

  const select = (id: string) => onTabs((before) => selectTab(before, id));
  const move = (conId: number, tab: string) =>
    onTabs((before) => movePosition(before, conId, tab));
  const create = () => {
    const id = crypto.randomUUID();
    onTabs((before) => addTab(before, id));
    setEditing(id);
  };
  // With holdings on it, closing it asks first
  const askClose = (id: string) => {
    if (countOf(id) > 0) setClosingId(id);
    else onTabs((before) => closeTab(before, id));
  };

  const [drag, setDrag] = useState<Drag | null>(null);
  // Ends the drag under way, so it doesn't outlive the panel
  const endDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => endDrag.current?.(), []);
  // The click that follows a drag let go on its own row must not load it
  const justDragged = useRef(false);

  // The pointer is followed on the window: the row is left as soon as it moves
  const startDrag = (event: PointerEvent<HTMLTableRowElement>, row: PositionRow) => {
    if (event.button !== 0 || (event.target as Element).closest(".account-close")) return;
    endDrag.current?.();
    const { pointerId, clientX: startX, clientY: startY } = event;
    const from = tabs.active;
    let moved = false;
    let cancelled = false;
    const tabAt = (x: number, y: number) => {
      const id = document
        .elementFromPoint(x, y)
        ?.closest("[data-position-tab]")
        ?.getAttribute("data-position-tab");
      return id && id !== from ? id : null;
    };
    const onMove = (next: globalThis.PointerEvent) => {
      if (next.pointerId !== pointerId || cancelled) return;
      const { clientX: x, clientY: y } = next;
      if (!moved && Math.hypot(x - startX, y - startY) < DRAG_START) return;
      moved = true;
      setDrag({ row, x, y, over: tabAt(x, y) });
    };
    const onUp = (next: globalThis.PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      const over = next.type === "pointerup" && moved && !cancelled ? tabAt(next.clientX, next.clientY) : null;
      if (moved) {
        justDragged.current = true;
        // The click, if there is one, comes before this runs
        setTimeout(() => (justDragged.current = false));
      }
      stop();
      if (over) move(row.id, over);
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

  return (
    <>
      {head.host &&
        createPortal(
          <TabBar
            head={head}
            tabs={names}
            active={tabs.active}
            editing={editing}
            over={drag?.over ?? null}
            countOf={countOf}
            onSelect={select}
            onEdit={setEditing}
            onRename={(id, name) => onTabs((before) => renameTab(before, id, name))}
            onClose={askClose}
            onCreate={create}
          />,
          head.host,
        )}
      {head.active && (
        <div className="account-positions">
          <div
            id="positions-panel"
            className="account-table-scroll"
            role="tabpanel"
            aria-labelledby={`positions-tab-${tabs.active}`}
          >
            <table className="account-table account-positions-table">
              <caption>Positions</caption>
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th className="num account-col-shaded">Qty</th>
                  <th className="num">Avg Price</th>
                  <th className="num account-col-shaded">Cost</th>
                  <th className="num">Mkt Value</th>
                  <th className="num">Unrealized (%)</th>
                  <th className="num">Realized (%)</th>
                  <th>Stop</th>
                  <th aria-label="Close"></th>
                </tr>
              </thead>
              <tbody>
                {sortPositions(shown).map((row) => (
                  <InstrumentRow
                    key={row.id}
                    instrument={row}
                    direction={positionDirection(row)}
                    mark={oldMonthMark(row)}
                    onLoad={onLoad}
                    target={positionTarget(row)}
                    onLoadContract={onLoadContract}
                    className={
                      [drag?.row.id === row.id ? "account-row-dragging" : null, flashClass(row.id)]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                    rowProps={{
                      onContextMenu: (event) => {
                        event.preventDefault();
                        setMenu({ row, x: event.clientX, y: event.clientY });
                      },
                      onPointerDown: (event) => startDrag(event, row),
                      onClickCapture: (event) => {
                        if (justDragged.current) event.stopPropagation();
                      },
                    }}
                  >
                    <td className="num account-col-shaded">{formatQty(row.qty)}</td>
                    <td className="num">{formatAmount(row.avg_price)}</td>
                    <td className="num account-col-shaded">{formatAmount(row.cost)}</td>
                    <td className="num">{formatAmount(row.market_value)}</td>
                    <Pnl amount={row.unrealized} percent={row.unrealized_pct} />
                    <Pnl amount={row.realized} percent={row.realized_pct} />
                    <StopCell position={row} orders={orders} />
                    <td className="account-close">
                      {ROW_ACTIONS.map(({ kind, label, Glyph }) => {
                        const reason =
                          kind === "be-stop"
                            ? breakEvenDisabled(row, orders)
                            : kind === "be-trail"
                              ? breakEvenTrailDisabled(row, orders, trails)
                              : kind === "bracket"
                              ? bracketDisabled(row, orders)
                              : null;
                        const name =
                          kind === "bracket"
                            ? `Create a stop loss and a take profit on ${instrumentName(row)}`
                            : `${label} ${instrumentName(row)}`;
                        return (
                          <button
                            key={kind}
                            type="button"
                            disabled={reason !== null}
                            title={reason ?? name}
                            aria-label={name}
                            onClick={(event) => {
                              event.stopPropagation();
                              onPositionAction({ row, kind });
                            }}
                          >
                            <Glyph />
                          </button>
                        );
                      })}
                    </td>
                  </InstrumentRow>
                ))}
              </tbody>
            </table>
            {shown.length === 0 && (
              <p className="account-note account-empty">
                {tabs.tabs.length === 0 ? "No positions" : "No positions in this tab"}
              </p>
            )}
          </div>
          {drag && (
            <div className="position-drag" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
              <ContractText text={instrumentName(drag.row)} />
            </div>
          )}
          {menu && (
            <PositionMenu
              row={menu.row}
              orders={orders}
              trails={trails}
              at={menu}
              // The tabs it isn't on: it was right clicked on the one shown
              moveTo={names.filter((tab) => tab.id !== tabs.active)}
              onMove={(tab) => move(menu.row.id, tab)}
              onAction={onPositionAction}
              onClose={() => setMenu(null)}
            />
          )}
        </div>
      )}
      {closing && (
        <ConfirmDialog
          question={`Close tab ${closing.name}?`}
          confirm="Close tab"
          detail={
            <p className="close-detail">
              {countOf(closing.id) === 1
                ? `Its position moves to ${tabs.generalName}`
                : `Its ${countOf(closing.id)} positions move to ${tabs.generalName}`}
            </p>
          }
          onConfirm={() => {
            onTabs((before) => closeTab(before, closing.id));
            setClosingId(null);
          }}
          onCancel={() => setClosingId(null)}
        />
      )}
    </>
  );
}

// The stop the holding has now, warned of when it has none
function StopCell({ position, orders }: { position: PositionRow; orders: OrderRow[] }) {
  if (position.qty === 0) return <td>--</td>;
  const stop = stopNow(position, orders);
  return <td className={stop === "No stop" ? "account-no-stop" : undefined}>{stop}</td>;
}

function TabBar({
  head,
  tabs,
  active,
  editing,
  over,
  countOf,
  onSelect,
  onEdit,
  onRename,
  onClose,
  onCreate,
}: {
  head: TabsHead;
  // General first
  tabs: PositionTab[];
  active: string;
  editing: string | null;
  // The tab a dragged row is over
  over: string | null;
  countOf: (id: string) => number;
  onSelect: (id: string) => void;
  onEdit: (id: string | null) => void;
  onRename: (id: string, name: string) => void;
  onClose: (id: string) => void;
  onCreate: () => void;
}) {
  const focusTab = (id: string) =>
    requestAnimationFrame(() => document.getElementById(`positions-tab-${id}`)?.focus());
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    const at = tabs.findIndex((tab) => tab.id === id);
    const edge = event.key === "ArrowLeft" && at === 0 ? -1 : event.key === "ArrowRight" && at === tabs.length - 1 ? 1 : 0;
    if (head.onKeyDown(event, edge)) return;
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step !== 0) {
      event.preventDefault();
      const index = tabs.findIndex((tab) => tab.id === id);
      const next = tabs[(index + step + tabs.length) % tabs.length].id;
      onSelect(next);
      focusTab(next);
    } else if (event.key === "F2") {
      event.preventDefault();
      onEdit(id);
    } else if ((event.key === "Delete" || event.key === "Backspace") && id !== GENERAL) {
      // Not the page's: Delete removes the selected drawing
      event.preventDefault();
      event.stopPropagation();
      onClose(id);
    }
  };
  return (
    <div className="position-tabs">
        {tabs.map(({ id, name }) => (
          <div
            key={id}
            className="position-tab"
            role="presentation"
            data-position-tab={id}
            data-over={over === id || undefined}
          >
            {editing === id ? (
              <TabName
                name={name}
                onDone={(typed, byKey) => {
                  if (typed !== null) onRename(id, typed);
                  onEdit(null);
                  if (byKey) focusTab(id);
                }}
              />
            ) : (
              <button
                type="button"
                role="tab"
                id={`positions-tab-${id}`}
                aria-selected={head.active && active === id}
                aria-controls="positions-panel"
                tabIndex={head.active && active === id ? 0 : -1}
                className="account-tab"
                title="Double-click or F2 to rename"
                onPointerDown={head.onPointerDown}
                onClick={() => {
                  if (head.choose()) onSelect(id);
                }}
                onDoubleClick={() => onEdit(id)}
                onKeyDown={(event) => onKeyDown(event, id)}
              >
                {name}
                <span className="account-tab-count" data-empty={countOf(id) === 0 || undefined}>
                  {countOf(id)}
                </span>
              </button>
            )}
            {id !== GENERAL && editing !== id && (
              <button
                type="button"
                className="position-tab-close"
                // Delete on the tab does it from the keyboard
                tabIndex={-1}
                aria-label={`Close tab ${name}`}
                title={`Close tab ${name}`}
                onClick={() => onClose(id)}
              >
                ×
              </button>
            )}
          </div>
        ))}
      <button
        type="button"
        className="position-tab-add"
        aria-label="New tab"
        title="New tab"
        onClick={() => {
          if (head.choose()) onCreate();
        }}
      >
        +
      </button>
    </div>
  );
}

// A tab's name being typed: Enter or leaving it keeps it, Escape doesn't
function TabName({
  name,
  onDone,
}: {
  name: string;
  // typed null: nothing to keep; byKey: the focus goes back to the tab
  onDone: (typed: string | null, byKey: boolean) => void;
}) {
  const [typed, setTyped] = useState(name);
  // Enter or Escape already ended it: the blur as it goes says nothing more
  const done = useRef(false);
  const end = (keep: boolean, byKey: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(keep ? typed : null, byKey);
  };
  return (
    <input
      className="position-tab-name"
      aria-label="Tab name"
      autoFocus
      value={typed}
      maxLength={MAX_TAB_NAME}
      size={Math.max(6, typed.length + 1)}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={() => end(true, false)}
      onKeyDown={(event) => {
        // None of the page's shortcuts while it's typed
        event.stopPropagation();
        if (event.key === "Enter" || event.key === "Escape") {
          event.preventDefault();
          end(event.key === "Enter", true);
        }
      }}
    />
  );
}
