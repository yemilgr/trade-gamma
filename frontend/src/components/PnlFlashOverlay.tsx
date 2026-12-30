import { flashLabel, type PnlFlash } from '../pnlFlash.ts'

/** A chart's edges lit as a holding of what it shows reaches a step of P&L (spec 81), and which one did. */
export function PnlFlashOverlay({ flashes }: { flashes: readonly PnlFlash[] }) {
  const last = flashes.at(-1)
  if (!last) return null
  return (
    <div className="pnl-flash" aria-hidden="true">
      {/* A new key restarts it */}
      <div key={last.serial} className={`pnl-flash-edges pnl-flash-${last.tone}`} />
      <div className="pnl-flash-labels">
        {flashes.map((flash) => (
          <span key={flash.serial} className={`pnl-flash-label pnl-flash-${flash.tone}`}>
            {flashLabel(flash)}
          </span>
        ))}
      </div>
    </div>
  )
}
