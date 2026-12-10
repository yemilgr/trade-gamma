"""The desktop app's system notifications (spec 56), over a fake of macOS's
notification center, which answers on a thread of its own."""

import threading

from src.notifications import Notifications


class FakeCenter:
    def __init__(self, status="default", grants=True, silent=False):
        self.state = status
        self.grants = grants
        self.silent = silent
        self.posted: list[str] = []

    def _answer(self, done, value):
        if not self.silent:
            threading.Thread(target=done, args=(value,)).start()

    def status(self, done):
        self._answer(done, self.state)

    def request(self, done):
        self._answer(done, self.grants)

    def post(self, text):
        self.posted.append(text)


def test_says_the_permission_the_system_has():
    assert Notifications(FakeCenter("granted")).permission() == "granted"
    assert Notifications(FakeCenter("denied")).permission() == "denied"


def test_asking_answers_what_was_decided():
    assert Notifications(FakeCenter(grants=True)).request_permission() == "granted"
    assert Notifications(FakeCenter(grants=False)).request_permission() == "denied"


def test_a_question_not_answered_is_still_open():
    notifications = Notifications(FakeCenter(silent=True), answer_seconds=0.01)
    assert notifications.permission() == "default"
    assert notifications.request_permission() == "default"


def test_posts_the_text():
    center = FakeCenter("granted")
    Notifications(center).notify("SPY crossed above line 600.50 · 10:42:07 ET")
    assert center.posted == ["SPY crossed above line 600.50 · 10:42:07 ET"]


def test_unpacked_there_is_no_center():
    notifications = Notifications(None)
    assert notifications.permission() == "unsupported"
    assert notifications.request_permission() == "unsupported"
    notifications.notify("SPY")


def test_the_page_reaches_only_the_three_methods():
    # pywebview offers the page every public attribute of its js_api
    public = {name for name in dir(Notifications(FakeCenter())) if not name.startswith("_")}
    assert public == {"permission", "request_permission", "notify"}
