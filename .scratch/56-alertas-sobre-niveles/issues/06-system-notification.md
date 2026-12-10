# 06: System notification

**What to build:** the **System notification** switch (off by default) and the spec's *Notificación del sistema*: only when the window is hidden or not focused, same text as the popup. Browser: `Notification`, permission asked when the switch is turned on, a denied permission said in the menu.

Desktop app: check first whether pywebview's WKWebView offers `Notification` (expected not to; unchecked). If not, send it natively from `desktop.py` (for example `UNUserNotificationCenter` through pyobjc, called from the page by a pywebview `js_api` or a backend route that exists only in the desktop app) and write down which and why. A new dependency goes in the `desktop` group and in `TradeGamma.spec`.

**Blocked by:** 01

**Status:** done

## Comments

- WKWebView does offer `Notification` (macOS 26, an offscreen web view: `function`, permission `default`, secure context), but it does not work: without WebKit's private `_webView:requestNotificationPermissionForSecurityOrigin:decisionHandler:` a request is denied with no prompt, and the default notification provider shows nothing (read in WebKit's `UIDelegate.mm`, `WebNotificationManagerProxy.cpp`, `APINotificationProvider.h`; no request was made here).
- So the desktop app notifies natively: `UNUserNotificationCenter` (`backend/src/notifications.py`), called by the page through pywebview's `js_api`. A `js_api` over a backend route: it exists only in the app's window, and nothing else on the machine can post one. New dependency `pyobjc-framework-usernotifications`.
- Unpacked (`uv run desktop.py`) there are none: the menu says `Not available here`.
- The switch is `notify` in `AlertPrefs`, apart from `ALERT_SWITCHES`. The notification has no sound of its own: the **Sound** switch's tone is the alerts' sound.

For ticket 07, only checkable in the built `TradeGamma.app` (`./build-app.sh`), none of it run here:

- Turning the switch on shows macOS's question, once; that macOS accepts an app with no developer signature at all (if not, the menu says `Blocked in System Settings > Notifications` and the log `Notifications not allowed: …`).
- Allowed: an alert notifies with the window behind another app, and with it minimized (also while TradeGamma is still the active app), and does not with the window focused.
- `document.hasFocus()` in the app's window is true once it is in front, also before any click on it: if not, it notifies with the window being looked at.
- A hidden window may be slowed by macOS (App Nap): the alert can come late.
- Blocked in System Settings: the menu says so the next time it opens.
- The bridge answers there (`window.pywebview.api`), and `UserNotifications` is in the bundle (no `No system notifications` in the log).

In the browser, also not run here: the permission question on turning the switch on, and the notification itself.
