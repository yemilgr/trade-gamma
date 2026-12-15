# 01: PAPER check in the pre-market

**What to build:** with TWS in PAPER, between 04:00 and 09:30 ET, send real orders of shares and check what IB does with them. Write what happened in Comments.

**Status:** ready-for-human

- [ ] Open Long: the entry fills before 09:30, and TWS shows the three orders with "outside RTH", the stop as `STP LMT`
- [ ] Open Short the same way
- [ ] The `STP LMT` triggers and fills in the pre-market
- [ ] Close: the Bracket is cancelled and the `LMT` fills; with a quote that moves away, the page says it rests and a second Close replaces it
- [ ] Close Half: the Bracket shrinks and the `LMT` isn't turned down with 201
- [ ] Stop from the chart over a holding opened in regular hours (with an `STP`): replaced by an `STP LMT`, with its take profit beside it
- [ ] Drag an `STP LMT`: IB takes the trigger and the limit in one change
- [ ] No 2109 popup on any of them; if there is one, note the order's type
- [ ] An Open sent before 04:00: IB's text for the order it holds, and whether the popup shows it
