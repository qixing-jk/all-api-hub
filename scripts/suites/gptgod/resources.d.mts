import type { BrowserContext, Page, Worker } from "@playwright/test"

export function withGptGodPage<T>(page: Page, run: () => Promise<T>): Promise<T>

export interface GptGodUiOptions {
  context: BrowserContext
  extensionId: string
  serviceWorker: Worker
  evidenceDir: string
  execute?: boolean
  mutate?: boolean
  expectedUserId?: string
}

export function assertGptGodIdentity(
  userId: string | number,
  expectedUserId?: string,
): void

export type GptGodUiResult =
  | { ok: true; detail: Record<string, unknown> }
  | { skipped: true; reason: string; detail?: Record<string, unknown> }

export function withGptGodTestAccount<T>(
  options: Pick<GptGodUiOptions, "serviceWorker">,
  identity: { userId: string; email: string },
  run: (accountId: string, mode: "run-created-account") => Promise<T>,
  reporting?: { onCleanup?: (succeeded: boolean) => void },
): Promise<T>

export function withGptGodOwnedKeys<T>(options: {
  name: string
  list: () => Promise<Array<{ id: number; title: string }>>
  remove: (id: number) => Promise<void>
  onCleanup?: (succeeded: boolean) => void
  run: (ownership: {
    owned: Set<number>
    markCreateAttempt: (name?: string) => void
  }) => Promise<T>
}): Promise<T>
