import { describe, expect, test } from 'vitest'
import { newHorizontalLine } from './drawings.ts'
import { enqueue, settle, withPending, type Change } from './drawingsSync.ts'

const at = (price: number) => newHorizontalLine('a', price)
const put = (symbol: string, price: number, id = 'a'): Change => ({
  type: 'put',
  symbol,
  drawing: { ...at(price), id },
})

describe('the changes waiting to be saved', () => {
  test('keep only the last save of a drawing', () => {
    const pending = enqueue(enqueue([], put('SPY', 1)), put('SPY', 2))
    expect(pending).toEqual([put('SPY', 2)])
  })

  test('keep each drawing’s, in the order they were made', () => {
    const pending = enqueue(enqueue(enqueue([], put('SPY', 1, 'a')), put('SPY', 2, 'b')), put('SPY', 3, 'a'))
    expect(pending).toEqual([put('SPY', 2, 'b'), put('SPY', 3, 'a')])
  })

  test('keep a delete in place of a save of the same drawing', () => {
    const remove: Change = { type: 'delete', symbol: 'SPY', id: 'a' }
    expect(enqueue([put('SPY', 1)], remove)).toEqual([remove])
  })

  test('drop what was waiting of a ticker when all of its drawings are deleted', () => {
    const clear: Change = { type: 'clear', symbol: 'SPY' }
    const waiting = [put('SPY', 1, 'a'), put('QQQ', 2, 'b'), { type: 'delete', symbol: 'SPY', id: 'c' } as Change]
    expect(enqueue(waiting, clear)).toEqual([put('QQQ', 2, 'b'), clear])
  })

  test('keep a save made after deleting all, after it', () => {
    const clear: Change = { type: 'clear', symbol: 'SPY' }
    expect(enqueue(enqueue([put('SPY', 1)], clear), put('SPY', 2))).toEqual([clear, put('SPY', 2)])
  })

  test('are not of another ticker by a drawing’s id', () => {
    expect(enqueue([put('QQQ', 1)], put('SPY', 2))).toEqual([put('QQQ', 1), put('SPY', 2)])
  })
})

describe('a change the backend has saved', () => {
  test('waits no more', () => {
    const first = put('SPY', 1, 'a')
    expect(settle([first, put('SPY', 2, 'b')], first)).toEqual([put('SPY', 2, 'b')])
  })

  test('leaves a later change of the same drawing waiting', () => {
    // Sent, and changed again before the backend answered
    const sent = put('SPY', 1)
    const later = enqueue([sent], put('SPY', 2))
    expect(settle(later, sent)).toEqual([put('SPY', 2)])
  })
})

describe('a ticker’s drawings as the backend has them', () => {
  const saved = [newHorizontalLine('a', 1), newHorizontalLine('b', 2)]

  test('are the ones on screen once what waits is laid over them', () => {
    const pending: Change[] = [
      put('SPY', 1.5, 'a'),
      { type: 'delete', symbol: 'SPY', id: 'b' },
      put('SPY', 3, 'c'),
      put('QQQ', 9, 'd'),
    ]
    expect(withPending(saved, pending, 'SPY')).toEqual([
      newHorizontalLine('a', 1.5),
      newHorizontalLine('c', 3),
    ])
  })

  test('are none once all are deleted, but what was made after', () => {
    const pending: Change[] = [{ type: 'clear', symbol: 'SPY' }, put('SPY', 3, 'c')]
    expect(withPending(saved, pending, 'SPY')).toEqual([newHorizontalLine('c', 3)])
  })

  test('are as they are with nothing waiting', () => {
    expect(withPending(saved, [], 'SPY')).toEqual(saved)
  })
})
