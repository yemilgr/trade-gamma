import type { HTMLAttributes, MouseEvent, ReactNode } from "react";
import type { ContractTarget } from "../contractChart.ts";
import {
  formatPnlParts,
  instrumentName,
  pnlTone,
  rowTicker,
  type PositionDirection,
  type RowTarget,
} from "../account.ts";
import { isOwnChartClick, OWN_CHART_CLICK } from "../shortcut.ts";
import type { Instrument } from "../types.ts";
import { ContractText } from "./ContractText.tsx";

// The rows and cells the account drawer's tables share

// The amount, then its % smaller and in monospace
export function PnlText({
  amount,
  percent,
}: {
  amount: number | null;
  percent: number | null;
}) {
  const parts = formatPnlParts(amount, percent);
  return (
    <>
      {parts.amount}
      {parts.percent !== null && (
        <span className="account-pct"> {parts.percent}</span>
      )}
    </>
  );
}

export function Pnl({
  amount,
  percent,
}: {
  amount: number | null;
  percent: number | null;
}) {
  return (
    <td className={`num account-pnl-${pnlTone(amount)}`}>
      <PnlText amount={amount} percent={percent} />
    </td>
  );
}

// A row that loads its underlying in the chart when clicked, or with Enter on
// its instrument's button; one with no ticker to load (a future) does nothing
export function InstrumentRow({
  instrument,
  onLoad,
  target,
  onLoadContract,
  className,
  icon,
  mark,
  direction,
  rowProps,
  children,
}: {
  instrument: Instrument;
  onLoad: (symbol: string, ownChart: boolean) => void;
  // What a position or trade row loads: an option's own contract (spec 31)
  target?: RowTarget | null;
  onLoadContract?: (contract: ContractTarget, ownChart: boolean) => void;
  className?: string;
  // Shown before the symbol, outside its button
  icon?: ReactNode;
  // What to know of the holding, after its name (a month the roll left behind)
  mark?: string | null;
  // Which way a holding bets: its symbol's color, but an option's, whose C or P is colored
  direction?: PositionDirection | null;
  // What else the row listens to (a holding's menu and drag)
  rowProps?: HTMLAttributes<HTMLTableRowElement>;
  children: ReactNode;
}) {
  const ticker = rowTicker(instrument);
  const contract = target && onLoadContract && target.kind === "contract" ? target.contract : null;
  const loads = ticker !== null;
  const load = (event: MouseEvent) => {
    const ownChart = isOwnChartClick(event);
    if (contract && onLoadContract) onLoadContract(contract, ownChart);
    else if (ticker !== null) onLoad(ticker, ownChart);
  };
  return (
    <tr
      {...rowProps}
      className={
        [loads ? "account-row-loads" : null, className]
          .filter(Boolean)
          .join(" ") || undefined
      }
      onClick={loads ? load : undefined}
    >
      <td>
        {icon}
        <button
          type="button"
          className={
            direction && instrument.sec_type !== "OPT" ? `account-row-button account-symbol-${direction}` : "account-row-button"
          }
          disabled={!loads}
          title={!loads ? undefined : `Load ${contract?.name ?? ticker} (${OWN_CHART_CLICK.hint}: its own chart)`}
        >
          <ContractText text={instrumentName(instrument)} />
        </button>
        {mark && <span className="account-tag account-tag-stop account-row-mark">{mark}</span>}
      </td>
      {children}
    </tr>
  );
}
