import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { MANAGED_RESOURCE_FAILURE_CODES } from "~/services/apiAdapters/contracts/managedResourceNative"
import { readApiCredentialProfilesConfig } from "~/services/apiCredentialProfiles/storage/configReader"
import { listAllCliProxyApiProviders } from "~/services/apiService/cliProxyApi"
import { executeManagedSiteTokenBatchExport } from "~/services/managedSites/batchImport/tokenBatchImportExecution"
import { prepareManagedSiteTokenBatchExportPreview } from "~/services/managedSites/batchImport/tokenBatchImportPreview"
import { MANAGED_SITE_MUTATION_OUTCOMES } from "~/services/managedSites/mutations/contracts"
import { API_TYPES } from "~/services/verification/aiApiVerification/types"
import { MANAGED_SITE_TOKEN_BATCH_EXPORT_INPUT_KINDS } from "~/types/managedSiteTokenBatchExport"
import { buildApiCredentialProfile } from "~~/tests/test-utils/factories"

vi.mock(
  "~/services/managedSites/configuration/runtimeConfig",
  async (original) => ({
    ...(await original<object>()),
    getCurrentManagedSiteRuntimeConfig: async () => ({
      siteType: SITE_TYPES.CLI_PROXY_API,
      config: {
        baseUrl: "https://gateway.invalid",
        adminToken: "fixture-admin",
      },
    }),
  }),
)
vi.mock("~/services/apiService/cliProxyApi", async (original) => ({
  ...(await original<object>()),
  listAllCliProxyApiProviders: vi.fn(async () => []),
}))

const { submit } = vi.hoisted(() => ({ submit: vi.fn() }))
vi.mock(
  "~/services/apiAdapters/managedResources/channelImport",
  async (original) => ({
    ...(await original<object>()),
    openNativeManagedChannelImportSession: async () => ({
      submit,
      reconcile: vi.fn(),
    }),
  }),
)
vi.mock(
  "~/services/apiCredentialProfiles/storage/configReader",
  async (original) => ({
    ...(await original<object>()),
    readApiCredentialProfilesConfig: vi.fn(),
  }),
)

const source = {
  kind: MANAGED_SITE_TOKEN_BATCH_EXPORT_INPUT_KINDS.CREDENTIAL,
  id: "profile-one",
  name: "Research",
  apiKey: "sk-research",
  baseUrl: "https://example.invalid/team/v1/messages",
  apiType: API_TYPES.ANTHROPIC,
  apiTypeLabel: "Anthropic",
} as const

describe("managed gateway batch import from the credential library", () => {
  it("previews a saved credential with its explicit API type and path without an account", async () => {
    const preview = await prepareManagedSiteTokenBatchExportPreview({
      items: [source],
    })
    expect(preview).toMatchObject({
      intent: { source: "manual-selection", verification: "complete" },
      readyCount: 1,
      items: [
        {
          id: "profile-one",
          draft: {
            name: "Research (auto)",
            type: "claude-api-key",
            base_url: "https://example.invalid/team",
            key: "sk-research",
          },
        },
      ],
    })
    expect(listAllCliProxyApiProviders).toHaveBeenCalled()
  })

  it.each([
    ["deletion", []],
    [
      "key rotation",
      [buildApiCredentialProfile({ ...source, apiKey: "sk-new" })],
    ],
    [
      "endpoint change",
      [
        buildApiCredentialProfile({
          ...source,
          baseUrl: "https://example.invalid/team",
        }),
      ],
    ],
    [
      "protocol change",
      [buildApiCredentialProfile({ ...source, apiType: API_TYPES.OPENAI })],
    ],
  ] as const)(
    "rejects the approved draft after %s even before the UI receives the storage change",
    async (_, profiles) => {
      const preview = await prepareManagedSiteTokenBatchExportPreview({
        items: [source],
      })
      vi.mocked(readApiCredentialProfilesConfig).mockResolvedValueOnce({
        version: 1,
        profiles: [...profiles],
        links: [],
        linkTombstones: [],
        lastUpdated: 2,
      })
      await expect(
        executeManagedSiteTokenBatchExport({
          preview,
          selectedItemIds: [source.id],
        }),
      ).rejects.toMatchObject({
        failure: { code: MANAGED_RESOURCE_FAILURE_CODES.ResourceChanged },
      })
      expect(submit).not.toHaveBeenCalled()
    },
  )

  it("does not dispatch more drafts after the credential session is invalidated", async () => {
    const items = [source, { ...source, id: "other", apiKey: "sk-other" }]
    const preview = await prepareManagedSiteTokenBatchExportPreview({ items })
    vi.mocked(readApiCredentialProfilesConfig).mockResolvedValueOnce({
      version: 1,
      profiles: items.map((item) => buildApiCredentialProfile(item)),
      links: [],
      linkTombstones: [],
      lastUpdated: 2,
    })
    const session = new AbortController()
    submit.mockImplementationOnce(async () => {
      session.abort()
      return {
        outcome: MANAGED_SITE_MUTATION_OUTCOMES.Rejected,
        diagnostic: { message: "rejected" },
      }
    })
    await expect(
      executeManagedSiteTokenBatchExport({
        preview,
        selectedItemIds: items.map((item) => item.id),
        credentialSessionSignal: session.signal,
      }),
    ).rejects.toMatchObject({
      failure: { code: MANAGED_RESOURCE_FAILURE_CODES.ResourceChanged },
    })
    expect(submit).toHaveBeenCalledTimes(1)
  })
})
