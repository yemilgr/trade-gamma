import { Fragment, useEffect, useId, useRef, useState, type RefObject } from 'react'
import { fetchChain, placeOpen, previewOpen, reasonOf, sentReasonOf } from '../api.ts'
import {
  autoConfirms,
  confirmedOf,
  canConfirm,
  describeBidAsk,
  describeCost,
  livePrice,
  quoteIsOf,
  watchTarget,
  withLivePrice,
  withLiveOption,
  type EntryQuote,
  formatDollars,
  describeContract,
  describeIv,
  chainKey,
  CLOSED_WARNING,
  drawnRequest,
  type DrawnPrices,
  expirationLabel,
  formatQuote,
  initialPick,
  movePick,
  sortedRows,
  formatVolume,
  type ChainSort,
  parseQuantity,
  requestOf,
  sideOf,
  openAction,
  describeCap,
  describeLossAtStop,
  describeMargin,
  describeMaxLoss,
  describeOverRisk,
  describeMonth,
  describeRisk,
  describeSession,
  describeStopLoss,
  describeTarget,
  liveProblem,
  parseStop,
  quantityPlaceholder,
  type Chain,
  chainConIds,
  chainDelta,
  spotSlot,
  withLiveQuotes,
  type OpenKind,
  type OpenPreview,
  type OpenRequest,
  type Pick,
} from '../openOrder.ts'
import { isContinuous } from '../futures.ts'
import type { ChainQuotesMessage } from '../types.ts'
import type { ChainWatch } from '../ws.ts'
import { DialogBackdrop } from './DialogBackdrop.tsx'
import { ContractText } from './ContractText.tsx'

type Props = {
  symbol: string
  kind: OpenKind
  // Sends as soon as the preview is ready, Cancel being all the dialog keeps
  auto?: boolean
  // The drawn position it is entered from, with the manual selection (spec 75): an option that waits at
  // IB for the underlying to touch its entry, with its stop and target
  drawn?: DrawnPrices
  // The account's mode, once its message has come
  mode: 'paper' | 'live' | null
  // Whether a Risk is set for what it opens (specs 51 and 69): it sizes a blank quantity
  riskSet: boolean
  onClose: () => void
  // The live quote of the instrument asked for through onWatch
  quote: EntryQuote | null
  // The ticker's live price, null until heard: what an option's Underlying stop watches
  spot: number | null
  // What the dialog needs quoted now, null for nothing
  onWatch: (target: { symbol: string; con_id: number | null } | null) => void
  // The live spot and quotes of the manual selection's chain, as asked through onWatchChain
  chainQuotes: ChainQuotesMessage | null
  // The chain to stream now, null for none
  onWatchChain: (target: ChainWatch | null) => void
}

// What the backend answered for what's typed (its texts, trimmed, and the contract)
type Answer = { key: string; preview: OpenPreview | null; refusal: string | null }

// How long after the last key the preview is asked for
const PREVIEW_DELAY_MS = 250

/**
 * The Open dialog (spec 25): the preview of what would be sent, for shares
 * under their live bid, ask and spread, a quantity
 * (blank is the Risk's or the Budget's), the price of the stop, the shares'
 * or the one of an option's underlying (blank is the settings'), and Confirm, which places the order with its
 * Bracket and closes once IB accepts it. The backend's refusals show under
 * the form. Escape or a click outside cancels, sending nothing; while an
 * order is being sent it can't be cancelled or confirmed again.
 */
export function OpenDialog({
  symbol,
  kind,
  auto = false,
  drawn,
  mode,
  riskSet,
  onClose,
  quote,
  spot,
  onWatch,
  chainQuotes,
  onWatchChain,
}: Props) {
  const side = sideOf(kind)
  const action = openAction(kind)
  const isOption = kind === 'call' || kind === 'put'
  const isFuture = isContinuous(symbol)
  const [text, setText] = useState('')
  const [stopText, setStopText] = useState('')
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [sending, setSending] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  // The refusal of one that was sent, or may have been: it stays, and Confirm off, until the dialog closes
  const [sent, setSent] = useState<string | null>(null)
  // The chain of the manual selection: asked once for a call or a put, `auto` has none
  const [chain, setChain] = useState<{ chain: Chain | null; failure: string | null }>({
    chain: null,
    failure: null,
  })
  const [pick, setPick] = useState<Pick | null>(null)
  const [sort, setSort] = useState<ChainSort>('strike')
  const sendingRef = useRef(false)
  const firedRef = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const quantity = parseQuantity(text)
  const stop = parseStop(stopText)
  const key = `${text.trim()}|${stopText.trim()}`
  const requestNow = (): OpenRequest => ({
    ...requestOf(
      kind,
      symbol,
      quantity.type === 'quantity' ? quantity.value : null,
      conId,
      stop.type === 'price' ? stop.value : null,
    ),
    ...(drawn ? drawnRequest(drawn) : {}),
  })

  useEffect(() => {
    input.current?.focus()
  }, [])

  // An auto Open takes the backend's contract, not a manual pick
  const asked = isOption && !auto

  useEffect(() => {
    if (!asked) return
    let current = true
    fetchChain({ ...requestOf(kind, symbol, null), ...(drawn ? drawnRequest(drawn) : {}) }).then(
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
    // The drawing can't change under a dialog
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, kind, asked])

  const manual = !auto && chain.chain?.selection === 'manual' ? chain.chain : null
  // Nothing is previewed until the chain says what's to be bought
  const ready = !asked || chain.chain !== null
  const conId = manual ? pick?.conId : undefined

  // Every contract of the chain is streamed, so its prices, volume and delta move as IB sends them
  const streamed = manual ? chainConIds(manual) : null
  const streamedKey = streamed?.join(',') ?? null
  useEffect(() => {
    onWatchChain(streamedKey === null ? null : { symbol, con_ids: streamedKey.split(',').map(Number) })
  }, [symbol, streamedKey, onWatchChain])
  useEffect(() => () => onWatchChain(null), [onWatchChain])
  // A message heard for another underlying isn't this chain's
  const liveChain = chainQuotes?.symbol === symbol.trim().toUpperCase() ? chainQuotes : null

  // The preview of the quantity and the stop typed, a moment after the last
  // key; one that comes late for others isn't shown
  useEffect(() => {
    if (quantity.type === 'invalid' || stop.type === 'invalid' || !ready || (manual && conId === undefined)) return
    let current = true
    const asked = window.setTimeout(() => {
      previewOpen(requestNow()).then(
        (preview) => current && setAnswer({ key: `${key}|${conId ?? ''}`, preview, refusal: null }),
        (error) => current && setAnswer({ key: `${key}|${conId ?? ''}`, preview: null, refusal: reasonOf(error) }),
      )
    }, PREVIEW_DELAY_MS)
    return () => {
      current = false
      window.clearTimeout(asked)
    }
    // quantity and stop are read through key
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
  // A waiting one's entry is estimated at the drawn price: the quote now says nothing of it
  const price = recorded && live && !drawn ? livePrice(kind, live) : null
  // The contract's delta is the one the chain's table shows, streamed with it
  const delta =
    recorded?.option && manual ? chainDelta(manual, liveChain?.quotes ?? null, recorded.option.con_id) : null
  const preview = !recorded || drawn ? recorded : withLiveOption(withLivePrice(recorded, price), spot, delta)
  const about = drawn ? '≈ ' : ''
  const option = preview?.option
  const lossAtStop = preview && describeLossAtStop(preview)
  const maxLoss = preview && describeMaxLoss(preview)
  const cap = preview && describeCap(preview)
  const month = describeMonth(preview)
  const margin = preview && describeMargin(preview)
  const overRisk = preview && describeOverRisk(preview)
  const session = preview && describeSession(preview)
  // The underlying's: the manual chain says it too, while a pick is previewed
  const iv = describeIv(symbol, recorded ?? manual)
  const stale = price !== null && live?.stale === true
  const bidAsk = describeBidAsk(live)
  const cost = preview && describeCost(preview)
  const problem =
    sent !== null
      ? sent
      : quantity.type === 'invalid'
        ? 'Quantity must be a whole number above 0'
        : stop.type === 'invalid'
          ? `${isOption ? 'Underlying stop' : 'Stop price'} must be a number above 0`
          : mode === null
            ? 'Account mode (PAPER / LIVE) unknown: wait for the account'
            : (refusal ?? chain.failure ?? shown?.refusal ?? (preview && liveProblem(preview)))
  const loading = quantity.type !== 'invalid' && stop.type !== 'invalid' && chain.failure === null && shown === null

  const close = () => {
    if (!sendingRef.current) onClose()
  }

  const confirm = () => {
    if (sendingRef.current || !preview || !canConfirm({ preview, quantity, stop, sending, sent, mode })) return
    sendingRef.current = true
    setSending(true)
    setRefusal(null)
    const sends = confirmedOf(requestNow(), preview)
    placeOpen(drawn ? { ...sends, entry_side: preview.entry_side } : sends).then(
      () => {
        sendingRef.current = false
        onClose()
      },
      (error) => {
        sendingRef.current = false
        setSending(false)
        setRefusal(reasonOf(error))
        setSent(sentReasonOf(error))
      },
    )
  }

  // Sends once the preview is valid; a refusal stays, with Cancel
  useEffect(() => {
    if (!autoConfirms({ auto, fired: firedRef.current, refusal, preview, quantity, stop, sending, sent, mode })) return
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
            setPick(movePick(manual, pick, move, sort))
          }
        }}
      >
        <div className="open-dialog-head" data-dialog-handle>
          <h2 id={`${id}-title`}>
            {action.verb} <span className={`term term-${action.tone}`}>{action.term}</span> {symbol}
            {month && ` · ${month}`}
          </h2>
          {mode !== null && (
            <span className={`account-mode account-mode-${mode}`}>{mode === 'paper' ? 'PAPER' : 'LIVE'}</span>
          )}
        </div>
        {manual && pick && (
          <ChainTable
            chain={manual}
            pick={pick}
            sort={sort}
            onSort={setSort}
            disabled={sending}
            onPick={setPick}
            live={liveChain}
            symbol={symbol}
          />
        )}
        {!auto && (
        <label className="open-dialog-field" htmlFor={`${id}-quantity`}>
          Quantity
          <input
            ref={input}
            id={`${id}-quantity`}
            value={text}
            placeholder={quantityPlaceholder(riskSet)}
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            disabled={sending}
            aria-invalid={quantity.type === 'invalid'}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        )}
        {!auto && !drawn && (
          <label className="open-dialog-field" htmlFor={`${id}-stop`}>
            {isOption ? 'Underlying stop' : 'Stop price'}
            <input
              id={`${id}-stop`}
              value={stopText}
              placeholder={isFuture ? 'from Settings' : 'optional'}
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              disabled={sending}
              aria-invalid={stop.type === 'invalid'}
              onChange={(event) => setStopText(event.target.value)}
            />
          </label>
        )}
        <dl className="open-dialog-preview" aria-live="polite">
          {isOption && (
            <>
              <dt>Contract</dt>
              <dd>{option ? <ContractText text={describeContract(option)} /> : '--'}</dd>
            </>
          )}
          {!isOption && (
            <>
              <dt>Bid / Ask</dt>
              <dd className={live?.stale ? 'open-dialog-stale' : undefined} aria-live="off">
                {bidAsk.bid === null && bidAsk.ask === null ? (
                  '--'
                ) : (
                  <>
                    <span className="open-dialog-bid">{bidAsk.bid ?? '--'}</span> /{' '}
                    <span className="open-dialog-ask">{bidAsk.ask ?? '--'}</span>
                    {bidAsk.spread !== null && ` · ${bidAsk.spread}`}
                  </>
                )}
              </dd>
            </>
          )}
          <dt>{isOption ? 'Price' : 'Entry'}</dt>
          <dd className={stale ? 'open-dialog-stale' : undefined}>
            {preview ? (
              <>
                {about}
                {formatDollars(preview.entry)} ·{' '}
                <span className={`term term-${preview.order_type === 'MKT' ? 'mkt' : 'lmt'}`}>{preview.order_type}</span>
                {price !== null ? ' · live' : ''}
                {stale ? ' (stale)' : ''}
              </>
            ) : (
              '--'
            )}
          </dd>
          {drawn && preview?.option && (
            <>
              <dt>At entry</dt>
              <dd>≈ Δ {preview.option.delta.toFixed(2)}</dd>
              <dt>Waits at IB</dt>
              <dd>
                {symbol} {preview.entry_side === 'above' ? '≥' : '≤'} {formatDollars(preview.entry_price!)}
              </dd>
            </>
          )}
          <dt>{isFuture ? 'Notional' : 'Cost'}</dt>
          <dd>
            {cost ? (
              <>
                {about}
                <strong>{cost.quantity}</strong>
                {cost.sum}
              </>
            ) : loading ? (
              'loading…'
            ) : (
              '--'
            )}
            {cap && <div className="open-dialog-note">{cap}</div>}
          </dd>
          {margin !== null && (
            <>
              <dt>Margin</dt>
              <dd>{margin}</dd>
            </>
          )}
        </dl>
        <dl className="open-dialog-preview" aria-live="polite">
          <dt>Risk</dt>
          <dd>{(preview && describeRisk(preview)) ?? '--'}</dd>
          <dt>Stop loss</dt>
          <dd
            className={
              preview?.stop_loss != null || preview?.underlying_stop != null ? 'open-dialog-loss' : undefined
            }
          >
            {describeStopLoss(preview)}
          </dd>
          <dt>Take profit</dt>
          <dd className={preview?.take_profit != null ? 'open-dialog-gain' : undefined}>
            {preview ? describeTarget(preview) : '--'}
          </dd>
          {lossAtStop !== null && (
            <>
              <dt>Loss at stop</dt>
              <dd className="open-dialog-loss">
                <strong>{lossAtStop}</strong>
                {overRisk !== null && <div className="open-dialog-note" role="status">{overRisk}</div>}
              </dd>
            </>
          )}
          {maxLoss !== null && (
            <>
              <dt>Max loss</dt>
              <dd>
                {about}
                {maxLoss}
              </dd>
            </>
          )}
          {iv.measures.map((measure) => (
            <Fragment key={measure.label}>
              <dt>{measure.label}</dt>
              <dd>{measure.value}</dd>
            </Fragment>
          ))}
        </dl>
        {iv.warnings.length > 0 && (
          <div className="open-dialog-warning" role="status">
            {iv.warnings.map((warning) => (
              <div key={warning}>{warning}</div>
            ))}
          </div>
        )}
        {drawn && (
          <div className="open-dialog-warning" role="status">
            {CLOSED_WARNING}
          </div>
        )}
        {session && (
          <div className="open-dialog-warning" role="status">
            {session}
          </div>
        )}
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
              disabled={!canConfirm({ preview, quantity, stop, sending, sent, mode })}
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
  sort: ChainSort
  onSort: (sort: ChainSort) => void
  disabled: boolean
  onPick: (pick: Pick) => void
  // What IB streams of the chain, null before it has sent any
  live: ChainQuotesMessage | null
  symbol: string
}

/** The contracts of the manual selection: a tab per expiration, a row per strike, the highest on top (↑ ↓ rows, Page Up / Down expirations). */
function ChainTable({ chain, pick, sort, onSort, disabled, onPick, live, symbol }: TableProps) {
  const laid = withLiveQuotes(
    chain.expirations[pick.expiration]?.contracts ?? [],
    live?.quotes ?? null,
  )
  const rows = sortedRows(laid, sort)
  // The spot the chain was asked at, then the one streamed: a line among the strikes shows where it is
  const spot = live?.spot ?? chain.spot
  // The spot's line only means something among strikes in order
  const byStrike = sort === 'strike'
  const slot = byStrike ? spotSlot(rows, spot) : { before: -1, nearest: -1 }
  // The spot's line comes into view with each expiration, not with each tick
  const spotRow = useRef<HTMLTableRowElement>(null)
  useEffect(() => {
    spotRow.current?.scrollIntoView({ block: 'center' })
  }, [pick.expiration])
  const selected = useRef<HTMLTableRowElement>(null)
  // In braces: scrollIntoView returns a Promise in newer browsers, which React would take for a clean-up
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [pick.conId])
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
                next = movePick(chain, next, { type: 'expiration', step }, sort)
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
              <th className="chain-bid">Bid</th>
              <th className="chain-ask">Ask</th>
              <th>Spread</th>
              <th>Delta</th>
              <th>Volume</th>
              <th
                className="chain-sortable"
                aria-sort={byStrike ? 'none' : 'descending'}
                title={byStrike ? 'Sort by score' : 'Sort by strike'}
                onClick={() => !disabled && onSort(byStrike ? 'score' : 'strike')}
              >
                Score{byStrike ? '' : ' ▼'}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c, index) => (
              <Fragment key={c.con_id}>
                {index === slot.before && <SpotRow rowRef={spotRow} symbol={symbol} spot={spot} stale={live?.stale === true} />}
                <tr
                  ref={c.con_id === pick.conId ? selected : undefined}
                  aria-selected={c.con_id === pick.conId}
                  className={[c.reject ? 'chain-weak' : '', index === slot.nearest ? 'chain-nearest' : ''].join(' ').trim() || undefined}
                  title={c.reject ? `Fails a filter: ${c.reject}` : undefined}
                  onClick={() => !disabled && onPick({ ...pick, conId: c.con_id })}
                >
                  <td>
                    {c.strike}
                    {c.con_id === chain.auto_con_id && <span className="chain-auto"> auto</span>}
                  </td>
                  <td className="chain-bid"><span key={c.bid} className="chain-flash">{formatQuote(c.bid)}</span></td>
                  <td className="chain-ask"><span key={c.ask} className="chain-flash">{formatQuote(c.ask)}</span></td>
                  <td><span key={c.spread} className="chain-flash">{formatQuote(c.spread)}</span></td>
                  <td><span key={c.delta} className="chain-flash">{c.delta.toFixed(2)}</span></td>
                  <td><span key={c.volume} className="chain-flash">{formatVolume(c.volume)}</span></td>
                  <td>{c.score === null ? '--' : c.score}</td>
                </tr>
              </Fragment>
            ))}
            {byStrike && slot.before === rows.length && <SpotRow rowRef={spotRow} symbol={symbol} spot={spot} stale={live?.stale === true} />}
          </tbody>
        </table>
      </div>
      <div className="chain-reason">
        {rows.find((c) => c.con_id === pick.conId)?.reject ?? ''}
      </div>
    </div>
  )
}

/** The underlying's price among the strikes: a line across the table, where the spot falls. */
function SpotRow({
  rowRef,
  symbol,
  spot,
  stale,
}: {
  rowRef: RefObject<HTMLTableRowElement | null>
  symbol: string
  spot: number
  stale: boolean
}) {
  return (
    <tr
      ref={rowRef}
      className={stale ? 'chain-spot chain-spot-stale' : 'chain-spot'} aria-label="Spot price">
      <td colSpan={7}>
        <span>
          {symbol.trim().toUpperCase()} {spot.toFixed(2)}
          {stale ? ' (stale)' : ''}
        </span>
      </td>
    </tr>
  )
}
