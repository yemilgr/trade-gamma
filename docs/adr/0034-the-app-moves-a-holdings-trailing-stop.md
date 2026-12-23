# 34. The app moves a holding's trailing stop, over a real stop that rests at IB

Date: 2026-12-23 · Status: accepted, implemented; tried by the user (2026-12-23) · Spec 74 · Amends 0007 in "LIVE asks first" (once per trail, not per move), 0009 in "BE Trail sends a `TRAIL`", 0010 in "the trail shortcut sends a `TRAIL`" and 0026 in "a trailing stop has no form that works outside regular hours"

## Context

The trailing stop was IB's `TRAIL`. The chart only knows where IB has moved it when IB sends the order again, its line is grey and locked, and one on an option's premium isn't on the underlying's chart. It trails by a fixed distance, in dollars from the app, and IB offers nothing based on candles. The user wants to see it move and to choose how it trails.

## Decision

- A **Managed Trail** is an ordinary stop that rests at IB (`STP`, or an Underlying stop's condition) plus a rule in the backend that changes its price behind the market. What the chart draws is the price of the order itself.
- The app only moves it in the holding's favour. Only the user, by dragging, takes it further from the market.
- With the app closed or disconnected the stop stays at its last level: it still protects, but no longer trails. On return it goes on from the price and candles there are then; a high reached meanwhile is not made up for, since its level could be past the market and sell at once.
- A stop moved in TWS while the app was away pauses the trail until the user resumes it.
- The rule runs in the backend, on an interval of its own, so no chart needs to be open or stay on its interval.
- LIVE asks once, when the trail is placed or edited, and says that the app will then move the stop by itself.
- IB's `TRAIL` stays as something to convert to by hand (`Hand to IB`), for leaving the app closed. Not for shares outside regular hours, where it would replace a stop that works with one that does not.
- The price followed never contradicts the quote (an option's old print is not followed), and no sell stop is sent at or past the bid, nor a buy stop at or past the ask.

## Considered options

- **IB's `TRAIL`, better drawn**: goes on trailing with the app closed, but only by dollars or percent, and the chart shows a level that is estimated or late.
- **IB's adjustable stop** (a stop that becomes a `TRAIL` at a trigger price): IB does the activation, with the same limits after it.
- **A stop only in the app, which sells when the price gets there**: any rule, no changes sent to IB, but nothing protects the holding with the app closed.
- **Making up for the high missed while away**: truer to a trailing stop, but it can sell on reconnecting.
- **Turning into IB's `TRAIL` automatically on closing the app**: a cancel and a new order nobody asked for, in a moment that may not finish.

## Consequences

- The app now changes live orders with nobody asking for each change. Three rejections in a row pause the trail, and the stop stays where IB last took it.
- The stop trails only while the app is connected. The desktop app warns on quitting.
- Every path that cancels a stop and sends it again (0017, 0020) gives it a new order id: the trail belongs to the holding and has to follow the new order.
- `Hand to IB` has the moment without a stop of 0017.
- Outside regular hours the shares' stop is an `STP LMT` (0026) and may not fill.
- **Not confirmed item by item** (the user reported the PAPER check done, with no detail):
  - changing one order's price as often as once a second for a long time;
  - changing an Underlying stop's condition price again and again;
  - whether IB cancels an order whose modification it rejects, which would leave no stop;
  - whether IB accepts the `%` `TRAIL` that `Hand to IB` sends;
  - the pacing of the history requests an option's candle trail makes at each candle;
  - the desktop app's native warning on quitting;
  - the LIVE questions as they look on screen.
