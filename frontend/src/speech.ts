// Which of the browser's voices read the companion's cards (spec 57), and the
// reading itself. Pure but for speak and installedVoices.

export type Voice = Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService' | 'default'>

// macOS's usual US voice; the first of its list is a novelty one
const USUAL = 'Samantha'

// macOS's joke voices, left out of the list
const NOVELTY = new Set(
  'Albert,Bad News,Bahh,Bells,Boing,Bubbles,Cellos,Good News,Jester,Organ,Superstar,Trinoids,Whisper,Wobble,Zarvox'.split(','),
)

/** The voices to choose from: the English ones, as the cards are, those of this computer first. */
export function voiceChoices<V extends Voice>(voices: readonly V[]): V[] {
  return voices
    .filter((voice) => voice.lang.startsWith('en') && !NOVELTY.has(voice.name))
    .sort((a, b) => Number(b.localService) - Number(a.localService) || a.name.localeCompare(b.name))
}

/**
 * The voice to read with: the chosen one if this browser has it, else one of
 * this computer (some of a browser's send the text to a server); undefined
 * leaves it to the browser.
 */
export function pickVoice<V extends Voice>(voices: readonly V[], chosen?: string): V | undefined {
  const choices = voiceChoices(voices)
  const local = choices.filter((voice) => voice.localService)
  return (
    choices.find((voice) => voice.name === chosen) ??
    local.find((voice) => voice.name === USUAL) ??
    local.find((voice) => voice.default)
  )
}

export const canSpeak = () => 'speechSynthesis' in window

export const installedVoices = () => (canSpeak() ? window.speechSynthesis.getVoices() : [])

/** Reads text in place of what was being read, with the chosen voice. */
export function speak(text: string, chosen?: string): SpeechSynthesisUtterance {
  window.speechSynthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'en-US'
  const voice = pickVoice(installedVoices(), chosen)
  if (voice) utterance.voice = voice
  window.speechSynthesis.speak(utterance)
  return utterance
}
