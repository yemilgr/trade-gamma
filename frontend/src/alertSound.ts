// The alerts' sound (spec 56): a short Web Audio tone, no files. A browser
// keeps an AudioContext suspended until there is a click on the page.

// One tone for all the alerts of a second
const GAP_MS = 1000
const TONE_HZ = 880
const TONE_SECONDS = 0.25
const VOLUME = 0.2

export class AlertSound {
  private context: AudioContext | null = null
  private last = -Infinity
  private listeners = new Set<() => void>()
  private readonly make: () => AudioContext

  constructor(make: () => AudioContext) {
    this.make = make
  }

  // Made on first use: none while the sound is off
  private audio(): AudioContext | null {
    if (this.context) return this.context
    try {
      this.context = this.make()
    } catch {
      return null
    }
    this.context.addEventListener('statechange', () => this.changed())
    this.changed()
    return this.context
  }

  private changed() {
    for (const listener of this.listeners) listener()
  }

  /** Asks the browser to let it sound, which it only does after a click or a key on the page. */
  async unlock() {
    const context = this.audio()
    if (context && context.state !== 'running') await context.resume().catch(() => {})
  }

  /** Whether the browser is holding the sound back. */
  blocked = (): boolean => this.context !== null && this.context.state !== 'running'

  /** Hears each change of blocked; returns what stops it. */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** The tone of an alert at now (ms), unless one sounded less than a second ago. */
  play(now: number) {
    const context = this.audio()
    if (!context) return
    // A tone started on a suspended context would sound late, when it resumes
    if (context.state !== 'running') {
      void this.unlock()
      return
    }
    if (now - this.last < GAP_MS) return
    this.last = now
    const start = context.currentTime
    const end = start + TONE_SECONDS
    // Ramped at both ends: a tone cut off clicks
    const gain = context.createGain()
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(VOLUME, start + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, end)
    const tone = context.createOscillator()
    tone.frequency.setValueAtTime(TONE_HZ, start)
    tone.connect(gain).connect(context.destination)
    tone.start(start)
    tone.stop(end)
  }
}
