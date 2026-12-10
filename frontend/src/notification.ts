// The alerts' system notification (spec 56): the browser's `Notification`, or
// in the desktop app its native one through pywebview's bridge
// (backend/src/notifications.py), since WKWebView's Notification does nothing.

export type Permission = 'default' | 'granted' | 'denied' | 'unsupported'

// The desktop app's bridge
type Bridge = {
  permission: () => Promise<Permission>
  request_permission: () => Promise<Permission>
  notify: (text: string) => Promise<void>
}

type Win = {
  Notification?: {
    new (title: string): unknown
    permission: string
    requestPermission: () => Promise<string>
  }
  // pywebview adds it once the page has loaded, its methods a little later
  pywebview?: { api?: Partial<Bridge> }
}

export type Notifier = {
  // The desktop app's, whose permission is the system's
  desktop: boolean
  permission: () => Promise<Permission>
  // Asks the user, if they never were: only on a click of theirs in a browser
  request: () => Promise<Permission>
  show: (text: string) => void
}

/** How this window notifies: to be asked each time, not kept (the bridge comes after the page). */
export function notifierOf(win: Win = window as unknown as Win): Notifier {
  const api = win.pywebview?.api
  if (api?.notify) {
    const bridge = api as Bridge
    return {
      desktop: true,
      permission: () => bridge.permission(),
      request: () => bridge.request_permission(),
      // It shows nothing without the permission
      show: (text) => void bridge.notify(text).catch(() => {}),
    }
  }
  const Web = win.Notification
  return {
    desktop: false,
    permission: async () => (Web ? (Web.permission as Permission) : 'unsupported'),
    request: async () => (Web ? ((await Web.requestPermission()) as Permission) : 'unsupported'),
    show: (text) => {
      if (Web?.permission !== 'granted') return
      try {
        new Web(text)
      } catch {
        // Some browsers only notify from a service worker
      }
    },
  }
}

type Doc = { visibilityState: string; hasFocus: () => boolean }

/** Whether the window is hidden or not focused. */
export function away(doc: Doc = document): boolean {
  return doc.visibilityState !== 'visible' || !doc.hasFocus()
}

/** Notifies text, only with the window away: otherwise the popup is seen. */
export function notifyIfAway(text: string, notifier: Notifier = notifierOf(), doc: Doc = document) {
  if (away(doc)) notifier.show(text)
}

/** What the menu says under the switch, on, of a permission that won't notify. */
export function permissionNotice(permission: Permission, desktop: boolean): string | null {
  if (permission === 'granted') return null
  if (permission === 'unsupported') return 'Not available here'
  if (permission === 'default') return 'Not allowed yet: switch it off and on'
  return desktop ? 'Blocked in System Settings > Notifications' : "Blocked in the browser's site settings"
}
