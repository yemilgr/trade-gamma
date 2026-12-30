# 39. An Open of options can be adjusted and sent on its underlying's chart

Date: 2026-12-30 · Status: accepted, implemented, pending PAPER · Spec 79 · Amends 0027 in "calls and puts keep the dialog"

## Context

0027 kept calls and puts in the dialog because a contract can't be chosen on a chart. With the automatic selection the backend chooses it, and since 0036 one order can carry an option's stop and target at prices of the underlying.

## Decision

- A setting of the options' own, **Open options from**, sends Buy Call / Buy Put to the dialog (the default) or to the underlying's chart. With the manual selection it is always the dialog.
- On the chart it is a pending Open: nothing reaches IB before Transmit. Its lines are prices of the underlying, never of the premium.
- **It always has an Underlying stop**; the target can be removed. Both go as the one order of 0036, hung from an ordinary entry at the live premium.
- The lines start at the distances last sent, in percent of the underlying, kept apart from the shares'.
- **Transmit names the contract on screen.** The previews let the ranking choose, and it can choose another each time.

## Considered options

- **A removable stop**: without it the backend adds the settings' stop and take profit, percents of the premium that this chart can't draw, and an underlying target can't go beside a premium stop (0037).
- **Starting the lines from the settings' percents**: they are of the premium. Turning them into a price of the underlying by the delta gives a level that moves with each contract.
- **Letting the ranking choose at Transmit**, as the dialog does: fresher, but it can buy a contract the user never saw.

## Consequences

- The dollars on the lines are estimates by the delta alone.
- An option bought from the chart has no exit on its premium.
- The IV filter only warns of a contract that is named, so at Transmit it is the last preview, some 10 s old at most, that enforced it.
- The target can't be removed from the live order until the entry has filled: sent again alone, it would sell what isn't held.
