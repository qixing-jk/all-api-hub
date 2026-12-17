import userEvent from "@testing-library/user-event"
import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { useModelKeyDialog } from "~/features/ModelList/keySelection/hooks/useModelKeyDialog"
import { apiCredentialProfilesStorage } from "~/services/apiCredentialProfiles/storage/profiles"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { AuthTypeEnum } from "~/types"
import { API_CREDENTIAL_PROFILES_CONFIG_VERSION } from "~/types/apiCredentialProfiles"
import {
  buildApiCredentialProfile,
  buildDisplaySiteData,
} from "~~/tests/test-utils/factories"
import { act, renderHook, waitFor } from "~~/tests/test-utils/render"

afterEach(() => {
  vi.restoreAllMocks()
})

it("only offers a provider-hidden Qulink key for copying with an exact active local link", async () => {
  const account = buildDisplaySiteData({
    siteType: SITE_TYPES.QULINK,
    baseUrl: "https://qulink.cyou",
    authType: AuthTypeEnum.Cookie,
  })
  const key = {
    id: "free:1",
    name: "Archive",
    asset: "free",
    enabled: true,
    models: ["gpt-5.6"],
    secretAvailable: false,
  }
  const payload = vi
    .spyOn(newApiFamilyRequests, "payload")
    .mockResolvedValue({ keys: [key], micro_per_point: 1000000 })
  const profile = buildApiCredentialProfile({ apiKey: "sk-local-fixture" })
  const ref = {
    accountId: account.id,
    siteType: account.siteType,
    scopeKey: "account",
    resourceId: "free:2",
  }
  vi.spyOn(apiCredentialProfilesStorage, "getConfig").mockResolvedValue({
    version: API_CREDENTIAL_PROFILES_CONFIG_VERSION,
    profiles: [profile],
    links: [
      {
        id: "link",
        state: "active",
        linkedBy: "user",
        profileId: profile.id,
        locator: { source: "account_key_resource", ref },
        createdAt: 1,
        updatedAt: 1,
      },
    ],
    linkTombstones: [],
    lastUpdated: 1,
  })
  userEvent.setup()
  const write = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockResolvedValue(undefined)
  const { result } = renderHook(() =>
    useModelKeyDialog({ isOpen: true, account, modelId: "gpt-5.6" }),
  )
  await waitFor(() => expect(result.current.runtimeKeys).toHaveLength(1))
  expect(result.current.compatibleRuntimeKeys).toHaveLength(0)
  await act(() => result.current.copySelectedKey())
  expect(write).not.toHaveBeenCalled()

  ref.resourceId = key.id
  const secret = profile.apiKey
  profile.apiKey = "sk-••••text"
  await act(async () => {
    await result.current.fetchRuntimeKeys()
  })
  expect(result.current.compatibleRuntimeKeys).toHaveLength(0)
  profile.apiKey = secret
  await act(async () => {
    await result.current.fetchRuntimeKeys()
  })
  expect(result.current.selectedRuntimeKey).toMatchObject({
    secret: "",
    label: key.name,
  })
  await act(() => result.current.copySelectedKey())
  expect(write).toHaveBeenCalledWith(profile.apiKey)
  ref.scopeKey = "different"
  await act(() => result.current.copySelectedKey())
  expect(write).toHaveBeenCalledTimes(1)
  expect(payload).toHaveBeenCalledTimes(3)
})
