# TradeGamma GEX for TradingView

A Chrome extension that shows TradeGamma's gamma exposure on tradingview.com's charts, from the backend running on this computer (`http://127.0.0.1:8000`). Spec: `.scratch/59-gex-en-tradingview/plan.md`.

So far (phases 1 and 2) it shows a pill in the top right of the active chart with what the backend has of the chart's ticker: its spot, the first expiration's major levels and zero gamma, and the snapshot's time, or why there's nothing. A ticker whose GEX isn't loaded gets a **Load** button.

On the chart, docked to the price scale, the bars of each strike's net GEX of the first expiration (phase 4), as in wrun's indicator: green above zero and red below (VOL), the two majors thicker, and a tooltip with the net, calls and puts. And the level lines (phase 3), with their price on the scale: the major levels of the first expiration (dashed) and the next (dotted), the zero gamma and the edges of the first expiration's expected move.

The extension's popup, from its button in Chrome's toolbar, picks the profile (**VOL**, **OI** or both) and which of its parts are drawn: the bars, the 1st expiration's major levels, the next's, the zero gamma and the expected move. With both on the bars are composite, as the app's: each has a VOL segment on the edge and an OI one beyond, each in its sign's color and on its metric's own scale, so a bar's length isn't dollars (the tooltip gives them). The major levels and the thick bars are then those of both metrics, one line for those at a strike, and no zero gamma is drawn, as in the app. The pill's chip goes through VOL, OI and VOL+OI too. The settings are kept in the extension (`chrome.storage.local`) and apply to every TradingView tab at once.

On a layout of several charts, **Charts · All** (the default) draws on every chart, each with its own ticker's pill, bars and lines; **Active only** draws on the selected chart alone. The backend is asked once per ticker, however many charts show it.

**Visibility on intervals**, in the popup, chooses on which chart intervals anything is shown, as a TradingView drawing's Visibility tab: ticks, seconds, minutes, hours, days, weeks, months and ranges, each on or off and, for those with a number, from which to which (minutes 5 to 15, say). On an interval switched off the pill, the bars and the lines all go; on a layout of several charts each chart's own interval decides. All are on by default.

It has two looks, light and dark. With **Theme · Auto** (the default) it picks the one that fits the chart's own background, which a chart can have apart from TradingView's theme, and follows it within a second of a change; **Light** or **Dark** forces one. On a light chart the level labels are filled with their color and white text, and the colors are darker shades, so they read on white.

## Install

```bash
npm install
npm run build
```

Then in Chrome: `chrome://extensions` → **Developer mode** → **Load unpacked** → `tradingview/dist`. After a rebuild, press the extension's reload button and reload the TradingView tab.

The backend (`./app.sh start --no-open`, or TradeGamma.app) must be running; with TWS closed it still shows the latest recording.

TradingView's chart API (`window.TradingViewApi`) is internal and undocumented: if an update of TradingView changes it, the pill says the API wasn't found, and `src/tv.ts` is where to look.
