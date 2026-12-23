"""What the desktop app asks before quitting while the app trails a stop (spec
74): with it closed the stop stays at IB and no longer follows the price."""

import json
import logging
from collections.abc import Callable
from urllib.request import urlopen

log = logging.getLogger(__name__)

# The longest a quit waits for the backend's answer
TIMEOUT_SECONDS = 2


def _read(url: str) -> str:
    with urlopen(url, timeout=TIMEOUT_SECONDS) as response:
        return response.read().decode()


def quit_question(url: str, read: Callable[[str], str] = _read) -> str | None:
    """The question to ask before quitting, from the trails of the backend at
    `url`; None with none active, or when it can't be asked."""
    try:
        trails = json.loads(read(f"{url}api/trails"))["trails"]
    except (OSError, ValueError, KeyError) as error:
        log.warning("The trails could not be read before quitting: %s", error)
        return None
    active = sum(t["state"] != "paused" for t in trails)
    if not active:
        return None
    noun, stops = ("trailing stop", "Its stop stays") if active == 1 else (
        "trailing stops", "Their stops stay"
    )  # fmt: skip
    return f"{active} {noun} will stop following the price. {stops} at IB. Quit?"
