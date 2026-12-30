// The Trading Brake in the page (spec 80, ADR 0040): what the backend says of the day and of the rules in force, and
// what a change of the settings does to them. The backend works them out and refuses the Opens. Pure.

import type { Setting, SettingKey, Values } from './settings.ts'
import { formatSetting } from './settings.ts'
import type { Toast } from './toasts.ts'
import type { BrakeMessage, BrakeNoticeMessage, BrakeRules } from './types.ts'

const KEYS = ['brake_losing_streak', 'brake_pause_minutes', 'brake_max_opens'] as const satisfies readonly SettingKey[]
type BrakeKey = (typeof KEYS)[number]

const isBrakeKey = (key: string): key is BrakeKey => (KEYS as readonly string[]).includes(key)

/** `11:42 ET`: the first minute at which it is over, as the backend's refusals say it. */
export function pauseEnd(unixSeconds: number): string {
  const minute = Math.ceil(unixSeconds / 60) * 60_000
  const time = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(minute)
  return `${time} ET`
}

/** The account header's figures; `--` until the backend has said. `off` for a rule that is. */
export function brakeTexts(brake: BrakeMessage | null): { losses: string; opens: string; paused: string | null } {
  if (brake === null) return { losses: '--', opens: '--', paused: null }
  const { brake_losing_streak: streak, brake_max_opens: most } = brake.rules
  const waiting = brake.waiting > 0 ? ` (${brake.waiting} waiting)` : ''
  return {
    losses: streak === null ? 'off' : `${brake.losses}/${streak}`,
    opens: most === null ? 'off' : `${brake.opens}/${most}${waiting}`,
    paused: brake.paused_until === null ? null : pauseEnd(brake.paused_until),
  }
}

const rulesOf = (values: Values): BrakeRules => ({
  brake_losing_streak: (values.brake_losing_streak as number | null | undefined) ?? null,
  brake_pause_minutes: (values.brake_pause_minutes as number | undefined) ?? 30,
  brake_max_opens: (values.brake_max_opens as number | null | undefined) ?? null,
})

const lower = (chosen: number | null, now: number | null) => chosen !== null && (now === null || chosen < now)

/**
 * Whether saving `chosen` tightens a rule in force, which in LIVE can't be undone until the next day: the page asks
 * first. With no account connected it is taken for LIVE, as the backend does.
 */
export function tightens(chosen: Values, brake: BrakeMessage | null, before: Values): boolean {
  if (brake?.mode === 'paper') return false
  const now = brake?.rules ?? rulesOf(before)
  const next = rulesOf(chosen)
  return (
    lower(next.brake_losing_streak, now.brake_losing_streak) ||
    lower(next.brake_max_opens, now.brake_max_opens) ||
    (next.brake_losing_streak !== null &&
      now.brake_losing_streak !== null &&
      next.brake_pause_minutes > now.brake_pause_minutes)
  )
}

/** What a rule's note says while what was chosen (`saved`) waits for the next day; null when it is in force. */
export function appliesTomorrow(setting: Pick<Setting, 'key'>, saved: Values, brake: BrakeMessage | null): string | null {
  if (brake === null || !isBrakeKey(setting.key)) return null
  const inForce = brake.rules[setting.key]
  const chosen = rulesOf(saved)[setting.key]
  return chosen === inForce ? null : `Applies tomorrow: ${formatSetting(chosen)} · Today: ${formatSetting(inForce)}`
}

/** A pause that starts, or the last Open of the day, as a popup. */
export function brakeToast(notice: BrakeNoticeMessage, serial: number): Toast {
  return { key: `brake:${serial}`, kind: 'error', text: notice.text }
}
