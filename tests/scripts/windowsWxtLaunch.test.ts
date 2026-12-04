import { type spawn } from "node:child_process"
import { EventEmitter } from "node:events"
import { PassThrough } from "node:stream"
import { describe, expect, it } from "vitest"

import { launchWindowsHelper } from "../../scripts/windows-wxt-launch.mjs"

describe("Windows WXT helper launch", () => {
  it("releases helper pipes after exit without waiting for a delayed close event", async () => {
    const stdout = new PassThrough()
    const stderr = new PassThrough()
    const helper = Object.assign(new EventEmitter(), {
      stdout,
      stderr,
      unref: () => {},
    })
    let closeEmitted = false
    helper.on("close", () => {
      closeEmitted = true
    })
    const fakeSpawn = (() => helper) as unknown as typeof spawn
    const launch = launchWindowsHelper(
      "pwsh",
      ["-NoProfile", "-Command", "Start-Process"],
      fakeSpawn,
    )
    const delayedClose = setTimeout(() => helper.emit("close", 0), 2500)

    stdout.write("12345\n")
    helper.emit("exit", 0)

    try {
      await expect(launch).resolves.toBe(12345)
      expect(closeEmitted).toBe(false)
      expect(stdout.destroyed).toBe(true)
      expect(stderr.destroyed).toBe(true)
    } finally {
      clearTimeout(delayedClose)
    }
  })
})
