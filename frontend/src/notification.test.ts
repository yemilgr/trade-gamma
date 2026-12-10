import { describe, expect, it } from 'vitest'
import { away, notifierOf, notifyIfAway, permissionNotice, type Permission } from './notification.ts'

// A browser's Notification, with what it was asked and shown
function browser(permission: string, answer = 'granted') {
  const shown: string[] = []
  const Notification = class {
    static permission = permission
    static async requestPermission() {
      Notification.permission = answer
      return answer
    }
    constructor(title: string) {
      shown.push(title)
    }
  }
  return { win: { Notification }, shown }
}

// The desktop app's window: pywebview's bridge, and WKWebView's Notification, which does nothing
function desktop(permission: Permission) {
  const sent: string[] = []
  const wk = browser('default', 'denied')
  const api = {
    permission: async () => permission,
    request_permission: async (): Promise<Permission> => 'granted',
    notify: async (text: string) => void sent.push(text),
  }
  return { win: { ...wk.win, pywebview: { api } }, sent, shown: wk.shown }
}

const document = (visibilityState: string, focused: boolean) => ({ visibilityState, hasFocus: () => focused })

describe('away', () => {
  it('is a window hidden or without the focus', () => {
    expect(away(document('visible', true))).toBe(false)
    expect(away(document('visible', false))).toBe(true)
    expect(away(document('hidden', true))).toBe(true)
  })
})

describe('notifyIfAway', () => {
  it('shows the text only with the window away', () => {
    const { win, shown } = browser('granted')
    notifyIfAway('SPY crossed above line 600.50', notifierOf(win), document('visible', true))
    expect(shown).toEqual([])
    notifyIfAway('SPY crossed above line 600.50', notifierOf(win), document('visible', false))
    expect(shown).toEqual(['SPY crossed above line 600.50'])
  })

  it('shows nothing without the permission', () => {
    const { win, shown } = browser('default')
    notifyIfAway('SPY', notifierOf(win), document('hidden', false))
    expect(shown).toEqual([])
  })

  it("goes through the desktop app's bridge there, not the web view's Notification", () => {
    const { win, sent, shown } = desktop('granted')
    notifyIfAway('SPY', notifierOf(win), document('hidden', false))
    expect(sent).toEqual(['SPY'])
    expect(shown).toEqual([])
  })
})

describe('the permission', () => {
  it("is the browser's", async () => {
    const notifier = notifierOf(browser('default', 'denied').win)
    expect(await notifier.permission()).toBe('default')
    expect(await notifier.request()).toBe('denied')
    expect(await notifier.permission()).toBe('denied')
  })

  it("is the system's in the desktop app", async () => {
    const notifier = notifierOf(desktop('denied').win)
    expect(await notifier.permission()).toBe('denied')
    expect(await notifier.request()).toBe('granted')
  })

  it('is unsupported with no way to notify', async () => {
    const notifier = notifierOf({})
    expect(await notifier.permission()).toBe('unsupported')
    expect(await notifier.request()).toBe('unsupported')
    notifyIfAway('SPY', notifier, document('hidden', false))
  })
})

describe('permissionNotice', () => {
  it('says why nothing will be notified, where to change it', () => {
    expect(permissionNotice('granted', false)).toBeNull()
    expect(permissionNotice('denied', false)).toBe("Blocked in the browser's site settings")
    expect(permissionNotice('denied', true)).toBe('Blocked in System Settings > Notifications')
    expect(permissionNotice('default', false)).toBe('Not allowed yet: switch it off and on')
    expect(permissionNotice('unsupported', false)).toBe('Not available here')
  })
})
