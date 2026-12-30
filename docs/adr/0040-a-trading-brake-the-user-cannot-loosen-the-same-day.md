# 40. A Trading Brake the user can't loosen the same day

Date: 2026-12-30 · Status: accepted · Spec 80 · Adds to the rules of 0006; amends 0036 in when a waiting entry is cancelled, and 0038: the journal now also decides

## Context

The Daily Loss Limit stops the Opens once the money is lost. The user also wants to be stopped before that, by a losing streak or by too many Opens in a day. Unlike the other rules, this one guards against the user's own state of mind, at the moment they are most likely to want it gone.

## Decision

- Two more rules in the backend, each off unless set: a **Losing Streak Pause** (some minutes from the close of the last of N losses in a row) and a **Daily Open Limit**. Like every rule, they never refuse a Close.
- They are worked out from the **trading journal's** executions, so they count the whole account, TWS included, by ET date. Their state isn't stored.
- **In LIVE, loosening one waits until the next ET day; tightening one applies at once.** There is no button to skip it. PAPER is free, and with no account connected it is treated as LIVE.
- While it can't be told (the day's executions not in yet), an Open is refused. A closed trade whose P&L doesn't come within 30 s is skipped, as incomplete ones are.
- Waiting entries (0036) are cancelled when a pause starts, and hold a place in the Daily Open Limit until then.

## Considered options

- **A "Resume anyway" button, or a setting that applies at once**, as the Daily Loss Limit's does: one click away, it would stop nobody when it matters.
- **Only the app's own Opens**: simpler, but a loss taken in TWS wouldn't count.
- **Leaving the waiting entries**: they were planned calmly, but one could fill in the middle of a pause.
- **Refusing for as long as any P&L is missing**: stricter, but one report IB never sends would block the whole day.
- **Counting positions opened, not orders**: averaging down wouldn't count, and that is much of what the rule is for.

## Consequences

- A mistake made while tightening in LIVE can't be undone until the next day: the page asks first.
- What applies today can differ from what is set, so both are shown, and what applies is kept with its date.
- The Daily Loss Limit can still be raised in the middle of the day. It is the odd one out now; changing it is another decision.
- A fault in the journal can now refuse an Open, though never a Close.
- It isn't a lock: TWS stays open to the user.
- The day turns at midnight ET for futures too, so an overnight session has two counts, and a pause ends at midnight.
