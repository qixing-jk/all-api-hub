import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  readSub2ApiBrowserToken,
  SUB2API_AUTH_STORAGE_KEYS,
} from "~/services/apiService/sub2api/auth/browserSession"

function createLocalStorageMock() {
  const store = new Map<string, string>()
  return {
    clear: vi.fn(() => store.clear()),
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => store.set(key, value)),
    removeItem: vi.fn((key: string) => store.delete(key)),
  }
}

describe("readSub2ApiBrowserToken", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.stubGlobal("localStorage", createLocalStorageMock())
  })

  it("uses the earlier stored expiry and JWT exp claim", () => {
    const now = 1_700_000_000_000
    vi.spyOn(Date, "now").mockReturnValue(now)
    const token = `header.${btoa(
      JSON.stringify({ exp: Math.floor((now + 30_000) / 1000) }),
    )}.signature`
    localStorage.setItem(SUB2API_AUTH_STORAGE_KEYS.accessToken, token)
    localStorage.setItem(
      SUB2API_AUTH_STORAGE_KEYS.tokenExpiresAt,
      String(now + 60_000),
    )

    expect(readSub2ApiBrowserToken()).toEqual({
      token,
      expiresAt: now + 30_000,
    })
  })

  it("uses the JWT exp claim when the website expiry cache is missing", () => {
    const now = 1_700_000_000_000
    vi.spyOn(Date, "now").mockReturnValue(now)
    const token = `header.${btoa(
      JSON.stringify({ exp: Math.floor((now - 1_000) / 1000) }),
    )}.signature`
    localStorage.setItem(SUB2API_AUTH_STORAGE_KEYS.accessToken, token)

    expect(readSub2ApiBrowserToken()).toEqual({
      token,
      expiresAt: now - 1_000,
    })
  })
})
