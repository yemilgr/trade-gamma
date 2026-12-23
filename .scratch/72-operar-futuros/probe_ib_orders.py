"""Ticket 01 of spec 72: ask IB what it does with a future's margin and orders.

PAPER ONLY: it stops unless every account it sees is a paper one (D...). It
trades one contract at most, only what it bought itself, and before it ends, also
after Ctrl+C, it cancels its orders and closes what it opened. It connects with
its own client id (72, not the app's 11). Run from backend/:

    uv run python ../.scratch/72-operar-futuros/probe_ib_orders.py margin
    uv run python ../.scratch/72-operar-futuros/probe_ib_orders.py orders
    uv run python ../.scratch/72-operar-futuros/probe_ib_orders.py break [--wait]

margin  what-ifs and the account's tags: no order is sent. By day, overnight
        and closed
orders  buys and sells one contract a few times: MKT, STP and TRAIL, with outsideRth
        and without it. After 18:00 ET
stops   buys one and waits for the price to reach a stop a tick under, with
        the mark and without it. After 18:00 ET
break   an MKT and an STP sent while the future is closed (17:00 to 18:00 ET,
        or the weekend), and whether a cancel is confirmed then. --wait leaves
        the MKT until the market opens, to see if it fills

The contract is the front month of NNQ, the nano of the Nasdaq-100, or --root
MNQ. Port 7497 (TWS), or --port N. What it prints is also kept beside this file, in
results/.
"""

import argparse
import asyncio
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path.cwd()))

from ib_async import Contract, MarketOrder, Order, StopOrder, Trade  # noqa: E402

from src.contracts import Contracts  # noqa: E402
from src.futures import closed_until  # noqa: E402
from src.ib_conn import make_ib  # noqa: E402
from src.models import ET  # noqa: E402
from src.options import on_tick  # noqa: E402

CLIENT_ID = 72
REF = "probe72"
# Each micro and nano (a tenth of it, since August 2026), and the big one of its index
BIG = {
    "MES": "ES", "MNQ": "NQ", "M2K": "RTY", "MYM": "YM",
    "NES": "ES", "NNQ": "NQ", "N2K": "RTY", "NDOW": "YM",
}  # fmt: skip
# How far the stops go from the market, in ticks
STOP_TICKS = 8
HERE = Path(__file__).resolve().parent


class Stop(Exception):
    """Why the probe doesn't go on."""


class Probe:
    def __init__(self, ib, root="NNQ", out=print, sleep=asyncio.sleep, now=lambda: datetime.now(UTC)):
        self.ib = ib
        self.root = root
        self.out = out
        self.sleep = sleep
        self.now = now
        self.contracts = Contracts(ib, 3.0, 2.0, now=now)
        self.mine: list[Trade] = []
        self.errors: list[str] = []
        ib.errorEvent += self._on_error

    def _on_error(self, req_id, code, text, contract=None):
        # Its connectivity messages say nothing here
        if not 2100 <= code < 2109 and code != 2158:
            self.errors.append(f"{self._clock()} [{req_id}] {code}: {text}")

    def _clock(self) -> str:
        return f"{self.now().astimezone(ET):%H:%M:%S}"

    def heading(self, text: str):
        self.out(f"\n=== {self._clock()} ET · {text} ===")

    async def check_paper(self):
        accounts = self.ib.managedAccounts()
        if not accounts or not all(a.startswith("D") for a in accounts):
            raise Stop("This isn't a paper account: nothing was sent")
        self.out(f"Paper account, {self.now().astimezone(ET):%a %Y-%m-%d %H:%M ET}")

    async def fronts(self):
        self.micro = await self.contracts.future(f"{self.root}1!")
        self.big = await self.contracts.future(f"{BIG[self.root]}1!")
        opens = closed_until(self.micro.sessions, self.now())
        self.closed = opens is not None
        state = f"closed until {opens.astimezone(ET):%a %H:%M ET}" if opens else "open"
        self.out(f"Front months: {self.micro.contract.localSymbol}, {self.big.contract.localSymbol}; {state}")

    # --- Margin ---------------------------------------------------------------

    async def what_if(self, contract: Contract, action: str, note: str = "") -> float | None:
        """Print what IB says one contract more would do; its initial margin."""
        started = time.monotonic()
        order = MarketOrder(action, 1, tif="DAY", outsideRth=True)
        try:
            state = await asyncio.wait_for(self.ib.whatIfOrderAsync(contract, order), 15)
        except TimeoutError:
            self.out(f"- {action} 1 {contract.localSymbol}{note}: NO ANSWER in 15 s")
            return None
        took = time.monotonic() - started
        if not state:
            self.out(f"- {action} 1 {contract.localSymbol}{note}: refused in {took:.2f} s (see the errors)")
            return None
        self.out(
            f"- {action} 1 {contract.localSymbol}{note}: initial {state.initMarginChange},"
            f" maintenance {state.maintMarginChange}, commission {state.commission}"
            f" {state.commissionCurrency}, warning={state.warningText!r}, {took:.2f} s"
        )
        return float(state.initMarginChange)

    def available(self) -> float | None:
        funds = [v.value for v in self.ib.accountValues() if (v.tag, v.currency) == ("AvailableFunds", "USD")]
        return float(funds[0]) if funds else None

    async def refuse_unaffordable(self):
        """IB turns down an order the account can't hold the margin of."""
        needs, has = await self.what_if(self.micro.contract, "BUY"), self.available()
        self.out(f"- available funds: {has}")
        if needs is None or has is None or needs > has:
            raise Stop(f"The account can't hold one {self.root}: it needs {needs} and has {has}. Nothing was sent")

    async def margin(self):
        self.heading("What-if margin of one contract")
        before = len(await self.ib.reqAllOpenOrdersAsync())
        for root in sorted({*BIG, *BIG.values()}):
            month = await self.contracts.future(f"{root}1!")
            for action in ("BUY", "SELL"):
                await self.what_if(month.contract, action)
        await self.sleep(2)
        after = len(await self.ib.reqAllOpenOrdersAsync())
        self.out(f"- open orders of every application: {before} before, {after} after")
        own = [t for t in self.ib.openTrades() if t.order.clientId == CLIENT_ID]
        self.out(f"- of them this client's: {len(own)}")

        self.heading("AvailableFunds and its like")
        for value in self.ib.accountValues():
            if value.tag.startswith(("AvailableFunds", "FullAvailableFunds", "BuyingPower", "ExcessLiquidity")):
                self.out(f"- {value.tag} {value.currency or '-'}: {value.value}")

        self.heading("Corn, quoted in cents")
        try:
            corn = await self.contracts.future("ZC1!")
            self.out(f"- {corn.contract.localSymbol}: multiplier {corn.multiplier}, tick {corn.min_tick},"
                     f" priceMagnifier {corn.price_magnifier}")
        except (LookupError, ConnectionError) as error:
            self.out(f"- {error}")
        self.portfolio()

    def portfolio(self):
        self.heading("Futures in the portfolio")
        held = [i for i in self.ib.portfolio() if i.contract.secType == "FUT" and i.position]
        for i in held:
            c = i.contract
            self.out(
                f"- {c.localSymbol} {i.position:g}: exchange={c.exchange!r} primaryExchange={c.primaryExchange!r}"
                f" multiplier={c.multiplier} averageCost={i.averageCost} marketPrice={i.marketPrice}"
                f" marketValue={i.marketValue}"
            )
        if not held:
            self.out("- none")

    # --- Orders ---------------------------------------------------------------

    def place(self, contract: Contract, order: Order) -> Trade:
        """Straight to IB, not through `protective.send`, which marks every
        order of a future: whether the mark matters is what is asked."""
        order.orderRef = REF
        trade = self.ib.placeOrder(contract, order)
        self.mine.append(trade)
        return trade

    async def settle(self, trade: Trade, seconds: float) -> bool:
        """Wait until the order is over; whether it filled."""
        deadline = time.monotonic() + seconds
        while not trade.isDone() and time.monotonic() < deadline:
            await self.sleep(0.2)
        return trade.orderStatus.status == "Filled"

    def told(self, what: str, trade: Trade, extra: str = ""):
        status = trade.orderStatus
        self.out(f"- {what}: {status.status}, filled {status.filled:g} at {status.avgFillPrice}{extra}")
        for fill in trade.fills:
            report = fill.commissionReport
            if report.execId:
                self.out(f"    commission {report.commission} {report.currency}")
        for entry in trade.log:
            if entry.message or entry.errorCode:
                self.out(f"    {entry.status} {entry.errorCode or ''} {entry.message}")

    def net(self) -> int:
        """What this probe has bought less what it has sold."""
        # The status and the executions come apart: whichever has counted more
        return int(
            sum(
                max(t.filled(), t.orderStatus.filled or 0) * (1 if t.order.action == "BUY" else -1)
                for t in self.mine
            )
        )

    async def buy(self, mark: bool):
        trade = self.place(self.micro.contract, MarketOrder("BUY", 1, tif="DAY", outsideRth=mark))
        filled = await self.settle(trade, 20)
        self.told(f"MKT BUY, outsideRth={mark}", trade)
        if not filled:
            raise Stop("The buy didn't fill: the rest needs a contract held")

    async def exit_with(self, kind: str, mark: bool, seconds: float) -> bool:
        """A stop STOP_TICKS under the market, or a trailing one as far
        behind: whether it fills, and how far the price went meanwhile."""
        contract, tick = self.micro.contract, self.micro.min_tick
        last = self.price()
        if last is None:
            raise Stop(f"No price of {self.root}: is the market data of CME on?")
        behind = on_tick(STOP_TICKS * tick, tick)
        order = StopOrder("SELL", 1, on_tick(last - behind, tick), tif="GTC", outsideRth=mark)
        if kind == "TRAIL":
            order = Order(
                action="SELL", totalQuantity=1, orderType="TRAIL", auxPrice=behind,
                trailStopPrice=on_tick(last - behind, tick), tif="GTC", outsideRth=mark,
            )  # fmt: skip
        trade = self.place(contract, order)
        low = high = last
        deadline = time.monotonic() + seconds
        while not trade.isDone() and time.monotonic() < deadline:
            await self.sleep(0.2)
            now = self.price() or last
            low, high = min(low, now), max(high, now)
        trigger = order.auxPrice if kind == "STP" else order.trailStopPrice
        extra = f"; sent with the market at {last}, stop at {trigger}; it then went from {low} to {high}"
        self.told(f"{kind} SELL, outsideRth={mark}", trade, extra)
        if trade.isDone():
            return trade.orderStatus.status == "Filled"
        await self.cancel(trade)
        return trade.orderStatus.status == "Filled"

    async def cancel(self, trade: Trade, seconds: float = 15):
        started = time.monotonic()
        self.ib.cancelOrder(trade.order)
        await self.settle(trade, seconds)
        took = time.monotonic() - started
        confirmed = "confirmed" if trade.isDone() else "NOT CONFIRMED"
        self.out(f"    cancel {confirmed} in {took:.1f} s: {trade.orderStatus.status}")

    def price(self) -> float | None:
        for value in (self.ticker.last, self.ticker.bid, self.ticker.close):
            if value is not None and value == value and value > 0:
                return value
        return None

    async def refuse_if_in_use(self):
        """The probe closes only what it opens, so it wants the product to itself."""
        held = [i for i in self.ib.portfolio() if i.contract.symbol == self.root and i.position]
        resting = [t for t in await self.ib.reqAllOpenOrdersAsync() if t.contract.symbol == self.root]
        if held or resting:
            raise Stop(f"The account has a holding or an order of {self.root} already: close it first")

    async def orders(self):
        if self.closed:
            raise Stop("The future is closed: run `break` instead, or wait for it to open")
        await self.refuse_if_in_use()
        self.heading("Can the account hold one")
        await self.refuse_unaffordable()
        self.ticker = self.ib.reqMktData(self.micro.contract, "", False, False)
        await self.sleep(3)
        try:
            self.heading("A market buy and a stop, both marked outsideRth")
            await self.buy(True)
            await self.sleep(2)
            self.portfolio()
            self.heading(f"What-ifs with one {self.root} held")
            await self.what_if(self.micro.contract, "BUY", " (same way)")
            await self.what_if(self.micro.contract, "SELL", " (closing it)")
            await self.what_if(self.big.contract, "SELL", " (the big one, the other way)")
            self.heading("The stop")
            if not await self.exit_with("STP", True, 120):
                await self.flatten()

            self.heading("The same with no mark: does it sleep until 9:30?")
            await self.buy(True)
            gone = await self.exit_with("STP", False, 60)
            if not gone:
                gone = await self.exit_with("TRAIL", False, 60)
            if gone:
                await self.buy(True)
            self.heading("A trailing stop, marked")
            if not await self.exit_with("TRAIL", True, 180):
                await self.flatten()

            self.heading("Market orders with no mark")
            await self.buy(False)
            trade = self.place(self.micro.contract, MarketOrder("SELL", 1, tif="DAY", outsideRth=False))
            await self.settle(trade, 20)
            self.told("MKT SELL, outsideRth=False", trade)
        finally:
            self.ib.cancelMktData(self.micro.contract)

    async def reached(self, trade: Trade, trigger: float, seconds: float) -> bool:
        """Wait until the order is over or the price has traded at the trigger;
        whether the price got there."""
        deadline = time.monotonic() + seconds
        touched = False
        while not trade.isDone() and time.monotonic() < deadline:
            await self.sleep(0.2)
            last = self.ticker.last
            if last == last and 0 < last <= trigger:
                touched = True
                await self.settle(trade, 10)  # it has 10 s to fill
                break
        return touched or trade.isDone()

    async def stops(self):
        """Whether an STP triggers overnight, with the mark and without: one
        tick under the market, waiting until the price gets there."""
        if self.closed:
            raise Stop("The future is closed: wait for it to open")
        await self.refuse_if_in_use()
        self.heading("Can the account hold one")
        await self.refuse_unaffordable()
        self.ticker = self.ib.reqMktData(self.micro.contract, "", False, False)
        await self.sleep(3)
        try:
            contract, tick = self.micro.contract, self.micro.min_tick
            for mark in (False, True):
                self.heading(f"A stop one tick under, outsideRth={mark}")
                if not self.net():
                    await self.buy(False)
                last = self.price()
                if last is None:
                    raise Stop(f"No price of {self.root}")
                trigger = on_tick(last - tick, tick)
                trade = self.place(contract, StopOrder("SELL", 1, trigger, tif="GTC", outsideRth=mark))
                touched = await self.reached(trade, trigger, 600)
                self.told(f"STP SELL at {trigger}", trade, f"; the price {'reached' if touched else 'did NOT reach'} it")
                if not trade.isDone():
                    await self.cancel(trade)
        finally:
            self.ib.cancelMktData(self.micro.contract)

    async def closed_orders(self, wait: bool):
        if not self.closed:
            raise Stop("The future is open: `break` is for 17:00 to 18:00 ET or the weekend")
        await self.refuse_if_in_use()
        self.heading("What-if while closed")
        await self.refuse_unaffordable()
        self.heading("A stop sent while closed, and its cancel (a Close cancels the Bracket first)")
        bars = await self.ib.reqHistoricalDataAsync(
            self.micro.contract, "", "1 D", "1 hour", "TRADES", False, formatDate=2
        )
        if bars:
            far = on_tick(bars[-1].close * 0.95, self.micro.min_tick)
            stop = self.place(self.micro.contract, StopOrder("SELL", 1, far, tif="GTC", outsideRth=True))
            await self.sleep(5)
            self.told("STP SELL 5% under, outsideRth=True", stop)
            await self.cancel(stop, 30)
        self.heading("A market order sent while closed")
        buy = self.place(self.micro.contract, MarketOrder("BUY", 1, tif="DAY", outsideRth=True))
        await self.sleep(15)
        self.told("MKT BUY, outsideRth=True, after 15 s", buy)
        if buy.isDone() or not wait:
            return
        opens = closed_until(self.micro.sessions, self.now())
        self.out(f"- waiting for it to open ({opens.astimezone(ET):%a %H:%M ET}); Ctrl+C cancels it")
        while closed_until(self.micro.sessions, self.now()) and not buy.isDone():
            await self.sleep(5)
        await self.settle(buy, 60)
        self.told("MKT BUY a minute after the open", buy)

    # --- The end --------------------------------------------------------------

    async def flatten(self):
        """Cancel this probe's orders and close what it still holds."""
        for trade in [t for t in self.mine if not t.isDone()]:
            await self.cancel(trade, 30)
        if any(not t.isDone() for t in self.mine):
            return  # one still live could fill beside the close and reverse it
        left = self.net()
        if left:
            action = "SELL" if left > 0 else "BUY"
            trade = self.place(self.micro.contract, MarketOrder(action, abs(left), tif="DAY", outsideRth=True))
            await self.settle(trade, 30)
            self.told(f"Closing what is left: MKT {action} {abs(left)}", trade)

    async def end(self):
        if self.mine:
            self.heading("Cleaning up")
            await self.flatten()
            resting = [t for t in self.mine if not t.isDone()]
            if self.net() or resting:
                self.out(f"!!! LEFT BEHIND: {self.net():+d} {self.root} and {len(resting)} orders: close them in TWS")
            else:
                self.out(f"- nothing left: no {self.root} held and no order resting")
        self.heading("What IB said")
        for error in self.errors or ["- nothing"]:
            self.out(error)

    async def run(self, phase: str, wait: bool = False):
        try:
            await self.check_paper()
            await self.fronts()
            if phase == "margin":
                await self.margin()
            elif phase == "orders":
                await self.orders()
            elif phase == "stops":
                await self.stops()
            else:
                await self.closed_orders(wait)
        except Stop as stop:
            self.out(f"\nStopped: {stop}")
        finally:
            await self.end()


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=("margin", "orders", "stops", "break"))
    parser.add_argument("--root", choices=tuple(BIG), default="NNQ")
    parser.add_argument("--port", type=int, default=7497)
    parser.add_argument("--wait", action="store_true")
    args = parser.parse_args()

    results = HERE / "results"
    results.mkdir(exist_ok=True)
    kept = results / f"{datetime.now(ET):%Y%m%d-%H%M%S}-{args.phase}.txt"
    with kept.open("w") as file:

        def out(text: str):
            print(text, flush=True)
            print(text, file=file, flush=True)

        ib = make_ib()
        await ib.connectAsync("127.0.0.1", args.port, clientId=CLIENT_ID, timeout=10)
        try:
            await Probe(ib, args.root, out).run(args.phase, args.wait)
        finally:
            ib.disconnect()
    print(f"\nKept in {kept}")


if __name__ == "__main__":
    asyncio.run(main())
