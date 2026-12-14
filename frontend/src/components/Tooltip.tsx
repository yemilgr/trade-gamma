import { Fragment } from 'react'
import { bubbleTooltip, volumeTooltip } from '../liquidity.ts'
import { METRICS, type Group, type Metric, type ProfileBar, type ProfileStrike } from '../types.ts'

// Gap, in pixels, between the pointer and the tooltip
const OFFSET = 12

const millions = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
})
// Under $10,000, enough digits not to read as 0.00 on an illiquid ticker
const fewMillions = new Intl.NumberFormat('en-US', {
  maximumSignificantDigits: 2,
  signDisplay: 'exceptZero',
})
const count = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const percent = new Intl.NumberFormat('en-US', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

function gex(dollars: number): string {
  const amount = dollars / 1e6
  const format = amount && Math.abs(amount) < 0.01 ? fewMillions : millions
  return `${format.format(amount)} $M`
}

function iv(value: number | null): string {
  return value === null ? '—' : percent.format(value)
}

// Where the tooltip goes: by the pointer, in pixels from the chart's top
// left, to its left or right and above or below it, so it stays on the chart
export type Placement = { x: number; y: number; left: boolean; above: boolean }

// The rows of a strike's GEX
const GEX_ROWS = [
  ['net', 'net'],
  ['calls', 'call'],
  ['puts', 'put'],
] as const

type Props = Placement & {
  bar: ProfileBar
  // The strike's bar in each metric, with composite bars; null without them
  composite: Record<Metric, ProfileBar | undefined> | null
  // What IB sent of the strike's call and put, if the profile has it
  sides: ProfileStrike | undefined
}

/** A bar's strike, its GEX in $M (of each metric with composite bars), and the volume, OI and IV of its call and put. */
export function Tooltip({ bar, composite, sides, x, y, left, above }: Props) {
  const shift = `translate(${left ? '-100%' : '0'}, ${above ? '-100%' : '0'})`

  return (
    <div
      className="gex-tooltip"
      role="tooltip"
      style={{
        left: left ? x - OFFSET : x + OFFSET,
        top: above ? y - OFFSET : y + OFFSET,
        transform: shift,
      }}
    >
      <div className="gex-tooltip-strike">strike {bar.strike}</div>
      {composite ? (
        <table className="gex-tooltip-table">
          <thead>
            <tr>
              <th />
              {METRICS.map((metric) => (
                <th key={metric}>{metric}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {GEX_ROWS.map(([label, field]) => (
              <tr key={field}>
                <th>{label}</th>
                {METRICS.map((metric) => (
                  <td key={metric}>
                    {composite[metric] ? gex(composite[metric][field]) : '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <dl className="gex-tooltip-gex">
          {GEX_ROWS.map(([label, field]) => (
            <Fragment key={field}>
              <dt>{label}</dt>
              <dd>{gex(bar[field])}</dd>
            </Fragment>
          ))}
        </dl>
      )}
      {sides && (
        <table className="gex-tooltip-table">
          <thead>
            <tr>
              <th />
              <th>call</th>
              <th>put</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>vol</th>
              <td>{count.format(sides.call_volume)}</td>
              <td>{count.format(sides.put_volume)}</td>
            </tr>
            <tr>
              <th>OI</th>
              <td>{count.format(sides.call_oi)}</td>
              <td>{count.format(sides.put_oi)}</td>
            </tr>
            <tr>
              <th>IV</th>
              <td>{iv(sides.call_iv)}</td>
              <td>{iv(sides.put_iv)}</td>
            </tr>
          </tbody>
        </table>
      )}
    </div>
  )
}

type BubbleProps = Placement & { group: Group }

/** A bubble's tooltip: when and which side, its shares and price, its dollars and trades. */
export function BubbleTooltip({ group, x, y, left, above }: BubbleProps) {
  const shift = `translate(${left ? '-100%' : '0'}, ${above ? '-100%' : '0'})`
  const [when, size, total] = bubbleTooltip(group)

  return (
    <div
      className="gex-tooltip gex-tooltip-bubble"
      role="tooltip"
      style={{
        left: left ? x - OFFSET : x + OFFSET,
        top: above ? y - OFFSET : y + OFFSET,
        transform: shift,
      }}
    >
      <div>{when}</div>
      <div>{size}</div>
      <div>{total}</div>
    </div>
  )
}

type VolumeProps = Placement & { time: number; value: number; rvol?: number }

/** A volume bar's tooltip: its candle's time, volume and, with RVOL on, its RVOL. */
export function VolumeTooltip({ time, value, rvol, x, y, left, above }: VolumeProps) {
  const shift = `translate(${left ? '-100%' : '0'}, ${above ? '-100%' : '0'})`
  const [when, ...rest] = volumeTooltip(time, value, rvol)

  return (
    <div
      className="gex-tooltip gex-tooltip-bubble"
      role="tooltip"
      style={{
        left: left ? x - OFFSET : x + OFFSET,
        top: above ? y - OFFSET : y + OFFSET,
        transform: shift,
      }}
    >
      <div>{when}</div>
      {rest.map((line) => (
        <div key={line}>{line}</div>
      ))}
    </div>
  )
}
