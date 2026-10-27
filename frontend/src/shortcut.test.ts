import { describe, expect, test } from 'vitest'
import { BUBBLES, LAUNCHER, LIQUIDITY_MAP, RESET_VIEW, SHORTCUTS, SHORTCUTS_HELP, TYPED_TICKER } from './shortcut.ts'

// A key press: no modifier unless given
function press(key: string, code: string, modifiers: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    key,
    code,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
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

describe('TYPED_TICKER', () => {
  test('is a letter, with Shift or not, or a digit', () => {
    for (const event of [
      press('q', 'KeyQ'),
      press('Q', 'KeyQ', { shiftKey: true }),
      press('7', 'Digit7'),
    ]) {
      expect(TYPED_TICKER.matches(event)).toBe(true)
    }
  })

  test('not with ⌘, Ctrl or Alt', () => {
    expect(TYPED_TICKER.matches(press('q', 'KeyQ', { metaKey: true }))).toBe(false)
    expect(TYPED_TICKER.matches(press('q', 'KeyQ', { ctrlKey: true }))).toBe(false)
    expect(TYPED_TICKER.matches(press('œ', 'KeyQ', { altKey: true }))).toBe(false)
    expect(TYPED_TICKER.matches(press('q', 'KeyQ', { altKey: true }))).toBe(false)
  })

  test('not a space, punctuation or a named key', () => {
    for (const [key, code] of [
      [' ', 'Space'],
      ['.', 'Period'],
      ['/', 'Slash'],
      ['Enter', 'Enter'],
      ['Escape', 'Escape'],
      ['ArrowDown', 'ArrowDown'],
      ['Dead', 'BracketLeft'],
    ]) {
      expect(TYPED_TICKER.matches(press(key, code))).toBe(false)
    }
  })

  test('not while an IME composes', () => {
    expect(TYPED_TICKER.matches(press('q', 'KeyQ', { isComposing: true }))).toBe(false)
  })
})

describe('BUBBLES', () => {
  test('is ⌥B on a Mac and Alt+B elsewhere, by the key, whatever it types', () => {
    for (const mac of [true, false]) {
      expect(BUBBLES.matches(press('∫', 'KeyB', { altKey: true }), mac)).toBe(true)
      expect(BUBBLES.matches(press('b', 'KeyB', { altKey: true }), mac)).toBe(true)
    }
  })

  test('not without Alt, nor with ⌘, Ctrl or Shift, nor another key', () => {
    expect(BUBBLES.matches(press('b', 'KeyB'))).toBe(false)
    expect(BUBBLES.matches(press('∫', 'KeyB', { altKey: true, metaKey: true }))).toBe(false)
    expect(BUBBLES.matches(press('∫', 'KeyB', { altKey: true, ctrlKey: true }))).toBe(false)
    expect(BUBBLES.matches(press('∫', 'KeyB', { altKey: true, shiftKey: true }))).toBe(false)
    expect(BUBBLES.matches(press('®', 'KeyR', { altKey: true }))).toBe(false)
  })

  test('is in the help', () => {
    expect(SHORTCUTS).toContain(BUBBLES)
  })
})

describe('LIQUIDITY_MAP', () => {
  test('is ⌥L on a Mac and Alt+L elsewhere, by the key, whatever it types', () => {
    for (const mac of [true, false]) {
      expect(LIQUIDITY_MAP.matches(press('¬', 'KeyL', { altKey: true }), mac)).toBe(true)
      expect(LIQUIDITY_MAP.matches(press('l', 'KeyL', { altKey: true }), mac)).toBe(true)
    }
  })

  test('not without Alt, nor with ⌘, Ctrl or Shift, nor another key', () => {
    expect(LIQUIDITY_MAP.matches(press('l', 'KeyL'))).toBe(false)
    expect(LIQUIDITY_MAP.matches(press('¬', 'KeyL', { altKey: true, metaKey: true }))).toBe(false)
    expect(LIQUIDITY_MAP.matches(press('¬', 'KeyL', { altKey: true, ctrlKey: true }))).toBe(false)
    expect(LIQUIDITY_MAP.matches(press('¬', 'KeyL', { altKey: true, shiftKey: true }))).toBe(false)
    expect(LIQUIDITY_MAP.matches(press('∫', 'KeyB', { altKey: true }))).toBe(false)
  })

  test('is in the help', () => {
    expect(SHORTCUTS).toContain(LIQUIDITY_MAP)
  })
})

test('keys on their own are no shortcut but a typed ticker', () => {
  for (const event of [press('k', 'KeyK'), press('/', 'Slash'), press('r', 'KeyR')]) {
    for (const mac of [true, false]) {
      const matched = SHORTCUTS.filter((shortcut) => shortcut.matches(event, mac))
      expect(matched).toEqual(event.key === '/' ? [] : [TYPED_TICKER])
    }
  }
})
