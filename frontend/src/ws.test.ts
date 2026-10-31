import { describe, expect, test } from 'vitest'
import { hear, subscribeMessage } from './ws.ts'

describe('hear', () => {
  test('is IB coming back', () => {
    expect(hear('ib-disconnected', 'active', false)).toEqual({ heard: 'active', comesBack: true })
  })

  test('is the backend coming back', () => {
    expect(hear('no-backend', 'active', false)).toEqual({ heard: 'active', comesBack: true })
  })

  test('is not the backend first answering, while the first load is under way', () => {
    expect(hear(null, 'active', false)).toEqual({ heard: 'active', comesBack: false })
  })

  test('is the backend first answering after the first load failed', () => {
    expect(hear(null, 'active', true)).toEqual({ heard: 'active', comesBack: true })
  })

  test('hears nothing of the socket before the backend first answers', () => {
    // The socket starts as no-backend: the backend answering then isn't it coming back
    expect(hear(null, 'no-backend', false)).toEqual({ heard: null, comesBack: false })
    expect(hear(null, 'no-backend', true)).toEqual({ heard: null, comesBack: false })
  })

  test('is not IB or the backend going away', () => {
    expect(hear('active', 'ib-disconnected', false)).toEqual({
      heard: 'ib-disconnected',
      comesBack: false,
    })
    expect(hear('ib-disconnected', 'no-backend', true)).toEqual({
      heard: 'no-backend',
      comesBack: false,
    })
    expect(hear(null, 'ib-disconnected', true)).toEqual({
      heard: 'ib-disconnected',
      comesBack: false,
    })
  })

  test('is not a status heard again', () => {
    expect(hear('active', 'active', true)).toEqual({ heard: 'active', comesBack: false })
  })
})

describe('subscribeMessage', () => {
  test('declares the whole list of what the page watches', () => {
    expect(JSON.parse(subscribeMessage([{ symbol: 'SPY', interval: '5m' }]))).toEqual({
      type: 'subscribe',
      subscriptions: [{ symbol: 'SPY', interval: '5m' }],
    })
  })

  test('declares nothing watched as an empty list', () => {
    expect(JSON.parse(subscribeMessage([]))).toEqual({ type: 'subscribe', subscriptions: [] })
  })
})
