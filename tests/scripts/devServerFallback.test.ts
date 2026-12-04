import { describe, expect, it, vi } from "vitest"

import {
  canStartDevServerAfterCandidate,
  findReadyFallbackDevServer,
} from "../../scripts/cdp/dev-server-fallback.mjs"

describe("WXT fallback dev-server selection", () => {
  it.each([
    [undefined, true, true],
    [3000, false, true],
    [3000, true, false],
  ])(
    "allows another startup only when the configured port is available",
    (customPort, candidateAlive, expected) => {
      expect(canStartDevServerAfterCandidate(customPort, candidateAlive)).toBe(
        expected,
      )
    },
  )

  it("skips responsive servers whose extension output targets another URL", async () => {
    const isAlive = vi.fn(async () => true)
    const isOutputReady = vi.fn(async (url: string) => url.endsWith(":3001"))

    await expect(
      findReadyFallbackDevServer({
        ports: [3000, 3001],
        isAlive,
        isOutputReady,
      }),
    ).resolves.toEqual({
      url: "http://127.0.0.1:3001",
      port: 3001,
      origin: "http://127.0.0.1:3001",
    })
    expect(isOutputReady).toHaveBeenCalledWith("http://127.0.0.1:3000")
    expect(isOutputReady).toHaveBeenCalledWith("http://127.0.0.1:3001")
  })

  it("does not select a server until the matching extension output is ready", async () => {
    await expect(
      findReadyFallbackDevServer({
        ports: [3000],
        isAlive: async () => true,
        isOutputReady: async () => false,
      }),
    ).resolves.toBeNull()
  })
})
