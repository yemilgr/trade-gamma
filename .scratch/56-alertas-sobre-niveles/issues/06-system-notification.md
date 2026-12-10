# 06: System notification

**What to build:** the **System notification** switch (off by default) and the spec's *Notificación del sistema*: only when the window is hidden or not focused, same text as the popup. Browser: `Notification`, permission asked when the switch is turned on, a denied permission said in the menu.

Desktop app: check first whether pywebview's WKWebView offers `Notification` (expected not to; unchecked). If not, send it natively from `desktop.py` (for example `UNUserNotificationCenter` through pyobjc, called from the page by a pywebview `js_api` or a backend route that exists only in the desktop app) and write down which and why. A new dependency goes in the `desktop` group and in `TradeGamma.spec`.

**Blocked by:** 01

**Status:** ready-for-agent
