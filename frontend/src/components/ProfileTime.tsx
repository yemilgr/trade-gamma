import { dayTimeET } from '../time.ts'

/** GEX · 24 oct, 15:44:12 ET: when the profile shown was taken. */
export function ProfileTime({ ts }: { ts: string | null }) {
  if (!ts) return null

  return <div className="profile-time">GEX · {dayTimeET(ts)} ET</div>
}
