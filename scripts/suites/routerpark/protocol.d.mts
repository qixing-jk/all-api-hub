import type { Page } from "@playwright/test"

export function runRouterParkProbe(options: {
  site: Pick<Page, "evaluate">
  evidenceDir?: string
}): Promise<{
  balanceCents: number
  balanceUsd: string
  keyCount: number
  modelIds: string[]
  announcements: number
}>
