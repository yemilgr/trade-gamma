"""The desktop app, TradeGamma (spec 16): the API and the frontend it serves in a window
of their own. Opening the app starts the backend; closing its window, or
quitting it (⌘Q), stops it, disconnecting from IB, before the app exits. With a
Managed Trail active it asks first (spec 74)."""

import asyncio
import fcntl
import logging
import os
import sys
import threading
import time
from dataclasses import replace
from pathlib import Path

import webview

from main import server, setup_logging
from src.config import Config
from src.notifications import Notifications, mac_center
from src.quit_guard import quit_question

log = logging.getLogger("desktop")

NAME = "TradeGamma"
# The bundle's files, PyInstaller's; None unpacked (`uv run desktop.py`)
BUNDLE = getattr(sys, "_MEIPASS", None)

LIBRARY = Path.home() / "Library"
# What the app reads and writes: its .env and the recordings
# (data/tradegamma.sqlite, relative to here); its log is apart. The .app itself is
# read-only
DATA = LIBRARY / "Application Support" / NAME
LOG_FILE = LIBRARY / "Logs" / NAME / f"{NAME}.log"
# TradeGamma.spec's: WebKit keeps the window's storage by it
BUNDLE_ID = "local.tradegamma"
# For a while the app was called TradeKit: each of its folders moves to
# TradeGamma's on the first launch that finds no such one
RENAMED = (
    (LIBRARY / "Application Support" / "TradeKit", DATA),
    (LIBRARY / "Logs" / "TradeKit", LOG_FILE.parent),
    (LIBRARY / "WebKit" / "local.tradekit", LIBRARY / "WebKit" / BUNDLE_ID),
)
# Not the dev backend's 8000, so both can run at once. Fixed, since the
# window's localStorage (recent tickers, the interval, the layers) belongs
# to the origin, port included
PORT = 8765
# The longest the backend may take to stop: uvicorn's 5 s for a request in
# flight, then IB's disconnect
STOP_SECONDS = 15

BACKGROUND = "#131722"  # --bg

STARTING = f"""<!doctype html>
<html><body style="margin:0;height:100vh;display:grid;place-items:center;
background:{BACKGROUND};color:#8a93a6;font:13px system-ui,-apple-system,sans-serif">
starting {NAME}…</body></html>"""

FAILED = f"""<!doctype html>
<html><body style="margin:0;height:100vh;display:grid;place-items:center;
background:{BACKGROUND};color:#d1d4dc;font:13px system-ui,-apple-system,sans-serif">
<div style="text-align:center;line-height:1.6">The backend didn't start.<br>
<span style="color:#8a93a6">See {LOG_FILE}</span></div></body></html>"""


def frontend_dir() -> Path:
    """The built frontend: the bundle's copy, else the repo's frontend/dist
    (after `npm run build`)."""
    if BUNDLE is not None:
        return Path(BUNDLE) / "frontend"
    return Path(__file__).resolve().parent.parent / "frontend" / "dist"


def version() -> str:
    """The version build-app.sh gave the bundle (0.1, 0.2… 1.0), or "dev"
    unpacked."""
    if BUNDLE is None:
        return "dev"
    return (Path(BUNDLE) / "VERSION").read_text().strip()


class Backend:
    """The API serving in a thread of its own, on its own event loop, as
    `uv run main.py` does: the window needs the main thread (Cocoa)."""

    def __init__(self, config: Config, frontend: Path):
        # uvicorn's logs go to the log file, like the rest
        self._server = server(config, frontend, log_config=None)
        self._thread = threading.Thread(
            target=self._run, name="backend", daemon=True
        )
        self.url = f"http://127.0.0.1:{config.api_port}/"

    def _run(self):
        asyncio.run(self._server.serve())

    def start(self):
        self._thread.start()

    def wait_until_serving(self) -> bool:
        """Whether the backend serves, once it does: false if it stopped
        first (its port taken, a failed startup: the log says why)."""
        while self._thread.is_alive():
            if self._server.started:
                return True
            time.sleep(0.1)
        return False

    @property
    def running(self) -> bool:
        return self._thread.is_alive()

    def stop(self):
        """Stop it as SIGTERM would: the lifespan's end, IB disconnected.
        Waits at most STOP_SECONDS, then lets the app exit anyway."""
        # What uvicorn's own signal handler sets; it polls it from its loop
        self._server.should_exit = True
        self._thread.join(STOP_SECONDS)
        if self._thread.is_alive():
            log.warning("The backend didn't stop in %s s", STOP_SECONDS)
        else:
            log.info("The backend stopped")


def move_old_folders() -> list[str]:
    """Each of TradeKit's folders moved to TradeGamma's, if there's no
    TradeGamma one yet, the log and the database renamed too: what was moved."""
    moved = []
    for old, new in RENAMED:
        if old.exists() and not new.exists():
            old.rename(new)
            moved.append(f"{old} to {new}")
    old_log = LOG_FILE.parent / "TradeKit.log"
    if old_log.exists() and not LOG_FILE.exists():
        old_log.rename(LOG_FILE)
    # With its WAL files, which hold what isn't in the database yet
    data = DATA / "data"
    if not (data / "tradegamma.sqlite").exists():
        for suffix in ("-wal", "-shm", ""):
            old = data / f"tradekit.sqlite{suffix}"
            if old.exists():
                new = data / f"tradegamma.sqlite{suffix}"
                old.rename(new)
                moved.append(f"{old} to {new}")
    (DATA / "TradeKit.lock").unlink(missing_ok=True)
    return moved


def confirm_quit(question: str) -> bool:
    """A native Quit / Cancel, on the main thread; whether to quit."""
    from AppKit import NSAlert, NSAlertFirstButtonReturn

    alert = NSAlert.alloc().init()
    alert.setMessageText_(question)
    alert.addButtonWithTitle_("Quit")
    alert.addButtonWithTitle_("Cancel")
    return alert.runModal() == NSAlertFirstButtonReturn


def single_instance():
    """A lock on the data folder, held until the app exits, or None if
    another instance holds it (two would share the port and IB client ID)."""
    lock = open(DATA / f"{NAME}.lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        lock.close()
        return None
    return lock


def main():
    moved = move_old_folders()
    DATA.mkdir(parents=True, exist_ok=True)
    LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
    # DB_PATH and any other relative path are relative to the data folder
    os.chdir(DATA)
    config = Config.from_env(DATA / ".env")
    if "API_PORT" not in os.environ:
        config = replace(config, api_port=PORT)
    setup_logging(config, filename=LOG_FILE)
    for what in moved:
        log.info("Moved %s", what)

    lock = single_instance()
    if lock is None:
        log.warning("%s is already running", NAME)
        sys.exit(1)

    backend = Backend(config, frontend_dir())
    window = webview.create_window(
        f"{NAME} {version()}",
        html=STARTING,
        width=1440,
        height=900,
        min_size=(900, 600),
        background_color=BACKGROUND,
        text_select=True,
        # The alerts' system notifications (spec 56), the app's own: unpacked
        # there is no bundle for macOS to know it by
        js_api=Notifications(mac_center() if BUNDLE is not None else None),
    )

    # Closing the window and ⌘Q (or logging out) both come here, on the main
    # thread: the backend stops before the app is let go, since ⌘Q ends the
    # process without returning from webview.start. Cancelling the close to
    # stop it in the background would cancel a logout too
    def on_closing():
        if backend.running:
            # With a stop the app trails, asked first: False keeps it open
            question = quit_question(backend.url)
            if question is not None and not confirm_quit(question):
                return False
            # Hidden at once (we're on the main thread), not left frozen
            window.native.orderOut_(None)
            backend.stop()

    def open_when_serving():
        backend.start()
        if backend.wait_until_serving():
            window.load_url(backend.url)
        else:
            window.load_html(FAILED)

    window.events.closing += on_closing
    log.info("Starting %s %s on %s, data in %s", NAME, version(), backend.url, DATA)
    # The window's localStorage survives the app, unlike pywebview's default:
    # WebKit keeps it by the bundle id, in ~/Library/WebKit/local.tradegamma
    webview.start(open_when_serving, private_mode=False)
    # Ended some other way, the backend still stops before the app does
    if backend.running:
        backend.stop()
    lock.close()


if __name__ == "__main__":
    main()
