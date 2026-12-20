"""Ticket 01 of spec 71: ask IB what it really answers about futures.

Read-only: it connects with readonly=True and its own client id (71, not the
app's 11), places no order and cancels every line it opens. Run from backend/:

    uv run python ../.scratch/71-futuros/probe_ib_futures.py [port]

Port defaults to 7497 (TWS). Output is plain text, to paste into ib-futures.md.
"""

import asyncio
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path.cwd()))

from ib_async import ContFuture, Contract, Future  # noqa: E402

from src.ib_conn import ib_end_time, make_ib  # noqa: E402

ET = ZoneInfo("America/New_York")
CLIENT_ID = 71
errors: list[str] = []


def heading(text: str):
    print(f"\n=== {text} ===")


def et(moment) -> str:
    if isinstance(moment, datetime):
        return moment.astimezone(ET).strftime("%a %Y-%m-%d %H:%M ET")
    return str(moment)


async def search(ib, pattern: str):
    heading(f"1. Symbol search: {pattern!r}")
    found = await ib.reqMatchingSymbolsAsync(pattern)
    if found is None:
        print("no answer")
        return
    for d in found:
        c = d.contract
        print(
            f"- {c.secType:5} {c.symbol:8} exch={c.exchange or '-'} prim={c.primaryExchange or '-'}"
            f" cur={c.currency} conId={c.conId} derivs={list(d.derivativeSecTypes)}"
            f" description={c.description!r}"
        )
    await asyncio.sleep(1.1)  # IB takes one search a second


async def months(ib, root: str, expired: bool = False):
    heading(f"2. FUT details by root alone: {root} (includeExpired={expired})")
    details = await ib.reqContractDetailsAsync(
        Future(root, includeExpired=expired)
    )
    by_exchange: dict[tuple[str, str], list] = {}
    for d in details:
        by_exchange.setdefault((d.contract.exchange, d.contract.currency), []).append(d)
    for (exchange, currency), ds in sorted(by_exchange.items()):
        ds.sort(key=lambda d: d.contract.lastTradeDateOrContractMonth)
        first = ds[0]
        print(
            f"- {exchange} {currency}: {len(ds)} months, longName={first.longName!r},"
            f" class={first.contract.tradingClass}, mult={first.contract.multiplier},"
            f" minTick={first.minTick}"
        )
        for d in ds[:6]:
            print(f"    {d.contract.localSymbol:10} last={d.contract.lastTradeDateOrContractMonth}"
                  f" conId={d.contract.conId}")
    return details


async def front(ib, root: str, exchange: str) -> Contract | None:
    heading(f"3. Qualify ContFuture({root!r}, {exchange!r})")
    cont = ContFuture(root, exchange, currency="USD")
    qualified = await ib.qualifyContractsAsync(cont)
    if not qualified or not qualified[0]:
        print("not qualified")
        return None
    c = qualified[0]
    print(f"- secType={c.secType} conId={c.conId} month={c.lastTradeDateOrContractMonth}"
          f" localSymbol={c.localSymbol} mult={c.multiplier} class={c.tradingClass}")
    fut = Future(conId=c.conId, exchange=exchange)
    await ib.qualifyContractsAsync(fut)
    return fut


async def hours(ib, contract: Contract):
    heading(f"4. Hours of {contract.localSymbol} ({contract.exchange})")
    [d] = await ib.reqContractDetailsAsync(contract)
    print(f"- timeZoneId={d.timeZoneId} minTick={d.minTick} mult={contract.multiplier}")
    for name in ("tradingHours", "liquidHours"):
        parts = getattr(d, name).split(";")
        print(f"- {name} ({len(parts)} days):")
        for part in parts:
            print(f"    {part}")


async def bar_span(ib, contract: Contract, rth: bool):
    bars = await ib.reqHistoricalDataAsync(
        contract, "", "2 D", "1 min", "TRADES", rth, formatDate=2
    )
    if not bars:
        print(f"- useRTH={rth}: no bars")
        return
    days: dict[str, list] = {}
    for b in bars:
        days.setdefault(b.date.astimezone(ET).strftime("%Y-%m-%d"), []).append(b.date)
    print(f"- useRTH={rth}: {len(bars)} bars")
    for day, times in days.items():
        print(f"    ET date {day}: {et(times[0])} -> {et(times[-1])} ({len(times)} bars)")


async def rth_spans(ib, contract: Contract):
    heading(f"5. 1-minute bar spans of {contract.localSymbol}, RTH on and off")
    await bar_span(ib, contract, True)
    await bar_span(ib, contract, False)
    daily = await ib.reqHistoricalDataAsync(contract, "", "5 D", "1 day", "TRADES", True)
    print("- daily, useRTH=True: " + ", ".join(f"{b.date}={b.close}" for b in daily))


async def daily_closes(ib, contract: Contract, end: str = "") -> dict[str, float]:
    bars = await ib.reqHistoricalDataAsync(contract, end, "30 D", "1 day", "TRADES", False)
    return {str(b.date): b.close for b in bars}


async def contfut_vs_months(ib, root: str, exchange: str, details):
    heading(f"6. CONTFUT {root} daily closes against its months (adjusted? which month?)")
    today = datetime.now(ET).strftime("%Y%m%d")
    on_exchange = sorted(
        (d.contract for d in details if d.contract.exchange == exchange and d.contract.currency == "USD"),
        key=lambda c: c.lastTradeDateOrContractMonth,
    )
    expired = [c for c in on_exchange if c.lastTradeDateOrContractMonth[:8] < today]
    live = [c for c in on_exchange if c.lastTradeDateOrContractMonth[:8] >= today]
    pair = expired[-1:] + live[:1]
    if len(pair) < 2:
        print(f"- not enough months: expired={len(expired)} live={len(live)}")
        return
    cont = await daily_closes(ib, ContFuture(root, exchange, currency="USD"))
    series = {c.localSymbol: await daily_closes(ib, c) for c in pair}
    names = list(series)
    print(f"- date        CONTFUT    {names[0]:>10} {names[1]:>10}  matches")
    for day in sorted(cont):
        row = [series[n].get(day) for n in names]
        match = [n for n, v in zip(names, row) if v is not None and abs(v - cont[day]) < 1e-9]
        ratio = ""
        if not match and row[0]:
            ratio = f" ratio to {names[0]}={cont[day] / row[0]:.6f}"
        cells = " ".join(f"{v if v is not None else '-':>10}" for v in row)
        print(f"  {day}  {cont[day]:>10} {cells}  {','.join(match) or 'none'}{ratio}")
    return pair[0]


async def expired_with_end(ib, contract: Contract):
    heading(f"7. Expired {contract.localSymbol} with an endDateTime")
    last = datetime.strptime(contract.lastTradeDateOrContractMonth[:8], "%Y%m%d").replace(tzinfo=UTC)
    end = ib_end_time(last - timedelta(days=5))
    bars = await ib.reqHistoricalDataAsync(contract, end, "1 D", "1 hour", "TRADES", False, formatDate=2)
    print(f"- endDateTime={end}: {len(bars)} bars" + (f", {et(bars[0].date)} -> {et(bars[-1].date)}" if bars else ""))


async def contfut_with_end(ib, root: str, exchange: str):
    heading(f"7b. CONTFUT {root} with an endDateTime (expected: error 10339)")
    end = ib_end_time(datetime.now(UTC) - timedelta(days=10))
    bars = await ib.reqHistoricalDataAsync(
        ContFuture(root, exchange, currency="USD"), end, "1 D", "1 hour", "TRADES", False
    )
    print(f"- endDateTime={end}: {len(bars)} bars")


async def quotes(ib, contracts: list[Contract]):
    heading("8. Live quotes (subscriptions): 4 s each, then cancelled")
    for c in contracts:
        before = len(errors)
        ticker = ib.reqMktData(c, "", False, False)
        await asyncio.sleep(4)
        ib.cancelMktData(c)
        news = errors[before:]
        print(f"- {c.localSymbol} ({c.exchange}): bid={ticker.bid} ask={ticker.ask} last={ticker.last}"
              f" marketDataType={ticker.marketDataType}" + (f" errors={news}" if news else ""))


async def main(port: int):
    ib = make_ib()
    ib.errorEvent += lambda reqId, code, text, contract: errors.append(f"{code} {text}")
    await ib.connectAsync("127.0.0.1", port, clientId=CLIENT_ID, readonly=True, timeout=10)
    print(f"connected to {port} as client {CLIENT_ID}, accounts={ib.managedAccounts()}")
    try:
        for pattern in ("MNQ", "ES", "CL"):
            await search(ib, pattern)
        mnq_months = await months(ib, "MNQ", expired=True)
        await months(ib, "ES")
        fronts = {}
        for root, exchange in (("MNQ", "CME"), ("ES", "CME"), ("CL", "NYMEX"), ("GC", "COMEX")):
            fronts[root] = await front(ib, root, exchange)
        for root in ("ES", "CL", "GC"):
            if fronts[root]:
                await hours(ib, fronts[root])
        if fronts["ES"]:
            await rth_spans(ib, fronts["ES"])
        last_expired = await contfut_vs_months(ib, "MNQ", "CME", mnq_months)
        if last_expired:
            await expired_with_end(ib, last_expired)
        await contfut_with_end(ib, "MNQ", "CME")
        await quotes(ib, [c for c in fronts.values() if c])
    finally:
        heading("IB errors seen")
        for e in errors:
            print(f"- {e}")
        ib.disconnect()


if __name__ == "__main__":
    asyncio.run(main(int(sys.argv[1]) if len(sys.argv) > 1 else 7497))
