import { useEffect, useRef, useState } from 'react'
import { formatAvgPrice, formatPnlParts, formatQty, pnlTone, type RowTarget } from '../account.ts'
import {
  JOURNAL_VIEWS,
  journalMonth,
  leftOutText,
  loadJournalView,
  monthOf,
  monthRange,
  saveJournalView,
  tradesText,
  type JournalView,
} from '../journalCalendar.ts'
import {
  betOf,
  byDay,
  byHour,
  bySetup,
  closedTrades,
  figuresOf,
  formatPercent,
  formatR,
  formatRate,
  journalTarget,
  KINDS,
  outcomeOf,
  PERIODS,
  resultPercent,
  resultR,
  SETUPS,
  setupName,
  tapeOf,
  tradesOfKind,
  type Group,
  type JournalTrade,
  type Kind,
  type Period,
  type TradeSetup,
  type TradingJournal,
} from '../tradeJournal.ts'
import { dateET, dayET, monthLabelOf, sessionLabelOf, timeET } from '../time.ts'
import type { FontId } from '../font.ts'
import type { ThemeId } from '../theme.ts'
import { InstrumentRow } from './accountRows.tsx'
import { DialogBackdrop } from './DialogBackdrop.tsx'
import { JournalCalendar } from './JournalCalendar.tsx'
import { Choice, Figure } from './journalParts.tsx'
import { JournalPerformance } from './JournalPerformance.tsx'
import { JournalTape } from './JournalTape.tsx'

type Props = {
  // null until the backend answers
  journal: TradingJournal | null
  error: string | null
  // The performance chart is drawn anew with them
  theme: ThemeId
  font: FontId
  onSetup: (id: string, setup: TradeSetup) => void
  // A row clicked: what it loads, in its own chart with ⌘
  onLoad: (target: RowTarget, ownChart: boolean) => void
  onClose: () => void
}

const when = (time: number) => `${dayET(time)}, ${timeET(time)}`

// When it was opened and closed, the date it opened only if it isn't the close's, which its group says
function span({ opened, closed, entry_unknown }: JournalTrade): string {
  const from = entry_unknown ? '--' : closed !== null && dayET(opened) === dayET(closed) ? timeET(opened) : when(opened)
  return `${from} – ${closed === null ? '--' : timeET(closed)}`
}
const money = (amount: number | null) => formatPnlParts(amount, null).amount

/**
 * The trading journal (spec 77): the trades closed in a period, their figures,
 * by hour of entry and by setup, and each one, whose setup can be changed. In
 * the calendar (spec 78), those of a month, or of the day selected on it; in
 * the performance view (spec 82), those its curve is of.
 */
export function JournalDialog({ journal, error, theme, font, onSetup, onLoad, onClose }: Props) {
  const [view, setView] = useState(loadJournalView)
  // The calendar's: the current month with null, and the day selected on it
  const [chosenMonth, setChosenMonth] = useState<string | null>(null)
  const [chosenDay, setChosenDay] = useState<string | null>(null)
  const [period, setPeriod] = useState<Period>('today')
  const [kind, setKind] = useState<Kind>('all')
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => dialog.current?.focus(), [])

  const now = new Date()
  const today = dateET(now)
  const all = journal?.trades ?? []
  const month = chosenMonth ?? monthOf(today)
  const calendar = view === 'calendar' ? journalMonth(tradesOfKind(all, kind), month) : null
  // null too when it has none of the kind now chosen
  const day =
    calendar?.weeks.flatMap(({ days }) => days).find((each) => each?.date === chosenDay && each.trades.length > 0) ??
    null
  const trades = calendar ? (day ?? calendar).trades : closedTrades(all, period, kind, now)
  const chooseView = (chosen: JournalView) => {
    setView(chosen)
    saveJournalView(chosen)
  }

  const results = (shown: readonly JournalTrade[]) => (
    <Results trades={shown} empty={emptyText(journal, error)} now={now} onSetup={onSetup} onLoad={onLoad} />
  )

  return (
    <DialogBackdrop onClose={onClose}>
      <div
        ref={dialog}
        className="journal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="journal-title"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          onClose()
        }}
      >
        <div className="journal-head" data-dialog-handle>
          <h2 id="journal-title">Trading journal</h2>
          {journal?.mode && (
            <span className={`account-mode account-mode-${journal.mode}`}>{journal.mode.toUpperCase()}</span>
          )}
          <Choice
            className="journal-views"
            label="View"
            names={JOURNAL_VIEWS}
            value={view}
            onChange={chooseView}
          />
          <button type="button" className="account-journal" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="journal-bar">
          {view === 'list' && <Choice label="Period" names={PERIODS} value={period} onChange={setPeriod} />}
          <Choice label="Instruments" names={KINDS} value={kind} onChange={setKind} />
        </div>
        {error && (
          <p className="close-error" role="alert">
            {error}
          </p>
        )}
        <div className="journal-scroll">
          {calendar && journal?.mode && (
            <JournalCalendar
              month={month}
              calendar={calendar}
              {...monthRange(all, now)}
              today={today}
              selected={day?.date ?? null}
              onMonth={(chosen) => {
                setChosenMonth(chosen)
                setChosenDay(null)
              }}
              onSelect={setChosenDay}
            />
          )}
          {calendar && <h3 className="journal-scope">{day ? sessionLabelOf(day.date) : monthLabelOf(month)}</h3>}
          {view !== 'performance' && results(trades)}
          {view === 'performance' &&
            (journal?.mode ? (
              <JournalPerformance
                // Another account's capital, and its filters, are its own
                key={journal.mode}
                journal={journal}
                kind={kind}
                today={today}
                theme={theme}
                font={font}
              >
                {results}
              </JournalPerformance>
            ) : (
              <p className="account-note account-empty">{emptyText(journal, error)}</p>
            ))}
        </div>
      </div>
    </DialogBackdrop>
  )
}

/** The figures of some trades, by hour and by setup, and each one. */
function Results({
  trades,
  empty,
  now,
  onSetup,
  onLoad,
}: {
  trades: readonly JournalTrade[]
  // What to say with none
  empty: string
  now: Date
  onSetup: Props['onSetup']
  onLoad: Props['onLoad']
}) {
  const figures = figuresOf(trades)
  const leftOut = trades.length - figures.trades
  return (
    <>
      <div className="journal-summary">
        <dl className="journal-figures">
          <Figure name="Net P&L" tone={figures.trades ? pnlTone(figures.pnl) : 'neutral'}>
            {money(figures.trades ? figures.pnl : null)}
          </Figure>
          <Figure name="Trades">{figures.trades}</Figure>
          <Figure name="Win rate">{formatRate(figures.winRate)}</Figure>
          <Figure
            name="Avg R"
            note={figures.trades > 0 ? `${figures.withR} of ${figures.trades} with a stop` : undefined}
          >
            {formatR(figures.averageR)}
          </Figure>
          <Figure name="Profit factor">{figures.profitFactor?.toFixed(2) ?? '--'}</Figure>
        </dl>
        {figures.trades > 0 && <JournalTape bars={tapeOf(trades)} />}
      </div>
      {trades.length === 0 ? (
        <p className="account-note account-empty">{empty}</p>
      ) : (
        <>
          <div className="journal-groups">
            <GroupTable title="Hour of entry (ET)" groups={byHour(trades)} />
            <GroupTable title="Setup" groups={bySetup(trades)} />
          </div>
          <div className="account-table-scroll journal-trades" role="region" aria-label="Trades" tabIndex={0}>
            <table className="account-table">
              <caption>Trades</caption>
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Side</th>
                  <th className="num">Qty</th>
                  <th className="num">Entry</th>
                  <th className="num">Exit</th>
                  <th>Time (ET)</th>
                  <th className="num">Net P&amp;L</th>
                  <th className="num">P&amp;L %</th>
                  <th className="num">R</th>
                  <th>Setup</th>
                </tr>
              </thead>
              {byDay(trades).map(({ date, trades: ofDay, figures: day }) => (
                <tbody key={date}>
                  <tr className="journal-date">
                    <th colSpan={6} scope="rowgroup">
                      {sessionLabelOf(date)}
                      <small>{tradesText(ofDay.length)}</small>
                    </th>
                    <td className={`num account-pnl-${day.trades ? pnlTone(day.pnl) : 'neutral'}`}>
                      {money(day.trades ? day.pnl : null)}
                    </td>
                    <td />
                    <td className="num">{formatR(day.totalR)}</td>
                    <td />
                  </tr>
                  {ofDay.map((trade) => (
                    <TradeRow key={trade.id} trade={trade} now={now} onSetup={onSetup} onLoad={onLoad} />
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          {leftOut > 0 && (
            <p className="close-detail">
              {leftOutText(leftOut)}: executions or IB's P&amp;L are missing
            </p>
          )}
        </>
      )}
    </>
  )
}

function emptyText(journal: TradingJournal | null, error: string | null): string {
  if (journal === null) return error ? 'The journal could not be loaded' : 'Loading…'
  return journal.mode === null ? 'Connect to IB to see the journal' : 'No closed trades'
}

function GroupTable({ title, groups }: { title: string; groups: Group[] }) {
  const largest = Math.max(...groups.map(({ figures }) => Math.abs(figures.pnl)))
  return (
    <div className="account-table-scroll">
      <table className="account-table">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th>{title}</th>
            <th className="num">Trades</th>
            <th className="num">Win rate</th>
            <th className="num">Avg R</th>
            <th className="num">Net P&amp;L</th>
            <th aria-hidden="true" />
          </tr>
        </thead>
        <tbody>
          {groups.map(({ name, figures }) => (
            <tr key={name}>
              <td>{name}</td>
              <td className="num">{figures.trades}</td>
              <td className="num">{formatRate(figures.winRate)}</td>
              <td className="num">{formatR(figures.averageR)}</td>
              <td className={`num account-pnl-${pnlTone(figures.pnl)}`}>{money(figures.pnl)}</td>
              {/* The same amount drawn, against the table's largest: losses left of the middle */}
              <td className="journal-bar-cell" aria-hidden="true">
                <span>
                  {largest > 0 && (
                    <i
                      className={figures.pnl < 0 ? 'journal-bar-loss' : 'journal-bar-gain'}
                      style={{ width: `${(Math.abs(figures.pnl) / largest) * 50}%` }}
                    />
                  )}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TradeRow({
  trade,
  now,
  onSetup,
  onLoad,
}: {
  trade: JournalTrade
  now: Date
  onSetup: Props['onSetup']
  onLoad: Props['onLoad']
}) {
  const target = journalTarget(trade, now)
  const bet = betOf(trade)
  return (
    <InstrumentRow
      instrument={trade}
      target={target}
      mark={trade.incomplete ? 'Incomplete' : trade.entry_unknown ? 'Entry unknown' : trade.expired ? 'Expired' : null}
      onLoad={(symbol, ownChart) => onLoad({ kind: 'ticker', symbol }, ownChart)}
      onLoadContract={(contract, ownChart) => onLoad({ kind: 'contract', contract }, ownChart)}
      className={outcomeOf(trade) === null ? 'journal-left-out' : undefined}
    >
      <td>
        <span className={`journal-side account-tag-${bet === 'long' ? 'buy' : 'sell'}`}>
          {bet === 'long' ? 'Long' : 'Short'}
        </span>
      </td>
      <td className="num">{formatQty(trade.quantity)}</td>
      <td className="num">{formatAvgPrice(trade.entry)}</td>
      <td className="num">{formatAvgPrice(trade.exit)}</td>
      <td>{span(trade)}</td>
      <td className={`num account-pnl-${pnlTone(trade.pnl)}`}>{money(trade.pnl)}</td>
      <td className={`num account-pnl-${pnlTone(trade.pnl)}`}>{formatPercent(resultPercent(trade))}</td>
      <td className="num">{formatR(resultR(trade))}</td>
      {/* The row's click loads its chart */}
      <td onClick={(event) => event.stopPropagation()}>
        <select
          className={trade.setup === null ? 'journal-setup journal-setup-unchecked' : 'journal-setup'}
          aria-label={`Setup of ${trade.symbol}, ${when(trade.entry_unknown ? (trade.closed ?? trade.opened) : trade.opened)}`}
          value={trade.setup ?? ''}
          onChange={(event) => onSetup(trade.id, event.target.value as TradeSetup)}
        >
          {trade.setup === null && (
            <option value="" disabled>
              {setupName(null)}
            </option>
          )}
          {SETUPS.map((setup) => (
            <option key={setup} value={setup}>
              {setupName(setup)}
            </option>
          ))}
        </select>
      </td>
    </InstrumentRow>
  )
}
