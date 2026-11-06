// What of the settings waits to be sent to the backend (spec 24, ADR 0005): the whole set of overrides, of which
// only the last waits, like the drawings' and the watchlist's queues

import { ApiError, reasonOf } from './api.ts'
import { refusedForGood } from './drawingsSync.ts'
import type { Overrides } from './settings.ts'

/** The backend refused the set: the field it names (null for none) and why. */
export type SettingsRefusal = { field: string | null; error: string }

/** How sending went: whether the set still waits (backend down or failing), and a refusal for good, which drops it. */
export type SettingsFlush = { unsaved: boolean; refusal: SettingsRefusal | null }

export class SettingsQueue {
  private pending: Overrides | null = null
  private running: Promise<SettingsFlush> | null = null
  private readonly send: (overrides: Overrides) => Promise<void>

  constructor(send: (overrides: Overrides) => Promise<void>) {
    this.send = send
  }

  /** Whether a set waits to be sent. */
  get waiting(): boolean {
    return this.pending !== null
  }

  /** Makes the overrides the set to send, replacing any that waits, and sends: flush's. */
  submit(overrides: Overrides): Promise<SettingsFlush> {
    this.pending = overrides
    return this.flush()
  }

  /**
   * Sends what waits (the last set given, even if empty). A refusal for good
   * drops it; any other failure leaves it waiting. A flush already sending
   * answers for the set that follows it too.
   */
  flush(): Promise<SettingsFlush> {
    this.running ??= this.run().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async run(): Promise<SettingsFlush> {
    let refusal: SettingsRefusal | null = null
    while (this.pending !== null) {
      const sending = this.pending
      refusal = null
      try {
        await this.send(sending)
      } catch (error) {
        if (!refusedForGood(error)) return { unsaved: true, refusal: null }
        refusal = {
          field: error instanceof ApiError ? error.field : null,
          error: reasonOf(error),
        }
      }
      // A set given meanwhile stays to be sent; this one is done
      if (this.pending === sending) this.pending = null
    }
    return { unsaved: false, refusal }
  }
}
