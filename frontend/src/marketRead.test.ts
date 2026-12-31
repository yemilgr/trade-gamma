import { describe, expect, it } from 'vitest'
import { marketRead } from './marketRead.ts'

const levels = [
  { price: 680, title: 'OI+ 0DTE' },
  { price: 668, title: 'VOL− 0DTE' },
  { price: 665, title: 'VOL+ 0DTE' },
]

describe('marketRead', () => {
  it('says the nearest level over and under the price, and how far', () => {
    expect(marketRead(667.3, levels)).toBe('Under 668 (VOL− 0DTE) by 0.70 · over 665 (VOL+ 0DTE) by 2.30')
  })

  it('says one side alone past the last level', () => {
    expect(marketRead(690, levels)).toBe('Over 680 (OI+ 0DTE) by 10.00')
    expect(marketRead(660, levels)).toBe('Under 665 (VOL+ 0DTE) by 5.00')
  })

  it('says it is on a level', () => {
    expect(marketRead(668, levels)).toBe('At 668 (VOL− 0DTE)')
  })

  it('says nothing with no price or no level', () => {
    expect(marketRead(null, levels)).toBeNull()
    expect(marketRead(667, [])).toBeNull()
  })
})
