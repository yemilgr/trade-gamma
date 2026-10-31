import { useEffect, useRef } from 'react'

/**
 * Asks for each of keys once, and for all of them again each time token
 * changes: a key new among them is asked at once, one asked with this token
 * isn't asked again however often keys change. ask hears, besides the key,
 * whether its answer is still wanted when it comes: not once the key has
 * gone, nor once it's been asked again.
 */
export function useAskEach(
  keys: string[],
  token: number,
  ask: (key: string, current: () => boolean) => void,
) {
  const asked = useRef(new Map<string, { token: number }>())
  const latestAsk = useRef(ask)
  useEffect(() => {
    latestAsk.current = ask
  })
  // The same keys in another order or repeated are the same: nothing asked
  const wanted = JSON.stringify([...new Set(keys)].sort())
  useEffect(() => {
    const keys = JSON.parse(wanted) as string[]
    for (const key of [...asked.current.keys()]) {
      if (!keys.includes(key)) asked.current.delete(key)
    }
    for (const key of keys) {
      if (asked.current.get(key)?.token === token) continue
      const request = { token }
      asked.current.set(key, request)
      latestAsk.current(key, () => asked.current.get(key) === request)
    }
  }, [wanted, token])
}
