export function runBananarouterProbe(options?: {
  /** Verified current target session; omit to skip account-scoped checks. */
  consoleToken?: string
}): Promise<{
  ok: boolean
  skipped?: true
  reason?: string
  userId?: string
  modelCount: number
  groupCount?: number
  shapes?: string[]
}>
