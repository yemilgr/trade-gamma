// What scripts/bench.ts reads of its arguments and prints (spec 70). Pure.

import { PLAYBOOK, type DetectorParams } from './detectors.ts'
import { summarize, type BenchSetup, type ChartInterval, type Figures } from './bench.ts'
import { timeET } from './time.ts'

export type Args = {
  tickers: string[]
  sessions: string[]
  params: Partial<DetectorParams>
  exitMinute?: number
  interval?: ChartInterval
  list: boolean
  url: string
}

export const USAGE = `Usage: npm run bench -- [TICKER…] [YYYY-MM-DD…] [--set name=number]… [--interval 1m|2m|5m] [--list] [--url http://127.0.0.1:8000]
With no ticker, every one with 1-minute candles recorded; with no session, every recorded one.
--set changes a number of the playbook for this run: ${[...Object.keys(PLAYBOOK), 'exitMinute'].join(', ')}.
--interval is the source chart's: 1m (the default) and 2m confirm on 2-minute candles, 5m on 5-minute ones.
--list prints each setup.`

/** The arguments, or why they can't be read. */
export function parseArgs(argv: readonly string[], url: string): Args {
  const args: Args = { tickers: [], sessions: [], params: {}, list: false, url }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--list') args.list = true
    else if (arg === '--url') args.url = argv[++i] ?? ''
    else if (arg === '--interval') {
      const interval = argv[++i]
      if (interval !== '1m' && interval !== '2m' && interval !== '5m') throw new Error(`Not 1m, 2m or 5m: ${interval ?? ''}`)
      args.interval = interval
    }
    else if (arg === '--set') {
      const [name, text] = (argv[++i] ?? '').split('=')
      const value = Number(text)
      if (name !== 'exitMinute' && !(name in PLAYBOOK)) throw new Error(`Unknown number: ${name}`)
      if (!text || !Number.isFinite(value)) throw new Error(`Not a number: ${name}=${text ?? ''}`)
      if (name === 'exitMinute') args.exitMinute = value
      else args.params[name as keyof DetectorParams] = value
    } else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`)
    else if (/^\d{4}-\d{2}-\d{2}$/.test(arg)) args.sessions.push(arg)
    else args.tickers.push(arg.toUpperCase())
  }
  return args
}

// Rows of cells as columns, the first left aligned and the rest right
function table(rows: readonly (readonly string[])[], left = 1): string {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((row) => row[i].length)))
  return rows
    .map((row) => row.map((cell, i) => (i < left ? cell.padEnd(widths[i]) : cell.padStart(widths[i]))).join('  ').trimEnd())
    .join('\n')
}

const rText = (value: number | null) => (value === null ? '-' : `${value > 0 ? '+' : ''}${value.toFixed(2)}`)

const percent = (part: number, of: number) => (of ? `${Math.round((part / of) * 100)}%` : '-')

const rates = ({ ended, traded }: Figures) => [percent(ended.target, traded), percent(ended.stop, traded)]

/** Per rule: the confirmed setups' rates and R, and beside them what the blocked ones would have given. */
export function summaryText(setups: readonly BenchSetup[]): string {
  const rows = summarize(setups)
  const confirmed = [
    ['Rule', 'Setups', 'Target', 'Stop', 'BE', 'S3', 'S4', 'Mean R', 'Total R', 'Repeats'],
    ...rows.map(({ rule, confirmed: found, repeated }) => [
      rule,
      String(found.count),
      ...rates(found),
      String(found.ended['break-even']),
      String(found.ended.S3),
      String(found.ended.S4),
      rText(found.meanR),
      rText(found.totalR),
      String(repeated),
    ]),
  ]
  const blocked = [
    ['Rule', 'Blocked', 'of signals', 'by N2', 'by N1', 'Target', 'Stop', 'Mean R', 'Total R'],
    ...rows.map(({ rule, confirmed: kept, blocked: found, n1, n2 }) => [
      rule,
      String(found.count),
      percent(found.count, found.count + kept.count),
      String(n2),
      String(n1),
      ...rates(found),
      rText(found.meanR),
      rText(found.totalR),
    ]),
  ]
  return `Confirmed setups\n${table(confirmed)}\n\nBlocked by N1 or N2: what they would have given\n${table(blocked)}`
}

/** Each setup, one a line. */
export function listText(setups: readonly BenchSetup[]): string {
  const price = (value: number | null) => (value === null ? '-' : value.toFixed(2))
  const rows = setups.map((setup) => [
    setup.symbol,
    setup.session_date,
    timeET(setup.time),
    setup.rule,
    setup.direction,
    `${setup.level_name} ${price(setup.level_price)}`,
    price(setup.entry),
    price(setup.stop),
    price(setup.target),
    [...setup.blocked, ...(setup.repeated ? ['repeat'] : [])].join(', ') || '-',
    setup.ended === null ? 'no time left' : `${setup.ended} ${rText(setup.result_r)}R`,
  ])
  const head = ['Ticker', 'Session', 'Time ET', 'Rule', 'Direction', 'Level', 'Entry', 'Stop', 'Target', 'Blocked by', 'Outcome']
  return table([head, ...rows], head.length)
}
