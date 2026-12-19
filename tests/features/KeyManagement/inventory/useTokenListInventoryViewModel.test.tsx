import { expect, it, onTestFinished, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { DEEPLINK_EXPORT_TARGETS } from "~/features/CredentialExport/DeeplinkExportDialog"
import { useTokenListInventoryViewModel } from "~/features/KeyManagement/inventory/useTokenListInventoryViewModel"
import { apiCredentialProfileLinks } from "~/services/apiCredentialProfiles/links"
import { resolveCredentialExport } from "~/services/integrations/credentialExport"
import {
  buildApiCredentialProfile,
  buildDisplaySiteData,
} from "~~/tests/test-utils/factories"
import { act, renderHook } from "~~/tests/test-utils/render"

it.each(Object.values(DEEPLINK_EXPORT_TARGETS))(
  "pairs a readable native row's linked key with its gateway for %s discovery and export",
  async (target) => {
    const account = buildDisplaySiteData({
      siteType: SITE_TYPES.QULINK,
      baseUrl: "https://qulink.cyou",
    })
    const row = {
      kind: "account-key-resource",
      rowKey: "studio",
      accountId: account.id,
      accountName: account.name,
      scopeName: "Account",
      facts: {
        ref: {
          siteType: account.siteType,
          accountId: account.id,
          scopeKey: "account",
          resourceId: "free:2",
        },
        displayName: "Studio",
        maskedLabel: "sk-****",
        status: "enabled",
        fields: [],
        actions: { canUpdate: true, canDelete: true },
        runtimeKey: {
          secretAvailable: true,
          modelAccess: {
            groups: null,
            allowedModelIds: null,
            suggestedModelIds: [],
          },
        },
      },
    } as const
    const profile = buildApiCredentialProfile({
      apiKey: "sk-other",
      baseUrl: "https://other.example/v1",
    })
    const link = {
      id: "link",
      profileId: profile.id,
      state: "active",
      linkedBy: "user",
      createdAt: 1,
      updatedAt: 1,
      locator: { source: "account_key_resource", ref: row.facts.ref },
    } as const
    const resolve = vi
      .spyOn(apiCredentialProfileLinks, "resolve")
      .mockResolvedValue({ status: "resolved", link, profile })
    onTestFinished(() => resolve.mockRestore())
    const inputs = {
      entries: [],
      filteredEntries: [],
      isLoading: false,
      nativeRows: [row],
      displayData: [account],
      selectedAccount: account.id,
      getCredentialProfileForLocator: () => profile,
    }
    const { result } = renderHook(
      () => useTokenListInventoryViewModel(inputs),
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const { entry } = result.current.getNativeRowContext(row)!
    act(() =>
      result.current.openDeeplinkExport(target, entry.runtimeKey, account),
    )
    const { source } = result.current.currentDeeplinkExportRequest!
    expect(source.baseUrl).toBe("https://other.example")
    await expect(source.resolveApiKey("automatic")).resolves.toBe("sk-other")
    expect(resolve).toHaveBeenCalledWith(link.locator)
    await expect(resolveCredentialExport(source)).resolves.toMatchObject({
      apiKey: "sk-other",
      baseUrl: "https://other.example",
    })
    resolve.mockResolvedValueOnce({
      status: "resolved",
      link,
      profile: { ...profile, apiKey: "sk-rotated" },
    })
    await expect(resolveCredentialExport(source)).rejects.toThrow()
    resolve.mockResolvedValueOnce({ status: "not-found" })
    await expect(source.resolveApiKey("automatic")).rejects.toThrow()
  },
)
