import type { ReactNode } from 'react'
import type { RvolMode } from '../rvolMode.ts'

/** A line icon on a 20 × 20 grid, drawn in the text's color; decorative, so hidden from screen readers. */
export function Icon({ size = 20, children }: { size?: number; children: ReactNode }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
      {children}
    </svg>
  )
}

// The top bar's icons, one per field, where the labels were: small, inside
// each button, left of its value
const TOP_BAR_ICON = 14

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 } as const

/** Read aloud: a speaker with its waves; a square, to stop, while reading. */
export function SpeakerGlyph({ reading }: { reading: boolean }) {
  return (
    <Icon size={16}>
      {reading ? (
        <rect x="5.5" y="5.5" width="9" height="9" rx="1" fill="currentColor" />
      ) : (
        <path d="M3 7.5h3l4-3.5v12l-4-3.5H3zM13 7.5a3.5 3.5 0 0 1 0 5M15 5.5a6.5 6.5 0 0 1 0 9" {...stroke} />
      )}
    </Icon>
  )
}

/** The companion: a little robot, in its colors while it is on and in grays while off. */
export function RobotGlyph({ active }: { active: boolean }) {
  return (
    <span className={active ? 'robot' : 'robot robot-off'}>
      <Icon size={18}>
        <path d="M10 5V2.8" stroke="#9aa4b8" strokeWidth="1.4" />
        <circle cx="10" cy="2.4" r="1.6" fill="#ffb020" />
        <rect x="1" y="9" width="2.4" height="4.5" rx="1" fill="#7c6cf0" />
        <rect x="16.6" y="9" width="2.4" height="4.5" rx="1" fill="#7c6cf0" />
        <rect x="3" y="5" width="14" height="12.5" rx="3.5" fill="#2fbfd4" />
        <rect x="5" y="7.2" width="10" height="6" rx="2" fill="#14202e" />
        <circle cx="7.8" cy="10.2" r="1.4" fill="#5dffa0" />
        <circle cx="12.2" cy="10.2" r="1.4" fill="#5dffa0" />
        <path d="M7.5 15.3h5" stroke="#14202e" strokeWidth="1.3" strokeLinecap="round" />
      </Icon>
    </span>
  )
}

/** The ticker: a magnifier, since its button opens the launcher. */
export function SearchGlyph() {
  return (
    <Icon size={TOP_BAR_ICON}>
      <circle cx="8.5" cy="8.5" r="5.5" {...stroke} />
      <path d="M12.5 12.5l5 5" {...stroke} strokeLinecap="round" />
    </Icon>
  )
}

/** The session: a calendar page. */
export function CalendarGlyph() {
  return (
    <Icon size={TOP_BAR_ICON}>
      <rect x="2.5" y="4" width="15" height="13.5" rx="1.5" {...stroke} />
      <path d="M2.5 8.5h15M6.5 2v4M13.5 2v4" {...stroke} strokeLinecap="round" />
    </Icon>
  )
}

/** The candles' interval: two candlesticks. */
export function CandlesGlyph() {
  return (
    <Icon size={TOP_BAR_ICON}>
      <path d="M6 2v16M14 3v14" {...stroke} strokeLinecap="round" />
      <rect x="3.5" y="6" width="5" height="7" fill="currentColor" stroke="currentColor" strokeWidth="1.6" />
      <rect x="11.5" y="5.5" width="5" height="6" {...stroke} />
    </Icon>
  )
}

/** A replay: the clock wound back. */
export function ReplayGlyph() {
  return (
    <Icon size={TOP_BAR_ICON}>
      <path d="M4.2 7.5A6.5 6.5 0 1 1 3.5 10.5" {...stroke} strokeLinecap="round" />
      <path d="M3.2 3.5v4.3h4.3" {...stroke} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.5 7.5l4.5 3-4.5 3z" fill="currentColor" />
    </Icon>
  )
}

/** The GEX: bars growing out of the right edge, like its profile. */
export function GexGlyph() {
  return (
    <Icon size={TOP_BAR_ICON}>
      <path d="M18 2v16" {...stroke} strokeLinecap="round" />
      <path d="M18 4.5H11M18 8.5H4M18 12.5H8M18 16.5H13" {...stroke} strokeWidth="2.2" />
    </Icon>
  )
}

/** The liquidity: bubbles of three sizes. */
export function LiquidityGlyph() {
  return (
    <Icon size={TOP_BAR_ICON}>
      <circle cx="7" cy="12" r="5" {...stroke} />
      <circle cx="14.5" cy="5.5" r="3" {...stroke} />
      <circle cx="15.5" cy="14.5" r="2" fill="currentColor" />
    </Icon>
  )
}

/** The indicators: a line wandering over the candles. */
export function IndicatorsGlyph() {
  return (
    <Icon size={TOP_BAR_ICON}>
      <path d="M2 14c3 0 3-7 6-7s3 6 6 6 3-8 4-9" {...stroke} strokeLinecap="round" />
      <path d="M2 18h16" {...stroke} strokeLinecap="round" opacity="0.5" />
    </Icon>
  )
}

/** The theme: a circle split in a light half and a dark one. */
export function ThemeGlyph() {
  return (
    <Icon size={TOP_BAR_ICON}>
      <circle cx="10" cy="10" r="7" {...stroke} />
      <path d="M10 3a7 7 0 0 1 0 14z" fill="currentColor" />
    </Icon>
  )
}

/** The alerts: a bell. */
export function AlertsGlyph() {
  return (
    <Icon size={TOP_BAR_ICON}>
      <path d="M4 14.5h12l-1.5-2V8.5a4.5 4.5 0 0 0-9 0v4z" {...stroke} strokeLinejoin="round" />
      <path d="M8.5 17h3" {...stroke} strokeLinecap="round" />
    </Icon>
  )
}

/** The companion: a speech bubble. */
export function CompanionGlyph() {
  return (
    <Icon size={TOP_BAR_ICON}>
      <path d="M3.5 4.5h13v9h-7l-3.5 3v-3H3.5z" {...stroke} strokeLinejoin="round" />
    </Icon>
  )
}

// The legend's maximize button, on a 12 × 12 grid

/** Maximize: two corners out, to the whole layout. */
export function MaximizeGlyph() {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <path d="M1 5V1h4M11 7v4H7" />
    </svg>
  )
}

/** Restore: two corners in, back to the layout. */
export function RestoreGlyph() {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <path d="M5 1v4H1M7 11V7h4" />
    </svg>
  )
}

/** The account drawer's toggle: a chevron, up while it's closed (it opens upward) and down while it's open. */
export function ChevronGlyph({ open }: { open: boolean }) {
  return (
    <Icon size={TOP_BAR_ICON}>
      <path
        d={open ? 'M4.5 7.5L10 13l5.5-5.5' : 'M4.5 12.5L10 7l5.5 5.5'}
        {...stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Icon>
  )
}

/** RVOL on the volume bars: bars of four heights, the tall ones filled. */
export function RvolVolumeGlyph() {
  return (
    <Icon size={TOP_BAR_ICON}>
      <path d="M2 18h16" {...stroke} strokeLinecap="round" opacity="0.5" />
      <rect x="3" y="11" width="2.6" height="6" {...stroke} />
      <rect x="7.3" y="5" width="2.6" height="12" fill="currentColor" />
      <rect x="11.6" y="9" width="2.6" height="8" {...stroke} />
      <rect x="15.9" y="3" width="2.6" height="14" fill="currentColor" />
    </Icon>
  )
}

/** RVOL on the candles: a candlestick with a heavy outline and wick. */
export function RvolCandlesGlyph() {
  return (
    <Icon size={TOP_BAR_ICON}>
      <path d="M7 2v16M14 4v12" {...stroke} strokeWidth="2.4" strokeLinecap="round" />
      <rect x="4" y="6" width="6" height="8" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <rect x="11.5" y="7" width="5" height="6" fill="currentColor" opacity="0.4" />
    </Icon>
  )
}

/** RVOL as a histogram: bars over a dashed line at 1.0. */
export function RvolHistogramGlyph() {
  return (
    <Icon size={TOP_BAR_ICON}>
      <path d="M3 17V10M7.5 17V13M12 17V5M16.5 17V8" {...stroke} strokeWidth="2.6" />
      <path d="M2 11h16" {...stroke} strokeWidth="1.2" strokeDasharray="2 2" />
    </Icon>
  )
}

/** The glyph of each way RVOL is shown. */
export const RVOL_MODE_GLYPHS: Record<RvolMode, () => ReactNode> = {
  volume: RvolVolumeGlyph,
  candles: RvolCandlesGlyph,
  histogram: RvolHistogramGlyph,
}


// The buttons of a holding's and an order's row, one per action

function ActionIcon({ children }: { children: ReactNode }) {
  return (
    <Icon size={TOP_BAR_ICON}>
      <g {...stroke} strokeLinecap="round" strokeLinejoin="round">
        {children}
      </g>
    </Icon>
  )
}

/** Close: a cross. */
export function CloseGlyph() {
  return (
    <ActionIcon>
      <path d="M5 5l10 10M15 5L5 15" />
    </ActionIcon>
  )
}

/** Close Half: ½. */
export function CloseHalfGlyph() {
  return (
    <ActionIcon>
      <path d="M14.5 3L5.5 17M3 5l2.5-2v7M12 12.5c.5-2.3 5-2 4.5.3-.4 1.4-3 2.7-4.5 4.7H17" />
    </ActionIcon>
  )
}

/** BE Stop: the entry's dashed line over a stop sign. */
export function BreakEvenStopGlyph() {
  return (
    <ActionIcon>
      <path d="M2 3.5h3M8.5 3.5h3M15 3.5h3" />
      <path d="M7.7 7h4.6l3.2 3.2v4.1l-3.2 3.2H7.7l-3.2-3.2v-4.1zM7.5 12.25h5" />
    </ActionIcon>
  )
}

/** BE Trail: a stop that steps up behind the price. */
export function BreakEvenTrailGlyph() {
  return (
    <ActionIcon>
      <path d="M2 11c3 0 3-6 6-6s3 3 5 2 3-3 5-4.5" />
      <path d="M2 17h5v-3h6v-3h5" />
    </ActionIcon>
  )
}

/** Bracket: an order above the price's line and one below. */
export function BracketGlyph() {
  return (
    <ActionIcon>
      <path d="M3 10h14M10 7.5v-5M7.5 5L10 2.5 12.5 5M10 12.5v5M7.5 15l2.5 2.5 2.5-2.5" />
    </ActionIcon>
  )
}

/** Cancel an order: the "not allowed" sign. */
export function CancelGlyph() {
  return (
    <ActionIcon>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M4.7 4.7l10.6 10.6" />
    </ActionIcon>
  )
}

/** Cancel Bracket: that sign, doubled. */
export function CancelBracketGlyph() {
  return (
    <ActionIcon>
      <circle cx="8.5" cy="11.5" r="6" />
      <path d="M4.3 7.3l8.4 8.4M7.5 3.2a6.5 6.5 0 0 1 9.3 9.3" />
    </ActionIcon>
  )
}

export function WatchlistGlyph() {
  return (
    <Icon size={18}>
      <path d="M7 5h10M7 10h10M7 15h10M3 5h.5M3 10h.5M3 15h.5" {...stroke} strokeLinecap="round" />
    </Icon>
  )
}

export function JournalGlyph() {
  return (
    <Icon size={18}>
      <path d="M5 3h8.5A1.5 1.5 0 0 1 15 4.5V17H6.5A1.5 1.5 0 0 1 5 15.500zM8 7h4M8 10h3" {...stroke} strokeLinejoin="round" />
    </Icon>
  )
}

export function MoonGlyph() {
  return (
    <Icon size={18}>
      <path d="M16.5 11.8A6.8 6.8 0 0 1 8.2 3.5a6.8 6.8 0 1 0 8.3 8.3z" {...stroke} strokeLinejoin="round" />
    </Icon>
  )
}

export function SettingsGlyph() {
  return (
    <Icon size={18}>
      <path d="M8.600 2.500h2.800l.4 2 1.300.55 1.700-1.150 2 2-1.150 1.700.55 1.300 2 .4v2.800l-2 .4-.55 1.300 1.150 1.700-2 2-1.700-1.150-1.300.55-.4 2H8.600l-.4-2-1.300-.55-1.700 1.150-2-2 1.150-1.700-.55-1.300-2-.4V8.600l2-.4.55-1.300L3.200 5.200l2-2 1.700 1.150 1.300-.55z" {...stroke} strokeLinejoin="round" />
      <circle cx="10" cy="10" r="2.6" {...stroke} />
    </Icon>
  )
}

export function SunGlyph() {
  return (
    <Icon size={18}>
      <path d="M10 2.5v3M10 14.500v3M2.5 10h3M14.500 10h3M4.700 4.700l2.100 2.100M13.200 13.200l2.100 2.100M15.300 4.700l-2.100 2.100M6.800 13.200l-2.100 2.100" {...stroke} strokeLinecap="round" />
      <circle cx="10" cy="10" r="2.6" {...stroke} />
    </Icon>
  )
}
