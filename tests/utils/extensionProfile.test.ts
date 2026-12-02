import type { Dirent, Stats } from "node:fs"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { removeTemporaryExtensionProfile } from "~~/e2e/utils/extensionProfile"
import { createDeferred } from "~~/tests/test-utils/deferred"

const profileFileSystem: {
  lstat: (file: string) => Promise<Pick<Stats, "isDirectory">>
  readdir: (
    directory: string,
    options: { withFileTypes: true },
  ) => Promise<Pick<Dirent, "name" | "isDirectory">[]>
} = fs

describe("removeTemporaryExtensionProfile", () => {
  const profileDir = "/tmp/extension-profile"
  const defaultDir = path.join(profileDir, "Default")
  const lockfile = path.join(defaultDir, "lockfile")
  const sibling = path.join(defaultDir, "history")
  const fileLock = Object.assign(new Error("Profile lock is held"), {
    code: "EBUSY",
    path: lockfile,
  })

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] })
    vi.spyOn(profileFileSystem, "lstat").mockResolvedValue({
      isDirectory: () => true,
    })
    vi.spyOn(profileFileSystem, "readdir").mockImplementation(async (dir) =>
      dir === profileDir
        ? [{ name: "Default", isDirectory: () => true }]
        : [
            { name: "lockfile", isDirectory: () => false },
            { name: "history", isDirectory: () => false },
          ],
    )
    vi.spyOn(fs, "rmdir").mockResolvedValue(undefined)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it("waits for the previous attempt's sibling deletion before retrying", async () => {
    const pendingSibling = createDeferred<void>()
    const remove = vi.spyOn(fs, "rm").mockImplementation(async (file) => {
      if (file !== sibling) throw fileLock
      await pendingSibling.promise
    })

    const cleanup = removeTemporaryExtensionProfile(profileDir).catch(
      (error: unknown) => error,
    )
    await vi.advanceTimersByTimeAsync(500)
    expect(profileFileSystem.lstat).toHaveBeenCalledOnce()
    expect(remove.mock.calls.map(([file]) => file)).toEqual([lockfile, sibling])

    remove.mockResolvedValue(undefined)
    pendingSibling.resolve()
    await vi.advanceTimersByTimeAsync(499)
    expect(profileFileSystem.lstat).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1)
    expect(await cleanup).toBeUndefined()
    expect(profileFileSystem.lstat).toHaveBeenCalledTimes(2)
    expect(fs.rmdir).toHaveBeenLastCalledWith(profileDir)
  })

  it("drains the last attempt's sibling deletion before reporting a persistent lock", async () => {
    const pendingSibling = createDeferred<void>()
    let siblingRemovals = 0
    vi.spyOn(fs, "rm").mockImplementation(async (file) => {
      if (file !== sibling) throw fileLock
      siblingRemovals += 1
      if (siblingRemovals === 11) await pendingSibling.promise
    })
    let failure: unknown
    const cleanup = removeTemporaryExtensionProfile(profileDir).catch(
      (error: unknown) => {
        failure = error
      },
    )

    await vi.advanceTimersByTimeAsync(5_000)
    expect(profileFileSystem.lstat).toHaveBeenCalledTimes(11)
    expect(siblingRemovals).toBe(11)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(failure).toBeUndefined()

    pendingSibling.resolve()
    await cleanup
    expect(failure).toBe(fileLock)
    expect(profileFileSystem.lstat).toHaveBeenCalledTimes(11)
    expect(fs.rmdir).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it("does not start a retry if the pending sibling uses up the budget", async () => {
    const pendingSibling = createDeferred<void>()
    vi.spyOn(fs, "rm").mockImplementation(async (file) => {
      if (file !== sibling) throw fileLock
      await pendingSibling.promise
    })
    const cleanup = removeTemporaryExtensionProfile(profileDir).catch(
      (error: unknown) => error,
    )

    await vi.advanceTimersByTimeAsync(5_501)
    pendingSibling.resolve()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(await cleanup).toBe(fileLock)
    expect(profileFileSystem.lstat).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it("stops queued sibling deletions at the deadline and drains active deletions", async () => {
    const firstDeletions = createDeferred<void>()
    const lastDeletion = createDeferred<void>()
    const filenames = ["a", "b", "c", "d", "queued"]
    vi.mocked(profileFileSystem.readdir).mockResolvedValueOnce([
      ...filenames.map((name) => ({ name, isDirectory: () => false })),
      { name: "queued-directory", isDirectory: () => true },
    ])
    vi.mocked(profileFileSystem.readdir).mockResolvedValueOnce([])
    const remove = vi.spyOn(fs, "rm").mockImplementation(async (file) => {
      await (file === path.join(profileDir, "d")
        ? lastDeletion.promise
        : firstDeletions.promise)
    })
    let settled = false
    const cleanup = removeTemporaryExtensionProfile(profileDir)
      .catch((error: unknown) => error)
      .finally(() => {
        settled = true
      })

    await vi.advanceTimersByTimeAsync(5_500)
    expect(remove).toHaveBeenCalledTimes(4)
    firstDeletions.resolve()
    await vi.advanceTimersByTimeAsync(0)
    const callsBeforeDrain = remove.mock.calls.length
    const settledBeforeDrain = settled
    lastDeletion.resolve()

    const result = await cleanup
    expect(callsBeforeDrain).toBe(4)
    expect(settledBeforeDrain).toBe(false)
    expect(remove).toHaveBeenCalledTimes(4)
    expect(profileFileSystem.readdir).toHaveBeenCalledOnce()
    expect(fs.rmdir).not.toHaveBeenCalled()
    expect(result).toMatchObject({ code: "ETIMEDOUT" })
  })

  it.each([
    { state: "empty", entries: [] },
    {
      state: "nonempty",
      entries: [{ name: "cache", isDirectory: () => false }],
    },
  ])(
    "leaves the $state nested directory alone when its listing settles at the deadline",
    async ({ entries }) => {
      const listing = createDeferred<typeof entries>()
      vi.mocked(profileFileSystem.readdir)
        .mockResolvedValueOnce([{ name: "Default", isDirectory: () => true }])
        .mockReturnValueOnce(listing.promise)
      const remove = vi.spyOn(fs, "rm").mockResolvedValue(undefined)
      const cleanup = removeTemporaryExtensionProfile(profileDir).catch(
        (error: unknown) => error,
      )

      await vi.advanceTimersByTimeAsync(5_500)
      expect(profileFileSystem.readdir).toHaveBeenLastCalledWith(defaultDir, {
        withFileTypes: true,
      })
      listing.resolve(entries)

      const result = await cleanup
      expect(remove).not.toHaveBeenCalled()
      expect(fs.rmdir).not.toHaveBeenCalled()
      expect(result).toMatchObject({ code: "ETIMEDOUT" })
    },
  )

  it("reports other filesystem errors without retrying", async () => {
    const permissionError = Object.assign(new Error("Profile access denied"), {
      code: "EACCES",
    })
    vi.spyOn(fs, "rm").mockRejectedValue(permissionError)

    await expect(removeTemporaryExtensionProfile(profileDir)).rejects.toBe(
      permissionError,
    )
    expect(profileFileSystem.lstat).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
})

it("removes a nested profile without traversing directory links", async () => {
  const testDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "extension-profile-test-"),
  )
  try {
    const profileDir = path.join(testDir, "profile")
    const nested = path.join(profileDir, "Default", "Cache")
    const target = path.join(testDir, "outside-profile")
    await fs.mkdir(nested, { recursive: true })
    await fs.mkdir(target)
    await fs.writeFile(path.join(nested, "entry"), "cache content")
    const outsideFile = path.join(target, "keep")
    await fs.writeFile(outsideFile, "outside profile")
    await fs.symlink(target, path.join(profileDir, "link"), "junction")

    await removeTemporaryExtensionProfile(profileDir)
    await expect(fs.lstat(profileDir)).rejects.toMatchObject({ code: "ENOENT" })
    await expect(fs.readFile(outsideFile, "utf8")).resolves.toBe(
      "outside profile",
    )
    await expect(
      removeTemporaryExtensionProfile(profileDir),
    ).resolves.toBeUndefined()
  } finally {
    await fs.rm(testDir, { recursive: true, force: true })
  }
})
