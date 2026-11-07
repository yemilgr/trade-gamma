"""The tickers whose GEX or liquidity the user chose to load (spec 26): the
only ones, with the recorded tickers, that ask IB for options chains, trades
and book. In memory only: they're forgotten when the backend restarts."""

from collections.abc import Callable
from typing import Literal

Kind = Literal["gex", "liquidity"]
KINDS: tuple[Kind, ...] = ("gex", "liquidity")


class Loaded:
    def __init__(
        self,
        recorded_gex: Callable[[], list[str]] = list,
        recorded_liquidity: Callable[[], list[str]] = list,
    ):
        self._recorded = {"gex": recorded_gex, "liquidity": recorded_liquidity}
        self._loaded: dict[Kind, dict[str, None]] = {"gex": {}, "liquidity": {}}
        # Called with (symbol, kind, on) each time a ticker is loaded or let go
        self.on_change: list[Callable[[str, Kind, bool], None]] = []

    def gex(self) -> list[str]:
        return list(self._loaded["gex"])

    def liquidity(self) -> list[str]:
        return list(self._loaded["liquidity"])

    def is_loaded(self, symbol: str, kind: Kind) -> bool:
        """Whether symbol's kind is loaded by the user or recorded."""
        return symbol in self._loaded[kind] or symbol in self._recorded[kind]()

    def set(self, symbol: str, kind: Kind, on: bool) -> bool:
        """Load or let go of symbol's kind; whether that changed anything."""
        loaded = self._loaded[kind]
        if (symbol in loaded) == on:
            return False
        if on:
            loaded[symbol] = None
        else:
            del loaded[symbol]
        for listener in list(self.on_change):
            listener(symbol, kind, on)
        return True

    def message(self) -> dict:
        """What every page is told: what's loaded, and what's recorded."""
        return {
            "type": "loaded",
            "gex": self.gex(),
            "liquidity": self.liquidity(),
            "recorded_gex": list(self._recorded["gex"]()),
            "recorded_liquidity": list(self._recorded["liquidity"]()),
        }
