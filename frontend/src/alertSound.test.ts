import { describe, expect, it } from 'vitest'
import { ALERT_TONES, AlertSound, toneSeconds } from './alertSound.ts'

// Web Audio as far as a tone needs it. Like a browser's, a context made before
// a click is suspended until resumed after one
function fakeAudio({ allowed = true } = {}) {
  const audio = { allowed, tones: 0, contexts: 0 }
  const param = { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }
  const node = { connect: (next: unknown) => next }
  const make = () => {
    audio.contexts++
    let changed = () => {}
    const context = {
      state: audio.allowed ? 'running' : 'suspended',
      currentTime: 0,
      destination: {},
      addEventListener: (_: string, listener: () => void) => {
        changed = listener
      },
      resume: async () => {
        if (!audio.allowed) return
        context.state = 'running'
        changed()
      },
      createGain: () => ({ ...node, gain: param }),
      createOscillator: () => ({ ...node, frequency: param, start: () => audio.tones++, stop: () => {} }),
    }
    return context as unknown as AudioContext
  }
  return { audio, sound: new AlertSound(make) }
}

describe('the sound of an alert', () => {
  it('is a tone', () => {
    const { audio, sound } = fakeAudio()
    sound.play(10_000)
    expect(audio.tones).toBe(1)
  })

  it('lasts until its last note ends', () => {
    expect(toneSeconds('beep')).toBe(0.25)
    expect(toneSeconds('chime')).toBeCloseTo(0.6)
  })

  it('is one a second at most, however many alerts arrive', () => {
    const { audio, sound } = fakeAudio()
    sound.play(10_000)
    sound.play(10_000)
    sound.play(10_999)
    expect(audio.tones).toBe(1)
    sound.play(11_000)
    expect(audio.tones).toBe(2)
    expect(audio.contexts).toBe(1)
  })

  it('can be any of the tones, each with its notes', () => {
    for (const { id, notes } of ALERT_TONES) {
      const { audio, sound } = fakeAudio()
      sound.play(10_000, id)
      expect(audio.tones).toBe(notes.length)
    }
  })

  it('can be tried at once, however recent the last one, even before a click let it through', async () => {
    const { audio, sound } = fakeAudio()
    sound.play(10_000)
    await sound.preview('beep')
    await sound.preview('double')
    expect(audio.tones).toBe(4)

    const waiting = fakeAudio({ allowed: false })
    await waiting.sound.unlock()
    // The click on Preview
    waiting.audio.allowed = true
    await waiting.sound.preview('beep')
    expect(waiting.audio.tones).toBe(1)
  })

  it('is blocked while the browser waits for a click, and what it missed does not sound later', async () => {
    const { audio, sound } = fakeAudio({ allowed: false })
    let heard = 0
    sound.subscribe(() => heard++)
    expect(sound.blocked()).toBe(false)
    await sound.unlock()
    expect(sound.blocked()).toBe(true)
    expect(heard).toBeGreaterThan(0)
    sound.play(10_000)
    expect(audio.tones).toBe(0)

    // The click
    audio.allowed = true
    await sound.unlock()
    expect(sound.blocked()).toBe(false)
    expect(audio.tones).toBe(0)
    sound.play(10_500)
    expect(audio.tones).toBe(1)
  })

  it('is silent, not blocked, with no audio to be had', async () => {
    const sound = new AlertSound(() => {
      throw new Error('no audio')
    })
    await sound.unlock()
    sound.play(10_000)
    expect(sound.blocked()).toBe(false)
  })
})
