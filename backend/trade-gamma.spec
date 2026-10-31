# PyInstaller's recipe for the desktop app, TradeKit (spec 16), run by
# ../build-app.sh, which gives it the icon and the version file:
# desktop.py and the built frontend as TradeKit.app, a folder (onedir), not
# one file, so nothing unpacks to a temporary folder at each launch
import os
from pathlib import Path

from PyInstaller.utils.hooks import collect_submodules

icon = os.environ.get("TRADEKIT_ICON")
version_file = os.environ["TRADEKIT_VERSION_FILE"]
version = Path(version_file).read_text().strip()

a = Analysis(
    ["desktop.py"],
    pathex=["."],
    # desktop.version() reads VERSION
    datas=[("../frontend/dist", "frontend"), (version_file, ".")],
    # uvicorn picks its protocols, loop and lifespan by name
    hiddenimports=collect_submodules("uvicorn"),
    excludes=["tkinter"],
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="TradeKit",
    console=False,
)
coll = COLLECT(exe, a.binaries, a.datas, name="TradeKit")
app = BUNDLE(
    coll,
    name="TradeKit.app",
    icon=icon,
    # trade-gamma's, as before the name: WebKit keeps the window's storage by it
    bundle_identifier="local.trade-gamma",
    version=version,
    info_plist={
        "CFBundleName": "TradeKit",
        "CFBundleDisplayName": "TradeKit",
        "CFBundleVersion": version,
        "NSHighResolutionCapable": True,
        # The window loads the backend over http://127.0.0.1
        "NSAppTransportSecurity": {"NSAllowsLocalNetworking": True},
    },
)
