// Which of the browser's voices read the companion's cards (spec 57) and the
// alerts (spec 62), and the reading itself. Pure but for speak, speakAlert and
// installedVoices.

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

function utteranceOf(text: string, chosen?: string): SpeechSynthesisUtterance {
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'en-US'
  const voice = pickVoice(installedVoices(), chosen)
  if (voice) utterance.voice = voice
  return utterance
}

/**
 * Reads text with the chosen voice, after what is being read: the browser keeps
 * the queue. To read in its place, cancel first.
 */
export function speak(text: string, chosen?: string): SpeechSynthesisUtterance {
  const utterance = utteranceOf(text, chosen)
  window.speechSynthesis.speak(utterance)
  return utterance
}

// The alerts not said yet: the one being said and three waiting. Past that a
// voice would be telling of what is long over
const MAX_ALERTS = 4
// Kept until said: nothing hears the end of an utterance nothing keeps
const unsaid = new Set<SpeechSynthesisUtterance>()
// Those of unsaid the browser doesn't have yet
let delayed = 0

/** Says an alert after delayMs, its tone's length, unless too many are waiting. */
export function speakAlert(text: string, chosen?: string, delayMs = 0) {
  if (!canSpeak()) return
  const synth = window.speechSynthesis
  // A cancel drops what is queued without always saying so
  if (!delayed && !synth.speaking && !synth.pending) unsaid.clear()
  if (unsaid.size >= MAX_ALERTS) return
  const utterance = utteranceOf(text, chosen)
  unsaid.add(utterance)
  utterance.onend = utterance.onerror = () => unsaid.delete(utterance)
  if (!delayMs) return synth.speak(utterance)
  delayed++
  setTimeout(() => {
    delayed--
    synth.speak(utterance)
  }, delayMs)
}
