# Spec 46: market internals on any ticker, as a line or as candles

Follows spec 43 (market internals). Status: implemented on branch `worktree-agent-a8a6352b8a65808ae`.

## User stories

1. As a trader of any ticker (not only SPY and QQQ), I want TICK, TRIN, ADD and VOLD under its candles, because they are the market's, not the ticker's.
2. As a trader, I want to choose per internal whether its lane is a line (of the closes, as before) or candles (open, high, low, close), because TICK's swing inside a candle matters as much as where it closed.

## Decisions

- The restriction to SPY and QQQ is lifted in both the frontend (`internalsOffered`: any ticker but an option contract's) and the backend (no symbol check; the symbol is only the client's bookkeeping key). Every ticker shows the same NYSE internals (no NASDAQ ones). The recorder of ADD and VOLD runs while any ticker is loaded.
- The style is per internal, `line` by default, kept with the chart (`ChartConfig.internalStyles`, `indicators` sync group, old layouts read as lines). A `Line | Candles` toggle sits beside each internal's switch in the Indicators menu.
- History carries `{time, value, open, high, low}` (value is the close). ADD and VOLD samples, and live ticks, are aggregated into a candle's OHLC in the frontend.
- TICK's candles take their color from the band of the close; the others use the candles' up/down colors.

## Not verified

- Whether IB's TICK/TRIN bars carry a meaningful high and low at 1 m / 15 s (checked at 5 m only).
- By hand with the market open (TWS needed).

> **Quitado (2026-11-19):** los market internals se eliminaron de la app (frontend, backend y tabla `internal_sample`) porque ralentizaban los gráficos. Este spec queda como historia.
