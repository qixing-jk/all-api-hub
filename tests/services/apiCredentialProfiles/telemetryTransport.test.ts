import { beforeEach, describe, expect, it, vi } from "vitest"

import { fetchTelemetryJson } from "~/services/apiCredentialProfiles/telemetry/transport"

const { mockFetchApiResponse } = vi.hoisted(() => ({
  mockFetchApiResponse: vi.fn(),
}))

vi.mock("~/services/apiTransport/request", () => ({
  fetchApiResponse: mockFetchApiResponse,
}))

function response(overrides: Record<string, unknown>) {
  return {
    ok: true,
    status: 200,
    headers: {},
    body: {},
    ...overrides,
  }
}

describe("fetchTelemetryJson retry-after", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("records the server cooldown on a 429 so the scheduler can wait it out", async () => {
    mockFetchApiResponse.mockResolvedValue(
      response({
        ok: false,
        status: 429,
        headers: { "retry-after": "120" },
      }),
    )

    await expect(
      fetchTelemetryJson({
        baseUrl: "https://relay.example.invalid",
        endpoint: "/usage",
      }),
    ).rejects.toMatchObject({
      endpoint: "/usage",
      retryAfterMs: 120_000,
      message: "请求失败: 429",
    })
  })

  it("records an HTTP-date retry-after as a delay in seconds", async () => {
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000)
    const date = new Date(1_700_000_090_000).toUTCString()
    mockFetchApiResponse.mockResolvedValue(
      response({ ok: false, status: 503, headers: { "retry-after": date } }),
    )

    await expect(
      fetchTelemetryJson({
        baseUrl: "https://relay.example.invalid",
        endpoint: "/usage",
      }),
    ).rejects.toMatchObject({ retryAfterMs: 90_000 })
    nowSpy.mockRestore()
  })

  it("leaves ordinary failures unchanged", async () => {
    mockFetchApiResponse.mockResolvedValue(
      response({ ok: false, status: 500, headers: { "retry-after": "120" } }),
    )

    const error = await fetchTelemetryJson({
      baseUrl: "https://relay.example.invalid",
      endpoint: "/usage",
    }).catch((e) => e)

    expect(error.message).toBe("请求失败: 500")
    expect(error.retryAfterMs).toBe(undefined)
  })

  it("omits the cooldown when the 429 has no usable retry-after", async () => {
    mockFetchApiResponse.mockResolvedValue(
      response({ ok: false, status: 429, headers: {} }),
    )

    const error = await fetchTelemetryJson({
      baseUrl: "https://relay.example.invalid",
      endpoint: "/usage",
    }).catch((e) => e)

    expect(error.message).toBe("请求失败: 429")
    expect(error.retryAfterMs).toBe(undefined)
  })
})
