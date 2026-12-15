export function withBananarouterTokenCleanup<T>(options: {
  readTokens: (
    remainingMs?: () => number,
  ) => Promise<Array<{ id: number; name: string }>>
  deleteToken: (id: number, timeoutMs: number) => Promise<void>
  cleanupTimeoutMs?: number
  pollIntervalMs?: number
  run: (scope: {
    baselineIds: number[]
    ownedTokenIds: Set<number>
    ownedTokenNames: Set<string>
    pendingTokenNames: Set<string>
  }) => Promise<T>
}): Promise<T>

export function readBananarouterTokens(
  get: (endpoint: string, timeout?: number) => Promise<unknown>,
  remainingMs?: () => number,
): Promise<{ id: number; name: string }[]>
