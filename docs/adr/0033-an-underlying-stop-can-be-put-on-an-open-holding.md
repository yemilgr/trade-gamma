# 33. An Underlying stop can be put on an option already held, from the underlying's chart

Date: 2026-12-23 · Status: accepted · Spec 73 · Amended by 0037 (an exit in profit on the underlying) · Amends 0010 in "the charts that draw order lines" and 0028, whose stop was only born with an Open

## Context

ADR 0028 gave a bought option a stop at a price of its underlying, but only typed in the Open's dialog. Once the option is held, the app could only put a stop on its premium. The user decides the exit on the underlying's chart, often after the entry.

## Decision

- **Alt+S on a ticker's chart** places it, with the bar and the click of ADR 0010. The chart says what the price is of: on the contract's chart the same shortcut is still a stop on the premium. With several holdings on the ticker (its shares, its bought options) a list asks which one first; with one, there is no list.
- It **replaces every order that protects the holding**, its take profit too: IB would hold that one back for margin (0028). The bar says so before the click, the LIVE question and the notice again. If IB turns the new stop down, what was cancelled is put back.
- If Underlying stops are all the holding has, they are **moved**, each with its quantity, and the notice says what is left without one. Otherwise the new one is for the whole holding.
- Its side is judged by the underlying's price now, asked last, right before anything is cancelled.
- It is sent in **no OCA group**: it is the holding's only order, and IB refuses to resize one in a group (10326, seen in 0028's check).
- It can be placed with the market closed. The notice says it only works in regular hours, and sells at the open if the underlying opens past it.
- PAPER sends on the click; LIVE asks first.

## Considered options

- **A shortcut of its own**: no list when shares are held too, but one more to remember for the same gesture.
- **Choosing by the side of the click** (under the price the calls, over it the puts): no list, but it can't tell two calls apart.
- **Refusing while a take profit rests**: nothing is lost unasked, but the app has no button that cancels only that order.

## Consequences

- A holding protected this way has no exit in profit at IB.
- There is a moment with no stop, between the cancel of the old orders and IB taking the new one, as in 0017.
- A conditional market sell sent alone for a holding, not as a Bracket's leg: the user tried it and accepted it (2026-12-23), with no detail per check.
