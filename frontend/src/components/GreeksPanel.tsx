import { greekRows, hasGreeks } from '../contractGreeks.ts'
import type { ContractGreeks } from '../types.ts'

/**
 * The Greeks of the option contract a chart shows, in its top left corner
 * (inside the legend): live while IB sends them.
 */
export function GreeksPanel({ greeks }: { greeks: ContractGreeks | null }) {
  return (
    <div className="greeks-panel" role="group" aria-label="Option Greeks">
      {hasGreeks(greeks) && greeks ? (
        greekRows(greeks).map((row) => (
          <span key={row.key} className="greeks-item" tabIndex={0}>
            <span className="greeks-icon" aria-label={row.label}>
              {row.symbol}
            </span>
            <span className="greeks-value">{row.text}</span>
            <span className="greeks-tip" role="tooltip">
              <strong>{row.label}</strong> {row.hint}
            </span>
          </span>
        ))
      ) : (
        <span className="greeks-empty">{greeks === null ? 'Greeks…' : 'no greeks'}</span>
      )}
    </div>
  )
}
