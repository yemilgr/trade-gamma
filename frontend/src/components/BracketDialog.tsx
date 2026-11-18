import { useEffect, useRef, useState } from 'react'
import { instrumentName } from '../account.ts'
import {
  bracketNotes,
  bracketQuestion,
  bracketRequest,
  contextOf,
  distanceOf,
  formatPercent,
  formatResult,
  fractionOf,
  legRange,
  legRefusal,
  legResult,
  loadRemembered,
  percentOf,
  priceAt,
  priceFromPercent,
  rememberDistances,
  startPrice,
  type Context,
  type LegKind,
} from '../bracket.ts'
import { fetchBracket, placeBracket, reasonOf } from '../api.ts'
import type { BracketPreview, PositionRow } from '../types.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'

type Props = {
  position: PositionRow
  mode: 'paper' | 'live'
  onDone: () => void
  onCancel: () => void
}

const LABELS: Record<LegKind, string> = { stop: 'Stop loss', take_profit: 'Take profit' }
const STEPS = 1000

type Leg = { on: boolean; price: number }

/**
 * Puts a stop loss and a take profit on a holding (spec 45, ADR 0015): a
 * slider, a price and a percent from the average price for each leg, and what
 * it would win or lose there. Starts at the prices the holding has, else at the
 * last distances kept. Nothing is sent until Confirm; PAPER sends on it and
 * LIVE asks again (ADR 0007). A refusal of the backend leaves the dialog open.
 */
export function BracketDialog({ position, mode, onDone, onCancel }: Props) {
  const [preview, setPreview] = useState<BracketPreview | null>(null)
  const [legs, setLegs] = useState<Record<LegKind, Leg> | null>(null)
  const [busy, setBusy] = useState(false)
  const [armed, setArmed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sending = useRef(false)

  useEffect(() => {
    let live = true
    fetchBracket(position.id)
      .then((answer) => {
        if (!live) return
        setPreview(answer)
        const ctx = contextOf(position, answer)
        const kept = loadRemembered()[answer.option ? 'option' : 'share']
        setLegs({
          stop: { on: true, price: answer.stop ?? startPrice('stop', kept.stop, ctx) },
          take_profit: { on: true, price: answer.take_profit ?? startPrice('take_profit', kept.take_profit, ctx) },
        })
      })
      .catch((failure) => live && setError(reasonOf(failure)))
    return () => {
      live = false
    }
  }, [position])

  const ctx = preview ? contextOf(position, preview) : null
  const refusals = ctx && legs
    ? (Object.keys(legs) as LegKind[]).map((kind) => (legs[kind].on ? legRefusal(kind, legs[kind].price, ctx) : null))
    : []
  const anyOn = legs !== null && (legs.stop.on || legs.take_profit.on)
  const blocked = !preview || !preview.eligible || !anyOn || refusals.some((reason) => reason !== null)
  const refusal = preview && !preview.eligible ? preview.reason : error
  const edit = preview !== null && (preview.stop !== null || preview.take_profit !== null)
  const name = instrumentName(position)

  const set = (kind: LegKind, change: Partial<Leg>) => {
    setLegs((before) => before && { ...before, [kind]: { ...before[kind], ...change } })
    setError(null)
  }

  const send = async () => {
    if (sending.current || blocked || !legs || !ctx || !preview) return
    if (mode === 'live' && !armed) {
      setArmed(true)
      return
    }
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      const stop = legs.stop.on ? legs.stop.price : null
      const target = legs.take_profit.on ? legs.take_profit.price : null
      await placeBracket(position.id, bracketRequest(stop, target, position.qty))
      rememberDistances(ctx.option, {
        ...(stop !== null && { stop: distanceOf('stop', stop, ctx) }),
        ...(target !== null && { take_profit: distanceOf('take_profit', target, ctx) }),
      })
      onDone()
    } catch (failure) {
      setError(reasonOf(failure))
      setBusy(false)
      setArmed(false)
    } finally {
      sending.current = false
    }
  }

  return (
    <ConfirmDialog
      wide
      question={bracketQuestion(name, Math.abs(Math.round(position.qty)), edit)}
      confirm={armed ? 'Yes, Bracket on LIVE' : edit ? 'Update Bracket' : 'Create Bracket'}
      busy={busy || blocked}
      detail={
        <div className="bracket-form">
          <p className="close-detail">
            <span className={`account-mode account-mode-${mode}`}>{mode === 'paper' ? 'PAPER' : 'LIVE'}</span>{' '}
            {!preview && !error && 'Checking…'}
            {ctx && `Entry ${ctx.average.toFixed(2)} · Market ${ctx.last.toFixed(2)}`}
          </p>
          {ctx && legs && preview?.eligible &&
            (['stop', 'take_profit'] as const).map((kind, index) => (
              <LegEditor
                key={kind}
                kind={kind}
                ctx={ctx}
                leg={legs[kind]}
                refusal={refusals[index]}
                disabled={busy}
                onChange={(change) => set(kind, change)}
              />
            ))}
          {preview?.eligible && bracketNotes(preview).map((note) => (
            <p key={note} className="close-detail">
              {note}
            </p>
          ))}
          {armed && !busy && (
            <p className="close-detail" role="status">
              This is the LIVE account: confirm again to send it.
            </p>
          )}
          {refusal && (
            <p className="close-error" role="alert">
              {refusal}
            </p>
          )}
        </div>
      }
      onConfirm={send}
      onCancel={() => !sending.current && onCancel()}
    />
  )
}

function LegEditor({
  kind,
  ctx,
  leg,
  refusal,
  disabled,
  onChange,
}: {
  kind: LegKind
  ctx: Context
  leg: Leg
  refusal: string | null
  disabled: boolean
  onChange: (change: Partial<Leg>) => void
}) {
  // What is being typed, in the field it is typed in, until it loses the focus
  const [draft, setDraft] = useState<{ field: 'price' | 'percent'; text: string } | null>(null)
  const range = legRange(kind, ctx)
  const percent = percentOf(leg.price, ctx.average)
  const result = legResult(leg.price, ctx)
  const id = `bracket-${kind}`

  const type = (field: 'price' | 'percent', text: string) => {
    setDraft({ field, text })
    const value = Number(text.replace(',', '.'))
    if (text.trim() === '' || !Number.isFinite(value)) return
    onChange({ price: field === 'price' ? value : priceFromPercent(value, ctx.average, ctx.tick) })
  }
  const shown = (field: 'price' | 'percent', text: string) => (draft?.field === field ? draft.text : text)

  return (
    <div className={`bracket-leg bracket-leg-${kind}${leg.on ? '' : ' bracket-leg-off'}`}>
      <label className="bracket-leg-head" htmlFor={`${id}-on`}>
        <input
          id={`${id}-on`}
          type="checkbox"
          checked={leg.on}
          disabled={disabled}
          onChange={(event) => onChange({ on: event.target.checked })}
        />
        {LABELS[kind]}
        {leg.on && (
          <span className={`bracket-result ${result >= 0 ? 'positive' : 'negative'}`}>{formatResult(result)}</span>
        )}
      </label>
      {leg.on && (
        <>
          <input
            type="range"
            className="bracket-slider"
            aria-label={`${LABELS[kind]} slider`}
            min={0}
            max={STEPS}
            step={1}
            value={Math.round(fractionOf(leg.price, range) * STEPS)}
            disabled={disabled}
            onChange={(event) => {
              setDraft(null)
              onChange({ price: priceAt(Number(event.target.value) / STEPS, range, ctx.tick) })
            }}
          />
          <div className="bracket-fields">
            <label>
              Price
              <input
                type="text"
                inputMode="decimal"
                aria-label={`${LABELS[kind]} price`}
                value={shown('price', leg.price.toFixed(2))}
                disabled={disabled}
                onChange={(event) => type('price', event.target.value)}
                onBlur={() => setDraft(null)}
              />
            </label>
            <label>
              % of entry
              <input
                type="text"
                inputMode="decimal"
                aria-label={`${LABELS[kind]} percent from entry`}
                value={shown('percent', formatPercent(percent).replace('−', '-').replace('%', '').replace('+', ''))}
                disabled={disabled}
                onChange={(event) => type('percent', event.target.value)}
                onBlur={() => setDraft(null)}
              />
            </label>
          </div>
          {refusal && (
            <p className="close-error" role="alert">
              {refusal}
            </p>
          )}
        </>
      )}
    </div>
  )
}
