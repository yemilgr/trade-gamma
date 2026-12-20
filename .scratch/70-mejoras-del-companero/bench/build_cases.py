"""Usage: build_cases.py COPY_OF_DB. Builds companion briefings from the recorded candles and GEX snapshots, as
close to frontend/src/companion.ts's buildBriefing as a script can get."""

import asyncio
import json
import sqlite3
import sys
from datetime import date, datetime, time, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

BACKEND = Path("/Users/yemilgr/Projects/trading/trade-gamma/backend")
sys.path.insert(0, str(BACKEND))
from src import gex  # noqa: E402
from src.store import Store  # noqa: E402

# A copy of backend/data/tradegamma.sqlite (the app holds the live one open)
DB = Path(sys.argv[1])
ET = ZoneInfo("America/New_York")
OUT = Path(__file__).parent / "cases.json"

CASES = [
    # (symbol, session, HH:MM ET, holding or None)
    ("QQQ", "2026-12-16", "10:05", None),
    ("QQQ", "2026-12-16", "11:45", None),
    ("QQQ", "2026-12-16", "14:30", None),
    ("SPY", "2026-12-16", "10:05", None),
    ("SPY", "2026-12-16", "11:45", None),
    ("SPY", "2026-12-16", "14:30", None),
    ("QQQ", "2026-12-18", "10:05", None),
    ("QQQ", "2026-12-18", "11:45", None),
    ("QQQ", "2026-12-18", "14:30", None),
    ("SPY", "2026-12-18", "10:05", None),
    ("SPY", "2026-12-18", "11:45", "long"),
    ("QQQ", "2026-12-18", "13:15", "short"),
]


def db():
    return sqlite3.connect(DB)


def minutes(symbol: str, session: str) -> list[tuple]:
    """The session's regular 1m candles: (time, o, h, l, c, v)."""
    with db() as c:
        return c.execute(
            "SELECT time, open, high, low, close, volume FROM candle WHERE symbol=? AND interval='1m'"
            " AND session_date=? AND premarket=0 ORDER BY time",
            (symbol, session),
        ).fetchall()


def sessions_before(symbol: str, session: str, count: int) -> list[str]:
    with db() as c:
        rows = c.execute(
            "SELECT DISTINCT session_date FROM candle WHERE symbol=? AND interval='1m' AND session_date<?"
            " ORDER BY session_date DESC LIMIT ?",
            (symbol, session, count),
        ).fetchall()
    return [r[0] for r in rows]


def five(candles: list[tuple]) -> list[list]:
    """1m candles grouped into 5m ones."""
    out: dict[int, list] = {}
    for t, o, h, l, c, v in candles:
        k = t - t % 300
        if k not in out:
            out[k] = [k, o, h, l, c, v or 0]
        else:
            b = out[k]
            b[2], b[3], b[4], b[5] = max(b[2], h), min(b[3], l), c, b[5] + (v or 0)
    return [out[k] for k in sorted(out)]


def at(session: str, hhmm: str) -> int:
    h, m = map(int, hhmm.split(":"))
    return int(datetime.combine(date.fromisoformat(session), time(h, m), ET).timestamp())


def r4(x):
    return None if x is None else round(x, 4)


def row(b, forming=False):
    t = datetime.fromtimestamp(b[0], ET).strftime("%H:%M")
    return f"{t},{b[1]:g},{b[2]:g},{b[3]:g},{b[4]:g},{int(b[5])}" + (",forming" if forming else "")


def daily(candles):
    return (max(c[2] for c in candles), min(c[3] for c in candles), candles[-1][4])


async def build(symbol, session, hhmm, holding):
    now = at(session, hhmm)
    today = [c for c in minutes(symbol, session) if c[0] < now]
    before = sessions_before(symbol, session, 15)
    prev = minutes(symbol, before[0])
    # Candles: the last 60 5m, yesterday's included; the current one forming
    bars = five(prev) + five(today)
    shown = bars[-60:]
    forming = shown[-1][0] + 300 > now
    candles = [row(b, forming and i == len(shown) - 1) for i, b in enumerate(shown)]
    price = today[-1][4]

    # VWAP, opening range (15m), previous day
    pv = sum((c[2] + c[3] + c[4]) / 3 * (c[5] or 0) for c in today)
    vol = sum(c[5] or 0 for c in today)
    vwap = pv / vol if vol else None
    open_ = at(session, "09:30")
    orc = [c for c in today if c[0] < open_ + 900]
    opening = (
        {"minutes": 15, "high": max(c[2] for c in orc), "low": min(c[3] for c in orc)}
        if now >= open_ + 900
        else None
    )
    pdh, pdl, pclose = daily(prev)

    # ATR(14) of the daily candles built from the minutes
    days = [daily(minutes(symbol, s)) for s in reversed(before[:15])]
    trs = [max(h - l, abs(h - pc), abs(l - pc)) for (h, l, _), (_, _, pc) in zip(days[1:], days[:-1])]
    atr = sum(trs[-14:]) / len(trs[-14:]) if len(trs) >= 14 else None

    # RVOL: the last closed 5m candle's volume over the same slot's mean of the
    # sessions before
    closed = shown[-2] if forming else shown[-1]
    slot = datetime.fromtimestamp(closed[0], ET).strftime("%H:%M")
    past = []
    for s in before[:10]:
        for b in five(minutes(symbol, s)):
            if datetime.fromtimestamp(b[0], ET).strftime("%H:%M") == slot:
                past.append(b[5])
    rvol = closed[5] / (sum(past) / len(past)) if past and sum(past) else None

    # GEX: the latest snapshot at or before now
    missing = ["Liquidity walls: not loaded", "Pre-market high and low: not available"]
    gex_levels, expected = None, None
    with db() as c:
        found = c.execute(
            "SELECT id, ts FROM snapshot WHERE symbol=? AND session_date=? AND ts<=? ORDER BY ts DESC LIMIT 1",
            (symbol, session, datetime.fromtimestamp(now, timezone.utc).isoformat()),
        ).fetchone()
    if found:
        snap = await Store(DB).load(symbol, found[0])
        p = gex.profile(snap)
        m = p["metrics"]["VOL"]
        gex_levels = {
            "metric": "VOL",
            "zero_gamma": r4(m["zero_gamma"]),
            "major_positive": m["majors"][0]["positive"],
            "major_negative": m["majors"][0]["negative"],
            "net_gex": m["net_gex"]["total"],
        }
        expected = p["expirations"][0]["expected_move"]
        age = (now - snap.ts.timestamp()) / 60
        if age >= 5:
            missing.append(f"GEX is stale: {int(age)} minutes old")
    else:
        missing.append("GEX: not loaded")

    briefing = {
        "symbol": symbol,
        "price": price,
        "time": f"{datetime.fromtimestamp(now, ET).strftime('%b %d, %H:%M:%S')} ET",
        "interval": "5m",
        "woken_by": "the user asked (Analyze now)",
        "candles": candles,
        "gex": gex_levels,
        "levels": {
            "vwap": r4(vwap),
            "opening_range": opening,
            "previous_day_high": pdh,
            "previous_day_low": pdl,
            "previous_close": pclose,
            "premarket_high": None,
            "premarket_low": None,
            "atr": r4(atr),
            "expected_move": r4(expected),
        },
        "rvol": {"last_closed": r4(rvol), "forming": None},
        "walls": None,
        "horizontal_lines": [],
        "drawn_positions": [],
        "previous_recommendations": [],
        "missing": missing,
    }
    if holding:
        # An invented holding of shares, entered 30 minutes before with a 1 % stop
        entry = [c for c in today if c[0] <= now - 1800][-1][4]
        sign = 1 if holding == "long" else -1
        stop = round(entry * (1 - sign * 0.01), 2)
        briefing["holdings"] = [
            {
                "contract": f"{symbol} shares",
                "quantity": 100 * sign,
                "average_price": entry,
                "price": price,
                "stops": [{"price": stop, "quantity": 100, "trailing": False}],
                "take_profits": [],
                "unrealized_pnl": round((price - entry) * 100 * sign, 2),
                "unrealized_pnl_percent": round((price - entry) / entry * 100 * sign, 2),
            }
        ]
    return {"id": f"{symbol}-{session}-{hhmm}" + (f"-{holding}" if holding else ""), "briefing": briefing}


async def main():
    cases = [await build(*case) for case in CASES]
    OUT.write_text(json.dumps(cases, indent=1))
    for case in cases:
        b = case["briefing"]
        print(case["id"], b["price"], b["gex"] and b["gex"]["zero_gamma"], b["levels"]["vwap"], b["missing"])


asyncio.run(main())
