import { useEffect, useRef, useState } from 'react'
import { advance, FLASH_MS, NO_FLASH_STATE, type PnlFlash, type PnlFlashPrefs } from './pnlFlash.ts'
import type { AccountMessage } from './types.ts'

/** The P&L flashes on screen (spec 81), oldest first, of the account as it is heard. */
export function usePnlFlash(account: AccountMessage | null, prefs: PnlFlashPrefs): PnlFlash[] {
  const state = useRef(NO_FLASH_STATE)
  const [shown, setShown] = useState<PnlFlash[]>([])
  useEffect(() => {
    const next = advance(state.current, account, prefs, Date.now())
    state.current = next.state
    if (next.flashes.length === 0) return
    const serials = new Set(next.flashes.map((flash) => flash.serial))
    const ids = new Set(next.flashes.map((flash) => flash.position.id))
    // A holding's newer step takes the place of its last one
    setShown((before) => [...before.filter((flash) => !ids.has(flash.position.id)), ...next.flashes])
    // Not cleared with the next message: each flash ends on its own
    setTimeout(() => setShown((before) => before.filter((flash) => !serials.has(flash.serial))), FLASH_MS)
  }, [account, prefs])
  return shown
}
