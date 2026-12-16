# 01: `take_profit_price` and the `order_ticket` setting

**What to build:** the spec's *Ajuste* and *Backend* sections: `OpenRequest.take_profit_price` (shares only, validated, told by the preview, placed by the Bracket) and the setting `order_ticket` / `ORDER_TICKET` (`dialog` default, `chart`), shown in Settings, Trading, shares, as **Open shares from** with `Dialog` / `Chart`. The page's Open model (`openOrder.ts`) keeps a typed take profit still when the live entry moves, as it does a typed stop, and says why when the entry passes it. Nothing reads the setting to open anything yet (ticket 03).

**Blocked by:** none

**Status:** done

## Comments

- `take_profit_price` is treated as `stop_price`: rounded to the share tick before the checks, refused if not positive there, at or short of the entry, or on an Open of options.
- With it typed, the settings' target isn't worked out at all (so its "under one tick" refusal can't fire), and the preview gives `take_profit_multiple` and `take_profit_percent` null. It works without a stop.
- `OpenRequest` in `openOrder.ts` has the optional field; `requestOf` doesn't take it (the dialog never types one).
- The setting's values are `dialog` / `chart`; `Dialog` / `Chart` are labels (`Setting.optionLabels`). It isn't in `VISIBLE_FIELDS`, so changing it reloads no chart. It sits after Risk % in Trading, Shares.
