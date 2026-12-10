# 31 · Gráfico de contrato

Status: ready-for-agent

Vocabulario: [GLOSSARY.md](../../GLOSSARY.md) (**Gráfico**, **Gráfico activo**, **Capas**, **Disposición**, **Gráfico de contrato**, **Intervalo**). Todo el texto de la UI en inglés (ADR 0001).

## Problem Statement

Tengo una posición abierta en una opción y, al hacer clic en su fila del cajón de Cuenta, la app solo me carga el gráfico del subyacente. Para ver cómo se está moviendo el contrato que realmente tengo (mi precio de entrada frente al precio actual de la opción) no tengo dónde mirar dentro de la app.

## Solution

Al hacer clic en una fila de **posición** que sea una opción, el **gráfico activo** pasa a mostrar las velas de ese contrato (un **Gráfico de contrato**), con volumen y una línea con mi precio medio de entrada. No cambia la **Disposición**. Para volver al subyacente uso el lanzador (⌘K) o hago clic en otra fila. Es temporal: no se guarda y, al recargar, el gráfico vuelve al subyacente.

## User Stories

1. As a trader with an open option position, I want to click its row in the Account drawer's positions, so that the active chart shows that contract's candles.
2. As a trader, I want the chart to show the contract's volume, so that I can see how much it trades.
3. As a trader, I want a horizontal line at my average entry price (`avg_price`), so that I can see at a glance whether the contract is above or below what I paid.
4. As a trader, I want the line labelled in English (e.g. "Avg entry"), so that it reads like the rest of the UI.
5. As a trader, I want the top bar to show the contract's name (e.g. `SPY Nov 21 '26 600 C`) instead of a ticker, so that I know what I'm looking at.
6. As a trader, I want the contract chart to use the same intervals as every other chart, so that I can switch between 1m, 5m, etc. as usual.
7. As a trader, I want the contract's live price to update the last candle, so that I can follow it in real time.
8. As a trader, I want candles built from TRADES and, if IB returns none, from MIDPOINT, so that an illiquid contract still shows a price.
9. As a trader, I want a notice in English on the chart when IB returns no data for the contract, so that I don't mistake an empty chart for a bug.
10. As a trader, I want the contract chart to hide GEX, liquidity and indicators, so that levels computed for the underlying aren't read against option prices.
11. As a trader, I want my layers settings left untouched, so that going back to an underlying shows them as I had them.
12. As a trader, I want the drawing tools on the contract chart, saved per contract (`opt:<conId>`, ADR 0014), so that drawings don't mix option prices with the underlying's.
13. As a trader, I want the layout (1 to 6 charts) not to change when I click, so that the click always does one predictable thing. *(Extended: a plain click still does not; ⌘+click focuses the chart showing it, or opens it in an empty or added chart; `docs/SPEC.md` §8.1.)*
14. As a trader, I want to go back to the underlying with the launcher (⌘K) or by clicking another row, so that no new control is needed.
15. As a trader, I want the contract chart not to be saved in the layout or in recent tickers, so that a reload brings back my usual underlying.
16. As a trader, I want clicking a stock or future row to behave as today, so that nothing changes for what isn't an option.
17. As a trader, I want open-order rows to behave as today, so that this feature only touches positions.
18. As a trader, I want the chart to keep its last state with a "Position closed" notice if I close the position while watching it, so that I don't lose the picture.
19. As a trader, I want the same when the contract expires, so that an expired position doesn't blank the chart.
20. As a trader, I want the contract chart to work on any of the layout's charts when it is the active one, so that it fits multi-chart layouts.
21. As a trader, I want clicking Close / Close Half to keep working without also loading the chart, so that closing a position is not affected.
22. As a trader, I want keyboard access (Enter on the row's instrument button) to do the same as a click, so that the drawer stays accessible.
23. As a trader, I want a tooltip on the row that says what it loads ("Load SPY Nov 21 '26 600 C"), so that it is clear the click opens the contract.
24. As a trader, I want times shown on the 24-hour ET clock and numbers `en-US`, so that the contract chart is consistent with the others.

## Implementation Decisions

- **A chart's subject becomes a ticker or a contract.** The model that decides what a row loads (today it returns only the underlying's ticker) returns either a ticker (stocks, ETFs, indices, as now) or a contract target: the contract id (`conId`, already the position row's `id`), the display name, and the average entry price. A future with no ticker still loads nothing.
- **Only positions open a contract chart.** Open-order rows keep loading the underlying; so do non-option positions.
- **Backend: candles for a contract by `conId`.** A new read endpoint, parallel to the per-symbol candles one, returns the contract's candles for the same intervals. It qualifies the contract by `conId` instead of resolving a ticker. History comes from TRADES; when empty, from MIDPOINT. No pre-market, no sessions/profiles, no "earlier stretch" beyond what the existing history loading already does for the interval, unless it comes for free.
- **Backend: live updates.** The contract's price streams through the existing live-line machinery (one `Ticker` per contract; go through `Level1Lines` as ARCHITECTURE describes, never a second raw streaming line). The socket's subscription gains a contract variant next to the ticker one.
- **Failures.** A contract IB doesn't recognise or has no data for gives a rejection with an English reason, shown as a notice on the chart; every IB request goes through `answers.answered`.
- **Frontend: contract chart is temporary state of the active chart.** It lives outside the persisted layout and the settings, is not a recent ticker, and is lost on reload. Selecting any ticker (launcher, other row) replaces it.
- **Layers.** While a chart shows a contract, GEX, liquidity and indicators are not requested nor drawn, and the stored layer settings are not modified. Volume and an entry-price line are drawn.
- **Drawings.** Enabled on a contract chart, saved under the contract's own key `opt:<conId>`, never under a ticker (amended, ADR 0014).
- **Closed or expired position.** If the position leaves the account's positions while shown, the chart stays with the last data and a "Position closed" notice.
- **Top bar.** Shows the contract's name; interval picker works as usual.
- **Glossary.** **Gráfico de contrato** is already added to `GLOSSARY.md`. `docs/ARCHITECTURE.md` entries for the touched modules are updated in the same change. No ADR (easy to reverse, no real trade-off).

## Testing Decisions

A good test checks external behavior (what the endpoint returns, what a row loads, what a chart shows), not how modules call each other.

Two seams, no component tests (the repo has none):

1. **Backend, HTTP against the fake `ib_async.IB`** (`tests/conftest.py`; prior art: `test_api.py`, `test_api_premarket.py`, `test_candles_*.py`). Cases: TRADES candles for a `conId`; MIDPOINT when TRADES is empty; unknown contract / no data gives a rejection with its English reason; the live update for a contract subscription; a request that IB never answers ends through `answers.answered`.
2. **Frontend, vitest on the pure models** (prior art: `account.test.ts`, `layout.test.ts`, `tickerData.test.ts`). Cases: an option position row gives a contract target (id, name, avg entry); stock, future and order rows give what they gave before; the contract chart is not in what the layout saves nor in recent tickers; layers are off for it (drawings, since ADR 0014, are on and kept under `opt:<conId>`) while the stored settings stay as they were; a position missing from the account leaves the "Position closed" state.

## Out of Scope

- Showing the underlying and the contract at the same time (a 2-chart layout); returning to the underlying is manual.
- GEX, liquidity, indicators and pre-market on the contract chart (drawings were out of scope here; ADR 0014 brought them in).
- Persisting the contract chart (layout, recents, reload).
- Opening a contract chart from open orders, the watchlist or the launcher.
- Charts for stocks' or futures' own contracts beyond today's behavior.

## Further Notes

- IB's behavior for illiquid options (TRADES empty, MIDPOINT availability, error codes, historical data permissions) is a guess until checked against TWS, like the other IB codes in CLAUDE.md. Verify by hand with a real option position.
- The working tree had unrelated uncommitted changes (trading/closing work, `AccountDrawer.tsx`) when this spec was written; land or set them aside before implementing, since this touches the same drawer.
