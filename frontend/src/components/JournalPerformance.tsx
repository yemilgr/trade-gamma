import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { formatPnlParts, pnlTone } from '../account.ts'
import { PerformanceChart, type Hover, type Line } from '../chart/performanceChart.ts'
import { fontFamily, type FontId } from '../font.ts'
import { loadPerformanceLook, savePerformanceLook, type PerformanceLook } from '../journalCalendar.ts'
import {
  filteredTrades,
  formatPoints,
  INDEX_IDS,
  indexCurve,
  INDEXES,
  isFiltered,
  maxDrawdown,
  PERFORMANCE_PERIODS,
  performanceOf,
  periodStart,
  shortDate,
  SIDES,
  tickersOf,
  tradesSince,
  UNITS,
  type Curve,
  type Funds,
  type IndexId,
  type PerformancePeriod,
  type SetupFilter,
  type SideFilter,
  type Unit,
} from '../performanceCurve.ts'
import type { ThemeId } from '../theme.ts'
import { sessionLabelOf } from '../time.ts'
import { formatPercent, SETUPS, setupName, type JournalTrade, type Kind, type TradingJournal } from '../tradeJournal.ts'
import { useIndexCloses, useJournalCapital } from '../usePerformance.ts'
import { CapitalForm } from './CapitalForm.tsx'
import { Choice } from './journalParts.tsx'

type Props = {
  journal: TradingJournal
  // The dialog's filter of instruments
  kind: Kind
  // ET
  today: string
  theme: ThemeId
  font: FontId
  // What goes below the chart, of the trades the curve is of
  children: (trades: readonly JournalTrade[]) => ReactNode
}

const money = (amount: number) => formatPnlParts(amount, null).amount
const FORMATS: Record<Unit, (value: number) => string> = { percent: formatPercent, dollars: money }

/** The journal's performance (spec 82): its curve over a period beside the indexes', by filters of its own. */
export function JournalPerformance({ journal, kind, today, theme, font, children }: Props) {
  const [period, setPeriod] = useState<PerformancePeriod>('all')
  const [chosenTicker, setTicker] = useState<string | null>(null)
  const [side, setSide] = useState<SideFilter>('all')
  const [setup, setSetup] = useState<SetupFilter>('all')
  const [look, setLook] = useState(loadPerformanceLook)
  const [editing, setEditing] = useState(false)

  const { capital, error, retry } = useJournalCapital(journal)
  const starting = capital?.starting ?? null
  const funds = useMemo<Funds | null>(
    () => (capital?.starting == null ? null : { starting: capital.starting, movements: capital.movements }),
    [capital],
  )
  const first = capital?.first_day ? periodStart(period, today, capital.first_day) : null

  // Hooks can't be asked for in a loop of what is shown: null asks nothing
  const asked = (id: IndexId) => (funds && look.indexes.includes(id) ? first : null)
  const closes = {
    SPY: useIndexCloses('SPY', asked('SPY'), journal),
    QQQ: useIndexCloses('QQQ', asked('QQQ'), journal),
  }

  const tickers = tickersOf(journal.trades, kind)
  // Of another kind of instrument, it filters nothing
  const ticker = chosenTicker !== null && tickers.includes(chosenTicker) ? chosenTicker : null
  const filters = { kind, ticker, side, setup }
  const filtered = filteredTrades(journal.trades, filters)

  const changeLook = (change: Partial<PerformanceLook>) => {
    const changed = { ...look, ...change }
    setLook(changed)
    savePerformanceLook(changed)
  }

  if (capital === null) {
    return error ? (
      <Failure text="The capital could not be loaded" onRetry={retry} />
    ) : (
      <p className="account-note account-empty">Loading…</p>
    )
  }

  const unit: Unit = funds ? look.unit : 'dollars'
  const performance = first === null ? null : performanceOf(journal.trades, filtered, funds, first, today)
  const shown = funds ? INDEX_IDS.filter((id) => look.indexes.includes(id)) : []
  const curves = shown.flatMap((id) => {
    const known = closes[id].closes
    const curve = known && performance && indexCurve(known, performance.dates, journal.trades, funds!)
    return curve ? [{ id, curve }] : []
  })

  return (
    <>
      <div className="journal-bar">
        <Choice label="Performance period" names={PERFORMANCE_PERIODS} value={period} onChange={setPeriod} />
        <select aria-label="Ticker" value={ticker ?? ''} onChange={(event) => setTicker(event.target.value || null)}>
          <option value="">All tickers</option>
          {tickers.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <select aria-label="Side" value={side} onChange={(event) => setSide(event.target.value as SideFilter)}>
          {(Object.keys(SIDES) as SideFilter[]).map((key) => (
            <option key={key} value={key}>
              {SIDES[key]}
            </option>
          ))}
        </select>
        <select aria-label="Setup" value={setup} onChange={(event) => setSetup(event.target.value as SetupFilter)}>
          <option value="all">All setups</option>
          {SETUPS.map((key) => (
            <option key={key} value={key}>
              {setupName(key)}
            </option>
          ))}
          <option value="unchecked">{setupName(null)}</option>
        </select>
      </div>
      <div className="journal-bar">
        <span>
          <i className="journal-swatch journal-swatch-you" />
          You
        </span>
        {funds && (
          <>
            <div className="journal-choice" role="group" aria-label="Indexes">
              {INDEX_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={look.indexes.includes(id)}
                  onClick={() =>
                    changeLook({
                      indexes: INDEX_IDS.filter((each) => (each === id) !== look.indexes.includes(each)),
                    })
                  }
                >
                  <i className={`journal-swatch journal-swatch-${id}`} />
                  {INDEXES[id]}
                </button>
              ))}
            </div>
            <Choice label="Unit" names={UNITS} value={look.unit} onChange={(unit) => changeLook({ unit })} />
            <button
              type="button"
              className="account-journal"
              aria-expanded={editing}
              onClick={() => setEditing(!editing)}
            >
              Capital
            </button>
          </>
        )}
      </div>
      {(editing || starting === null) && capital.mode && (
        <CapitalForm
          // Anew once IB tells what to propose
          key={`${starting === null && capital.proposed !== null}`}
          capital={capital}
          mode={capital.mode}
          today={today}
          onClose={starting === null ? null : () => setEditing(false)}
        />
      )}
      {error && <Failure text="The capital could not be loaded" onRetry={retry} />}
      {shown.map(
        (id) =>
          closes[id].failed && <Failure key={id} text={`${id} could not be loaded`} onRetry={closes[id].retry} />,
      )}
      {performance?.brokeOn && (
        <p className="close-error" role="alert">
          Capital is zero or less from {shortDate(performance.brokeOn)}: check your withdrawals
        </p>
      )}
      {performance && (
        <Chart
          dates={performance.dates}
          pnl={performance.pnl}
          you={performance.curve}
          indexes={curves}
          unit={unit}
          theme={theme}
          font={font}
        />
      )}
      {funds && isFiltered(filters) && (
        <p className="close-detail">Filtered trades over the whole account's capital</p>
      )}
      {performance && funds && <Comparison you={performance.curve} indexes={curves} />}
      {children(first === null ? [] : tradesSince(filtered, first))}
    </>
  )
}

function Failure({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <p className="close-error" role="alert">
      {text}{' '}
      <button type="button" className="account-journal" onClick={onRetry}>
        Retry
      </button>
    </p>
  )
}

type Indexes = readonly { id: IndexId; curve: Curve }[]

function Chart({
  dates,
  pnl,
  you,
  indexes,
  unit,
  theme,
  font,
}: {
  dates: readonly string[]
  pnl: readonly number[]
  you: Curve
  indexes: Indexes
  unit: Unit
  theme: ThemeId
  font: FontId
}) {
  const container = useRef<HTMLDivElement>(null)
  const chart = useRef<PerformanceChart | null>(null)
  const [hovered, setHovered] = useState<Hover | null>(null)
  const lines: Line[] = [
    { id: 'you', name: 'You', values: you[unit] },
    ...indexes.map(({ id, curve }): Line => ({ id, name: id, values: curve[unit] })),
  ]
  // The dialog renders often: drawn only when something it draws changes
  const drawn = JSON.stringify([dates, lines])

  useEffect(() => {
    const made = new PerformanceChart(container.current!, setHovered)
    chart.current = made
    return () => {
      chart.current = null
      made.remove()
    }
  }, [])

  useEffect(() => {
    const [days, curves] = JSON.parse(drawn) as [string[], Line[]]
    chart.current!.draw(days, curves, FORMATS[unit], fontFamily())
  }, [drawn, unit, theme, font])

  const format = (value: number | null) => (value === null ? '--' : FORMATS[unit](value))
  // The start, before the first day, has nothing to tell
  const at = hovered && hovered.index > 0 && hovered.index < dates.length ? hovered.index : null
  return (
    <div className="journal-chart">
      <div
        ref={container}
        role="img"
        aria-label={`Performance: ${lines.map(({ name, values }) => `${name} ${format(values.at(-1) ?? null)}`).join(', ')}`}
      />
      {at !== null && (
        <dl
          className="journal-tooltip"
          style={hovered!.x < hovered!.width / 2 ? { left: hovered!.x + 16 } : { right: hovered!.width - hovered!.x + 16 }}
        >
          <strong>{sessionLabelOf(dates[at])}</strong>
          <dt>Day's P&amp;L</dt>
          <dd>{money(pnl[at])}</dd>
          {lines.map(({ id, name, values }) => (
            <TooltipRow key={id} id={id} name={name} value={format(values[at])} />
          ))}
        </dl>
      )}
    </div>
  )
}

function TooltipRow({ id, name, value }: { id: string; name: string; value: string }) {
  return (
    <>
      <dt>
        <i className={`journal-swatch journal-swatch-${id}`} />
        {name}
      </dt>
      <dd>{value}</dd>
    </>
  )
}

/** Each curve's return and largest fall, always in percent. */
function Comparison({ you, indexes }: { you: Curve; indexes: Indexes }) {
  const own = you.percent.at(-1) ?? null
  const rows = [
    { id: 'you', name: 'You', percent: you.percent },
    ...indexes.map(({ id, curve }) => ({ id, name: INDEXES[id], percent: curve.percent })),
  ]
  return (
    <div className="account-table-scroll">
      <table className="account-table">
        <caption>Comparison</caption>
        <thead>
          <tr>
            <th>Comparison</th>
            <th className="num">Return</th>
            <th className="num">Max drawdown</th>
            <th className="num">vs. you</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ id, name, percent }) => {
            const total = percent.at(-1) ?? null
            const fall = maxDrawdown(percent)
            return (
              <tr key={id}>
                <td>
                  <i className={`journal-swatch journal-swatch-${id}`} />
                  {name}
                  {id === 'you' && <small> · Closed trades only</small>}
                </td>
                <td className={`num account-pnl-${pnlTone(total)}`}>{formatPercent(total)}</td>
                <td className="num">{fall === 0 ? '0.00%' : formatPercent(fall)}</td>
                <td className="num">
                  {id === 'you' ? '' : formatPoints(total === null || own === null ? null : total - own)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
