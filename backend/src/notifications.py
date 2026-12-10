"""The desktop app's system notifications (spec 56), offered to its page as
pywebview's js_api: WKWebView has the web `Notification`, but with only public
API it denies the permission without asking and shows nothing. macOS's
UNUserNotificationCenter, which only a bundled app has."""

import logging
import threading
import uuid
from collections.abc import Callable
from typing import Any, Protocol

log = logging.getLogger("notifications")

# The longest macOS's question to the user is waited for
ANSWER_SECONDS = 120


class Center(Protocol):
    """The system's notifications; it answers on a thread of its own."""

    def status(self, done: Callable[[str], None]) -> None:
        """"default" (not asked), "granted" or "denied"."""

    def request(self, done: Callable[[bool], None]) -> None:
        """Ask the user, the first time: whether notifications are allowed."""

    def post(self, text: str) -> None: ...


class Notifications:
    """What the page calls as `window.pywebview.api`, each call on a thread of
    its own, with None for a center where there is none (unpacked). Every
    public attribute is the page's to call, so there are only these three."""

    def __init__(self, center: Center | None, answer_seconds: float = ANSWER_SECONDS):
        self._center = center
        self._answer_seconds = answer_seconds

    def permission(self) -> str:
        """"granted", "denied", "default" (not asked) or "unsupported"."""
        if self._center is None:
            return "unsupported"
        return self._wait(self._center.status, "default")

    def request_permission(self) -> str:
        """The permission, asked of the user if it never was."""
        if self._center is None:
            return "unsupported"
        granted = self._wait(self._center.request, None)
        if granted is None:
            return "default"
        return "granted" if granted else "denied"

    def notify(self, text: str) -> None:
        if self._center is not None:
            self._center.post(str(text))

    def _wait(self, ask: Callable[[Callable[[Any], None]], None], otherwise: Any) -> Any:
        """What ask gives its callback, or otherwise if it never does."""
        answered = threading.Event()
        answers: list[Any] = []

        def done(value):
            answers.append(value)
            answered.set()

        ask(done)
        answered.wait(self._answer_seconds)
        return answers[0] if answers else otherwise


def mac_center() -> Center | None:
    """macOS's notification center, or None if it can't be had. Only for a
    bundled app: a process with no bundle id is aborted for asking."""
    try:
        return _MacCenter()
    except Exception:
        log.exception("No system notifications")
        return None


class _MacCenter:
    def __init__(self):
        # pyobjc, the desktop app's alone (the `desktop` dependency group)
        import Foundation
        import objc
        import UserNotifications

        UN = self._un = UserNotifications

        class TradeGammaNotificationDelegate(
            Foundation.NSObject,
            protocols=[objc.protocolNamed("UNUserNotificationCenterDelegate")],
        ):
            # Without it macOS shows nothing while the app is the active one,
            # as it still is just after its window is minimized
            def userNotificationCenter_willPresentNotification_withCompletionHandler_(
                self, center, notification, handler
            ):
                handler(
                    UN.UNNotificationPresentationOptionBanner
                    | UN.UNNotificationPresentationOptionList
                )

        self._center = UN.UNUserNotificationCenter.currentNotificationCenter()
        # The center holds its delegate weakly
        self._delegate = TradeGammaNotificationDelegate.alloc().init()
        self._center.setDelegate_(self._delegate)

    def status(self, done):
        statuses = {
            self._un.UNAuthorizationStatusNotDetermined: "default",
            self._un.UNAuthorizationStatusDenied: "denied",
        }
        self._center.getNotificationSettingsWithCompletionHandler_(
            lambda settings: done(statuses.get(settings.authorizationStatus(), "granted"))
        )

    def request(self, done):
        def answered(granted, error):
            if error is not None:
                log.warning("Notifications not allowed: %s", error)
            done(bool(granted))

        # No sound of its own: the page's tone is the alerts' sound
        self._center.requestAuthorizationWithOptions_completionHandler_(
            self._un.UNAuthorizationOptionAlert, answered
        )

    def post(self, text):
        content = self._un.UNMutableNotificationContent.alloc().init()
        content.setBody_(text)
        request = self._un.UNNotificationRequest.requestWithIdentifier_content_trigger_(
            str(uuid.uuid4()), content, None
        )

        def added(error):
            if error is not None:
                log.warning("Notification not shown: %s", error)

        self._center.addNotificationRequest_withCompletionHandler_(request, added)
