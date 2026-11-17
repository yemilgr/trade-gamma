import { describe, expect, test } from 'vitest'
import { readStyles, withLastStyle, withRemembered } from './drawingStyles.ts'
import { newHorizontalLine, newRectangle, newTrendLine, setColor, setStyle, setWidth, toggleLocked } from './drawings.ts'

const p = { time: 1000, price: 10 }
const q = { time: 2000, price: 12 }

describe('last style', () => {
  test('a new drawing gets the last style of its kind, and not another kind\'s', () => {
    const red = setStyle(setWidth(setColor(newTrendLine('a', p, q), 'red'), 3), 'dashed')
    const styles = withRemembered({}, red)
    expect(styles).toEqual({ trend: { color: 'red', width: 3, style: 'dashed' } })
    expect(withLastStyle(newTrendLine('b', p, q), styles)).toMatchObject({ color: 'red', width: 3, style: 'dashed' })
    expect(withLastStyle(newRectangle('c', p, q), styles)).toEqual(newRectangle('c', p, q))
    expect(withLastStyle(newHorizontalLine('d', 5), styles)).toEqual(newHorizontalLine('d', 5))
  })

  test('never carries the lock nor the stretch', () => {
    const line = toggleLocked(setColor(newRectangle('a', p, q), 'blue'))
    const styles = withRemembered({}, { ...line, extended: true })
    expect(styles.rect).toEqual({ color: 'blue' })
    expect(withLastStyle(newRectangle('b', p, q), styles)).not.toHaveProperty('locked')
  })

  test('a style set back to the defaults is forgotten, the other kinds kept', () => {
    const styles = withRemembered(withRemembered({}, setColor(newHorizontalLine('a', 1), 'red')), setColor(newRectangle('b', p, q), 'blue'))
    expect(withRemembered(styles, newRectangle('c', p, q))).toEqual({ hline: { color: 'red' } })
  })

  test('reading what was kept drops what is not a style', () => {
    expect(readStyles(undefined)).toEqual({})
    expect(readStyles('x')).toEqual({})
    expect(
      readStyles({ hline: { color: 'red', width: 9, style: 'wavy' }, trend: { color: '#f00' }, rect: { width: 2, style: 'dotted' }, extra: {} }),
    ).toEqual({ hline: { color: 'red' }, rect: { width: 2, style: 'dotted' } })
  })
})
