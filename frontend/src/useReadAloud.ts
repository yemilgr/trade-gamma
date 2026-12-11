// Reads a companion's card aloud with the system's speech (spec 57), one at a
// time. The voices are in speech.ts.

import { useEffect, useRef, useState } from 'react'
import { canSpeak, speak } from './speech.ts'

export function useReadAloud(voice?: string) {
  // The id of what is being read
  const [reading, setReading] = useState<string | null>(null)
  const current = useRef<SpeechSynthesisUtterance | null>(null)

  // Nothing keeps talking once what has the buttons is gone
  useEffect(
    () => () => {
      if (current.current) window.speechSynthesis.cancel()
    },
    [],
  )

  // What waits its turn, for the cards that read themselves
  const queue = useRef<{ id: string; text: string }[]>([])

  const next = () => {
    const item = queue.current.shift()
    if (!item) return
    const utterance = speak(item.text, voice)
    const done = () => {
      if (current.current !== utterance) return
      current.current = null
      setReading(null)
      next()
    }
    utterance.onend = done
    utterance.onerror = done
    current.current = utterance
    setReading(item.id)
  }

  /** Reads text after what is being read, one after another. */
  const enqueue = (id: string, text: string) => {
    queue.current.push({ id, text })
    if (!current.current) next()
  }

  /** Reads text, in place of what was being read; if it is id's, stops. */
  const toggle = (id: string, text: string) => {
    current.current = null
    queue.current = []
    if (reading === id) {
      window.speechSynthesis.cancel()
      return setReading(null)
    }
    const utterance = speak(text, voice)
    // A cancelled one ends later, with another already being read
    const done = () => {
      if (current.current !== utterance) return
      current.current = null
      setReading(null)
    }
    utterance.onend = done
    utterance.onerror = done
    current.current = utterance
    setReading(id)
  }

  return { supported: canSpeak(), reading, toggle, enqueue }
}
