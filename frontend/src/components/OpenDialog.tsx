import { useEffect, useId, useRef, useState } from 'react'
import { fetchChain, placeOpen, previewOpen, reasonOf } from '../api.ts'
import {
  autoConfirms,
  canConfirm,
  describeCost,
  livePrice,
  quoteIsOf,
  watchTarget,
  withLivePrice,
  type EntryQuote,
  formatDollars,
  describeContract,
  chainKey,
  expirationLabel,
  formatQuote,
  initialPick,
  movePick,
  parseQuantity,
  requestOf,
  sideOf,
  openAction,
  describeLeg,
  type Chain,
  type OpenKind,
  type OpenPreview,
  type Pick,
} from '../openOrder.ts'
import { DialogBackdrop } from './DialogBackdrop.tsx'

type Props = {
  symbol: string
  kind: OpenKind
  // Sends as soon as the preview is ready, Cancel being all the dialog keeps
  auto?: boolean
  // The account's mode, once its message has come
  mode: 'paper' | 'live' | null
  onClose: () => void
  // The live quote of the instrument asked for through onWatch
  quote: EntryQuote | null
  // What the dialog needs quoted now, null for nothing
  onWatch: (target: { symbol: string; con_id: number | null } | null) => void
}

// What the backend answered for the quantity typed (its text, trimmed)
type Answer = { key: string; preview: OpenPreview | null; refusal: string | null }

// How long after the last key the preview is asked for
const PREVIEW_DELAY_MS = 250

/**
 * The Open dialog (spec 25): the preview of what would be sent, a quantity
 * (blank is the Budget's) and Confirm, which places the order with its
 * Bracket and closes once IB accepts it. The backend's refusals show under
 * the form. Escape or a click outside cancels, sending nothing; while an
 * order is being sent it can't be cancelled or confirmed again.
 */
export function OpenDialog({ symbol, kind, auto = false, mode, onClose, quote, onWatch }: Props) {
  const side = sideOf(kind)
  const action = openAction(kind)
  const isOption = kind === 'call' || kind === 'put'
  const [text, setText] = useState('')
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [sending, setSending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  // The chain of the manual selection: asked once for a call or a put, `auto` has none
  const [chain, setChain] = useState<{ chain: Chain | null; failure: string | null }>({
    chain: null,
    failure: null,
  })
  const [pick, setPick] = useState<Pick | null>(null)
  const sendingRef = useRef(false)
  const firedRef = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const quantity = parseQuantity(text)
  const key = text.trim()

  useEffect(() => input.current?.focus(), [])

  // An auto Open takes the backend's contract, not a manual pick
  const asked = isOption && !auto

  useEffect(() => {
    if (!asked) return
    let current = true
    fetchChain(requestOf(kind, symbol, null)).then(
      (answer) => {
        if (!current) return
        setChain({ chain: answer, failure: null })
        if (answer.selection === 'manual') setPick(initialPick(answer))
      },
      (error) => current && setChain({ chain: null, failure: reasonOf(error) }),
    )
    return () => {
      current = false
    }
  }, [symbol, kind, asked])

  const manual = !auto && chain.chain?.selection === 'manual' ? chain.chain : null
  // Nothing is previewed until the chain says what's to be bought
  const ready = !asked || chain.chain !== null
  const conId = manual ? pick?.conId : undefined

  // The preview of the quantity typed, a moment after the last key; one
  // that comes late for another quantity isn't shown
  useEffect(() => {
    if (quantity.type === 'invalid' || !ready || (manual && conId === undefined)) return
    let current = true
    const asked = window.setTimeout(() => {
      previewOpen(requestOf(kind, symbol, quantity.type === 'quantity' ? quantity.value : null, conId)).then(
        (preview) => current && setAnswer({ key: `${key}|${conId ?? ''}`, preview, refusal: null }),
        (error) => current && setAnswer({ key: `${key}|${conId ?? ''}`, preview: null, refusal: reasonOf(error) }),
      )
    }, PREVIEW_DELAY_MS)
    return () => {
      current = false
      window.clearTimeout(asked)
    }
    // quantity is read through key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, kind, key, ready, conId])

  // The price is live: the preview's contract (or the shares) quoted until the dialog closes
  const previewConId = manual ? conId : answer?.preview?.option?.con_id
  const target = watchTarget(kind, symbol, previewConId)
  const targetSymbol = target?.symbol ?? null
  const targetConId = target?.con_id ?? null
  useEffect(() => {
    onWatch(targetSymbol === null ? null : { symbol: targetSymbol, con_id: targetConId })
  }, [targetSymbol, targetConId, onWatch])
  useEffect(() => () => onWatch(null), [onWatch])

  const answerKey = `${key}|${conId ?? ''}`
  const shown = answer?.key === answerKey ? answer : null
  const recorded = shown?.preview ?? null
  const live = quoteIsOf(quote, target) ? quote : null
  const price = recorded && live ? livePrice(kind, live) : null
  const preview = recorded ? withLivePrice(recorded, price) : null
  const stale = price !== null && live?.stale === true
  const problem =
    quantity.type === 'invalid'
      ? 'Quantity must be a whole number above 0'
      : mode === null
        ? 'Account mode (PAPER / LIVE) unknown: wait for the account'
        : (refusal ?? chain.failure ?? shown?.refusal)
  const loading = quantity.type !== 'invalid' && chain.failure === null && shown === null

  const close = () => {
    if (!sendingRef.current) onClose()
  }

  const confirm = () => {
    if (sendingRef.current || !canConfirm({ preview, quantity, sending, mode })) return
    sendingRef.current = true
    setSending(true)
    setRefusal(null)
    placeOpen(requestOf(kind, symbol, quantity.type === 'quantity' ? quantity.value : null, conId)).then(
      () => {
        sendingRef.current = false
        onClose()
      },
      (error) => {
        sendingRef.current = false
        setSending(false)
        setRefusal(reasonOf(error))
      },
    )
  }

  // Sends once the preview is valid; a refusal stays, with Cancel
  useEffect(() => {
    if (!autoConfirms({ auto, fired: firedRef.current, refusal, preview, quantity, sending, mode })) return
    firedRef.current = true
    confirm()
    // confirm reads the same state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, refusal, preview, sending, mode])

  return (
    <DialogBackdrop onClose={close} field={input}>
      <form
        className="open-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        onSubmit={(event) => {
          event.preventDefault()
          confirm()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            close()
            return
          }
          const move = manual && pick && !sending ? chainKey(event.key) : null
          if (manual && pick && move) {
            event.preventDefault()
            setPick(movePick(manual, pick, move))
          }
        }}
      >
        <div className="open-dialog-head">
          <h2 id={`${id}-title`}>
            {action.verb} <span className={`term term-${action.tone}`}>{action.term}</span> {symbol}
          </h2>
          {mode !== null && (
            <span className={`account-mode account-mode-${mode}`}>{mode === 'paper' ? 'PAPER' : 'LIVE'}</span>
          )}
        </div>
        {manual && pick && (
          <ChainTable chain={manual} pick={pick} disabled={sending} onPick={setPick} />
        )}
        {!auto && (
        <label className="open-dialog-field" htmlFor={`${id}-quantity`}>
          Quantity
          <input
            ref={input}
            id={`${id}-quantity`}
            value={text}
            placeholder="from Budget"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            disabled={sending}
            aria-invalid={quantity.type === 'invalid'}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        )}
        <dl className="open-dialog-preview" aria-live="polite">
          {isOption && (
            <>
              <dt>Contract</dt>
              <dd>{preview?.option ? describeContract(preview.option) : '--'}</dd>
            </>
          )}
          <dt>{isOption ? 'Price' : 'Entry'}</dt>
          <dd className={stale ? 'open-dialog-stale' : undefined}>
            {preview ? (
              <>
                {formatDollars(preview.entry)} ·{' '}
                <span className={`term term-${preview.order_type === 'MKT' ? 'mkt' : 'lmt'}`}>{preview.order_type}</span>
                {price !== null ? ' · live' : ''}
                {stale ? ' (stale)' : ''}
              </>
            ) : (
              '--'
            )}
          </dd>
          <dt>Cost</dt>
          <dd>{preview ? describeCost(preview) : loading ? 'loading…' : '--'}</dd>
          <dt>Stop loss</dt>
          <dd>{describeLeg(preview?.stop_loss ?? null, preview?.stop_loss_percent ?? null, 'stop')}</dd>
          <dt>Take profit</dt>
          <dd>{describeLeg(preview?.take_profit ?? null, preview?.take_profit_percent ?? null, 'target')}</dd>
        </dl>
        <div className="open-dialog-problem" role="alert">
          {problem}
        </div>
        <div className="confirm-actions">
          <button type="button" className="confirm-cancel" onClick={close} disabled={sending}>
            Cancel
          </button>
          {!auto && (
            <button
              type="submit"
              className={`confirm-go open-${side}`}
              disabled={!canConfirm({ preview, quantity, sending, mode })}
            >
              {sending ? 'Sending…' : 'Confirm'}
            </button>
          )}
        </div>
      </form>
    </DialogBackdrop>
  )
}

type TableProps = {
  chain: Extract<Chain, { selection: 'manual' }>
  pick: Pick
  disabled: boolean
  onPick: (pick: Pick) => void
}

/** The contracts of the manual selection: a tab per expiration, a row per strike (↑ ↓ rows, Page Up / Down expirations). */
function ChainTable({ chain, pick, disabled, onPick }: TableProps) {
  const rows = chain.expirations[pick.expiration]?.contracts ?? []
  const selected = useRef<HTMLTableRowElement>(null)
  useEffect(() => selected.current?.scrollIntoView({ block: 'nearest' }), [pick.conId])
  return (
    <div className="chain">
      <div className="chain-tabs" role="tablist" aria-label="Expiration">
        {chain.expirations.map((e, index) => (
          <button
            key={e.expiration}
            type="button"
            role="tab"
            aria-selected={index === pick.expiration}
            disabled={disabled}
            onClick={() => {
              if (index === pick.expiration) return
              const step = index > pick.expiration ? 1 : -1
              let next = pick
              for (let at = pick.expiration; at !== index; at += step)
                next = movePick(chain, next, { type: 'expiration', step })
              onPick(next)
            }}
          >
            {expirationLabel(e.expiration)}
          </button>
        ))}
      </div>
      <div className="chain-scroll">
        <table aria-label="Contracts">
          <thead>
            <tr>
              <th>Strike</th>
              <th>Bid</th>
              <th>Ask</th>
              <th>Spread</th>
              <th>Delta</th>
              <th>Volume</th>
              <th>OI</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr
                key={c.con_id}
                ref={c.con_id === pick.conId ? selected : undefined}
                aria-selected={c.con_id === pick.conId}
                className={c.reject ? 'chain-weak' : undefined}
                title={c.reject ? `Fails a filter: ${c.reject}` : undefined}
                onClick={() => !disabled && onPick({ ...pick, conId: c.con_id })}
              >
                <td>
                  {c.strike}
                  {c.con_id === chain.auto_con_id && <span className="chain-auto"> auto</span>}
                </td>
                <td>{formatQuote(c.bid)}</td>
                <td>{formatQuote(c.ask)}</td>
                <td>{formatQuote(c.spread)}</td>
                <td>{c.delta.toFixed(2)}</td>
                <td>{c.volume.toLocaleString('en-US')}</td>
                <td>{c.open_interest.toLocaleString('en-US')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="chain-reason">
        {rows.find((c) => c.con_id === pick.conId)?.reject ?? ''}
      </div>
    </div>
  )
}
