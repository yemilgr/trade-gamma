// The launcher's shortcut: ⌘K on a Mac, Ctrl+K elsewhere

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent)

// As the top bar hints it, and as aria-keyshortcuts names it
export const LAUNCHER_HINT = IS_MAC ? '⌘K' : 'Ctrl K'
export const LAUNCHER_KEYS = IS_MAC ? 'Meta+K' : 'Control+K'

/** Whether a key press is the launcher's shortcut. */
export function isLauncherShortcut(event: KeyboardEvent): boolean {
  const modifier = IS_MAC ? event.metaKey : event.ctrlKey
  return modifier && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k'
}
