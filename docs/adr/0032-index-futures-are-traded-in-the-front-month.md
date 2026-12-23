# 32. Index futures are traded, in their front month, always with a stop

Date: 2026-12-21 · Status: accepted; implemented (spec 72, tickets 02 to 05); opening from the chart and telling of a roll not yet · Spec 72 · Amends 0030 in "no trading"

## Context

ADR 0030 left continuous futures charted only. The user wants to open them long and short from the app with the rules shares have: a Budget, a Risk, a Bracket, the Daily Loss Limit. Three things about a future don't fit the shares' rules:

- Buying one spends nothing: IB holds back a margin. The Budget, "the money an Open may spend", has no direct meaning.
- It is leveraged and has a multiplier: 40 points are $80 on an MNQ and $800 on an NQ.
- It expires. The app rolls 5 sessions before the last trading day (ADR 0031). For futures with physical delivery (metals, bonds) the notice period starts before that, so the app's front month can be one IB won't let the user hold.

## Decision

- Only **index futures** are traded, which settle in cash: the S&P 500 (ES, MES, NES), the Nasdaq-100 (NQ, MNQ, NNQ), the Russell 2000 (RTY, M2K, N2K) and the Dow (YM, MYM, NDOW), each in its E-mini, micro and nano (added the same day: IB asks about $9,600 of margin for one MNQ, which a small account can't hold). The others stay charted only.
- An Open goes to the front month the chart follows. A holding stays in its month at a roll: the app tells the user and never rolls or closes it. The chart draws only the holding of the month it follows; the old one is managed from the Account drawer.
- The **Budget is counted in initial margin**, as IB's what-if order gives it for one contract. The second cap is IB's available funds, in place of the shares' buying power.
- **Every Open of a future needs a stop**, whatever sizes it. Shares and options keep theirs optional.
- It has settings of its own (`FUT_*`), in percentages, that inherit nothing from the shares'.
- Its whole session is treated alike: orders carry `outsideRth` (but market and limit ones, which work without it and draw IB's warning 2109) and keep their types, with none of ADR 0026's limits. With the market closed an Open is refused and a Close is accepted.

## Considered options

- **The Budget as notional value** (price × multiplier): the shares' formula unchanged, but one MNQ is about $50,000, so an ordinary Budget would never afford a contract.
- **The Budget as a maximum of contracts**: simple, but 5 MNQ and 5 NQ are ten times apart.
- **Trading every CME Group future**: needs a roll rule per product that goes ahead of the delivery notice.
- **The stop optional, as in shares**: consistent, but the loss of an unprotected leveraged position has no practical bound.
- **Settings in points**: how futures are spoken of, but one number doesn't fit all: 40 points are 0.16 % of NQ and 0.6 % of ES. The preview and the chart show points.
- **Rolling the holding automatically**: two orders nobody asked for, at a time the user didn't choose.

## Consequences

- An Open depends on one more answer from IB, the margin. It's asked for ahead and kept a few minutes. Without it a quantity sized by the Budget is refused, and a typed one goes ahead.
- A what-if goes out through the same call as a real order: sent without its mark it would be one. It has one place of its own in the code.
- Margin can rise after the Open, overnight for example, and IB can liquidate. The app doesn't watch for it.
- A stop doesn't protect across the daily break or the weekend: a gap can lose more than the Risk.
- After a roll there can be holdings in two months of one product.
- **Not checked against IB yet** (spec 72, tickets 01 and 08): the what-if's margin, stops and market orders overnight, and a market order sent in the daily break.
