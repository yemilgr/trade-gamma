import { createContext, useContext, useEffect, useLayoutEffect, type RefObject } from 'react'

// Told when a popup (a top bar dropdown, the session's calendar) opens (true)
// and closes (false): the page's own keys leave Escape and Delete alone while
// one is open
export const PopupReport = createContext<(open: boolean) => void>(() => {})

/**
 * While open, a click outside root or Escape calls close. Escape is marked
 * handled (preventDefault), so the page's keys don't act on it too.
 */
export function useDismiss(open: boolean, root: RefObject<HTMLElement | null>, close: () => void) {
  const report = useContext(PopupReport)
  // As it commits, before the next key can come
  useLayoutEffect(() => {
    if (!open) return
    report(true)
    return () => report(false)
  }, [open, report])

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      close()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, root, close])
}
