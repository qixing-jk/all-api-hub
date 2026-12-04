import { type spawn } from "node:child_process"
import { EventEmitter } from "node:events"
import { PassThrough } from "node:stream"
import { afterEach, describe, expect, it, vi } from "vitest"

import { launchWindowsHelper } from "../../scripts/windows-wxt-launch.mjs"

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe("Windows WXT helper launch", () => {
  it("waits for helper output to close after exit before reading the PID", async () => {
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
    helper.emit("exit", 0)
    stdout.write("12345\n")
    helper.emit("close", 0)

    await expect(launch).resolves.toBe(12345)
    expect(closeEmitted).toBe(true)
    expect(stdout.destroyed).toBe(true)
    expect(stderr.destroyed).toBe(true)
  })

  it("bounds the wait when helper output closes after the timeout", async () => {
    vi.useFakeTimers()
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
    setTimeout(() => helper.emit("close", 0), 2500)

    helper.emit("exit", 0)
    stdout.write("12345\n")
    await vi.advanceTimersByTimeAsync(1000)

    await expect(launch).resolves.toBe(12345)
    expect(closeEmitted).toBe(false)
    expect(stdout.destroyed).toBe(true)
    expect(stderr.destroyed).toBe(true)
    await vi.advanceTimersByTimeAsync(1500)
    expect(closeEmitted).toBe(true)
  })

  it("rejects a partial PID when the drain timeout expires", async () => {
    vi.useFakeTimers()
    const stdout = new PassThrough()
    const stderr = new PassThrough()
    const helper = Object.assign(new EventEmitter(), {
      stdout,
      stderr,
      unref: () => {},
    })
    const fakeSpawn = (() => helper) as unknown as typeof spawn
    const launch = launchWindowsHelper(
      "pwsh",
      ["-NoProfile", "-Command", "Start-Process"],
      fakeSpawn,
    )
    const rejection = expect(launch).rejects.toThrow(
      "complete child process ID",
    )
    setTimeout(() => helper.emit("close", 0), 2500)

    helper.emit("exit", 0)
    stdout.write("123")
    await vi.advanceTimersByTimeAsync(1000)

    await rejection
    expect(stdout.destroyed).toBe(true)
    expect(stderr.destroyed).toBe(true)
  })
})
