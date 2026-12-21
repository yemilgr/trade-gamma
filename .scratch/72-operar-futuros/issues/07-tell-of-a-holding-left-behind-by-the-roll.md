# 07: Tell of a holding left behind by the roll

**What to build:** when `MNQ1!` rolls and the user still holds the old month, the page says so once, with its expiration day, and the Account drawer marks the holding until it's closed. The app never closes or rolls it. Spec: [../spec.md](../spec.md), "Roll y vencimiento".

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] `You still hold 2 MNQ Dec26: it expires Fri, Dec 18`, once per holding and roll, whether or not a chart shows the future; also when the app is opened after the roll
- [ ] The row's mark, `Old month · expires Dec 18`, comes from the backend, by the roll rule of ADR 0031, for any CME Group future held
- [ ] Its Close, Close Half, BE Stop and BE Trail work from the drawer
- [ ] A click on the row opens the continuous future, which draws nothing of it
- [ ] An Open the same way goes to the new month and leaves two holdings; the other way is refused, naming the month held
- [ ] pytest over a roll with the fake IB's months, and vitest of the notice
