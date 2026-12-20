import type { BrowserContext } from "@playwright/test"

export function runGptGodProbe(options: {
  context: Pick<BrowserContext, "request">
  evidenceDir: string
  expectedUserId?: string
}): Promise<{ ok: true }>
