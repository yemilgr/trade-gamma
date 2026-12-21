# 24. The companion only advises, through the user's Claude Code, and its advice is recorded

Date: 2026-12-11 · Status: accepted · Amends 0003: the companion's recommendations are recorded, and holdings are sent to Anthropic

## Context

The user wants an AI companion that watches price, gamma, volume and holdings and recommends entries, partials and exits. The user has a Claude Pro subscription, no Max plan and so no included API credit, and does not want to pay per token.

## Decision

- It advises only. It has no tools, no MCP servers and none of the user's Claude Code settings, so it cannot reach an order, the account or the machine. The user's connectors include order tools.
- It runs on the user's subscription login through the Agent SDK, behind an interface that an API key engine can replace.
- Events wake it, with limits the backend enforces (among them, no automatic calls above 80 % of the 5-hour window); it is not a loop that asks all the time.
- It runs the installed `claude` with `ANTHROPIC_API_KEY` blanked, and answers with plain JSON the backend validates, so it needs no tool at all.
- The page builds the market briefing (as in 0023); the backend adds the holdings, without account number or balances.
- Recommendations are recorded in SQLite with what the price did next. Quantity, average price and P&L are not recorded, and no session transcript is written.

## Considered options

- **Looping `claude -p` every minute**: about 390 calls a session, mostly saying nothing new. At about 0.1 % of the 5-hour window a call (measured, spec 57 ticket 01) it would likely fit, but takes from the limits the user codes and chats with.
- **API key**: the documented way for apps, but billed apart from the subscription.
- **Letting it trade, or prepare orders**: nothing yet shows its advice is any good.
- **Installing claude-trading-skills**: written for swing and long-term investing over files and screenshots, not live intraday gamma.
- **Not recording**: no way to tell whether the companion helps.

## Consequences

- Heavy use eats into the user's Claude limits; when they run out the companion stops.
- Anthropic's docs neither allow nor forbid a personal app on one's own subscription login (read 2026-12-11); the terms may change.
- Holdings leave the machine each time the companion looks at them.
- No advice with the app closed.
- Since spec 70 the day's executions of the ticker (time, side, contract and price, never the quantity), from the oldest of the recommendations the briefing carries, are sent to the model too, so it knows what the user did with its advice. They are not recorded in the journal.
- Since spec 70 the journal keeps a holding's stop and take profit, to measure what an action on it saved. One at the average price is kept only as the fact that there was one, and that action is not measured.
