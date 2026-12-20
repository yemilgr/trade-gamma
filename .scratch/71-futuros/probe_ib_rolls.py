"""Ticket 01 of spec 71, second pass: where IB's continuous future rolled.

IB's CONTFUT bars are ratio-adjusted (first pass): while a month is front, the
CONTFUT's close over that month's close is constant, and it changes at a roll.
For each session this prints the month whose ratio holds steady, then each
roll's session against the month's last trading day. Read-only, client id 71.
Run from backend/:

    uv run python ../.scratch/71-futuros/probe_ib_rolls.py [port]
"""

import asyncio
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path.cwd()))

from ib_async import ContFuture, Future  # noqa: E402

from src.ib_conn import ib_end_time, make_ib  # noqa: E402

CLIENT_ID = 71
# product, exchange, how many expired months to compare
PRODUCTS = (("MNQ", "CME", 7), ("CL", "NYMEX", 6))


def last_day(month) -> date:
    return datetime.strptime(month.lastTradeDateOrContractMonth[:8], "%Y%m%d").date()


async def closes(ib, contract, end: str, duration: str) -> dict[date, float]:
    bars = await ib.reqHistoricalDataAsync(
        contract, end, duration, "1 day", "TRADES", False, timeout=240
    )
    return {b.date: b.close for b in bars}


def runs(days: list[date], ratio: dict[date, float], tolerance: float) -> dict[date, int]:
    """For each day, the length of the run of consecutive days around it over
    which the ratio holds steady (within tolerance, relative)."""
    length: dict[date, int] = {}
    run: list[date] = []
    for day in days + [None]:
        r = ratio.get(day) if day else None
        if run and r is not None and abs(r / ratio[run[-1]] - 1) <= tolerance:
            run.append(day)
            continue
        for d in run:
            length[d] = len(run)
        run = [day] if r is not None else []
    return length


async def rolls(ib, root: str, exchange: str, expired_count: int):
    print(f"\n=== {root} ({exchange}) ===")
    details = await ib.reqContractDetailsAsync(Future(root, exchange=exchange, includeExpired=True))
    usd = [d for d in details if d.contract.currency == "USD"]
    tick = usd[0].minTick
    months = sorted({d.contract.conId: d.contract for d in usd}.values(), key=last_day)
    today = date.today()
    expired = [m for m in months if last_day(m) < today][-expired_count:]
    live = [m for m in months if last_day(m) >= today][:2]
    chosen = expired + live
    [cont] = await ib.qualifyContractsAsync(ContFuture(root, exchange, currency="USD"))
    print(f"- CONTFUT = {cont.localSymbol} (conId {cont.conId}); live months: "
          + ", ".join(f"{m.localSymbol} {last_day(m)} conId={m.conId}" for m in live))
    span_days = (today - last_day(chosen[0])).days + 100
    duration = f"{span_days} D" if span_days <= 365 else f"{-(-span_days // 365)} Y"
    cont_closes = await closes(ib, ContFuture(root, exchange, currency="USD"), "", duration)
    if not cont_closes:
        print(f"- no CONTFUT bars for {duration}")
        return
    days = sorted(cont_closes)
    price = sum(cont_closes.values()) / len(cont_closes)
    tolerance = 1.5 * tick / price
    steady: dict[str, dict[date, int]] = {}
    for m in chosen:
        end = "" if m in live else ib_end_time(
            datetime.combine(last_day(m) + timedelta(days=1), datetime.min.time(), UTC))
        s = await closes(ib, m, end, "1 Y")
        ratio = {d: cont_closes[d] / s[d] for d in days if s.get(d)}
        steady[m.localSymbol] = runs(days, ratio, tolerance)
        await asyncio.sleep(0.5)
    by_name = {m.localSymbol: m for m in chosen}
    previous = None
    for day in days:
        best = max(steady, key=lambda n: steady[n].get(day, 0))
        if steady[best].get(day, 0) < 3:
            continue
        if best != previous:
            if previous:
                old = last_day(by_name[previous])
                left = sum(1 for d in days if day <= d <= old)
                print(f"- {previous} -> {best}: first session {day:%a %Y-%m-%d}; {previous} last trades"
                      f" {old:%a %Y-%m-%d}, {left} of its sessions left")
            previous = best
    print(f"- front on {days[-1]}: {previous}")


async def main(port: int):
    ib = make_ib()
    await ib.connectAsync("127.0.0.1", port, clientId=CLIENT_ID, readonly=True, timeout=10)
    try:
        for root, exchange, count in PRODUCTS:
            await rolls(ib, root, exchange, count)
    finally:
        ib.disconnect()


if __name__ == "__main__":
    asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 7497))
