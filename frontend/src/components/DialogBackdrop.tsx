import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { dragOffset, startsDrag, type Offset, type Rect } from '../dialogDrag.ts'

type Props = {
  // The dialog's text field, if it has one: it keeps the focus, whatever in
  // the dialog is clicked
  field?: RefObject<HTMLElement | null>
  children: ReactNode
}

// A drag under way: where it started, and the dialog then
type Drag = { pointerX: number; pointerY: number; start: Offset; rect: Rect }

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight })

/**
 * What the app's dialogs sit on (`.dialog-backdrop`): a mousedown on it does
 * nothing (only the dialog's button or Escape closes it), Escape reaches the
 * dialog even with the focus lost, and once the dialog closes the focus goes back where it
 * was as it opened. The dialog is dragged by its handle (`data-dialog-handle`,
 * dialogDrag.ts), the focus staying where it is; it opens in its place again
 * each time.
 */
export function DialogBackdrop({ field, children }: Props) {
  // Where the focus was before the dialog took it
  const [focused] = useState(() => document.activeElement)
  const backdrop = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 })
  const [drag, setDrag] = useState<Drag | null>(null)

  useEffect(
    () => () => {
      if (focused instanceof HTMLElement && focused.isConnected) focused.focus()
    },
    [focused],
  )

  useEffect(() => {
    if (!drag) return
    const move = (event: MouseEvent) =>
      setOffset(
        dragOffset({
          start: drag.start,
          dx: event.clientX - drag.pointerX,
          dy: event.clientY - drag.pointerY,
          rect: drag.rect,
          viewport: viewport(),
        }),
      )
    const end = () => setDrag(null)
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', end)
    window.addEventListener('blur', end)
    return () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', end)
      window.removeEventListener('blur', end)
    }
  }, [drag])

  // A click on a text of the dialog, or a button disabled while it sends, leaves
  // the focus on the page, where the dialog's own Escape doesn't hear it: the
  // topmost dialog is given it then
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.target !== document.body) return
      const own = backdrop.current
      if (!own || [...document.querySelectorAll('.dialog-backdrop')].at(-1) !== own) return
      const to = field?.current ?? own.firstElementChild
      if (!to) return
      event.preventDefault()
      event.stopPropagation()
      to.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [field])

  // A window made smaller keeps a moved dialog on screen
  useEffect(() => {
    const keep = () => {
      const dialog = backdrop.current?.firstElementChild
      if (!dialog) return
      setOffset((start) =>
        start.x === 0 && start.y === 0
          ? start
          : dragOffset({ start, dx: 0, dy: 0, rect: dialog.getBoundingClientRect(), viewport: viewport() }),
      )
    }
    window.addEventListener('resize', keep)
    return () => window.removeEventListener('resize', keep)
  }, [])

  return (
    <div
      ref={backdrop}
      className={drag ? 'dialog-backdrop dragging' : 'dialog-backdrop'}
      style={{ '--dialog-x': `${offset.x}px`, '--dialog-y': `${offset.y}px` } as CSSProperties}
      onMouseDown={(event) => {
        const target = event.target
        if (target === event.currentTarget) {
          // With its default stopped, so the focus stays in the dialog
          event.preventDefault()
        } else if (event.button === 0 && target instanceof Element && startsDrag(target)) {
          // With its default stopped, so the focus stays where it is (the
          // button Enter accepts, the field typed in)
          event.preventDefault()
          const dialog = event.currentTarget.firstElementChild
          if (dialog) {
            setDrag({
              pointerX: event.clientX,
              pointerY: event.clientY,
              start: offset,
              rect: dialog.getBoundingClientRect(),
            })
          }
        } else if (field && target !== field.current) {
          event.preventDefault()
        }
      }}
    >
      {children}
    </div>
  )
}
