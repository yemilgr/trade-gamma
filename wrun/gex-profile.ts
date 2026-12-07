//@lang=wrun-ts
// GEX Profile: the app's gamma exposure map (backend/src/gex.py), on OpenMarket's options data.
// Bars: net GEX per strike of the 1st expiration. Lines: the major levels of the 1st and the next expiration,
// the zero gamma (with its zones) and the 1st expiration's expected move.
// GEX = ±gamma × N × multiplier × spot² × 0.01, calls positive and puts negative; N is the day's volume or the
// open interest. The chain arrives on the newest bar only, so everything is drawn from it. Use an intraday chart.

param.choice("metric", ["VOL", "OI"], "VOL", { label: "Metric", description: "N in the GEX formula: today's volume (VOL) or open interest (OI)." });
param.bool("show_bars", true, { label: "GEX bars" });
param.bool("show_majors_first", true, { label: "Majors, 1st expiration" });
param.bool("show_majors_next", true, { label: "Majors, next expiration" });
param.bool("show_zero_gamma", true, { label: "Zero gamma" });
param.bool("show_zones", true, { label: "Gamma zones" });
param.bool("show_expected_move", true, { label: "Expected move" });
param.number("em_multiple", 2, { min: 0.5, max: 10, step: 0.25, label: "Strike window, expected moves" });
param.number("window_pct", 3, { min: 0.5, max: 5, step: 0.5, label: "Widest strike window, percent" });

input("close", ohlcv.close);
input("chain", options_chain.cells, { max_cells: 4000, venue: "auto", expiries: "nearest:4" });
input("state", option_contract_state.cells, { max_cells: 3000, expiries: "nearest:4", strike_window_pct: 5 });
market.zone();
market.kind();
chart.interval_sec();

output("major_pos", none, overlay, { description: "Largest positive net GEX strike, 1st expiration" });
output("major_neg", none, overlay, { description: "Largest negative net GEX strike, 1st expiration" });
output("next_major_pos", none, overlay, { description: "Largest positive net GEX strike, next expiration" });
output("next_major_neg", none, overlay, { description: "Largest negative net GEX strike, next expiration" });
output("zero_gamma", none, overlay, { description: "Zero gamma, 1st expiration" });
output("em_high", none, overlay, { description: "Spot plus the 1st expiration's expected move" });
output("em_low", none, overlay, { description: "Spot minus the 1st expiration's expected move" });
output("net_gex", none, overlay, { description: "Net GEX of the 1st expiration, USD per 1% move" });

string("tag", { max_bytes: 64 });
handles.line({ width: 1, extend: "both" });
handles.label({ text: "tag", size: 11, style: "box", background_color: "theme.bg", border_width: 1, corner_radius: 10, padding: 4, anchor: "left", align: "left", valign: "middle" }); // x is pixels from the left edge, y a price
handles.box({ opacity: 1, border_width: 0 });

const barsFrame = frame("gex_bars", { max_bytes: 65536 });
const majorsFrame = frame("gex_majors", { max_bytes: 4096 });
plot.levels({ name: "gex", frame: barsFrame, dock: "right", width_frac: 0.25, thickness_px: 4, opacity: 1, scale: "shared", labels: false, hover: true, format: "si" });
plot.levels({ name: "gex_major", frame: majorsFrame, dock: "right", width_frac: 0.25, thickness_px: 7, opacity: 1, scale: "shared", labels: false, hover: true, format: "si" });

const CHAIN_TUPLE: i32 = 10; // [strike, expiry_ms, side, oi, gamma, delta, mark_iv, underlying, multiplier, vega]
const STATE_TUPLE: i32 = 13; // [root, expiry_ms, side_cp, strike, bid, ask, last, prev_close, theta, volume_day, oi, oi_prev, present]
const VOLUME_BIT: i32 = 9;
const MAX_ROWS: i32 = 4000;
const MAX_BARS: i32 = 512; // the most rows a docked profile takes
const LABEL_X: f64 = 8.0; // the labels' distance from the left edge, pixels
const MINUTES_A_YEAR: f64 = 525600.0;
const SESSION_MINUTES: f64 = 390.0;
const NEAREST_STRIKES: i32 = 2; // kept on each side of the spot however narrow the window

// The contracts of the two expiration days
const cStrike = new StaticArray<f64>(MAX_ROWS);
const cExpiry = new StaticArray<f64>(MAX_ROWS);
const cDay = new StaticArray<f64>(MAX_ROWS);
const cSide = new StaticArray<f64>(MAX_ROWS);
const cOi = new StaticArray<f64>(MAX_ROWS);
const cVolume = new StaticArray<f64>(MAX_ROWS);
const cGamma = new StaticArray<f64>(MAX_ROWS);
const cIv = new StaticArray<f64>(MAX_ROWS);
const cMultiplier = new StaticArray<f64>(MAX_ROWS);
let contracts: i32 = 0;

// The strikes of the expiration being measured, ascending
const sStrike = new StaticArray<f64>(MAX_ROWS);
const sIvSum = new StaticArray<f64>(MAX_ROWS);
const sIvCount = new StaticArray<f64>(MAX_ROWS);
const sCall = new StaticArray<f64>(MAX_ROWS);
const sPut = new StaticArray<f64>(MAX_ROWS);
let strikes: i32 = 0;

// What was measured: index 0 the 1st expiration, 1 the next
const dayOf = new StaticArray<f64>(2);
const majorPos = new StaticArray<f64>(2);
const majorNeg = new StaticArray<f64>(2);
const dte = new StaticArray<f64>(2);
let zeroGamma: f64 = NaN;
let expectedMove: f64 = NaN; // the 1st expiration's
let netGex: f64 = NaN;
let measuredMove: f64 = NaN; // of the expiration just measured

let previousT: f64 = NaN; // the bar before: the lines and zones start there and extend across the chart

// Handles, one id space: lines 0..6, labels 10..16 and 17 for the status, boxes 20 and 21
const lines: LineHandle[] = [draw.line(0), draw.line(1), draw.line(2), draw.line(3), draw.line(4), draw.line(5), draw.line(6)];
const tags: LabelHandle[] = [draw.label(10), draw.label(11), draw.label(12), draw.label(13), draw.label(14), draw.label(15), draw.label(16)];
const statusTag: LabelHandle = draw.label(17);
const zoneAbove: BoxHandle = draw.box(20);
const zoneBelow: BoxHandle = draw.box(21);
const L_ZERO: i32 = 4;
const L_EM_HIGH: i32 = 5;
const L_EM_LOW: i32 = 6;

let useOi: bool = false;
let zone: i32 = 0;
let kind: i32 = 0;
let intervalSec: f64 = 0.0;
let emMultiple: f64 = 2.0;
let windowShare: f64 = 0.03;

function onStart(): void {
  useOi = p_metric() == 1.0;
  zone = i32(p_market_zone());
  kind = i32(p_market_kind());
  intervalSec = p_chart_interval_sec();
  emMultiple = p_em_multiple();
  windowShare = p_window_pct() / 100.0;
}

// ── The contracts ──
// The first two days with an expiration still trading, then every contract of those days
function loadContracts(cells: StaticArray<f64>, n: i32, nowMs: f64, spot: f64): void {
  let first: f64 = Infinity;
  let second: f64 = Infinity;
  for (let i = 0; i + CHAIN_TUPLE <= n; i += CHAIN_TUPLE) {
    if (!(optionsLiveUntilMs(cells[i + 1], zone, kind) > nowMs)) continue;
    const day = optionsTradeDay(cells[i + 1], zone);
    if (day < first) {
      second = first;
      first = day;
    } else if (day > first && day < second) second = day;
  }
  dayOf[0] = first;
  dayOf[1] = second;
  contracts = 0;
  for (let i = 0; i + CHAIN_TUPLE <= n && contracts < MAX_ROWS; i += CHAIN_TUPLE) {
    const strike = cells[i];
    const expiry = cells[i + 1];
    if (!(strike > 0.0) || !(optionsLiveUntilMs(expiry, zone, kind) > nowMs)) continue;
    const day = optionsTradeDay(expiry, zone);
    if (day != first && day != second) continue;
    const iv = cells[i + 6] > 0.0 ? cells[i + 6] / 100.0 : 0.0;
    // The served gamma, or Black-Scholes on the IV where there is none; neither leaves the contract out
    let gamma: f64 = cells[i + 4];
    if (!(gamma > 0.0)) gamma = iv > 0.0 ? bsGamma(spot, strike, iv, optionsYearsToGo(expiry, nowMs, zone, kind)) : NaN;
    cStrike[contracts] = strike;
    cExpiry[contracts] = expiry;
    cDay[contracts] = day;
    cSide[contracts] = cells[i + 2] > 0.0 ? 1.0 : -1.0;
    cOi[contracts] = cells[i + 3] > 0.0 ? cells[i + 3] : 0.0;
    cVolume[contracts] = 0.0;
    cGamma[contracts] = gamma;
    cIv[contracts] = iv;
    cMultiplier[contracts] = cells[i + 8] > 0.0 ? cells[i + 8] : 100.0;
    contracts += 1;
  }
}

// The contract a volume row is of: the same expiry stamp, or else the same expiry day
function contractOf(expiry: f64, day: f64, strike: f64, side: f64): i32 {
  let sameDay: i32 = -1;
  for (let c = 0; c < contracts; c += 1) {
    if (cStrike[c] != strike || cSide[c] != side || cDay[c] != day) continue;
    if (cExpiry[c] == expiry) return c;
    if (sameDay < 0) sameDay = c;
  }
  return sameDay;
}

// Today's volume of each contract; how many rows found theirs
function loadVolume(cells: StaticArray<f64>, n: i32): i32 {
  let matched: i32 = 0;
  for (let i = 0; i + STATE_TUPLE <= n; i += STATE_TUPLE) {
    if (!hasBit(cells[i + 12], VOLUME_BIT)) continue;
    const day = optionsTradeDay(cells[i + 1], zone);
    if (day != dayOf[0] && day != dayOf[1]) continue;
    const c = contractOf(cells[i + 1], day, cells[i + 3], cells[i + 2] > 0.0 ? 1.0 : -1.0);
    if (c < 0) continue;
    cVolume[c] += cells[i + 9];
    matched += 1;
  }
  return matched;
}

// ── One expiration ──
function findStrike(strike: f64): i32 { // the first row at or above this strike
  let lo: i32 = 0;
  let hi: i32 = strikes;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sStrike[mid] < strike) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function addStrike(strike: f64): i32 {
  const at = findStrike(strike);
  if (at < strikes && sStrike[at] == strike) return at;
  for (let k = strikes; k > at; k -= 1) {
    sStrike[k] = sStrike[k - 1];
    sIvSum[k] = sIvSum[k - 1];
    sIvCount[k] = sIvCount[k - 1];
  }
  sStrike[at] = strike;
  sIvSum[at] = 0.0;
  sIvCount[at] = 0.0;
  strikes += 1;
  return at;
}

// The IV at the spot, interpolated between the strikes on either side of it
function atmIv(above: i32, spot: f64): f64 {
  const hasBelow = above > 0 && sIvCount[above - 1] > 0.0;
  const hasAbove = above < strikes && sIvCount[above] > 0.0;
  const low: f64 = hasBelow ? sIvSum[above - 1] / sIvCount[above - 1] : NaN;
  const high: f64 = hasAbove ? sIvSum[above] / sIvCount[above] : NaN;
  if (!hasBelow) return high;
  if (!hasAbove) return low;
  const from = sStrike[above - 1];
  return low + ((spot - from) / (sStrike[above] - from)) * (high - low);
}

// Fills the strike table with the expiration's net GEX in its strike window, and its majors and expected move
function measure(which: i32, nowMs: f64, spot: f64): void {
  const day = dayOf[which];
  majorPos[which] = NaN;
  majorNeg[which] = NaN;
  measuredMove = NaN;
  strikes = 0;
  let stamp: f64 = 0.0;
  for (let c = 0; c < contracts; c += 1) {
    if (cDay[c] != day) continue;
    const at = addStrike(cStrike[c]);
    if (cIv[c] > 0.0) {
      sIvSum[at] += cIv[c];
      sIvCount[at] += 1.0;
    }
    stamp = Math.max(stamp, cExpiry[c]);
  }
  if (strikes == 0) return;
  let above: i32 = findStrike(spot);
  if (above < strikes && sStrike[above] == spot) above += 1; // the first strike over the spot
  const iv = atmIv(above, spot);
  let reach: f64 = spot * windowShare;
  if (iv > 0.0) {
    const minutes = Math.max((stamp - nowMs) / 60000.0, SESSION_MINUTES);
    measuredMove = spot * iv * Math.sqrt(minutes / MINUTES_A_YEAR);
    reach = Math.min(emMultiple * measuredMove, reach);
  }
  for (let k = 0; k < strikes; k += 1) {
    sCall[k] = 0.0;
    sPut[k] = 0.0;
  }
  for (let c = 0; c < contracts; c += 1) {
    if (cDay[c] != day || isNaN(cGamma[c])) continue;
    const k = findStrike(cStrike[c]);
    const nearest = k >= above - NEAREST_STRIKES && k < above + NEAREST_STRIKES;
    if (!nearest && Math.abs(cStrike[c] - spot) > reach) continue;
    const n = useOi ? cOi[c] : cVolume[c];
    const gex = cSide[c] * cGamma[c] * n * cMultiplier[c] * spot * spot * 0.01;
    if (cSide[c] > 0.0) sCall[k] += gex;
    else sPut[k] += gex;
  }
  let top: f64 = 0.0;
  let bottom: f64 = 0.0;
  for (let k = 0; k < strikes; k += 1) {
    const net = sCall[k] + sPut[k];
    if (net > top) {
      top = net;
      majorPos[which] = sStrike[k];
    }
    if (net < bottom) {
      bottom = net;
      majorNeg[which] = sStrike[k];
    }
  }
}

// Where the net GEX changes sign: of several places, the nearest the spot
function findZeroGamma(spot: f64): f64 {
  let best: f64 = NaN;
  let lastStrike: f64 = NaN;
  let lastNet: f64 = 0.0;
  for (let k = 0; k < strikes; k += 1) {
    const net = sCall[k] + sPut[k];
    if (net == 0.0) continue;
    if (lastNet != 0.0 && (net > 0.0) != (lastNet > 0.0)) {
      const crossing = lastStrike + (Math.abs(lastNet) / (Math.abs(lastNet) + Math.abs(net))) * (sStrike[k] - lastStrike);
      if (isNaN(best) || Math.abs(crossing - spot) < Math.abs(best - spot)) best = crossing;
    }
    lastStrike = sStrike[k];
    lastNet = net;
  }
  return best;
}

// ── The bars ──
function fbMoney(v: f64): void {
  const size = Math.abs(v);
  if (size >= 1.0e9) {
    fb_f64(v / 1.0e9, 2);
    fb_text("B");
  } else if (size >= 1.0e6) {
    fb_f64(v / 1.0e6, 1);
    fb_text("M");
  } else {
    fb_f64(v / 1.0e3, 1);
    fb_text("K");
  }
}

function fbColor(positive: bool): void { // the app's bar colors: green and red for VOL, blue and orange for OI
  if (useOi) fb_text(positive ? "\"#4d84f0bf\"" : "\"#f0883ebf\"");
  else fb_text(positive ? "\"#3fb68bbf\"" : "\"#e05561bf\"");
}

// The rows of the strike table that have a net, all of them or only the majors'
function writeBars(majorsOnly: bool): void {
  let rows: i32 = 0;
  for (let pass = 0; pass < 4; pass += 1) {
    if (pass == 0) fb_clear();
    fb_text(pass == 0 ? "{\"prices\":[" : pass == 1 ? "],\"values\":[" : pass == 2 ? "],\"colors\":[" : "],\"tooltips\":[");
    rows = 0;
    for (let k = 0; k < strikes && rows < MAX_BARS; k += 1) {
      const net = sCall[k] + sPut[k];
      if (net == 0.0) continue;
      if (majorsOnly && sStrike[k] != majorPos[0] && sStrike[k] != majorNeg[0]) continue;
      if (rows > 0) fb_text(",");
      if (pass == 0) fb_num(sStrike[k]);
      else if (pass == 1) fb_num(Math.abs(net)); // both signs grow the same way: the color is the sign
      else if (pass == 2) fbColor(net > 0.0);
      else {
        fb_text("\"Net ");
        fbMoney(net);
        fb_text(" · C ");
        fbMoney(sCall[k]);
        fb_text(" / P ");
        fbMoney(sPut[k]);
        fb_text("\"");
      }
      rows += 1;
    }
  }
  fb_text("]}");
  if (rows > 0) writeFrameBuffer(majorsOnly ? majorsFrame : barsFrame);
}

// ── The lines ──
function levelInk(positive: bool): i32 {
  if (useOi) return positive ? rgba(77, 132, 240, 255) : rgba(240, 136, 62, 255);
  return positive ? rgba(63, 182, 139, 255) : rgba(224, 85, 97, 255);
}

function sbStrike(v: f64): void {
  if (v == Math.floor(v)) sb_int(i64(v));
  else if (v * 10.0 == Math.floor(v * 10.0)) sb_f64(v, 1);
  else sb_f64(v, 2);
}

// A line across the chart with its text in a pill on it, or neither with no price. The text is what the builder holds.
function drawLevel(which: i32, price: f64, t: f64, fromT: f64, ink: i32, style: LineStyle): void {
  if (isNaN(price)) {
    lines[which].delete();
    tags[which].delete();
    return;
  }
  lines[which].set(fromT, price, t, price).color(ink).width(1.0).style(style).extend(Extend.Both).axisLabel(AxisLabel.Price);
  // Where two pills meet, a major level's stays on top
  tags[which].set(LABEL_X, price).text(str_tag_sb).color(ink).border(ink).align(ALIGN_LEFT).valign(VALIGN_MIDDLE).zorder(which < L_ZERO ? 2 : 1);
}

function drawMajor(which: i32, expiration: i32, positive: bool, shown: bool, t: f64, fromT: f64): void {
  const price: f64 = !shown ? NaN : positive ? majorPos[expiration] : majorNeg[expiration];
  if (!isNaN(price)) {
    sb_clear();
    sb_text(useOi ? "OI" : "VOL");
    sb_text(positive ? "+ " : "− ");
    sb_int(i64(dte[expiration]));
    sb_text("DTE ");
    sbStrike(price);
  }
  drawLevel(which, price, t, fromT, levelInk(positive), expiration == 0 ? LineStyle.Dashed : LineStyle.Dotted);
}

function drawLevels(spot: f64, t: f64, fromT: f64): void {
  drawMajor(0, 0, true, p_show_majors_first() == 1.0, t, fromT);
  drawMajor(1, 0, false, p_show_majors_first() == 1.0, t, fromT);
  drawMajor(2, 1, true, p_show_majors_next() == 1.0, t, fromT);
  drawMajor(3, 1, false, p_show_majors_next() == 1.0, t, fromT);

  const zg: f64 = p_show_zero_gamma() == 1.0 ? zeroGamma : NaN;
  if (!isNaN(zg)) {
    sb_clear();
    sb_text("ZG ");
    sb_text(useOi ? "OI" : "VOL");
    sb_text(" · ");
    sb_f64(zg, 2);
  }
  drawLevel(L_ZERO, zg, t, fromT, rgba(232, 234, 237, 255), LineStyle.Dotted);

  // The background on each side of the zero gamma: positive gamma above it, negative below
  if (!isNaN(zg) && p_show_zones() == 1.0) {
    zoneAbove.set(fromT, Math.max(spot * 1.5, zg), t, zg).fill(rgba(63, 182, 139, 15)).border(rgba(0, 0, 0, 0)).extend(Extend.Both);
    zoneBelow.set(fromT, zg, t, Math.min(spot * 0.5, zg)).fill(rgba(224, 85, 97, 15)).border(rgba(0, 0, 0, 0)).extend(Extend.Both);
  } else {
    zoneAbove.delete();
    zoneBelow.delete();
  }

  const move: f64 = p_show_expected_move() == 1.0 ? expectedMove : NaN;
  for (let side = 0; side < 2; side += 1) {
    if (!isNaN(move)) {
      sb_clear();
      sb_text("EM ");
      sb_int(i64(dte[0]));
      sb_text(side == 0 ? "DTE +" : "DTE −");
      sb_f64(move, 2);
    }
    drawLevel(side == 0 ? L_EM_HIGH : L_EM_LOW, side == 0 ? spot + move : spot - move, t, fromT, rgba(107, 114, 128, 255), LineStyle.Dotted);
  }
}

// Why something is missing, written at the price; or nothing
function showStatus(message: String, spot: f64): void {
  if (message.length == 0) {
    statusTag.delete();
    return;
  }
  sb_clear();
  sb_text(message);
  statusTag.set(LABEL_X, spot).text(str_tag_sb).color(rgba(232, 234, 237, 255)).border(rgba(107, 114, 128, 255)).align(ALIGN_LEFT);
}

function onBar(): void {
  const t = bar.time();
  const spot = bar.close();
  // A first bar with none before it takes one interval back
  const fromT: f64 = isNaN(previousT) ? t - Math.max(intervalSec, 60.0) : previousT;

  let major0: f64 = NaN;
  let major1: f64 = NaN;
  let major2: f64 = NaN;
  let major3: f64 = NaN;
  let zg: f64 = NaN;
  let high: f64 = NaN;
  let low: f64 = NaN;
  let net: f64 = NaN;

  if (bar.isLast() && !isNaN(spot)) {
    const n = in_chain_cells();
    const nowMs = optionsAsOfMs(t * 1000.0, intervalSec * 1000.0);
    if (n >= CHAIN_TUPLE) loadContracts(in_chain_view(), n, nowMs, spot);
    else contracts = 0;

    if (contracts == 0) {
      showStatus("GEX: waiting for this symbol's options", spot);
    } else {
      const states = in_state_cells();
      const matched: i32 = states >= STATE_TUPLE ? loadVolume(in_state_view(), states) : 0;
      const noVolume = !useOi && matched == 0;
      const today = optionsTradeDay(nowMs, zone);
      dte[0] = dayOf[0] - today;
      dte[1] = dayOf[1] - today;

      // The next expiration first: the strike table is left with the 1st one's, which the bars draw
      majorPos[1] = NaN;
      majorNeg[1] = NaN;
      if (dayOf[1] < Infinity) measure(1, nowMs, spot);
      measure(0, nowMs, spot);
      expectedMove = measuredMove;
      zeroGamma = findZeroGamma(spot);
      netGex = NaN;
      if (!noVolume) {
        netGex = 0.0;
        for (let k = 0; k < strikes; k += 1) netGex += sCall[k] + sPut[k];
        if (p_show_bars() == 1.0) {
          writeBars(false);
          writeBars(true);
        }
      }

      drawLevels(spot, t, fromT);
      showStatus(noVolume ? "GEX: no option volume yet, switch Metric to OI" : "", spot);

      major0 = majorPos[0];
      major1 = majorNeg[0];
      major2 = majorPos[1];
      major3 = majorNeg[1];
      zg = zeroGamma;
      high = spot + expectedMove;
      low = spot - expectedMove;
      net = netGex;
    }
  }

  out_major_pos(major0);
  out_major_neg(major1);
  out_next_major_pos(major2);
  out_next_major_neg(major3);
  out_zero_gamma(zg);
  out_em_high(high);
  out_em_low(low);
  out_net_gex(net);
  // The live bar runs again on each update: it replays from the state before it, so this stays the bar before
  previousT = t;
}
