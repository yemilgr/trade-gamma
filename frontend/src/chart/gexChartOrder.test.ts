import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

// Effects run in declaration order: one that reaches for the chart through
// `chartRef.current!` above the effect that creates it finds null on mount.
// No test here renders a component, so this reads the source for the order.
test('no effect uses the chart before the effect that creates it', () => {
  const source = readFileSync(new URL('./GexChart.tsx', import.meta.url), 'utf8')
  const created = source.indexOf('chartRef.current = current')
  expect(created).toBeGreaterThan(0)
  const before = source.slice(0, created)
  expect(before).not.toMatch(/chartRef\.current!/)
})
