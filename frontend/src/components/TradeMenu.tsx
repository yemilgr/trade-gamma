import { OPEN_CALL, OPEN_LONG, OPEN_PUT, OPEN_SHORT, type Shortcut } from '../shortcut.ts'
import type { OpenKind } from '../openOrder.ts'
import { Menu } from './Menu.tsx'

const ENTRIES: { kind: OpenKind; verb: string; what: string; tone: 'buy' | 'sell'; shortcut: Shortcut }[] = [
  { kind: 'long', verb: 'Long', what: 'shares', tone: 'buy', shortcut: OPEN_LONG },
  { kind: 'short', verb: 'Short', what: 'shares', tone: 'sell', shortcut: OPEN_SHORT },
  { kind: 'call', verb: 'Buy', what: 'call', tone: 'buy', shortcut: OPEN_CALL },
  { kind: 'put', verb: 'Buy', what: 'put', tone: 'sell', shortcut: OPEN_PUT },
]

type Props = {
  symbol: string
  // An index future: long and short only, never its options (spec 72)
  future: boolean
  // As the shortcut would: it opens the preview, or the Open on the chart
  onTrade: (kind: OpenKind) => void
}

/** The Open entries (spec 25) as a button: each does what its shortcut does, and none sends an order. */
export function TradeMenu({ symbol, future, onTrade }: Props) {
  return (
    <Menu
      id="trade"
      label="Trade"
      icon={null}
      title={symbol ? `Trade ${symbol}` : 'Trade'}
      summary="Trade"
      buttonClassName="trade-button"
      panelClassName="trade-panel"
      alignEnd
    >
      {(close) => (
        <>
          {ENTRIES.filter(({ kind }) => !future || kind === 'long' || kind === 'short').map(
            ({ kind, verb, what, tone, shortcut }) => (
              <button
                key={kind}
                type="button"
                className="trade-entry"
                aria-keyshortcuts={shortcut.keys}
                onClick={() => {
                  close()
                  onTrade(kind)
                }}
              >
                <span>
                  <strong className={`account-tag-${tone}`}>{verb}</strong> {what}
                </span>
                <kbd>{shortcut.hint}</kbd>
              </button>
            ),
          )}
          <p className="menu-foot">Opens a preview. Nothing is sent yet.</p>
        </>
      )}
    </Menu>
  )
}
