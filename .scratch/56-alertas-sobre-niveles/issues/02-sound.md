# 02: Alerts sound

**What to build:** the spec's *Sonido*: the **Sound** switch in the Alerts menu (on by default), a short Web Audio tone, at most one a second, and the menu saying that sound is blocked until a click on the page. Nothing sounds for other toasts (fills, rejections).

**Blocked by:** 01

**Status:** done

## Comments

- Pieces: `alertSound.ts` (the tone, vitest over a fake `AudioContext`) and `useAlertSound.ts`. `App`'s `noticeAlert` sounds it, so a new kind of alert that pops up through it sounds with nothing else to do.
- `sound` is in `AlertPrefs`, apart from `ALERT_SWITCHES`; `alertLevels` takes only the switches (`AlertSwitches`). In the menu it is under **notify with**, where System notification (06) can go.
- "At most one a second" is a second since the last tone, not each second of the clock.
- What arrives while the sound is blocked is not played later.
- Opening the menu is itself a click, which unblocks the sound, so the blocked note only stays when the browser still refuses after it.
- Not heard in a real browser or in the desktop app (WKWebView): ticket 07.
