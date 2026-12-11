// The page's alert sound: let through by the first click or key, as the browser
// asks. The tone itself is in alertSound.ts.

import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { AlertSound, type AlertTone } from './alertSound.ts'

const sound = new AlertSound(() => new AudioContext())

const GESTURES = ['click', 'keydown'] as const

/** Returns what sounds an alert, doing nothing with the sound off. */
export function useAlertSound(on: boolean, tone: AlertTone) {
  useEffect(() => {
    if (!on) return
    const unlock = () => void sound.unlock()
    // At once too: whether it's blocked is known before anything has to sound
    unlock()
    // Captured: no component can keep a click from it
    for (const gesture of GESTURES) window.addEventListener(gesture, unlock, true)
    return () => {
      for (const gesture of GESTURES) window.removeEventListener(gesture, unlock, true)
    }
  }, [on])
  return useCallback(() => {
    if (on) sound.play(Date.now(), tone)
  }, [on, tone])
}

/** Sounds a tone for the settings to try it, with the alerts' sound off too. */
export const previewTone = (tone: AlertTone) => void sound.preview(tone)

/** Whether the browser is holding the sound back, for the menu to say. */
export function useSoundBlocked(): boolean {
  return useSyncExternalStore(sound.subscribe, sound.blocked)
}
