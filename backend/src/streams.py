"""IB streams shared by the WebSocket clients subscribed to them."""

from collections.abc import Callable

# Receives each message for a WebSocket client
Listener = Callable[[dict], None]


class Stream:
    """One IB subscription whose messages go to every listener."""

    def __init__(self):
        self.listeners: set[Listener] = set()

    def catch_up(self) -> list[dict]:
        """The messages that bring a new listener up to date."""
        return []

    def add(self, listener: Listener):
        self.listeners.add(listener)
        for message in self.catch_up():
            listener(message)

    def remove(self, listener: Listener):
        self.listeners.discard(listener)

    def reopen(self):
        """Request the IB subscription again: the connection that held it
        ended, and IB's new one knows nothing of it."""
        raise NotImplementedError

    def close(self):
        """Cancel the IB subscription."""
        raise NotImplementedError

    def _send(self, message: dict):
        for listener in list(self.listeners):
            listener(message)
