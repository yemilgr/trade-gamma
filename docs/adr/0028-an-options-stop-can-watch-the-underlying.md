# 28. An option's stop can watch the underlying's price, and size the Open

Date: 2026-12-17 · Status: accepted, the order, the sizing, the line on the underlying's chart and the actions that replace it implemented (spec 69, tickets 02, 04, 05 and 06) · Spec 69 · Amends 0007 in "a stop loss on the loss side" and 0010 in "a stop and a trailing stop exclude each other" · Amended by 0033 (it can also be put on an open holding) and 0036 (a target in the same order, pending PAPER)

## Context

Spec 51 sizes an Open of shares by what it loses at its stop. An option's stop was only a percent of its premium, which no chart level corresponds to and which the spread, the implied volatility or time alone can trigger. The user picks the exit on the underlying's chart, and wants option Opens sized by the Risk at that exit.

## Decision

- The stop of an option bought from the app can be an **underlying stop**: a GTC market sell of the option with an IB price condition on the underlying, below for a call, above for a put. IB holds it, so it works with the app closed.
- It is the holding's only stop: typed, it replaces the percent one of the settings, and a stop or a trailing stop placed later replaces it.
- **No take profit goes beside it** (amended the same day, after ticket 03's check in PAPER). IB takes the settings' take profit as the other leg but holds it back for margin, as if the two sells could both fill and leave the option short, so it would never fill. The dialog says it isn't sent.
- The Open is sized by `min(|delta| × distance to the stop, premium) × 100` per contract, against a Risk percent of the options' own. With no underlying stop, a contract counts for what the percent stop loses or else for its whole premium, and the Open isn't refused.
- The app knows the order by its own mark in `orderRef`, not by its type. **It is never sent, resized or sent again without its condition**: without it, it is an immediate market sell.
- Its price is the underlying's: it is drawn and dragged on the underlying's chart, and its side is checked against the underlying's price, not the holding's average price.

## Considered options

- **A stop on the premium at the estimated price**: an ordinary `STP`, which everything in the app handles already, but it fires with the underlying short of the level.
- **Only sizing, with no order**: simple, but the Risk means nothing if the exit isn't taken.
- **The app watching the price and selling**: no condition to trust IB with, but nothing protects the holding with the app closed.
- **A conditional limit sell**: bounds the price, but may not fill in the fall it is for.
- **Delta and gamma, or Black-Scholes, for the loss**: closer if the stop is hit at once, but they leave out time, so they buy too much when it isn't (spec 69 has the figures). Delta and gamma also gives a negative loss for a far stop. Delta alone overstates the move's loss, which makes up for about an hour of time decay, and can be checked by hand.

- **Keeping the take profit** (tried in PAPER): with the legs in an OCA group of the app's, `ocaType` 1, IB still holds it back, and then refuses to resize the legs (10326). With the stop as a conditional `STP`, IB refuses the order (148): it takes conditions on Limit, Market, MidPrice, Relative and Snap orders only. Showing it held back would look like an exit that isn't there.

## Consequences

- A holding with an underlying stop has no exit in profit at IB: it's closed by hand.

- The loss at the stop is an estimate. A tight stop hit late, a fall in implied volatility or a gap can lose more than the Risk; the whole premium is the most. The preview shows both.
- A market sell of an option with a wide spread fills badly.
- The condition is only evaluated in regular hours, when the option trades: after a gap past the level it sells at the open.
- Every path that handles a holding's stop has a third kind to know. One that doesn't could leave two stops, or send it without its condition.
- A stop that replaces it is at a price of the premium, so the exit on the chart's level is given up. If IB turns the new one down, it is put back as it was; if it may still be live, it isn't, and the app says to check TWS.
- It isn't replaced while its Open is only partly filled, nor once it has started to sell: the app refuses and says so.
- Checked in PAPER (2026-12-17, ticket 03): IB takes the order as a leg of an option's Bracket, for a call and a put, keeps it `PreSubmitted` while it waits, and sells when the underlying crosses it.
- Checked there too: the quantity and the condition's price of the live order can be changed, and both come back after a restart.
- Checked in PAPER too (2026-12-18, tickets 05 to 07): the condition's price changed from the app, the stop replaced by BE Stop, BE Trail and the chart's stop and trailing stop, and moved past the entry level.
- **Not checked against IB**: conditions on an index (no market data for SPX on the account), a reconnection with the app running, and the Underlying stop put back after a refused replacement.
