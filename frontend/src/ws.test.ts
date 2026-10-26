import { describe, expect, test } from 'vitest'
import { comesBack } from './ws.ts'

describe('comesBack', () => {
  test('is IB coming back', () => {
    expect(comesBack('ib-disconnected', 'active', false)).toBe(true)
  })

  test('is the backend coming back', () => {
    expect(comesBack('no-backend', 'active', false)).toBe(true)
  })

  test('is not the backend first answering, while the first load is under way', () => {
    expect(comesBack(null, 'active', false)).toBe(false)
  })

  test('is the backend first answering after the first load failed', () => {
    expect(comesBack(null, 'active', true)).toBe(true)
  })

  test('is not IB or the backend going away', () => {
    expect(comesBack('active', 'ib-disconnected', false)).toBe(false)
    expect(comesBack('ib-disconnected', 'no-backend', true)).toBe(false)
    expect(comesBack(null, 'ib-disconnected', true)).toBe(false)
  })

  test('is not a status heard again', () => {
    expect(comesBack('active', 'active', true)).toBe(false)
  })
})
