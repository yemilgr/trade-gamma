"""An order not sent: what every rule of the trading (spec 25) raises."""


class Refused(Exception):
    """An order not sent, with the reason the trader is shown (a 409)."""
