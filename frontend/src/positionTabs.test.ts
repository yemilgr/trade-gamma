import { describe, expect, it } from 'vitest'
import {
  addTab,
  allTabs,
  closeTab,
  DEFAULT_POSITION_TABS,
  GENERAL,
  MAX_TAB_NAME,
  movePosition,
  positionsIn,
  positionTabsOf,
  renameTab,
  selectTab,
  tabOf,
} from './positionTabs.ts'
import type { PositionRow } from './types.ts'

const two = addTab(addTab(DEFAULT_POSITION_TABS, 'a'), 'b')
const rows = [{ id: 1 }, { id: 2 }, { id: 3 }] as PositionRow[]

describe('positionTabsOf', () => {
  it('is General alone with nothing kept', () => {
    expect(positionTabsOf(undefined)).toEqual(DEFAULT_POSITION_TABS)
    expect(positionTabsOf('nonsense')).toEqual(DEFAULT_POSITION_TABS)
  })
  it('reads back what was kept', () => {
    const state = movePosition(renameTab(two, GENERAL, 'Core'), 7, 'a')
    expect(positionTabsOf(JSON.parse(JSON.stringify(state)))).toEqual(state)
  })
  it('leaves out what is not valid', () => {
    expect(
      positionTabsOf({
        generalName: '  ',
        tabs: [{ id: 'a', name: 'Swing' }, { id: 'a', name: 'Twice' }, { id: GENERAL, name: 'No' }, { id: 'b' }, null],
        active: 'gone',
        assigned: { 1: 'a', 2: 'gone', 3: GENERAL, 4: 5 },
      }),
    ).toEqual({ generalName: 'General', tabs: [{ id: 'a', name: 'Swing' }], active: GENERAL, assigned: { 1: 'a' } })
  })
})

describe('addTab', () => {
  it('shows the new tab, named with the first number free', () => {
    expect(allTabs(two).map((tab) => tab.name)).toEqual(['General', 'Tab 2', 'Tab 3'])
    expect(two.active).toBe('b')
    expect(addTab(closeTab(two, 'a'), 'c').tabs.map((tab) => tab.name)).toEqual(['Tab 3', 'Tab 2'])
  })
})

describe('renameTab', () => {
  it('renames General too', () => {
    expect(renameTab(two, GENERAL, ' Core ').generalName).toBe('Core')
    expect(renameTab(two, 'a', 'Swing').tabs[0]).toEqual({ id: 'a', name: 'Swing' })
  })
  it('keeps the name with nothing typed, and cuts a long one', () => {
    expect(renameTab(two, 'a', '   ')).toBe(two)
    expect(renameTab(two, 'a', 'x'.repeat(40)).tabs[0].name).toHaveLength(MAX_TAB_NAME)
  })
})

describe('movePosition', () => {
  it('puts a holding on a tab and back on General', () => {
    const moved = movePosition(two, 2, 'a')
    expect(tabOf(moved, 2)).toBe('a')
    expect(positionsIn(rows, moved, 'a').map((row) => row.id)).toEqual([2])
    expect(positionsIn(rows, moved, GENERAL).map((row) => row.id)).toEqual([1, 3])
    expect(movePosition(moved, 2, GENERAL).assigned).toEqual({})
  })
  it('changes nothing for a tab that is not there or is the holding’s own', () => {
    expect(movePosition(two, 2, 'gone')).toBe(two)
    expect(movePosition(two, 2, GENERAL)).toBe(two)
  })
})

describe('closeTab', () => {
  it('sends its holdings to General, and shows General if it was shown', () => {
    const closed = closeTab(movePosition(movePosition(two, 1, 'b'), 2, 'a'), 'b')
    expect(closed.tabs.map((tab) => tab.id)).toEqual(['a'])
    expect(closed.active).toBe(GENERAL)
    expect(closed.assigned).toEqual({ 2: 'a' })
  })
  it('leaves another tab shown, and never closes General', () => {
    expect(closeTab(two, 'a').active).toBe('b')
    expect(closeTab(two, GENERAL)).toBe(two)
  })
})

describe('selectTab', () => {
  it('shows a tab that is there', () => {
    expect(selectTab(two, 'a').active).toBe('a')
    expect(selectTab(two, 'gone')).toBe(two)
  })
})
