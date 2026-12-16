# 01: `take_profit_price` and the `order_ticket` setting

**What to build:** the spec's *Ajuste* and *Backend* sections: `OpenRequest.take_profit_price` (shares only, validated, told by the preview, placed by the Bracket) and the setting `order_ticket` / `ORDER_TICKET` (`dialog` default, `chart`), shown in Settings, Trading, shares, as **Open shares from** with `Dialog` / `Chart`. The page's Open model (`openOrder.ts`) keeps a typed take profit still when the live entry moves, as it does a typed stop, and says why when the entry passes it. Nothing reads the setting to open anything yet (ticket 03).

**Blocked by:** none

**Status:** ready-for-agent
