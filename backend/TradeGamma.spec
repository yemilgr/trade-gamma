# PyInstaller's recipe for the desktop app, TradeGamma (spec 16), run by
# ../build-app.sh, which gives it the icon and the version file:
# desktop.py and the built frontend as TradeGamma.app, a folder (onedir), not
# one file, so nothing unpacks to a temporary folder at each launch
import os
from pathlib import Path

from PyInstaller.utils.hooks import collect_submodules

icon = os.environ.get("TRADEGAMMA_ICON")
version_file = os.environ["TRADEGAMMA_VERSION_FILE"]
version = Path(version_file).read_text().strip()

a = Analysis(
    ["desktop.py"],
    pathex=["."],
    # desktop.version() reads VERSION
    # companion.DEFAULT_PLAYBOOK, next to src/companion.py
    datas=[("../frontend/dist", "frontend"), (version_file, "."), ("src/playbook_default.md", "src")],
    # uvicorn picks its protocols, loop and lifespan by name
    # UserNotifications is imported only once the app runs (src/notifications.py)
    hiddenimports=[*collect_submodules("uvicorn"), "UserNotifications"],
    excludes=["tkinter"],
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="TradeGamma",
    console=False,
)
coll = COLLECT(exe, a.binaries, a.datas, name="TradeGamma")
app = BUNDLE(
    coll,
    name="TradeGamma.app",
    icon=icon,
    # desktop.BUNDLE_ID: WebKit keeps the window's storage by it
    bundle_identifier="local.tradegamma",
    version=version,
    info_plist={
        "CFBundleName": "TradeGamma",
        "CFBundleDisplayName": "TradeGamma",
        "CFBundleVersion": version,
        "NSHighResolutionCapable": True,
        # The window loads the backend over http://127.0.0.1
        "NSAppTransportSecurity": {"NSAllowsLocalNetworking": True},
    },
)
