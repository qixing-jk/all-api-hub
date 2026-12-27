/** Owns acceptance of async runs, key-input callbacks and cancellable key creation. */
export class AccountPostSaveSession {
  private autoConfigGeneration = 0
  private nextInputSession = 0
  private inputSession: number | null = null
  private creation: AbortController | null = null

  get autoConfigRun() {
    return this.autoConfigGeneration
  }

  get keyInputSession() {
    return this.inputSession
  }

  invalidateAutoConfig() {
    this.autoConfigGeneration += 1
  }

  beginAutoConfig() {
    this.invalidateAutoConfig()
    return this.autoConfigGeneration
  }

  acceptsAutoConfig(run: number) {
    return run === this.autoConfigGeneration
  }

  openKeyInput() {
    this.inputSession = ++this.nextInputSession
    return this.inputSession
  }
  invalidateKeyInput() {
    this.inputSession = null
  }
  acceptsKeyInput(session: number | null) {
    return session !== null && session === this.inputSession
  }
  beginCreation() {
    this.creation?.abort()
    this.creation = new AbortController()
    return this.creation.signal
  }
  clear() {
    this.invalidateAutoConfig()
    this.invalidateKeyInput()
    this.creation?.abort()
    this.creation = null
  }
}
