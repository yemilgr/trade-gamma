import { describe, expect, test } from 'vitest'
import {
  OPEN_CALL_AUTO,
  OPEN_LONG_AUTO,
  OPEN_PUT_AUTO,
  OPEN_SHORT_AUTO,
  isDuplicateDrag,
  isMaximizeClick,
  isOwnChartClick,
  OWN_CHART_CLICK,
  ACCOUNT,
  LOGS,
  ACTIVATE_CHART,
  ADD_CHART,
  activatedChart,
  BREAK_EVEN_STOP,
  BUBBLES,
  chartStep,
  CLOSE_ALL,
  CLOSE_HALF,
  CLOSE_PARTIAL,
  partialPercent,
  isDoubleEscape,
  HIDE_DRAWINGS,
  HIDE_OVERLAYS,
  HLINE_TOOL,
  LAUNCHER,
  LIQUIDITY_MAP,
  MAXIMIZE_CHART,
  NEXT_CHART,
  OPEN_CALL,
  OPEN_LONG,
  OPEN_PUT,
  PLACE_STOP,
  PLACE_TAKE_PROFIT,
  PLACE_TRAIL,
  PREMARKET,
  REPLAY_BACK,
  REPLAY_FORWARD,
  REPLAY_PLAY,
  REPLAY_TOGGLE,
  OPEN_SHORT,
  RECONNECT,
  RESET_VIEW,
  SETTINGS,
  WATCHLIST,
  WATCHLIST_ADD,
  SHORTCUTS,
  SHORTCUTS_HELP,
  TYPED_INTERVAL,
  TREND_TOOL,
  RECT_TOOL,
  LONG_TOOL,
  SHORT_TOOL,
  TYPED_TICKER,
  TRANSMIT_PENDING,
  DISCARD_PENDING,
} from './shortcut.ts'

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
  test('is a letter, with Shift or not', () => {
    for (const event of [press('q', 'KeyQ'), press('Q', 'KeyQ', { shiftKey: true })]) {
      expect(TYPED_TICKER.matches(event)).toBe(true)
    }
  })

  test('not a digit, which is the interval', () => {
    expect(TYPED_TICKER.matches(press('7', 'Digit7'))).toBe(false)
    expect(TYPED_TICKER.matches(press('7', 'Numpad7'))).toBe(false)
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

describe('TYPED_INTERVAL', () => {
  test('is a digit, on the top row or the keypad, with Shift or not', () => {
    for (let digit = 0; digit <= 9; digit++) {
      for (const code of [`Digit${digit}`, `Numpad${digit}`]) {
        expect(TYPED_INTERVAL.matches(press(`${digit}`, code))).toBe(true)
        expect(TYPED_INTERVAL.matches(press(`${digit}`, code, { shiftKey: true }))).toBe(true)
      }
    }
  })

  test('by the key typed, not its place: Shift+7 on a Spanish keyboard is /', () => {
    expect(TYPED_INTERVAL.matches(press('/', 'Digit7', { shiftKey: true }))).toBe(false)
    expect(TYPED_INTERVAL.matches(press('&', 'Digit1', { shiftKey: true }))).toBe(false)
  })

  test('not with ⌘, Ctrl or Alt', () => {
    expect(TYPED_INTERVAL.matches(press('1', 'Digit1', { metaKey: true }))).toBe(false)
    expect(TYPED_INTERVAL.matches(press('1', 'Digit1', { ctrlKey: true }))).toBe(false)
    expect(TYPED_INTERVAL.matches(press('¡', 'Digit1', { altKey: true }))).toBe(false)
    expect(TYPED_INTERVAL.matches(press('1', 'Digit1', { altKey: true }))).toBe(false)
  })

  test('not while an IME composes', () => {
    expect(TYPED_INTERVAL.matches(press('1', 'Digit1', { isComposing: true }))).toBe(false)
  })

  test('not a letter', () => {
    expect(TYPED_INTERVAL.matches(press('h', 'KeyH'))).toBe(false)
  })

  test('is in the help', () => {
    expect(SHORTCUTS).toContain(TYPED_INTERVAL)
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

describe('ACCOUNT', () => {
  test('is ⌥A on a Mac and Alt+A elsewhere, by the key, whatever it types', () => {
    for (const mac of [true, false]) {
      // ⌥A types å on a Mac
      for (const key of ['å', 'a']) {
        expect(ACCOUNT.matches(press(key, 'KeyA', { altKey: true }), mac)).toBe(true)
      }
    }
  })

  test('not without Alt, nor with ⌘, Ctrl or Shift, nor another key', () => {
    expect(ACCOUNT.matches(press('a', 'KeyA'))).toBe(false)
    expect(ACCOUNT.matches(press('å', 'KeyA', { altKey: true, metaKey: true }))).toBe(false)
    expect(ACCOUNT.matches(press('å', 'KeyA', { altKey: true, ctrlKey: true }))).toBe(false)
    expect(ACCOUNT.matches(press('Å', 'KeyA', { altKey: true, shiftKey: true }))).toBe(false)
    expect(ACCOUNT.matches(press('∫', 'KeyB', { altKey: true }))).toBe(false)
  })

  test('is in the help', () => {
    expect(SHORTCUTS).toContain(ACCOUNT)
  })
})

describe('LOGS', () => {
  test('is Alt+D by the key, whatever it types, and nothing else', () => {
    expect(LOGS.matches(press('∂', 'KeyD', { altKey: true }))).toBe(true)
    expect(LOGS.matches(press('d', 'KeyD'))).toBe(false)
    expect(LOGS.matches(press('∂', 'KeyD', { altKey: true, shiftKey: true }))).toBe(false)
    expect(SHORTCUTS).toContain(LOGS)
  })
})

describe('WATCHLIST', () => {
  test('is ⌥⇧W on a Mac and Alt+Shift+W elsewhere, by the key', () => {
    for (const mac of [true, false]) {
      for (const key of ['∑', 'W', 'Á']) {
        expect(WATCHLIST.matches(press(key, 'KeyW', { altKey: true, shiftKey: true }), mac)).toBe(true)
      }
    }
  })

  test('not without Shift, nor with ⌘ or Ctrl, nor another key', () => {
    expect(WATCHLIST.matches(press('∑', 'KeyW', { altKey: true }))).toBe(false)
    expect(WATCHLIST.matches(press('W', 'KeyW', { shiftKey: true }))).toBe(false)
    expect(WATCHLIST.matches(press('W', 'KeyW', { altKey: true, shiftKey: true, metaKey: true }))).toBe(false)
    expect(WATCHLIST.matches(press('W', 'KeyW', { altKey: true, shiftKey: true, ctrlKey: true }))).toBe(false)
    expect(WATCHLIST.matches(press('Å', 'KeyA', { altKey: true, shiftKey: true }))).toBe(false)
  })

  test('is in the help', () => {
    expect(SHORTCUTS).toContain(WATCHLIST)
  })
})

describe('WATCHLIST_ADD', () => {
  test('is ⌥W on a Mac and Alt+W elsewhere, by the key, whatever it types', () => {
    for (const mac of [true, false]) {
      for (const key of ['∑', 'w']) {
        expect(WATCHLIST_ADD.matches(press(key, 'KeyW', { altKey: true }), mac)).toBe(true)
      }
    }
  })

  test('not without Alt, nor with Shift, ⌘ or Ctrl, nor another key', () => {
    expect(WATCHLIST_ADD.matches(press('w', 'KeyW'))).toBe(false)
    expect(WATCHLIST_ADD.matches(press('W', 'KeyW', { altKey: true, shiftKey: true }))).toBe(false)
    expect(WATCHLIST_ADD.matches(press('∑', 'KeyW', { altKey: true, metaKey: true }))).toBe(false)
    expect(WATCHLIST_ADD.matches(press('∑', 'KeyW', { altKey: true, ctrlKey: true }))).toBe(false)
    expect(WATCHLIST_ADD.matches(press('å', 'KeyA', { altKey: true }))).toBe(false)
  })

  test('is in the help', () => {
    expect(SHORTCUTS).toContain(WATCHLIST_ADD)
  })
})

describe('HLINE_TOOL', () => {
  test('is ⌥H on a Mac and Alt+H elsewhere, by the key, whatever it types', () => {
    for (const mac of [true, false]) {
      // ⌥H types ˙ on a US Mac keyboard, and ‘ on a Spanish one
      for (const key of ['˙', '‘', 'h']) {
        expect(HLINE_TOOL.matches(press(key, 'KeyH', { altKey: true }), mac)).toBe(true)
      }
    }
  })

  test('not without Alt, nor with ⌘, Ctrl or Shift, nor another key', () => {
    expect(HLINE_TOOL.matches(press('h', 'KeyH'))).toBe(false)
    expect(HLINE_TOOL.matches(press('˙', 'KeyH', { altKey: true, metaKey: true }))).toBe(false)
    expect(HLINE_TOOL.matches(press('˙', 'KeyH', { altKey: true, ctrlKey: true }))).toBe(false)
    expect(HLINE_TOOL.matches(press('Ó', 'KeyH', { altKey: true, shiftKey: true }))).toBe(false)
    expect(HLINE_TOOL.matches(press('∫', 'KeyB', { altKey: true }))).toBe(false)
  })

  test('is in the help', () => {
    expect(SHORTCUTS).toContain(HLINE_TOOL)
  })
})

describe('TREND_TOOL', () => {
  test('is ⌥T on a Mac and Alt+T elsewhere, by the key, whatever it types', () => {
    for (const mac of [true, false]) {
      // ⌥T types † on a US Mac keyboard, and the same on a Spanish one
      for (const key of ['†', 't']) {
        expect(TREND_TOOL.matches(press(key, 'KeyT', { altKey: true }), mac)).toBe(true)
      }
    }
  })

  test('not without Alt, nor with ⌘, Ctrl or Shift, nor another key', () => {
    expect(TREND_TOOL.matches(press('t', 'KeyT'))).toBe(false)
    expect(TREND_TOOL.matches(press('†', 'KeyT', { altKey: true, metaKey: true }))).toBe(false)
    expect(TREND_TOOL.matches(press('†', 'KeyT', { altKey: true, ctrlKey: true }))).toBe(false)
    expect(TREND_TOOL.matches(press('ˇ', 'KeyT', { altKey: true, shiftKey: true }))).toBe(false)
    expect(TREND_TOOL.matches(press('˙', 'KeyH', { altKey: true }))).toBe(false)
  })

  test('is in the help, after the horizontal line', () => {
    expect(SHORTCUTS.indexOf(TREND_TOOL)).toBe(SHORTCUTS.indexOf(HLINE_TOOL) + 1)
  })
})

describe('MAXIMIZE_CHART', () => {
  test('is ⌥Enter on a Mac and Alt+Enter elsewhere, the keypad\'s too', () => {
    for (const mac of [true, false]) {
      expect(MAXIMIZE_CHART.matches(press('Enter', 'Enter', { altKey: true }), mac)).toBe(true)
      expect(MAXIMIZE_CHART.matches(press('Enter', 'NumpadEnter', { altKey: true }), mac)).toBe(true)
    }
  })

  test('not without Alt, nor with ⌘, Ctrl or Shift, nor another key', () => {
    expect(MAXIMIZE_CHART.matches(press('Enter', 'Enter'))).toBe(false)
    expect(MAXIMIZE_CHART.matches(press('Enter', 'Enter', { altKey: true, metaKey: true }))).toBe(false)
    expect(MAXIMIZE_CHART.matches(press('Enter', 'Enter', { altKey: true, ctrlKey: true }))).toBe(false)
    expect(MAXIMIZE_CHART.matches(press('Enter', 'Enter', { altKey: true, shiftKey: true }))).toBe(false)
    expect(MAXIMIZE_CHART.matches(press('®', 'KeyR', { altKey: true }))).toBe(false)
  })

  test('is in the help', () => {
    expect(SHORTCUTS).toContain(MAXIMIZE_CHART)
  })
})

describe('ACTIVATE_CHART', () => {
  test('is ⌥1–⌥6 on a Mac and Alt+1–Alt+6 elsewhere, by the key, whatever it types', () => {
    // ⌥1 types ¡ on a US Mac keyboard, | on a Spanish one; ⌥4 types ¢ and ~
    for (const [event, chart] of [
      [press('¡', 'Digit1', { altKey: true }), 0],
      [press('|', 'Digit1', { altKey: true }), 0],
      [press('™', 'Digit2', { altKey: true }), 1],
      [press('#', 'Digit3', { altKey: true }), 2],
      [press('¢', 'Digit4', { altKey: true }), 3],
      [press('~', 'Digit4', { altKey: true }), 3],
      [press('∞', 'Digit5', { altKey: true }), 4],
      [press('§', 'Digit6', { altKey: true }), 5],
    ] as const) {
      for (const mac of [true, false]) expect(ACTIVATE_CHART.matches(event, mac)).toBe(true)
      expect(activatedChart(event)).toBe(chart)
    }
  })

  test('not ⌥0 or ⌥7, a digit alone (the interval), nor with ⌘, Ctrl or Shift', () => {
    for (const event of [
      press('º', 'Digit0', { altKey: true }),
      press('‡', 'Digit7', { altKey: true }),
      press('1', 'Digit1'),
      press('¡', 'Digit1', { altKey: true, metaKey: true }),
      press('¡', 'Digit1', { altKey: true, ctrlKey: true }),
      press('⁄', 'Digit1', { altKey: true, shiftKey: true }),
    ]) {
      expect(ACTIVATE_CHART.matches(event)).toBe(false)
      expect(activatedChart(event)).toBeNull()
    }
  })

  test('is in the help', () => {
    expect(SHORTCUTS).toContain(ACTIVATE_CHART)
  })
})

describe('NEXT_CHART', () => {
  test('is Tab, the next chart, and Shift+Tab, the one before', () => {
    for (const mac of [true, false]) {
      expect(NEXT_CHART.matches(press('Tab', 'Tab'), mac)).toBe(true)
      expect(NEXT_CHART.matches(press('Tab', 'Tab', { shiftKey: true }), mac)).toBe(true)
    }
    expect(chartStep(press('Tab', 'Tab'))).toBe(1)
    expect(chartStep(press('Tab', 'Tab', { shiftKey: true }))).toBe(-1)
  })

  test('not with ⌘, Ctrl or Alt, which are the system\'s', () => {
    expect(NEXT_CHART.matches(press('Tab', 'Tab', { metaKey: true }))).toBe(false)
    expect(NEXT_CHART.matches(press('Tab', 'Tab', { ctrlKey: true }))).toBe(false)
    expect(NEXT_CHART.matches(press('Tab', 'Tab', { altKey: true }))).toBe(false)
  })

  test('is in the help', () => {
    expect(SHORTCUTS).toContain(NEXT_CHART)
  })
})

test('keys on their own are no shortcut but a typed ticker or the interval', () => {
  for (const [event, expected] of [
    [press('k', 'KeyK'), [TYPED_TICKER]],
    [press('r', 'KeyR'), [TYPED_TICKER]],
    [press('5', 'Digit5'), [TYPED_INTERVAL]],
    [press('/', 'Slash'), []],
  ] as const) {
    for (const mac of [true, false]) {
      const matched = SHORTCUTS.filter((shortcut) => shortcut.matches(event, mac))
      expect(matched).toEqual(expected)
    }
  }
})

describe('RECONNECT', () => {
  test('by the key where it types something else with ⌥', () => {
    expect(RECONNECT.matches(press('ç', 'KeyC', { altKey: true }), true)).toBe(true)
    expect(RECONNECT.matches(press('c', 'KeyC', { altKey: true }), false)).toBe(true)
  })

  test('not with other modifiers or none', () => {
    expect(RECONNECT.matches(press('c', 'KeyC'))).toBe(false)
    expect(RECONNECT.matches(press('c', 'KeyC', { altKey: true, shiftKey: true }))).toBe(false)
    expect(RECONNECT.matches(press('c', 'KeyC', { altKey: true, metaKey: true }))).toBe(false)
  })
})

describe('SETTINGS', () => {
  test('is ⌘, on a Mac and Ctrl+, elsewhere', () => {
    expect(SETTINGS.matches(press(',', 'Comma', { metaKey: true }), true)).toBe(true)
    expect(SETTINGS.matches(press(',', 'Comma', { ctrlKey: true }), false)).toBe(true)
    expect(SETTINGS.matches(press(',', 'Comma', { ctrlKey: true }), true)).toBe(false)
  })

  test('not with Alt or Shift, nor another key', () => {
    expect(SETTINGS.matches(press(',', 'Comma', { metaKey: true, altKey: true }), true)).toBe(false)
    expect(SETTINGS.matches(press(',', 'Comma', { metaKey: true, shiftKey: true }), true)).toBe(false)
    expect(SETTINGS.matches(press('.', 'Period', { metaKey: true }), true)).toBe(false)
  })

  test('is listed in the help', () => {
    expect(SHORTCUTS).toContain(SETTINGS)
  })
})

describe('OPEN_LONG and OPEN_SHORT', () => {
  test('are Ctrl+L and Ctrl+S, on a Mac too', () => {
    for (const mac of [true, false]) {
      expect(OPEN_LONG.matches(press('l', 'KeyL', { ctrlKey: true }), mac)).toBe(true)
      expect(OPEN_SHORT.matches(press('s', 'KeyS', { ctrlKey: true }), mac)).toBe(true)
    }
  })

  test('not with ⌘, Alt or Shift, nor with no modifier, nor each other', () => {
    expect(OPEN_LONG.matches(press('l', 'KeyL', { metaKey: true }), true)).toBe(false)
    expect(OPEN_LONG.matches(press('l', 'KeyL', { ctrlKey: true, metaKey: true }), true)).toBe(false)
    expect(OPEN_LONG.matches(press('l', 'KeyL', { ctrlKey: true, altKey: true }))).toBe(false)
    expect(OPEN_LONG.matches(press('L', 'KeyL', { ctrlKey: true, shiftKey: true }))).toBe(false)
    expect(OPEN_LONG.matches(press('l', 'KeyL'))).toBe(false)
    expect(OPEN_LONG.matches(press('s', 'KeyS', { ctrlKey: true }))).toBe(false)
    expect(OPEN_SHORT.matches(press('l', 'KeyL', { ctrlKey: true }))).toBe(false)
  })

  test('are listed in the help', () => {
    expect(SHORTCUTS).toContain(OPEN_LONG)
    expect(SHORTCUTS).toContain(OPEN_SHORT)
  })
})

describe('OPEN_CALL and OPEN_PUT', () => {
  test('are Ctrl+C and Ctrl+P, on a Mac too', () => {
    for (const mac of [true, false]) {
      expect(OPEN_CALL.matches(press('c', 'KeyC', { ctrlKey: true }), mac)).toBe(true)
      expect(OPEN_PUT.matches(press('p', 'KeyP', { ctrlKey: true }), mac)).toBe(true)
    }
  })

  test('not with ⌘ (copy, print), Alt or Shift, nor with no modifier, nor each other', () => {
    expect(OPEN_CALL.matches(press('c', 'KeyC', { metaKey: true }), true)).toBe(false)
    expect(OPEN_CALL.matches(press('c', 'KeyC', { ctrlKey: true, metaKey: true }), true)).toBe(false)
    expect(OPEN_CALL.matches(press('c', 'KeyC', { ctrlKey: true, altKey: true }))).toBe(false)
    expect(OPEN_PUT.matches(press('P', 'KeyP', { ctrlKey: true, shiftKey: true }))).toBe(false)
    expect(OPEN_PUT.matches(press('p', 'KeyP'))).toBe(false)
    expect(OPEN_CALL.matches(press('p', 'KeyP', { ctrlKey: true }))).toBe(false)
    expect(OPEN_PUT.matches(press('c', 'KeyC', { ctrlKey: true }))).toBe(false)
  })

  test('are listed in the help', () => {
    expect(SHORTCUTS).toContain(OPEN_CALL)
    expect(SHORTCUTS).toContain(OPEN_PUT)
  })
})

describe('the auto Opens', () => {
  const autos = [
    [OPEN_LONG_AUTO, 'KeyL', 'Ctrl ⇧ L'],
    [OPEN_SHORT_AUTO, 'KeyS', 'Ctrl ⇧ S'],
    [OPEN_CALL_AUTO, 'KeyC', 'Ctrl ⇧ C'],
    [OPEN_PUT_AUTO, 'KeyP', 'Ctrl ⇧ P'],
  ] as const

  test('are Ctrl+Shift+L, S, C and P, on a Mac too', () => {
    for (const [shortcut, code] of autos) {
      for (const mac of [true, false]) {
        expect(shortcut.matches(press(code.slice(3), code, { ctrlKey: true, shiftKey: true }), mac)).toBe(true)
      }
    }
  })

  test('not with Ctrl alone, ⌘, Alt, nor each other', () => {
    for (const [shortcut, code] of autos) {
      expect(shortcut.matches(press('x', code, { ctrlKey: true }))).toBe(false)
      expect(shortcut.matches(press('x', code, { metaKey: true, shiftKey: true }), true)).toBe(false)
      expect(shortcut.matches(press('x', code, { ctrlKey: true, metaKey: true, shiftKey: true }), true)).toBe(false)
      expect(shortcut.matches(press('x', code, { ctrlKey: true, shiftKey: true, altKey: true }))).toBe(false)
      expect(shortcut.matches(press('x', code, { shiftKey: true }))).toBe(false)
    }
    expect(OPEN_LONG_AUTO.matches(press('S', 'KeyS', { ctrlKey: true, shiftKey: true }))).toBe(false)
  })

  test('are listed in the help', () => {
    for (const [shortcut, , hint] of autos) {
      expect(SHORTCUTS).toContain(shortcut)
      expect(SHORTCUTS.map((s) => s.hint)).toContain(hint)
    }
  })
})

describe('the help lists the trading shortcuts', () => {
  test('has the four Opens and Settings', () => {
    for (const shortcut of [OPEN_LONG, OPEN_SHORT, OPEN_CALL, OPEN_PUT, SETTINGS]) {
      expect(SHORTCUTS).toContain(shortcut)
    }
    expect(SHORTCUTS.map((s) => s.hint)).toEqual(expect.arrayContaining(['Ctrl L', 'Ctrl S', 'Ctrl C', 'Ctrl P']))
  })
})

describe('isMaximizeClick', () => {
  const base = { altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, button: 0 }
  test('is Alt and the primary button only', () => {
    expect(isMaximizeClick(base)).toBe(true)
    expect(isMaximizeClick({ ...base, altKey: false })).toBe(false)
    expect(isMaximizeClick({ ...base, shiftKey: true })).toBe(false)
    expect(isMaximizeClick({ ...base, metaKey: true })).toBe(false)
    expect(isMaximizeClick({ ...base, ctrlKey: true })).toBe(false)
    expect(isMaximizeClick({ ...base, button: 2 })).toBe(false)
  })
})

describe('RECT_TOOL', () => {
  test('is ⌥⇧R on a Mac and Alt+Shift+R elsewhere, by the key, whatever it types', () => {
    for (const mac of [true, false]) {
      for (const key of ['‰', 'R']) {
        expect(RECT_TOOL.matches(press(key, 'KeyR', { altKey: true, shiftKey: true }), mac)).toBe(true)
      }
    }
  })

  test('needs Alt and Shift, so ⌥R alone stays the view reset', () => {
    const plain = press('®', 'KeyR', { altKey: true })
    expect(RECT_TOOL.matches(plain)).toBe(false)
    expect(RESET_VIEW.matches(plain)).toBe(true)
    const shifted = press('‰', 'KeyR', { altKey: true, shiftKey: true })
    expect(RESET_VIEW.matches(shifted)).toBe(false)
    expect(RECT_TOOL.matches(press('R', 'KeyR', { shiftKey: true }))).toBe(false)
    expect(RECT_TOOL.matches(press('‰', 'KeyR', { altKey: true, shiftKey: true, metaKey: true }))).toBe(false)
    expect(RECT_TOOL.matches(press('‰', 'KeyR', { altKey: true, shiftKey: true, ctrlKey: true }))).toBe(false)
    expect(RECT_TOOL.matches(press('Ò', 'KeyT', { altKey: true, shiftKey: true }))).toBe(false)
  })

  test('is in the help, after the trend line', () => {
    expect(SHORTCUTS.indexOf(RECT_TOOL)).toBe(SHORTCUTS.indexOf(TREND_TOOL) + 1)
  })
})

describe.each([
  ['LONG_TOOL', LONG_TOOL, 'KeyU', 'U'],
  ['SHORT_TOOL', SHORT_TOOL, 'KeyD', 'D'],
])('%s', (_, shortcut, code, letter) => {
  test('is Alt and Shift with its key, whatever it types', () => {
    for (const mac of [true, false]) {
      for (const key of ['Dead', letter]) {
        expect(shortcut.matches(press(key, code, { altKey: true, shiftKey: true }), mac)).toBe(true)
      }
    }
  })

  test('needs both, and neither ⌘ nor Ctrl', () => {
    expect(shortcut.matches(press(letter, code, { altKey: true }))).toBe(false)
    expect(shortcut.matches(press(letter, code, { shiftKey: true }))).toBe(false)
    expect(shortcut.matches(press(letter, code, { altKey: true, shiftKey: true, metaKey: true }))).toBe(false)
    expect(shortcut.matches(press(letter, code, { altKey: true, shiftKey: true, ctrlKey: true }))).toBe(false)
  })
})

test('the positions are in the help, after the rectangle', () => {
  expect(SHORTCUTS.indexOf(LONG_TOOL)).toBe(SHORTCUTS.indexOf(RECT_TOOL) + 1)
  expect(SHORTCUTS.indexOf(SHORT_TOOL)).toBe(SHORTCUTS.indexOf(LONG_TOOL) + 1)
})

describe('isDuplicateDrag', () => {
  const base = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, button: 0 }
  test('is ⌘ on a Mac and Ctrl elsewhere, with the main button alone', () => {
    expect(isDuplicateDrag({ ...base, metaKey: true }, true)).toBe(true)
    expect(isDuplicateDrag({ ...base, ctrlKey: true }, true)).toBe(false)
    expect(isDuplicateDrag({ ...base, ctrlKey: true }, false)).toBe(true)
    expect(isDuplicateDrag({ ...base, metaKey: true }, false)).toBe(false)
    expect(isDuplicateDrag({ ...base, metaKey: true, shiftKey: true }, true)).toBe(false)
    expect(isDuplicateDrag({ ...base, metaKey: true, altKey: true }, true)).toBe(false)
    expect(isDuplicateDrag({ ...base, metaKey: true, button: 2 }, true)).toBe(false)
    expect(isDuplicateDrag(base, true)).toBe(false)
  })
})

describe('HIDE_OVERLAYS', () => {
  test('is ⌘⌥H on a Mac and Ctrl+Alt+H elsewhere, by the key', () => {
    expect(HIDE_OVERLAYS.matches(press('˙', 'KeyH', { altKey: true, metaKey: true }), true)).toBe(true)
    expect(HIDE_OVERLAYS.matches(press('h', 'KeyH', { altKey: true, ctrlKey: true }), false)).toBe(true)
  })

  test('needs both modifiers, so ⌥H alone stays the line tool', () => {
    const alone = press('˙', 'KeyH', { altKey: true })
    expect(HIDE_OVERLAYS.matches(alone, true)).toBe(false)
    expect(HLINE_TOOL.matches(alone)).toBe(true)
    const both = press('˙', 'KeyH', { altKey: true, metaKey: true })
    expect(HLINE_TOOL.matches(both)).toBe(false)
    expect(HIDE_OVERLAYS.matches(press('h', 'KeyH', { metaKey: true }), true)).toBe(false)
    expect(HIDE_OVERLAYS.matches(press('˙', 'KeyH', { altKey: true, metaKey: true, shiftKey: true }), true)).toBe(false)
    expect(HIDE_OVERLAYS.matches(press('˙', 'KeyH', { altKey: true, ctrlKey: true }), true)).toBe(false)
  })
})

describe('HIDE_DRAWINGS', () => {
  test('is ⌘⌥⇧H on a Mac and Ctrl+Alt+Shift+H elsewhere, by the key', () => {
    expect(HIDE_DRAWINGS.matches(press('˙', 'KeyH', { altKey: true, metaKey: true, shiftKey: true }), true)).toBe(true)
    expect(HIDE_DRAWINGS.matches(press('H', 'KeyH', { altKey: true, ctrlKey: true, shiftKey: true }), false)).toBe(true)
  })

  test('needs all three modifiers, and is not ⌘⌥H nor ⌥⇧H', () => {
    expect(HIDE_DRAWINGS.matches(press('˙', 'KeyH', { altKey: true, metaKey: true }), true)).toBe(false)
    expect(HIDE_DRAWINGS.matches(press('˙', 'KeyH', { altKey: true, shiftKey: true }), true)).toBe(false)
    expect(HIDE_DRAWINGS.matches(press('H', 'KeyH', { metaKey: true, shiftKey: true }), true)).toBe(false)
  })

  test('is in the help, after the positions', () => {
    expect(SHORTCUTS.indexOf(HIDE_DRAWINGS)).toBe(SHORTCUTS.indexOf(SHORT_TOOL) + 1)
  })
})

describe('PREMARKET', () => {
  test('is ⌥⇧E on a Mac and Alt+Shift+E elsewhere, by the key, whatever it types', () => {
    for (const mac of [true, false]) {
      for (const key of ['´', 'E']) {
        expect(PREMARKET.matches(press(key, 'KeyE', { altKey: true, shiftKey: true }), mac)).toBe(true)
      }
    }
    expect(PREMARKET.hint).toMatch(/^(⌥⇧E|Alt Shift E)$/)
    expect(PREMARKET.keys).toBe('Alt+Shift+E')
    expect(PREMARKET.description).toBe('Show or hide pre-market')
  })

  test('needs Alt and Shift: not ⌥E, not ⌥R, not ⌥⇧R, not with ⌘ or Ctrl', () => {
    expect(PREMARKET.matches(press('´', 'KeyE', { altKey: true }))).toBe(false)
    expect(PREMARKET.matches(press('®', 'KeyR', { altKey: true }))).toBe(false)
    expect(PREMARKET.matches(press('‰', 'KeyR', { altKey: true, shiftKey: true }))).toBe(false)
    expect(PREMARKET.matches(press('E', 'KeyE', { shiftKey: true }))).toBe(false)
    expect(PREMARKET.matches(press('´', 'KeyE', { altKey: true, shiftKey: true, metaKey: true }))).toBe(false)
    expect(PREMARKET.matches(press('´', 'KeyE', { altKey: true, shiftKey: true, ctrlKey: true }))).toBe(false)
  })

  test('is in the help', () => {
    expect(SHORTCUTS).toContain(PREMARKET)
  })
})

describe('PLACE_STOP, PLACE_TAKE_PROFIT and PLACE_TRAIL', () => {
  test('are ⌥S, ⌥P and ⌥⇧S, by the key where a Mac types ß, π and Í', () => {
    expect(PLACE_STOP.matches(press('ß', 'KeyS', { altKey: true }))).toBe(true)
    expect(PLACE_TAKE_PROFIT.matches(press('π', 'KeyP', { altKey: true }))).toBe(true)
    expect(PLACE_TRAIL.matches(press('Í', 'KeyS', { altKey: true, shiftKey: true }))).toBe(true)
  })

  test('each is only its own: ⌥S is not ⌥⇧S', () => {
    const stop = press('ß', 'KeyS', { altKey: true })
    const trail = press('Í', 'KeyS', { altKey: true, shiftKey: true })
    expect(PLACE_TRAIL.matches(stop)).toBe(false)
    expect(PLACE_STOP.matches(trail)).toBe(false)
    expect(PLACE_TAKE_PROFIT.matches(stop)).toBe(false)
  })

  test('not without Alt, nor with ⌘ or Ctrl: Ctrl+S and Ctrl+P open orders', () => {
    for (const shortcut of [PLACE_STOP, PLACE_TAKE_PROFIT, PLACE_TRAIL]) {
      expect(shortcut.matches(press('s', 'KeyS'))).toBe(false)
      expect(shortcut.matches(press('p', 'KeyP', { ctrlKey: true }))).toBe(false)
      expect(shortcut.matches(press('s', 'KeyS', { metaKey: true, altKey: true }))).toBe(false)
    }
    expect(OPEN_SHORT.matches(press('s', 'KeyS', { ctrlKey: true }))).toBe(true)
    expect(PLACE_STOP.matches(press('s', 'KeyS', { ctrlKey: true }))).toBe(false)
  })

  test('are in the help', () => {
    for (const shortcut of [PLACE_STOP, PLACE_TAKE_PROFIT, PLACE_TRAIL]) {
      expect(SHORTCUTS).toContain(shortcut)
    }
  })

  test('clash with no other shortcut', () => {
    const events = [
      press('ß', 'KeyS', { altKey: true }),
      press('π', 'KeyP', { altKey: true }),
      press('Í', 'KeyS', { altKey: true, shiftKey: true }),
    ]
    const placing = [PLACE_STOP, PLACE_TAKE_PROFIT, PLACE_TRAIL]
    for (const event of events) {
      const taken = SHORTCUTS.filter((s) => s.matches(event))
      expect(taken.every((s) => placing.includes(s))).toBe(true)
      expect(taken).toHaveLength(1)
    }
  })
})

describe('TRANSMIT_PENDING and DISCARD_PENDING', () => {
  const both = [
    [TRANSMIT_PENDING, 'T', 'KeyT'],
    [DISCARD_PENDING, 'C', 'KeyC'],
  ] as const

  test('are Shift and the key alone', () => {
    for (const [shortcut, key, code] of both) {
      expect(shortcut.matches(press(key, code, { shiftKey: true }))).toBe(true)
      expect(shortcut.matches(press(key.toLowerCase(), code))).toBe(false)
      for (const modifier of ['metaKey', 'ctrlKey', 'altKey', 'isComposing']) {
        expect(shortcut.matches(press(key, code, { shiftKey: true, [modifier]: true }))).toBe(false)
      }
      expect(shortcut.matches(press('X', 'KeyX', { shiftKey: true }))).toBe(false)
    }
  })

  test('no other shortcut takes them but the typed ticker, theirs with nothing pending', () => {
    for (const [shortcut, key, code] of both) {
      const matched = SHORTCUTS.filter((other) => other.matches(press(key, code, { shiftKey: true })))
      expect(matched).toEqual([TYPED_TICKER, shortcut])
    }
  })
})

describe('BREAK_EVEN_STOP', () => {
  test('is ⌥⇧B, by the key, whatever it types', () => {
    for (const key of ['B', 'Í', 'b']) {
      expect(BREAK_EVEN_STOP.matches(press(key, 'KeyB', { altKey: true, shiftKey: true }))).toBe(true)
    }
  })

  test('not without both modifiers, with ⌘ or Ctrl, nor another key; ⌥B alone is the bubbles', () => {
    expect(BREAK_EVEN_STOP.matches(press('∫', 'KeyB', { altKey: true }))).toBe(false)
    expect(BREAK_EVEN_STOP.matches(press('B', 'KeyB', { shiftKey: true }))).toBe(false)
    expect(BREAK_EVEN_STOP.matches(press('Í', 'KeyB', { altKey: true, shiftKey: true, metaKey: true }))).toBe(false)
    expect(BREAK_EVEN_STOP.matches(press('Í', 'KeyB', { altKey: true, shiftKey: true, ctrlKey: true }))).toBe(false)
    expect(BREAK_EVEN_STOP.matches(press('S', 'KeyS', { altKey: true, shiftKey: true }))).toBe(false)
    expect(BUBBLES.matches(press('B', 'KeyB', { altKey: true, shiftKey: true }))).toBe(false)
  })

  test('is in the help', () => {
    expect(SHORTCUTS).toContain(BREAK_EVEN_STOP)
  })
})

describe('CLOSE_PARTIAL', () => {
  test('Shift+1 to Shift+9 are 10% to 90%, by the key’s place', () => {
    expect(partialPercent(press('!', 'Digit1', { shiftKey: true }))).toBe(10)
    expect(partialPercent(press('(', 'Digit9', { shiftKey: true }))).toBe(90)
    expect(CLOSE_PARTIAL.matches(press('#', 'Digit3', { shiftKey: true }))).toBe(true)
    expect(SHORTCUTS).toContain(CLOSE_PARTIAL)
  })

  test('not a bare digit, Shift+0, or with another modifier', () => {
    expect(CLOSE_PARTIAL.matches(press('1', 'Digit1'))).toBe(false)
    expect(CLOSE_PARTIAL.matches(press(')', 'Digit0', { shiftKey: true }))).toBe(false)
    expect(CLOSE_PARTIAL.matches(press('1', 'Digit1', { shiftKey: true, altKey: true }))).toBe(false)
    expect(CLOSE_PARTIAL.matches(press('1', 'Digit1', { shiftKey: true, metaKey: true }))).toBe(false)
    expect(CLOSE_PARTIAL.matches(press('1', 'Digit1', { shiftKey: true, ctrlKey: true }))).toBe(false)
  })
})

describe('CLOSE_HALF and CLOSE_ALL', () => {
  test('Shift+Escape is Close Half, a bare Escape is not', () => {
    expect(CLOSE_HALF.matches(press('Escape', 'Escape', { shiftKey: true }))).toBe(true)
    expect(CLOSE_HALF.matches(press('Escape', 'Escape'))).toBe(false)
    expect(CLOSE_HALF.matches(press('Escape', 'Escape', { shiftKey: true, altKey: true }))).toBe(false)
    expect(CLOSE_HALF.matches(press('Enter', 'Enter', { shiftKey: true }))).toBe(false)
  })

  test('a bare Escape, not held down, is the press Close counts', () => {
    expect(CLOSE_ALL.matches(press('Escape', 'Escape'))).toBe(true)
    expect(CLOSE_ALL.matches(press('Escape', 'Escape', { repeat: true }))).toBe(false)
    expect(CLOSE_ALL.matches(press('Escape', 'Escape', { shiftKey: true }))).toBe(false)
    expect(CLOSE_ALL.matches(press('Escape', 'Escape', { metaKey: true }))).toBe(false)
  })

  test('the second Escape within the window is the double, a first or a late one is not', () => {
    expect(isDoubleEscape(null, 1000)).toBe(false)
    expect(isDoubleEscape(1000, 1300)).toBe(true)
    expect(isDoubleEscape(1000, 1500)).toBe(true)
    expect(isDoubleEscape(1000, 1501)).toBe(false)
    expect(isDoubleEscape(1000, 900)).toBe(false)
  })

  test('are in the help', () => {
    expect(SHORTCUTS).toContain(CLOSE_HALF)
    expect(SHORTCUTS).toContain(CLOSE_ALL)
  })
})

describe('isOwnChartClick', () => {
  const click = { button: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }

  test('is ⌘+click on a Mac and Ctrl+click elsewhere', () => {
    expect(isOwnChartClick({ ...click, metaKey: true }, true)).toBe(true)
    expect(isOwnChartClick({ ...click, ctrlKey: true }, false)).toBe(true)
    expect(isOwnChartClick({ ...click, ctrlKey: true }, true)).toBe(false)
    expect(isOwnChartClick(click, true)).toBe(false)
    expect(isOwnChartClick({ ...click, metaKey: true, shiftKey: true }, true)).toBe(false)
  })

  test('is listed in the help', () => {
    expect(SHORTCUTS).toContain(OWN_CHART_CLICK)
  })
})

describe('the replay', () => {
  test('is entered and left with ⌥⇧P, by the key', () => {
    expect(REPLAY_TOGGLE.matches(press('∏', 'KeyP', { altKey: true, shiftKey: true }))).toBe(true)
    expect(REPLAY_TOGGLE.matches(press('π', 'KeyP', { altKey: true }))).toBe(false)
    expect(SHORTCUTS).toContain(REPLAY_TOGGLE)
  })

  test('plays with Space and steps with Shift and an arrow, without other modifiers', () => {
    expect(REPLAY_PLAY.matches(press(' ', 'Space'))).toBe(true)
    expect(REPLAY_PLAY.matches(press(' ', 'Space', { metaKey: true }))).toBe(false)
    expect(REPLAY_BACK.matches(press('ArrowLeft', 'ArrowLeft', { shiftKey: true }))).toBe(true)
    expect(REPLAY_FORWARD.matches(press('ArrowRight', 'ArrowRight', { shiftKey: true }))).toBe(true)
    expect(REPLAY_BACK.matches(press('ArrowLeft', 'ArrowLeft'))).toBe(false)
  })
})


describe('ADD_CHART', () => {
  test('matches Cmd+backslash on Mac and Ctrl+backslash elsewhere', () => {
    expect(ADD_CHART.matches(press('\\', 'Backslash', { metaKey: true }), true)).toBe(true)
    expect(ADD_CHART.matches(press('\\', 'Backslash', { ctrlKey: true }), false)).toBe(true)
    expect(ADD_CHART.matches(press('\\', 'Backslash', { ctrlKey: true }), true)).toBe(false)
    expect(ADD_CHART.matches(press('\\', 'Backslash'), true)).toBe(false)
    expect(ADD_CHART.matches(press('/', 'Slash', { metaKey: true }), true)).toBe(false)
    expect(SHORTCUTS).toContain(ADD_CHART)
  })

  test('allows modifiers needed to type backslash on other keyboard layouts', () => {
    expect(ADD_CHART.matches(press('\\', 'IntlBackslash', { metaKey: true, altKey: true }), true)).toBe(true)
  })
})
