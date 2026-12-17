# 28. An option's stop can watch the underlying's price, and size the Open

Date: 2026-12-17 · Status: accepted, the order and the sizing implemented (spec 69, tickets 02 and 04) · Spec 69 · Amends 0007 in "a stop loss on the loss side" and 0010 in "a stop and a trailing stop exclude each other"

## Context

Spec 51 sizes an Open of shares by what it loses at its stop. An option's stop was only a percent of its premium, which no chart level corresponds to and which the spread, the implied volatility or time alone can trigger. The user picks the exit on the underlying's chart, and wants option Opens sized by the Risk at that exit.

## Decision

- The stop of an option bought from the app can be an **underlying stop**: a GTC market sell of the option with an IB price condition on the underlying, below for a call, above for a put. IB holds it, so it works with the app closed.
- It is the holding's only stop: typed, it replaces the percent one of the settings, and a stop or a trailing stop placed later replaces it. The take profit stays a limit on the premium.
- The Open is sized by `min(|delta| × distance to the stop, premium) × 100` per contract, against a Risk percent of the options' own. With no underlying stop, a contract counts for what the percent stop loses or else for its whole premium, and the Open isn't refused.
- The app knows the order by its own mark in `orderRef`, not by its type. **It is never sent, resized or sent again without its condition**: without it, it is an immediate market sell.
- Its price is the underlying's: it is drawn and dragged on the underlying's chart, and its side is checked against the underlying's price, not the holding's average price.

## Considered options

- **A stop on the premium at the estimated price**: an ordinary `STP`, which everything in the app handles already, but it fires with the underlying short of the level.
- **Only sizing, with no order**: simple, but the Risk means nothing if the exit isn't taken.
- **The app watching the price and selling**: no condition to trust IB with, but nothing protects the holding with the app closed.
- **A conditional limit sell**: bounds the price, but may not fill in the fall it is for.
- **Delta and gamma, or Black-Scholes, for the loss**: closer if the stop is hit at once, but they leave out time, so they buy too much when it isn't (spec 69 has the figures). Delta and gamma also gives a negative loss for a far stop. Delta alone overstates the move's loss, which makes up for about an hour of time decay, and can be checked by hand.

## Consequences

- The loss at the stop is an estimate. A tight stop hit late, a fall in implied volatility or a gap can lose more than the Risk; the whole premium is the most. The preview shows both.
- A market sell of an option with a wide spread fills badly.
- The condition is only evaluated in regular hours, when the option trades: after a gap past the level it sells at the open.
- Every path that handles a holding's stop has a third kind to know. One that doesn't could leave two stops, or send it without its condition.
- **Not checked against IB**: that it takes the order as a leg of an option's Bracket, its status while it waits, that it and the take profit cancel each other, that the condition of a live order can be changed, conditions on an index, and that the condition and the mark come back on reconnecting.
