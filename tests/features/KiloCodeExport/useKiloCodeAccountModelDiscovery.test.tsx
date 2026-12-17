import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"

import type { KiloCodeAccountExportSelection } from "~/features/KiloCodeExport/kiloCodeAccountExport"
import { useKiloCodeAccountModelDiscovery } from "~/features/KiloCodeExport/useKiloCodeAccountModelDiscovery"
import { fetchDisplayAccountRuntimeKeys } from "~/services/accounts/utils/apiServiceRequest"
import { createAccountRuntimeKeyExportSource } from "~/services/accounts/utils/credentialExport"
import { apiCredentialProfilesStorage } from "~/services/apiCredentialProfiles/storage/profiles"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { resolveCredentialExport } from "~/services/integrations/credentialExport"
import { AuthTypeEnum } from "~/types"
import { API_CREDENTIAL_PROFILES_CONFIG_VERSION } from "~/types/apiCredentialProfiles"
import {
  buildApiCredentialProfile,
  buildDisplaySiteData,
} from "~~/tests/test-utils/factories"
import { act, renderHook, waitFor } from "~~/tests/test-utils/render"

const fetchOpenAICompatibleModelIdsMock = vi.fn()

vi.mock("~/services/aiApi/openaiCompatible", () => ({
  fetchOpenAICompatibleModelIds: (...args: unknown[]) =>
    fetchOpenAICompatibleModelIdsMock(...args),
}))

function createSelection({
  baseUrl,
  tokenKey,
  accountAccessToken,
}: {
  baseUrl: string
  tokenKey: string
  accountAccessToken: string
}): KiloCodeAccountExportSelection {
  return {
    selectionId: "account-a:7",
    sourceSnapshots: [],
    credential: {
      id: "account-a:7",
      providerId: "account-a",
      providerName: "Example",
      credentialName: "Default",
      baseUrl,
      cacheKey: JSON.stringify([baseUrl, tokenKey, accountAccessToken]),
      resolveApiKey: async () => tokenKey,
    },
    providerName: "Example - Default",
    runtimeKey: {
      accountId: "account-a",
      siteName: "Example",
      baseUrl,
      tokenId: 7,
      tokenName: "Default",
      tokenKey,
    },
  }
}

describe("useKiloCodeAccountModelDiscovery", () => {
  beforeEach(() => {
    fetchOpenAICompatibleModelIdsMock.mockReset()
  })

  const account = buildDisplaySiteData({
    siteType: "qulink",
    baseUrl: "https://qulink.cyou",
    authType: AuthTypeEnum.Cookie,
  })
  const row = {
    id: "free:1",
    name: "Archive",
    asset: "free",
    enabled: true,
    models: ["model-a"],
  }

  async function readSelection() {
    const [key] = await fetchDisplayAccountRuntimeKeys(account)
    const credential = createAccountRuntimeKeyExportSource(account, key!, {
      preferCurrentSecret: true,
    })
    const selection = createSelection({
      baseUrl: credential.baseUrl,
      tokenKey: key!.secret,
      accountAccessToken: "",
    })
    return { ...selection, credential }
  }

  it("keeps Cookie discovery automatic until explicit retry or export", async () => {
    onTestFinished(() => {
      vi.restoreAllMocks()
    })
    const payload = vi
      .spyOn(newApiFamilyRequests, "payload")
      .mockImplementation(async (_request, { endpoint }) => {
        if (endpoint === "/api/points/keys")
          return { keys: [row], micro_per_point: 1000000 }
        if (endpoint === "/api/points/wallets") return { token: "preview" }
        if (endpoint === "/api/points/key-secret")
          return {
            success: true,
            data: { keyId: row.id, secret: "sk-fixture" },
          }
        throw new Error("Unexpected request")
      })
    const selected = await readSelection()
    fetchOpenAICompatibleModelIdsMock.mockResolvedValue(["model"])
    const selections = [selected]
    const { result } = renderHook(() =>
      useKiloCodeAccountModelDiscovery({ isOpen: true, selections }),
    )
    await waitFor(() =>
      expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenCalledTimes(1),
    )
    await act(async () => result.current.loadModels(selected.selectionId))
    await resolveCredentialExport(selected.credential)
    expect(
      payload.mock.calls
        .filter(
          ([, operation]) => operation.endpoint === "/api/points/key-secret",
        )
        .map(([request]) => request.protectionBypassExecution),
    ).toMatchObject([
      { kind: "automatic", feature: "key_management" },
      { kind: "user_command", command: "manage_api_keys" },
      { kind: "user_command", command: "manage_api_keys" },
    ])
  })

  it("keeps discovery and export bound to the exact linked gateway and invalidates a changed association", async () => {
    onTestFinished(() => {
      vi.restoreAllMocks()
    })
    vi.spyOn(newApiFamilyRequests, "payload").mockResolvedValue({
      keys: [{ ...row, secretAvailable: false }],
      micro_per_point: 1000000,
    })
    const profile = buildApiCredentialProfile({
      baseUrl: "https://other.example/v1",
      apiKey: "sk-other",
    })
    const link = {
      id: "test-link",
      profileId: profile.id,
      state: "active",
      linkedBy: "user",
      createdAt: 1,
      updatedAt: 1,
      locator: {
        source: "account_key_resource",
        ref: {
          accountId: account.id,
          siteType: account.siteType,
          scopeKey: "account",
          resourceId: row.id,
        },
      },
    } as const
    const config = {
      version: API_CREDENTIAL_PROFILES_CONFIG_VERSION,
      profiles: [profile],
      links: [link],
      linkTombstones: [],
      lastUpdated: 1,
    }
    vi.spyOn(apiCredentialProfilesStorage, "getConfig").mockResolvedValue(
      config,
    )
    const original = await readSelection()
    let release!: (models: string[]) => void
    fetchOpenAICompatibleModelIdsMock
      .mockReturnValueOnce(
        new Promise<string[]>((resolve) => {
          release = resolve
        }),
      )
      .mockResolvedValue(["current-model"])
    const { result, rerender } = renderHook(
      ({ selections }) =>
        useKiloCodeAccountModelDiscovery({ isOpen: true, selections }),
      { initialProps: { selections: [original] } },
    )
    await waitFor(() =>
      expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenCalledTimes(1),
    )
    expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenCalledWith({
      baseUrl: "https://other.example",
      apiKey: "sk-other",
    })
    await expect(
      resolveCredentialExport(original.credential),
    ).resolves.toMatchObject({
      baseUrl: "https://other.example",
      apiKey: "sk-other",
    })

    profile.baseUrl = account.baseUrl + "/v1"
    profile.apiKey = "sk-current"
    await expect(resolveCredentialExport(original.credential)).rejects.toThrow()
    const current = await readSelection()
    rerender({ selections: [current] })
    await waitFor(() =>
      expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenCalledTimes(2),
    )
    await act(async () => release(["stale-model"]))
    expect(result.current.v7Selections[0]?.discoveredModelIds).toEqual([
      "current-model",
    ])
    expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenLastCalledWith({
      baseUrl: account.baseUrl,
      apiKey: "sk-current",
    })
    await expect(
      resolveCredentialExport(current.credential),
    ).resolves.toMatchObject({ baseUrl: account.baseUrl, apiKey: "sk-current" })

    fetchOpenAICompatibleModelIdsMock.mockResolvedValue(["rotated-model"])
    profile.apiKey = "sk-rotated"
    await expect(current.credential.resolveApiKey()).rejects.toThrow()
    rerender({ selections: [await readSelection()] })
    await waitFor(() =>
      expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenCalledTimes(3),
    )
    expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenLastCalledWith({
      baseUrl: account.baseUrl,
      apiKey: "sk-rotated",
    })
    await waitFor(() =>
      expect(result.current.legacySelections[0]?.legacyModelId).toBe(
        "rotated-model",
      ),
    )
    config.links.length = 0
    await expect(current.credential.resolveApiKey()).rejects.toThrow()
  })

  it("reloads the same selection ID when primitive runtime source facts change and ignores the old result", async () => {
    let resolveOld: ((modelIds: string[]) => void) | undefined
    let resolveNew: ((modelIds: string[]) => void) | undefined
    const oldModels = new Promise<string[]>((resolve) => {
      resolveOld = resolve
    })
    const newModels = new Promise<string[]>((resolve) => {
      resolveNew = resolve
    })
    fetchOpenAICompatibleModelIdsMock
      .mockReturnValueOnce(oldModels)
      .mockReturnValueOnce(newModels)
    const oldSelection = createSelection({
      baseUrl: "https://old.example.invalid",
      tokenKey: "old-runtime-key",
      accountAccessToken: "old-account-token",
    })
    const newSelection = createSelection({
      baseUrl: "https://new.example.invalid",
      tokenKey: "new-runtime-key",
      accountAccessToken: "new-account-token",
    })

    const { result, rerender } = renderHook(
      ({ selections }) =>
        useKiloCodeAccountModelDiscovery({
          isOpen: true,
          selections,
        }),
      { initialProps: { selections: [oldSelection] } },
    )
    await waitFor(() => {
      expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenCalledTimes(1)
    })

    rerender({ selections: [newSelection] })
    await waitFor(() => {
      expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenCalledTimes(2)
    })
    expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenLastCalledWith({
      baseUrl: "https://new.example.invalid",
      apiKey: "new-runtime-key",
    })

    await act(async () => {
      resolveOld?.(["old-model"])
      await oldModels
    })
    expect(result.current.v7Selections[0]?.discoveredModelIds).toEqual([])

    await act(async () => {
      resolveNew?.(["new-model"])
      await newModels
    })
    await waitFor(() => {
      expect(result.current.v7Selections[0]).toMatchObject({
        baseUrl: "https://new.example.invalid",
        tokenKey: "new-runtime-key",
        discoveredModelIds: ["new-model"],
      })
    })
  })

  it("invalidates a pending generation on unmount without post-unmount errors", async () => {
    let resolveModels: ((modelIds: string[]) => void) | undefined
    const models = new Promise<string[]>((resolve) => {
      resolveModels = resolve
    })
    fetchOpenAICompatibleModelIdsMock.mockReturnValueOnce(models)
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
    const selection = createSelection({
      baseUrl: "https://api.example.invalid",
      tokenKey: "runtime-key",
      accountAccessToken: "account-token",
    })

    const selections = [selection]
    const { unmount } = renderHook(() =>
      useKiloCodeAccountModelDiscovery({
        isOpen: true,
        selections,
      }),
    )
    await waitFor(() => {
      expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenCalledTimes(1)
    })

    unmount()
    await act(async () => {
      resolveModels?.(["late-model"])
      await models
    })

    expect(consoleError).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })

  it("stores only custom provider and global-default models as manual catalog entries", async () => {
    fetchOpenAICompatibleModelIdsMock.mockResolvedValueOnce([
      "model-b",
      "model-a",
    ])
    const selection = createSelection({
      baseUrl: "https://api.example.invalid",
      tokenKey: "runtime-key",
      accountAccessToken: "account-token",
    })

    const { result } = renderHook(() =>
      useKiloCodeAccountModelDiscovery({
        isOpen: true,
        selections: [selection],
      }),
    )
    await waitFor(() => {
      expect(result.current.preparedCatalog?.providers[0]?.modelIds).toEqual([
        "model-a",
        "model-b",
      ])
    })
    expect(result.current.legacySelections[0]?.legacyModelId).toBe("model-a")

    act(() => {
      result.current.selectV7ManualModel(selection.selectionId, "model-b")
    })
    expect(result.current.v7Selections[0]?.manualModelId).toBeUndefined()

    act(() => {
      result.current.selectV7ManualModel(selection.selectionId, "custom/row")
    })
    expect(result.current.v7Selections[0]?.manualModelId).toBe("custom/row")

    act(() => {
      result.current.selectV7DefaultModel("custom/default")
    })
    expect(result.current.v7DefaultModel).toEqual({
      selectionId: selection.selectionId,
      modelId: "custom/default",
    })
    expect(result.current.v7Selections[0]?.manualModelId).toBe("custom/default")
  })

  it("keeps the discovered catalog when changing the V7 provider protocol", async () => {
    fetchOpenAICompatibleModelIdsMock.mockResolvedValueOnce([
      "model-b",
      "model-a",
    ])
    const selection = createSelection({
      baseUrl: "https://api.example.invalid",
      tokenKey: "runtime-key",
      accountAccessToken: "account-token",
    })

    const { result } = renderHook(() =>
      useKiloCodeAccountModelDiscovery({
        isOpen: true,
        selections: [selection],
      }),
    )

    await waitFor(() => {
      expect(result.current.v7Selections[0]?.discoveredModelIds).toEqual([
        "model-a",
        "model-b",
      ])
    })
    expect(result.current.v7Selections[0]?.protocol).toBe("openai-compatible")

    act(() => {
      result.current.selectV7Protocol(
        selection.selectionId,
        "anthropic-messages",
      )
    })

    expect(result.current.v7Selections[0]).toMatchObject({
      protocol: "anthropic-messages",
      discoveredModelIds: ["model-a", "model-b"],
    })
    expect(fetchOpenAICompatibleModelIdsMock).toHaveBeenCalledTimes(1)
  })
})
