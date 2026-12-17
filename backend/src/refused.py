"""An order not sent: what every rule of the trading (spec 25) raises."""


class Refused(Exception):
    """An order not sent, with the reason the trader is shown (a 409)."""


class RefusedButSent(Refused):
    """An Open refused whose entry filled, or may still: the page doesn't let
    it be sent again from where it was."""


class Unconfirmed(ConnectionError):
    """An Open IB said nothing of, so it may be live (a 503): as above."""
