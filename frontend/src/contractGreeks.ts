import type { ContractGreeks } from './types.ts'

export type GreekRow = { key: keyof ContractGreeks; label: string; symbol: string; hint: string; text: string }

const FORMATS: Record<keyof ContractGreeks, { label: string; symbol: string; hint: string; digits: number }> = {
  delta: { label: 'Delta', hint: "How much the option's price changes for a $1 move in the underlying.", symbol: 'Δ', digits: 3 },
  gamma: { label: 'Gamma', hint: "How much delta changes for a $1 move in the underlying.", symbol: 'Γ', digits: 4 },
  theta: { label: 'Theta', hint: "How much value the option loses per day to time decay.", symbol: 'Θ', digits: 3 },
  vega: { label: 'Vega', hint: "How much the option's price changes for a 1-point move in implied volatility.", symbol: 'ν', digits: 3 },
  iv: { label: 'IV', hint: "Implied volatility of the option, from IB's model.", symbol: 'σ', digits: 1 },
}

const ORDER: (keyof ContractGreeks)[] = ['delta', 'gamma', 'theta', 'vega', 'iv']

function format(key: keyof ContractGreeks, value: number | null): string {
  if (value === null) return '—'
  // IV is a fraction on the wire, shown as a percent
  const shown = key === 'iv' ? value * 100 : value
  const text = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: FORMATS[key].digits,
    maximumFractionDigits: FORMATS[key].digits,
  }).format(shown)
  return key === 'iv' ? `${text}%` : text
}

/** The panel's rows: a label and the formatted value of each greek, `—` for one IB hasn't sent. */
export function greekRows(greeks: ContractGreeks): GreekRow[] {
  return ORDER.map((key) => ({ key, label: FORMATS[key].label, symbol: FORMATS[key].symbol, hint: FORMATS[key].hint, text: format(key, greeks[key]) }))
}

/** Whether any greek is known: with none the panel says there are none. */
export function hasGreeks(greeks: ContractGreeks | null): boolean {
  return greeks !== null && ORDER.some((key) => greeks[key] !== null)
}

/** Whether two updates carry the same greeks, so a repeated one needn't render. */
export function sameGreeks(a: ContractGreeks, b: ContractGreeks): boolean {
  return ORDER.every((key) => a[key] === b[key])
}
