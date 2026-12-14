import { MINUTE, REPLAY_SPEEDS, type Bounds, type ReplaySpeed } from '../replay.ts'
import { REPLAY_BACK, REPLAY_FORWARD, REPLAY_PLAY, REPLAY_TOGGLE } from '../shortcut.ts'
import { clockET, sessionLabelOf } from '../time.ts'
import { keepFocus } from './keepFocus.ts'

type Props = {
  session: string
  clock: number
  bounds: Bounds | null
  playing: boolean
  speed: ReplaySpeed
  loading: boolean
  // Why a ticker can't be replayed, one each
  errors: string[]
  onToggle: () => void
  onStep: (seconds: number) => void
  onSeek: (time: number) => void
  onSpeed: (speed: ReplaySpeed) => void
  onExit: () => void
}

/** The replay's transport (spec 64), over the charts, saying loudly that what they show isn't live. */
export function ReplayBar(props: Props) {
  const { session, clock, bounds, playing, speed, loading, errors } = props
  return (
    <div className="replay-bar" role="toolbar" aria-label="replay">
      <span className="replay-badge">REPLAY</span>
      <span className="replay-session">{sessionLabelOf(session)}</span>
      <button
        onMouseDown={keepFocus}
        type="button"
        aria-label="back one minute"
        title={`Back one minute (${REPLAY_BACK.hint})`}
        disabled={!bounds}
        onClick={() => props.onStep(-MINUTE)}
      >
        −1m
      </button>
      <button
        onMouseDown={keepFocus}
        type="button"
        className="replay-play"
        aria-label={playing ? 'pause' : 'play'}
        title={`${playing ? 'Pause' : 'Play'} (${REPLAY_PLAY.hint})`}
        disabled={!bounds}
        onClick={props.onToggle}
      >
        {playing ? '❚❚' : '▶'}
      </button>
      <button
        onMouseDown={keepFocus}
        type="button"
        aria-label="forward one minute"
        title={`Forward one minute (${REPLAY_FORWARD.hint})`}
        disabled={!bounds}
        onClick={() => props.onStep(MINUTE)}
      >
        +1m
      </button>
      <select
        aria-label="replay speed"
        title="Speed"
        value={speed}
        onChange={(event) => {
          props.onSpeed(Number(event.target.value) as ReplaySpeed)
          event.target.blur()
        }}
      >
        {REPLAY_SPEEDS.map((option) => (
          <option key={option} value={option}>
            {option}×
          </option>
        ))}
      </select>
      <input
        type="range"
        aria-label="replay time"
        min={bounds?.start ?? 0}
        max={bounds?.end ?? 0}
        step={1}
        value={clock}
        disabled={!bounds}
        onChange={(event) => props.onSeek(Number(event.target.value))}
      />
      <span className="replay-clock">{bounds ? `${clockET(clock)} ET` : loading ? 'loading…' : '—'}</span>
      {errors.length > 0 && (
        <span className="replay-error" role="alert">
          {errors.join(' · ')}
        </span>
      )}
      <button type="button" onMouseDown={keepFocus} title={`Back to live (${REPLAY_TOGGLE.hint})`} onClick={props.onExit}>
        Exit replay
      </button>
    </div>
  )
}
