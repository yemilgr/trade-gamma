# PyInstaller's recipe for the desktop app (spec 16), run by ../build-app.sh:
# desktop.py and the built frontend as trade-gamma.app, a folder (onedir),
# not one file, so nothing unpacks to a temporary folder at each launch
import os

from PyInstaller.utils.hooks import collect_submodules

icon = os.environ.get("TRADE_GAMMA_ICON")

a = Analysis(
    ["desktop.py"],
    pathex=["."],
    datas=[("../frontend/dist", "frontend")],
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
    name="trade-gamma",
    console=False,
)
coll = COLLECT(exe, a.binaries, a.datas, name="trade-gamma")
app = BUNDLE(
    coll,
    name="trade-gamma.app",
    icon=icon,
    bundle_identifier="local.trade-gamma",
    version="0.1.0",
    info_plist={
        "CFBundleDisplayName": "trade-gamma",
        "NSHighResolutionCapable": True,
        # The window loads the backend over http://127.0.0.1
        "NSAppTransportSecurity": {"NSAllowsLocalNetworking": True},
    },
)
