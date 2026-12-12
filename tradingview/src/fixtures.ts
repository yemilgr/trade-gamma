// What the tests share

import type { Profile } from './protocol'

export const PROFILE: Profile = {
  symbol: 'SPY',
  snapshot_id: 7,
  ts: '2026-12-11T20:44:12Z',
  session_date: '2026-12-11',
  spot: 705.29,
  expirations: [{ date: '2026-12-11', dte: 0, expected_move: 3.21 }],
  metrics: {
    VOL: {
      bars: [{ strike: 710, net: 1e9, call: 1.2e9, put: -0.2e9 }],
      majors: [{ dte: 0, positive: 710, negative: 700 }],
      zero_gamma: 704.3,
      net_gex: { total: 1e9 },
    },
    OI: { bars: [], majors: [{ dte: 0, positive: null, negative: null }], zero_gamma: null, net_gex: { total: 0 } },
  },
}
