"""Print every field IB sends for the market internals' indices (spec 65, ticket 01).

Read-only: its own client id, and a read-only connection. Run it with the
market open, from backend/:

    uv run python scripts/probe_internals.py [--port 4002] [--seconds 120]
"""

import argparse
import asyncio
import math
import sys
from datetime import datetime
from pathlib import Path

from ib_async import Index

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.ib_conn import make_ib
from src.models import ET

INDICES = [
    (f"{kind}-{market}", exchange)
    for market, exchange in (("NYSE", "NYSE"), ("NASD", "NASDAQ"))
    for kind in ("AD", "VOL", "TICK", "TRIN")
]
FIELDS = (
    "bid", "bidSize", "ask", "askSize", "last", "lastSize",
    "volume", "open", "high", "low", "close", "markPrice",
)  # fmt: skip


def shown(ticker) -> str:
    """The fields IB has sent: ib_async leaves the others at NaN."""
    values = ((name, getattr(ticker, name)) for name in FIELDS)
    return (
        " ".join(f"{name}={value:g}" for name, value in values if not math.isnan(value))
        or "(nothing)"
    )


async def main(
    host: str, port: int, client_id: int, seconds: float, every: float
) -> None:
    ib = make_ib()

    def failed(request: int, code: int, message: str, contract) -> None:
        if code not in (2104, 2106, 2107, 2108, 2158):
            print(
                f"  error {code} {getattr(contract, 'symbol', '') or request}: {message}"
            )

    ib.errorEvent += failed
    await ib.connectAsync(host, port, clientId=client_id, readonly=True)
    try:
        contracts = [Index(symbol, exchange, "USD") for symbol, exchange in INDICES]
        found = await asyncio.wait_for(ib.qualifyContractsAsync(*contracts), 30)
        listed = [contract for contract in found if contract and contract.conId]
        missing = {symbol for symbol, _ in INDICES} - {
            contract.symbol for contract in listed
        }
        print(f"Not listed: {', '.join(sorted(missing)) or 'none'}")
        ib.reqMarketDataType(1)
        tickers = [ib.reqMktData(contract, "", False, False) for contract in listed]
        loop = asyncio.get_running_loop()
        end = loop.time() + seconds
        while loop.time() < end:
            await asyncio.sleep(every)
            print(f"{datetime.now(ET):%H:%M:%S} ET")
            for ticker in tickers:
                print(
                    f"  {ticker.contract.symbol:10} type={ticker.marketDataType} {shown(ticker)}"
                )
        for contract in listed:
            ib.cancelMktData(contract)
        await asyncio.sleep(0.5)
    finally:
        ib.disconnect()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4002)
    parser.add_argument("--client-id", type=int, default=77)
    parser.add_argument("--seconds", type=float, default=120)
    parser.add_argument("--every", type=float, default=15)
    args = parser.parse_args()
    asyncio.run(main(args.host, args.port, args.client_id, args.seconds, args.every))
