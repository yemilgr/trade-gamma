import { describe, expect, it } from 'vitest'
import { pickVoice, voiceChoices, type Voice } from './speech.ts'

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
