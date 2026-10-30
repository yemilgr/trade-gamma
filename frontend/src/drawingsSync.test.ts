import { describe, expect, test } from 'vitest'
import { ApiError } from './api.ts'
import { newHorizontalLine, type Drawing } from './drawings.ts'
import {
  DrawingsQueue,
  enqueue,
  refusedForGood,
  settle,
  withPending,
  type Change,
} from './drawingsSync.ts'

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

// A promise to settle by hand, as the backend answers
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((yes) => {
    resolve = yes
  })
  return { promise, resolve }
}

// A backend that answers each request as told: each change sent by the
// next of saves, each GET by the next of loads
function backend(saves: (() => Promise<void>)[], loads: (() => Promise<Drawing[]>)[] = []) {
  const sent: Change[] = []
  const queue = new DrawingsQueue(
    (change) => {
      sent.push(change)
      return saves.shift()!()
    },
    () => loads.shift()!(),
  )
  return { queue, sent }
}

const ok = () => Promise.resolve()
const down = () => Promise.reject(new TypeError('Failed to fetch'))
const status = (code: number) => () => Promise.reject(new ApiError(code, 'no'))

describe('saving what waits', () => {
  test('sends each change in order, one at a time, and leaves nothing waiting', async () => {
    const { queue, sent } = backend([ok, ok])
    const result = queue.add(put('SPY', 1, 'a'))
    // The first is still being sent: its flush sends this one too, and says
    expect(await queue.add(put('SPY', 2, 'b'))).toBeNull()
    expect(await result).toEqual({ unsaved: false, refused: [] })
    expect(sent).toEqual([put('SPY', 1, 'a'), put('SPY', 2, 'b')])
    expect(queue.waiting).toEqual([])
  })

  test('drops a change the backend refuses for good, and saves those after it', async () => {
    const { queue, sent } = backend([status(422), ok])
    const result = queue.add(put('SPY', 1, 'a'))
    queue.add(put('QQQ', 2, 'b'))
    expect(await result).toEqual({ unsaved: false, refused: ['SPY'] })
    expect(sent).toEqual([put('SPY', 1, 'a'), put('QQQ', 2, 'b')])
    expect(queue.waiting).toEqual([])
  })

  test.each([
    ['the backend down', down],
    ['the backend failing', status(503)],
    ['the proxy without a backend', status(502)],
  ])('keeps it all waiting with %s, until asked again', async (_, failure) => {
    const { queue, sent } = backend([failure, ok, ok])
    const result = queue.add(put('SPY', 1, 'a'))
    queue.add(put('SPY', 2, 'b'))
    expect(await result).toEqual({ unsaved: true, refused: [] })
    expect(queue.waiting).toEqual([put('SPY', 1, 'a'), put('SPY', 2, 'b')])

    expect(await queue.flush()).toEqual({ unsaved: false, refused: [] })
    expect(sent).toEqual([put('SPY', 1, 'a'), put('SPY', 1, 'a'), put('SPY', 2, 'b')])
  })
})

describe('loading a ticker’s drawings', () => {
  const saved = [newHorizontalLine('a', 1)]

  test('lays what still waits over what the backend sent', async () => {
    const save = deferred<void>()
    const { queue } = backend([() => save.promise], [() => Promise.resolve(saved)])
    queue.add(put('SPY', 2, 'b'))
    expect(await queue.load('SPY')).toEqual([newHorizontalLine('a', 1), newHorizontalLine('b', 2)])
  })

  test('asks again when a save of the ticker landed while it was being answered', async () => {
    // The GET read the backend before the save, and answered after it
    const first = deferred<Drawing[]>()
    const withSave = [newHorizontalLine('a', 1), newHorizontalLine('b', 2)]
    const { queue } = backend([ok], [() => first.promise, () => Promise.resolve(withSave)])
    const loading = queue.load('SPY')
    await queue.add(put('SPY', 2, 'b'))
    first.resolve(saved)
    expect(await loading).toEqual(withSave)
  })

  test('takes the answer when only another ticker’s save landed meanwhile', async () => {
    const first = deferred<Drawing[]>()
    const { queue } = backend([ok], [() => first.promise])
    const loading = queue.load('SPY')
    await queue.add(put('QQQ', 2, 'b'))
    first.resolve(saved)
    expect(await loading).toEqual(saved)
  })
})

describe('a failed save', () => {
  test.each([
    [new ApiError(400, 'bad'), true],
    [new ApiError(404, 'gone'), true],
    [new ApiError(422, 'not a drawing'), true],
    [new ApiError(408, 'timeout'), false],
    [new ApiError(429, 'too many'), false],
    [new ApiError(500, 'failing'), false],
    [new ApiError(503, 'unavailable'), false],
    [new TypeError('Failed to fetch'), false],
  ])('%s is refused for good: %s', (error, refused) => {
    expect(refusedForGood(error)).toBe(refused)
  })
})
