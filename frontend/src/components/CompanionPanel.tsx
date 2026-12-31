import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { callLog, clampCompanionWidth, daySummary, FRESH_MS, freshCards, invalidationText, managementLine, newCardsToRead, panelLines, repeatText, spokenText, statusLines, type Card, type CompanionCall, type CompanionStatus, type RecommendationCard as Recommended } from '../companion.ts'
import { priceText } from '../priceText.ts'
import { outcomeLine, panelCards, type CardState } from '../cardStates.ts'
import type { TickerSetups } from '../setupPanel.ts'
import { timeET } from '../time.ts'
import { useReadAloud } from '../useReadAloud.ts'
import { RobotGlyph, SpeakerGlyph } from './icons.tsx'

type Props = {
  width: number
  // The voice that reads the cards, if one was chosen
  voice?: string
  // Whether new cards are read aloud as they arrive
  autoRead?: boolean
  // The width the edge was dragged to, once the pointer is let go
  onWidth: (width: number) => void
  on: boolean
  // The active chart's ticker, if a chart shows it live
  symbol: string | null
  // The tickers it looks at by itself
  watching: readonly string[]
  // The ticker the user's request is about
  asking: string | null
  error: string | null
  // The limit that holds the automatic calls
  paused: string | null
  // The day's calls and the subscription's usage, once the backend said
  spent: CompanionStatus | null
  // The day's, the newest first
  cards: readonly Card[]
  // The day's calls, with a card or without, the newest first
  calls: readonly CompanionCall[]
  // Each ticker's regime and setups (spec 70), found with no call
  setups: readonly TickerSetups[]
  // When each card's invalidation held (Unix seconds), by its id
  invalidated: ReadonlyMap<string, number>
  // The ids of the entry cards no detector confirmed
  unconfirmed: ReadonlySet<string>
  // Each recommendation card's state, by its id
  states: ReadonlyMap<string, CardState>
  // Marks a recommendation useful or not; null unmarks it
  onMark: (card: Recommended, useful: boolean | null) => void
  onOn: (on: boolean) => void
  onAnalyze: () => void
  onPremarket: () => void
  onPlaybook: () => void
  // Resolves to whether it was answered
  onQuestion: (question: string) => Promise<boolean>
  onClose: () => void
}

const TONES: Partial<Record<Recommended['action'], string>> = {
  'Open Long': 'companion-long',
  'Open Short': 'companion-short',
}

const STATE_LABELS: Record<CardState, string> = {
  active: 'Active',
  taken: 'Taken',
  invalidated: 'Invalidated',
  expired: 'Expired',
  superseded: 'Superseded',
  followed: 'Followed',
  'no longer applies': 'No longer applies',
}

type HeadProps = { card: Card; title: string; tone?: string; state?: CardState }

function CardHead({ card, title, tone, state }: HeadProps) {
  const again = card.kind === 'recommendation' ? repeatText(card) : null
  return (
    <div className="companion-card-head">
      <div>
        <strong className={tone}>{title}</strong>
        {again && <span> {again}</span>}
        {state && state !== 'active' && <em className="companion-state">{STATE_LABELS[state]}</em>}
      </div>
      <span>
        {card.symbol} {card.price !== null && priceText(card.price)} ·{' '}
        {card.kind === 'recommendation' && again ? `last ${timeET(card.lastTime / 1000)}` : timeET(card.time / 1000)} ET
      </span>
    </div>
  )
}

// Pixels a key press moves the panel's edge
const KEY_STEP = 16

/** The panel's width, and what its left edge takes to change it: a drag, or the arrow keys. */
function useResize(width: number, onWidth: (width: number) => void) {
  const [windowWidth, setWindowWidth] = useState(window.innerWidth)
  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const [dragged, setDragged] = useState<number | null>(null)
  const drag = useRef<{ startX: number; startWidth: number } | null>(null)
  const shown = clampCompanionWidth(dragged ?? width, windowWidth)
  const endDrag = () => {
    if (!drag.current) return
    drag.current = null
    if (dragged !== null) onWidth(dragged)
    setDragged(null)
  }
  const edge = {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { startX: event.clientX, startWidth: shown }
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      if (!drag.current) return
      const { startX, startWidth } = drag.current
      setDragged(clampCompanionWidth(startWidth + startX - event.clientX, windowWidth))
    },
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      const step = event.key === 'ArrowLeft' ? KEY_STEP : event.key === 'ArrowRight' ? -KEY_STEP : 0
      if (step === 0) return
      event.preventDefault()
      onWidth(clampCompanionWidth(shown + step, windowWidth))
    },
  }
  return { shown, edge }
}

// The cards to highlight, looked at again when the newest stops being new
function useFresh(cards: readonly Card[]): ReadonlySet<string> {
  const [now, setNow] = useState(() => Date.now())
  const newest = cards[0]?.time
  useEffect(() => {
    if (newest === undefined) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, newest + FRESH_MS - Date.now()))
    return () => window.clearTimeout(timer)
  }, [newest])
  return freshCards(cards, now)
}

const MARKS = [
  ['Useful', true],
  ['Not useful', false],
] as const

type CardProps = {
  card: Card
  fresh: boolean
  // When its invalidation held, if it has
  invalidated: number | undefined
  unconfirmed: boolean
  // None for a Wait, a reply, or one not worked out yet
  state: CardState | undefined
  onMark: Props['onMark']
  // Null where nothing can read aloud
  speech: { reading: boolean; toggle: () => void } | null
}

function CompanionCard({ card, fresh, invalidated, unconfirmed, state, onMark, speech }: CardProps) {
  const className = fresh ? 'companion-card companion-card-fresh' : 'companion-card'
  const stale = card.stale && <p className="companion-note">Stale: over a price more than a minute old</p>
  const label = speech?.reading ? 'Stop reading' : 'Read aloud'
  const read = speech && (
    <button type="button" className="menu-button companion-read" aria-label={label} title={label} onClick={speech.toggle}>
      <SpeakerGlyph reading={speech.reading} />
    </button>
  )
  if (card.kind === 'reply') {
    return (
      <li className={className}>
        <CardHead card={card} title={card.title} />
        <p className="companion-reply">{card.text}</p>
        {stale}
        <div className="companion-marks">{read}</div>
      </li>
    )
  }
  const prices = [
    ['Entry', card.entry],
    ['Stop', card.stop],
    ['Target', card.target],
  ] as const
  const managed = managementLine(card)
  const condition = invalidationText(card.invalidation)
  // Once it no longer stands, what came of it: what was let go too
  const outcome = state && state !== 'active' ? outcomeLine(card) : null
  return (
    <li className={className}>
      <CardHead
        card={card}
        title={card.action}
        tone={['companion-action', TONES[card.action]].filter(Boolean).join(' ')}
        state={state}
      />
      {prices.some(([, value]) => value !== null) && (
        <dl className="companion-prices">
          {prices.map(
            ([name, value]) =>
              value !== null && (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{priceText(value)}</dd>
                </div>
              ),
          )}
        </dl>
      )}
      {unconfirmed && <p className="companion-note">not confirmed by the detector</p>}
      <p>{card.why}</p>
      {condition && (
        <p>
          <span className="companion-note">Invalid if:</span> {condition}
          {invalidated !== undefined && <strong> · Invalidated at {timeET(invalidated)} ET</strong>}
        </p>
      )}
      <p className="companion-note">
        {card.rule && `Rule ${card.rule} · `}
        {card.confidence} confidence
      </p>
      {card.accountOnly && (
        <p className="companion-note">From the account alone: {card.symbol} is on no live chart</p>
      )}
      {managed && <p>{managed}</p>}
      {outcome && <p>{outcome}</p>}
      {stale}
      <div className="companion-marks">
        {card.journalId !== null &&
          MARKS.map(([name, useful]) => (
            <button
              key={name}
              type="button"
              className="menu-button"
              aria-pressed={card.useful === useful}
              onClick={() => onMark(card, card.useful === useful ? null : useful)}
            >
              {name}
            </button>
          ))}
        {read}
      </div>
    </li>
  )
}

type CardsProps = {
  cards: readonly Card[]
  states: ReadonlyMap<string, CardState>
  // Those just arrived, to highlight
  fresh: ReadonlySet<string>
  render: (card: Card) => ReactNode
}

/** The active cards under Now, the rest folded under Earlier today. */
function Cards({ cards, states, fresh, render }: CardsProps) {
  const { now, earlier } = panelCards(cards, states)
  const [open, setOpen] = useState(false)
  // A card with no state that just arrived is what the user asked for: unfolded to show it
  const arrived = earlier
    .filter((card) => fresh.has(card.id) && !states.has(card.id))
    .map((card) => card.id)
    .join()
  const [shownFor, setShownFor] = useState('')
  if (arrived !== shownFor) {
    setShownFor(arrived)
    if (arrived) setOpen(true)
  }
  return (
    <div className="companion-cards">
      {now.length > 0 && (
        <section aria-label="Now">
          <h3 className="companion-group">Now</h3>
          <ul>{now.map(render)}</ul>
        </section>
      )}
      {earlier.length > 0 && (
        <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary className="companion-group">Earlier today ({earlier.length})</summary>
          <ul>{earlier.map(render)}</ul>
        </details>
      )}
    </div>
  )
}

/** The day's calls, folded: unfolded, why each with no card had none. */
function Calls({ calls }: { calls: readonly CompanionCall[] }) {
  const log = callLog(calls)
  if (!log) return null
  return (
    <details className="companion-calls companion-note">
      <summary>{log.summary}</summary>
      <ul>
        {log.silent.map((call) => (
          <li key={call.id}>
            <div>{call.head}</div>
            <div>{call.wokenBy}</div>
            <div className="companion-reason">{call.reason}</div>
          </li>
        ))}
      </ul>
    </details>
  )
}

/** The trading companion (spec 57, ADR 0024), right of the charts: it only advises. */
export function CompanionPanel(props: Props) {
  const { on, symbol, watching, asking, error, paused, spent, cards, onOn, onClose } = props
  const [question, setQuestion] = useState('')
  const { shown, edge } = useResize(props.width, props.onWidth)
  const fresh = useFresh(cards)
  const speech = useReadAloud(props.voice)
  // The cards already there when reading begins are not new
  const seen = useRef<Set<string> | null>(null)
  const { autoRead } = props
  useEffect(() => {
    if (!autoRead || !speech.supported) {
      seen.current = null
      return
    }
    if (seen.current === null) {
      seen.current = new Set(cards.map((card) => card.id))
      return
    }
    const known = seen.current
    for (const card of newCardsToRead(cards, known, Date.now())) speech.enqueue(card.id, spokenText(card))
    for (const card of cards) known.add(card.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, autoRead])
  const unable = !on || asking !== null || symbol === null
  const send = async (event: FormEvent) => {
    event.preventDefault()
    const asked = question.trim()
    // Kept in the box if it wasn't answered, to send again
    if (!unable && asked && (await props.onQuestion(asked))) setQuestion('')
  }
  return (
    <aside
      className="companion"
      aria-label="Companion"
      style={{ width: shown }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <div
        className="companion-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize companion"
        tabIndex={0}
        {...edge}
      />
      <div className="companion-head">
        <label>
          <RobotGlyph active={on} />
          Companion
          <input
            type="checkbox"
            role="switch"
            className="companion-switch"
            checked={on}
            onChange={(event) => onOn(event.target.checked)}
          />
          <span className="companion-switch-state" aria-hidden="true">
            {on ? 'On' : 'Off'}
          </span>
        </label>
        <div className="companion-head-actions">
          <button type="button" className="logs-button" aria-haspopup="dialog" onClick={props.onPlaybook}>
            Playbook
          </button>
          <button type="button" className="logs-button" aria-label="Close companion" onClick={onClose}>
            ×
          </button>
        </div>
      </div>
      <div className="companion-tools">
        <button type="button" className="menu-button" disabled={unable} onClick={props.onAnalyze}>
          Analyze now
        </button>
        <button type="button" className="menu-button" disabled={unable} onClick={props.onPremarket}>
          Pre-market brief
        </button>
      </div>
      <div className="companion-status companion-note" role="status">
        {panelLines({ on, asking, watching, symbol }).map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      {error && (
        <p className="companion-error" role="alert">
          {error}
        </p>
      )}
      {paused && <p className="companion-status companion-note">{paused}</p>}
      {props.setups.length > 0 && (
        <section className="companion-setups companion-note" aria-label="Setups">
          {props.setups.map((ticker) => (
            <div key={ticker.symbol}>
              <strong>
                {ticker.symbol}
                {ticker.regime && ` · ${ticker.regime}`}
              </strong>
              {ticker.lines.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>
          ))}
        </section>
      )}
      {cards.length === 0 ? (
        <p className="companion-note companion-empty">No recommendations yet today.</p>
      ) : (
        <Cards
          cards={cards}
          states={props.states}
          fresh={fresh}
          render={(card) => (
            <CompanionCard
              key={card.id}
              card={card}
              fresh={fresh.has(card.id)}
              invalidated={props.invalidated.get(card.id)}
              unconfirmed={props.unconfirmed.has(card.id)}
              state={props.states.get(card.id)}
              onMark={props.onMark}
              speech={
                speech.supported
                  ? { reading: speech.reading === card.id, toggle: () => speech.toggle(card.id, spokenText(card)) }
                  : null
              }
            />
          )}
        />
      )}
      <div className="companion-foot">
        <form className="companion-ask" onSubmit={(event) => void send(event)}>
          <input
            type="text"
            aria-label="Question for the companion"
            placeholder={symbol ? `Ask about ${symbol}` : 'Ask a question'}
            maxLength={2000}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
          />
          <button type="submit" className="menu-button" disabled={unable || !question.trim()}>
            Ask
          </button>
        </form>
        {daySummary(cards).map((line) => (
          <p key={line} className="companion-note">
            {line}
          </p>
        ))}
        <Calls calls={props.calls} />
        {(spent ? statusLines(spent) : []).map((line) => (
          <p key={line} className="companion-note">
            {line}
          </p>
        ))}
      </div>
    </aside>
  )
}
