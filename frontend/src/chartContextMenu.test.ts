import { describe, expect, it } from 'vitest'
import { MENU_HEIGHT, MENU_WIDTH, menuPosition } from './chartContextMenu.ts'

const pane = { width: 800, height: 600 }

describe('menuPosition', () => {
  it('opens at the click', () => {
    expect(menuPosition({ x: 100, y: 120 }, pane)).toEqual({ left: 100, top: 120 })
  })
  it('moves back in from the right and bottom edges', () => {
    expect(menuPosition({ x: 790, y: 595 }, pane)).toEqual({
      left: 800 - MENU_WIDTH,
      top: 600 - MENU_HEIGHT,
    })
  })
  it('stays on a pane smaller than the menu', () => {
    expect(menuPosition({ x: 10, y: 10 }, { width: 50, height: 20 })).toEqual({ left: 0, top: 0 })
  })
})
