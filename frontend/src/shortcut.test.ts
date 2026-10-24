import { describe, expect, test } from 'vitest'
import { LAUNCHER, RESET_VIEW, SHORTCUTS, SHORTCUTS_HELP } from './shortcut.ts'

// A key press: no modifier unless given
function press(key: string, code: string, modifiers: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    key,
    code,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...modifiers,
  } as KeyboardEvent
}

describe('LAUNCHER', () => {
  test('is ⌘K on a Mac, not Ctrl+K', () => {
    expect(LAUNCHER.matches(press('k', 'KeyK', { metaKey: true }), true)).toBe(true)
    expect(LAUNCHER.matches(press('k', 'KeyK', { ctrlKey: true }), true)).toBe(false)
  })

  test('is Ctrl+K elsewhere', () => {
    expect(LAUNCHER.matches(press('k', 'KeyK', { ctrlKey: true }), false)).toBe(true)
    expect(LAUNCHER.matches(press('k', 'KeyK', { metaKey: true }), false)).toBe(false)
  })

  test('not with Shift or Alt', () => {
    expect(LAUNCHER.matches(press('K', 'KeyK', { metaKey: true, shiftKey: true }), true)).toBe(false)
    expect(LAUNCHER.matches(press('˚', 'KeyK', { metaKey: true, altKey: true }), true)).toBe(false)
  })
})

describe('SHORTCUTS_HELP', () => {
  test('is ⌘/ on a Mac and Ctrl+/ elsewhere', () => {
    expect(SHORTCUTS_HELP.matches(press('/', 'Slash', { metaKey: true }), true)).toBe(true)
    expect(SHORTCUTS_HELP.matches(press('/', 'Slash', { ctrlKey: true }), false)).toBe(true)
    expect(SHORTCUTS_HELP.matches(press('/', 'Slash', { ctrlKey: true }), true)).toBe(false)
  })

  test('with Shift, as / is typed on a Spanish keyboard', () => {
    expect(SHORTCUTS_HELP.matches(press('/', 'Digit7', { metaKey: true, shiftKey: true }), true)).toBe(
      true,
    )
  })

  test('by the key where it types something else with ⌘', () => {
    expect(SHORTCUTS_HELP.matches(press('-', 'Slash', { metaKey: true }), true)).toBe(true)
  })
})

describe('RESET_VIEW', () => {
  test('is ⌥R, which types ® on a Mac', () => {
    expect(RESET_VIEW.matches(press('®', 'KeyR', { altKey: true }), true)).toBe(true)
    expect(RESET_VIEW.matches(press('r', 'KeyR', { altKey: true }), false)).toBe(true)
  })

  test('not with another modifier', () => {
    expect(RESET_VIEW.matches(press('®', 'KeyR', { altKey: true, metaKey: true }), true)).toBe(false)
    expect(RESET_VIEW.matches(press('‰', 'KeyR', { altKey: true, shiftKey: true }), true)).toBe(false)
  })
})

test('keys on their own are no shortcut', () => {
  for (const event of [press('k', 'KeyK'), press('/', 'Slash'), press('r', 'KeyR')]) {
    for (const mac of [true, false]) {
      expect(SHORTCUTS.some((shortcut) => shortcut.matches(event, mac))).toBe(false)
    }
  }
})
