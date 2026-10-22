// Messages the backend sends over /ws (docs/SPEC.md §7.8)

export type IbStatus = 'connected' | 'disconnected'

export type StatusMessage = { type: 'status'; ib: IbStatus }

export type ServerMessage = StatusMessage
