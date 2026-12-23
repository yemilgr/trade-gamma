import { describe, expect, it } from 'vitest'
import { splitContracts } from './contractText.ts'

const marked = (text: string) =>
  splitContracts(text)
    .filter((piece) => piece.right !== null)
    .map((piece) => piece.right)

describe('splitContracts', () => {
  it('marks a call and a put after their strike', () => {
    expect(splitContracts('TSLA 06 Nov 26 400 C')).toEqual([
      { text: 'TSLA 06 Nov 26 400 ', right: null },
      { text: 'C', right: 'call' },
    ])
    expect(marked('SPY 06 Nov 26 650.5 P')).toEqual(['put'])
  })

  it('marks them inside a sentence', () => {
    expect(marked('Cancel the STP sell order on SPY 06 Nov 26 6,100 P?')).toEqual(['put'])
    expect(marked('Oct 22 · 101 C · Δ 0.40')).toEqual(['call'])
    expect(splitContracts('Close: sell 1 of 2 SPY 06 Nov 26 650 C at market?').map((p) => p.text).join('')).toBe(
      'Close: sell 1 of 2 SPY 06 Nov 26 650 C at market?',
    )
  })

  it('leaves shares, futures and other words alone', () => {
    expect(marked('SPY')).toEqual([])
    expect(marked('MNQ Dec26')).toEqual([])
    expect(marked('Now 5 P&L')).toEqual([])
    expect(marked('C')).toEqual([])
    expect(marked('Sell 100 PLTR')).toEqual([])
  })
})
