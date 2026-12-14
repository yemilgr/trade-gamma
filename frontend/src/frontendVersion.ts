// Whether this page runs older code than the frontend's. A page left without
// hot reload saves the kept state back without what it doesn't know of, over
// what an up-to-date one saved: it reloads instead

export class VersionWatch {
  private first: string | null = null
  private stale = false

  /** Hears the frontend's version the backend says: the first one is taken as
   * this page's own. True from the first different one on. */
  outdated(version: string | undefined): boolean {
    if (version !== undefined) {
      this.first ??= version
      if (version !== this.first) this.stale = true
    }
    return this.stale
  }
}
