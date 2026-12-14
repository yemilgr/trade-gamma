import { afterEach, describe, expect, it, vi } from 'vitest'
import { pickVoice, speak, speakAlert, voiceChoices, type Voice } from './speech.ts'

const voice = (name: string, lang = 'en-US', localService = true): Voice => ({ name, lang, localService, default: false })

const VOICES = [
  voice('Google US English', 'en-US', false),
  voice('Zarvox'),
  voice('Mónica', 'es-ES'),
  voice('Samantha'),
  voice('Daniel', 'en-GB'),
]

describe('voiceChoices', () => {
  it("are the English ones but the joke ones, this computer's first", () => {
    expect(voiceChoices(VOICES).map((one) => one.name)).toEqual(['Daniel', 'Samantha', 'Google US English'])
  })
})

describe('pickVoice', () => {
  it('is the chosen one, an online one too', () => {
    expect(pickVoice(VOICES, 'Google US English')?.name).toBe('Google US English')
  })

  it("is one of this computer with none chosen, or one this browser hasn't", () => {
    expect(pickVoice(VOICES)?.name).toBe('Samantha')
    expect(pickVoice(VOICES, 'Ava (Premium)')?.name).toBe('Samantha')
  })

  it('is left to the browser rather than an online one', () => {
    expect(pickVoice([voice('Google US English', 'en-US', false)])).toBeUndefined()
  })
})

// The browser's speech: what it was given to say, ended by hand
function fakeSpeech() {
  const synth = {
    said: [] as { text: string; onend?: () => void }[],
    cancels: 0,
    speaking: false,
    pending: false,
    getVoices: () => [],
    cancel: () => void synth.cancels++,
    speak: (utterance: { text: string }) => {
      synth.said.push(utterance)
      synth.speaking = true
    },
  }
  vi.stubGlobal('window', { speechSynthesis: synth })
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      text: string
      constructor(text: string) {
        this.text = text
      }
    },
  )
  return synth
}

describe('what is said', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('waits for what is being said instead of cutting it', () => {
    const synth = fakeSpeech()
    speak('a card')
    speakAlert('an alert')
    expect(synth.said.map((one) => one.text)).toEqual(['a card', 'an alert'])
    expect(synth.cancels).toBe(0)
  })

  it('leaves out the alerts past the one being said and three waiting', () => {
    vi.useFakeTimers()
    const synth = fakeSpeech()
    for (const text of ['1', '2', '3', '4', '5']) speakAlert(text, undefined, 250)
    expect(synth.said).toEqual([])
    vi.advanceTimersByTime(250)
    expect(synth.said.map((one) => one.text)).toEqual(['1', '2', '3', '4'])
    synth.said[0].onend!()
    speakAlert('6')
    speakAlert('7')
    expect(synth.said.map((one) => one.text)).toEqual(['1', '2', '3', '4', '6'])
    // Cancelled with no word of it
    synth.speaking = false
    speakAlert('8')
    expect(synth.said.at(-1)!.text).toBe('8')
  })
})
