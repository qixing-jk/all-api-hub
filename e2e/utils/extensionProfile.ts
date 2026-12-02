import fs from "node:fs/promises"
import path from "node:path"

import { sleep } from "~/utils/core/async"
import { mapWithConcurrency } from "~/utils/core/mapWithConcurrency"

const profileCleanupRetryableErrors = new Set([
  "EBUSY",
  "EMFILE",
  "ENFILE",
  "ENOTEMPTY",
  "EPERM",
])

function assertCleanupTimeRemaining(deadline: number) {
  if (performance.now() >= deadline) {
    throw Object.assign(
      new Error("Timed out removing temporary extension profile"),
      {
        code: "ETIMEDOUT",
      },
    )
  }
}

async function removeProfileEntry(
  entryPath: string,
  isDirectory: boolean,
  deadline: number,
) {
  assertCleanupTimeRemaining(deadline)
  if (!isDirectory) {
    await fs.rm(entryPath, { force: true, recursive: false })
    return
  }

  try {
    const entries = await fs.readdir(entryPath, { withFileTypes: true })
    const entryErrors: unknown[] = []

    // Keep cleaning siblings within the budget even if one entry is locked.
    await mapWithConcurrency(entries, 4, async (entry) => {
      try {
        await removeProfileEntry(
          path.join(entryPath, entry.name),
          entry.isDirectory(),
          deadline,
        )
      } catch (error) {
        // Stop dispatching queued entries and let the mapper drain active work.
        if (performance.now() >= deadline) throw entryErrors[0] ?? error
        if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") {
          entryErrors.push(error)
        }
      }
    })
    if (entryErrors.length > 0) {
      throw entryErrors[0]
    }

    assertCleanupTimeRemaining(deadline)
    await fs.rmdir(entryPath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") {
      throw error
    }
  }
}

/** Remove the temporary profile of an extension browser launch attempt. */
export async function removeTemporaryExtensionProfile(userDataDir: string) {
  const maxRetries = 10
  const retryDelayMs = 500
  const deadline = performance.now() + 5_500

  for (let retries = 0; ; retries += 1) {
    try {
      const stat = await fs.lstat(userDataDir)
      await removeProfileEntry(userDataDir, stat.isDirectory(), deadline)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      if (code === "ENOENT") return

      const remainingMs = deadline - performance.now()
      if (
        !code ||
        !profileCleanupRetryableErrors.has(code) ||
        retries === maxRetries ||
        remainingMs <= 0
      ) {
        throw error
      }
      await sleep(Math.min(retryDelayMs, remainingMs))
      if (performance.now() >= deadline) throw error
    }
  }
}
