import { chromium } from "@playwright/test"
import { expect, it, vi } from "vitest"

// @ts-expect-error The Node runner has no TypeScript declarations.
import { verifyAccount } from "~~/scripts/dev-bridge/run-account.mjs"

const discard = "--proxy-server=http://127.0.0.1:1"
const loopback = "--proxy-bypass-list=<-loopback>"

it.each([
  { mode: "offline", options: {}, expected: [discard, loopback] },
  {
    mode: "offline even with a programmatic network flag",
    options: { allowNetwork: true },
    expected: [discard, loopback],
  },
  {
    mode: "site only",
    options: { runCheckin: true, preserveLogin: true },
    expected: [discard, loopback + ";https://site.invalid:443"],
  },
  {
    mode: "normal network",
    options: { runCheckin: true, preserveLogin: true, allowNetwork: true },
    expected: [],
  },
])(
  "starts offline with the $mode proxy policy",
  async ({ options, expected }) => {
    const stop = new Error("Stop before loading the extension")
    const launch = vi
      .spyOn(chromium, "launchPersistentContext")
      .mockRejectedValue(stop)
    const report = {}
    try {
      await expect(
        verifyAccount(
          { site_url: "https://site.invalid/panel" },
          report,
          options,
        ),
      ).rejects.toBe(stop)
      const config = launch.mock.calls[0]?.[1]
      expect(config?.offline).toBe(true)
      expect(config?.args?.filter((arg) => arg.startsWith("--proxy-"))).toEqual(
        expected,
      )
      expect(report).toMatchObject({ profileRemoved: true })
    } finally {
      launch.mockRestore()
    }
  },
)
