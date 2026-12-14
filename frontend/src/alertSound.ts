// The alerts' sound (specs 56 and 57): short Web Audio tones, no files. A browser
// keeps an AudioContext suspended until there is a click on the page.

// One tone for all the alerts of a second
const GAP_MS = 1000
const VOLUME = 0.2

// When it starts after the alert and how long it lasts, in seconds
type Note = { at: number; hz: number; seconds: number; wave: OscillatorType }

const sine = (at: number, hz: number, seconds: number): Note => ({ at, hz, seconds, wave: 'sine' })
const square = (at: number, hz: number, seconds: number): Note => ({ at, hz, seconds, wave: 'square' })

export const ALERT_TONES = [
  { id: 'beep', name: 'Beep', notes: [sine(0, 880, 0.25)] },
  { id: 'double', name: 'Double beep', notes: [sine(0, 880, 0.12), sine(0.18, 880, 0.12)] },
  { id: 'chime', name: 'Chime', notes: [sine(0, 659, 0.3), sine(0.15, 988, 0.45)] },
  // A fundamental and an overtone that dies sooner
  { id: 'bell', name: 'Bell', notes: [sine(0, 660, 0.9), sine(0, 1782, 0.45)] },
  { id: 'ping', name: 'Ping', notes: [sine(0, 1568, 0.15)] },
  { id: 'alarm', name: 'Alarm', notes: [square(0, 988, 0.12), square(0.15, 740, 0.12), square(0.3, 988, 0.12)] },
] as const satisfies readonly { id: string; name: string; notes: readonly Note[] }[]

export type AlertTone = (typeof ALERT_TONES)[number]['id']

export const DEFAULT_ALERT_TONE: AlertTone = 'beep'

export const isAlertTone = (value: unknown): value is AlertTone => ALERT_TONES.some((t) => t.id === value)

/** How long a tone lasts, in seconds. */
export function toneSeconds(tone: AlertTone): number {
  const { notes } = ALERT_TONES.find((t) => t.id === tone)!
  return Math.max(...notes.map((note: Note) => note.at + note.seconds))
}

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
  play(now: number, tone: AlertTone = DEFAULT_ALERT_TONE) {
    const context = this.audio()
    if (!context) return
    // A tone started on a suspended context would sound late, when it resumes
    if (context.state !== 'running') {
      void this.unlock()
      return
    }
    if (now - this.last < GAP_MS) return
    this.last = now
    this.sound(context, tone)
  }

  /** A tone to choose by: at once, for a click, however recent the last one. */
  async preview(tone: AlertTone) {
    await this.unlock()
    const context = this.audio()
    if (context?.state === 'running') this.sound(context, tone)
  }

  private sound(context: AudioContext, tone: AlertTone) {
    for (const note of ALERT_TONES.find((t) => t.id === tone)!.notes) {
      const start = context.currentTime + note.at
      const end = start + note.seconds
      // Ramped at both ends: a tone cut off clicks
      const gain = context.createGain()
      gain.gain.setValueAtTime(0.0001, start)
      // A square wave is much louder than a sine at the same peak
      gain.gain.exponentialRampToValueAtTime(note.wave === 'square' ? VOLUME / 2 : VOLUME, start + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, end)
      const oscillator = context.createOscillator()
      oscillator.type = note.wave
      oscillator.frequency.setValueAtTime(note.hz, start)
      oscillator.connect(gain).connect(context.destination)
      oscillator.start(start)
      oscillator.stop(end)
    }
  }
}
