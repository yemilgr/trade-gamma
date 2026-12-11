import type { Card } from '../companion.ts'
import { timeET } from '../time.ts'

type Props = {
  on: boolean
  // The active chart's ticker, if a chart shows it live
  symbol: string | null
  // The ticker being analyzed
  asking: string | null
  error: string | null
  // The day's, the newest first
  cards: readonly Card[]
  onOn: (on: boolean) => void
  onAnalyze: () => void
  onClose: () => void
}

const TONES: Partial<Record<Card['action'], string>> = {
  'Open Long': 'companion-long',
  'Open Short': 'companion-short',
}

const price = (value: number) => value.toFixed(value < 1 ? 4 : 2)

function RecommendationCard({ card }: { card: Card }) {
  const prices = [
    ['Entry', card.entry],
    ['Stop', card.stop],
    ['Target', card.target],
  ] as const
  return (
    <li className="companion-card">
      <div className="companion-card-head">
        <strong className={TONES[card.action]}>{card.action}</strong>
        <span>
          {card.symbol} {price(card.price)} · {timeET(card.time / 1000)} ET
        </span>
      </div>
      {prices.some(([, value]) => value !== null) && (
        <dl className="companion-prices">
          {prices.map(
            ([name, value]) =>
              value !== null && (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{price(value)}</dd>
                </div>
              ),
          )}
        </dl>
      )}
      <p>{card.why}</p>
      {card.invalidation && <p className="companion-note">Invalid if: {card.invalidation}</p>}
      <p className="companion-note">
        {card.rule && `Rule ${card.rule} · `}
        {card.confidence} confidence
      </p>
    </li>
  )
}

/** The trading companion (spec 57, ADR 0024), right of the charts: it only advises. */
export function CompanionPanel({ on, symbol, asking, error, cards, onOn, onAnalyze, onClose }: Props) {
  return (
    <aside
      className="companion"
      aria-label="Companion"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <div className="companion-head">
        <label>
          <input type="checkbox" checked={on} onChange={(event) => onOn(event.target.checked)} />
          Companion
        </label>
        <button type="button" className="logs-button" aria-label="Close companion" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="companion-tools">
        <button
          type="button"
          className="menu-button"
          disabled={!on || asking !== null || symbol === null}
          onClick={onAnalyze}
        >
          Analyze now
        </button>
        <span className="companion-note" role="status">
          {asking !== null
            ? `Analyzing ${asking}…`
            : !on
              ? 'Off: nothing is asked'
              : (symbol ?? 'The active chart shows no live ticker')}
        </span>
      </div>
      {error && (
        <p className="companion-error" role="alert">
          {error}
        </p>
      )}
      {cards.length === 0 ? (
        <p className="companion-note companion-empty">No recommendations yet today.</p>
      ) : (
        <ul className="companion-cards">
          {cards.map((card) => (
            <RecommendationCard key={card.id} card={card} />
          ))}
        </ul>
      )}
    </aside>
  )
}
