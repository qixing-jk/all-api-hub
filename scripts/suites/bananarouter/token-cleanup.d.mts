export function withBananarouterTokenCleanup<T>(options: {
  readTokens: () => Promise<Array<{ id: number; name: string }>>
  deleteToken: (id: number) => Promise<void>
  cleanupTimeoutMs?: number
  pollIntervalMs?: number
  run: (scope: {
    baselineIds: number[]
    ownedTokenIds: Set<number>
    ownedTokenNames: Set<string>
    pendingTokenNames: Set<string>
  }) => Promise<T>
}): Promise<T>
