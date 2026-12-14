import { describe, expect, test } from 'vitest'
import { VersionWatch } from './frontendVersion.ts'

describe('the frontend version a page hears', () => {
  test('the first one is the page’s own', () => {
    const watch = new VersionWatch()
    expect(watch.outdated('a')).toBe(false)
    expect(watch.outdated('a')).toBe(false)
  })

  test('another one later means the page is outdated, and stays so', () => {
    const watch = new VersionWatch()
    watch.outdated('a')
    expect(watch.outdated('b')).toBe(true)
    expect(watch.outdated('a')).toBe(true)
  })

  test('a message with none says nothing', () => {
    const watch = new VersionWatch()
    expect(watch.outdated(undefined)).toBe(false)
    watch.outdated('a')
    expect(watch.outdated(undefined)).toBe(false)
  })
})
