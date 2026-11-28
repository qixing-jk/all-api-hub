import { describe, expect, it, vi } from "vitest"

import { runConsoleApiKeyRequest } from "~/services/apiService/consoleApiKeyCredentialRequest"
import { CONSOLE_API_KEY_CREDENTIAL_KINDS as credentialKinds } from "~/services/apiService/consoleApiKeyCredentials"
import { ApiError } from "~/services/apiTransport/errors"

describe("dual-credential read recovery", () => {
  it("does not send the companion credential after an unattributed 401", async () => {
    const rejection = new ApiError("Intermediary access denied", 401)
    rejection.unattributedMessage = true
    const execute = vi
      .fn()
      .mockRejectedValueOnce(rejection)
      .mockResolvedValue("available")
    const beforeFallback = vi.fn()
    await expect(
      runConsoleApiKeyRequest({
        credentials: { apiKey: "api-key", consoleToken: "console-token" },
        primary: credentialKinds.ApiKey,
        allowFallback: true,
        execute,
        beforeFallback,
      }),
    ).rejects.toBe(rejection)
    expect(execute).toHaveBeenCalledOnce()
    expect(beforeFallback).not.toHaveBeenCalled()
  })

  it.each([
    { method: undefined, recovers: true },
    { method: "GET", recovers: true },
    { method: "get", recovers: true },
    { method: "HEAD", recovers: true },
    { method: "head", recovers: true },
    { method: "OPTIONS", recovers: false },
    { method: "options", recovers: false },
    { method: "POST", recovers: false },
    { method: "post", recovers: false },
  ])(
    "$method recovery eligibility is $recovers",
    async ({ method, recovers }) => {
      const rejection = new ApiError("Expired credential", 401)
      const execute = vi
        .fn()
        .mockRejectedValueOnce(rejection)
        .mockResolvedValue("available")
      const beforeFallback = vi.fn()
      const result = runConsoleApiKeyRequest({
        credentials: { apiKey: "api-key", consoleToken: "console-token" },
        primary: credentialKinds.ApiKey,
        method,
        allowFallback: true,
        execute,
        beforeFallback,
      })

      if (recovers) {
        await expect(result).resolves.toEqual({
          value: "available",
          usedFallback: true,
        })
        expect(beforeFallback).toHaveBeenCalledExactlyOnceWith(
          credentialKinds.ConsoleToken,
          "console-token",
        )
        expect(execute).toHaveBeenNthCalledWith(
          2,
          credentialKinds.ConsoleToken,
          "console-token",
        )
      } else {
        await expect(result).rejects.toBe(rejection)
        expect(beforeFallback).not.toHaveBeenCalled()
      }
      expect(execute).toHaveBeenNthCalledWith(
        1,
        credentialKinds.ApiKey,
        "api-key",
      )
      expect(execute).toHaveBeenCalledTimes(recovers ? 2 : 1)
    },
  )
})
