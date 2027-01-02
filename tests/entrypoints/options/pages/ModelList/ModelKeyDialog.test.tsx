import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import ModelKeyDialog from "~/features/ModelList/keySelection"
import { useModelKeyDialog } from "~/features/ModelList/keySelection/hooks/useModelKeyDialog"
import { TOKEN_PROVISIONING_TEST_IDS } from "~/features/TokenProvisioning/testIds"
import type { AccountKeyCreationResult } from "~/services/accounts/keys/accountKeyCreation"
import {
  buildAccountKeyResourceRuntimeKeyFromFacts,
  getAccountRuntimeKeyLocator,
} from "~/services/accounts/keys/accountRuntimeKeys"
import {
  createAccountKeyResourceCreatedRuntimeSecret,
  createUnattributedAccountCreatedRuntimeSecret,
} from "~/services/accounts/keys/createdRuntimeSecret"
import * as apiServiceRequest from "~/services/accounts/utils/apiServiceRequest"
import {
  AccountKeyResourceError,
  ACCOUNT_KEY_DEFAULT_CREATION_POLICIES as creationPolicies,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as failureCodes,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { createPointsKeyEditor } from "~/services/apiAdapters/newApi/keys/qulinkEditor"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { AuthTypeEnum } from "~/types"
import {
  buildNewApiKeyCreationResult,
  buildNewApiRuntimeKey,
} from "~~/tests/test-utils/accountKeyFixtures"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from "~~/tests/test-utils/render"

const {
  fetchAccountTokensMock,
  createKeyMock,
  prepareCreationMock,
  toastSuccessMock,
  toastErrorMock,
  resolveDisplayAccountRuntimeKeySecretMock,
  openKeysPageMock,
  startProductAnalyticsActionMock,
  completeProductAnalyticsActionMock,
  trackProductAnalyticsActionStartedMock,
  createApiCredentialProfileMock,
  captureApiCredentialProfileMock,
  useProfilesMock,
  useLinksMock,
} = vi.hoisted(() => ({
  fetchAccountTokensMock: vi.fn(),
  createKeyMock: vi.fn(),
  prepareCreationMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  toastErrorMock: vi.fn(),
  resolveDisplayAccountRuntimeKeySecretMock: vi.fn(),
  openKeysPageMock: vi.fn(),
  startProductAnalyticsActionMock: vi.fn(),
  completeProductAnalyticsActionMock: vi.fn(),
  trackProductAnalyticsActionStartedMock: vi.fn(),
  createApiCredentialProfileMock: vi.fn(),
  captureApiCredentialProfileMock: vi.fn(),
  useProfilesMock: vi.fn(),
  useLinksMock: vi.fn(),
}))

vi.mock(
  "~/features/ApiCredentialProfiles/associations/useApiCredentialProfileLinks",
  () => ({
    useApiCredentialProfileLinks: useLinksMock,
  }),
)

vi.mock(
  "~/features/ApiCredentialProfiles/workspace/useApiCredentialProfiles",
  () => ({
    useApiCredentialProfiles: useProfilesMock,
  }),
)

vi.mock("~/lib/notify", () => ({
  default: {
    success: toastSuccessMock,
    error: toastErrorMock,
  },
}))

vi.mock(
  "~/services/accounts/utils/apiServiceRequest",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("~/services/accounts/utils/apiServiceRequest")
      >()
    return {
      ...original,
      fetchDisplayAccountRuntimeKeys: async (account: any) => {
        const inventory = await fetchAccountTokensMock(account)
        if (account.siteType === SITE_TYPES.SHAREDCHAT) {
          const { buildServiceCredentialRuntimeKey } =
            await import("~/services/accounts/keys/accountRuntimeKeys")
          return [buildServiceCredentialRuntimeKey(account, inventory)]
        }
        if (!Array.isArray(inventory))
          throw new AccountKeyResourceError({ code: failureCodes.Unexpected })
        if (
          account.siteType === SITE_TYPES.QULINK ||
          account.siteType === SITE_TYPES.GPTGOD
        )
          return inventory.map((facts) =>
            buildAccountKeyResourceRuntimeKeyFromFacts(account, facts),
          )
        return inventory.map((token) => buildNewApiRuntimeKey(account, token))
      },
      resolveDisplayAccountRuntimeKeySecret: (...args: any[]) =>
        resolveDisplayAccountRuntimeKeySecretMock(...args),
    }
  },
)

vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: (siteType: string) => ({
    account:
      siteType === SITE_TYPES.SHAREDCHAT
        ? {
            serviceCredential: {
              fetch: fetchAccountTokensMock,
              rotate: vi.fn(),
            },
          }
        : {
            keyResourceManagement: {
              checksModelGroups: siteType === SITE_TYPES.NEW_API,
              defaultCreation: creationPolicies.EditorDefaults,
              inventorySecretAvailability:
                siteType === SITE_TYPES.AIHUBMIX ||
                siteType === SITE_TYPES.GPTGOD
                  ? "create-response-only"
                  : "recoverable",
            },
          },
  }),
}))
vi.mock(
  "~/services/accounts/keys/accountKeyCreation",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/accounts/keys/accountKeyCreation")
    >()),
    prepareDefaultAccountKeyCreation: prepareCreationMock,
  }),
)
vi.mock("~/features/TokenProvisioning/creation/AddTokenDialog", () => ({
  default: ({
    isOpen,
    createPrefill,
  }: {
    isOpen: boolean
    createPrefill: { allowedGroups?: string[]; defaultName?: string }
  }) =>
    isOpen ? (
      <div
        data-groups={createPrefill.allowedGroups?.join(",")}
        data-name={createPrefill.defaultName}
      >
        Native key editor
      </div>
    ) : null,
}))

vi.mock("~/utils/navigation", () => ({
  openKeysPage: (...args: any[]) => openKeysPageMock(...args),
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: (...args: any[]) =>
    startProductAnalyticsActionMock(...args),
  trackProductAnalyticsActionStarted: (...args: any[]) =>
    trackProductAnalyticsActionStartedMock(...args),
}))

vi.mock("~/services/apiCredentialProfiles/links", () => ({
  apiCredentialProfileLinks: {
    capture: async (input: { profile: unknown }) => {
      captureApiCredentialProfileMock(input)
      return {
        status: "captured",
        profile: await createApiCredentialProfileMock(input.profile),
      }
    },
  },
}))

const ACCOUNT = {
  id: "acc-1",
  name: "Example",
  username: "tester",
  siteType: "new-api",
  baseUrl: "https://example.com",
  token: "token",
  userId: "1",
  authType: AuthTypeEnum.AccessToken,
  checkIn: buildCheckInConfig(),
  tagIds: ["tag-a"],
} as any

const AIHUBMIX_ACCOUNT = {
  ...ACCOUNT,
  id: "aihubmix-1",
  name: "AIHubMix",
  siteType: SITE_TYPES.AIHUBMIX,
  baseUrl: "https://aihubmix.com",
}

const pointsAccount = { ...ACCOUNT, siteType: SITE_TYPES.QULINK }
const unreadableKey = {
  ref: {
    accountId: pointsAccount.id,
    siteType: SITE_TYPES.QULINK,
    scopeKey: "account",
    resourceId: "free:1",
  },
  displayName: "Archive",
  maskedLabel: "sk-****",
  status: "enabled",
  runtimeKey: {
    secretAvailable: false,
    modelAccess: {
      groups: ["default"],
      allowedModelIds: ["gpt-4"],
      suggestedModelIds: [],
    },
  },
  fields: [],
  actions: { canUpdate: true, canDelete: true },
} satisfies NonNullable<AccountKeyCreationResult["facts"]>

const TOKEN = {
  id: 1,
  user_id: 1,
  key: "sk-test",
  status: 1,
  name: "default",
  created_time: 0,
  accessed_time: 0,
  expired_time: -1,
  remain_quota: 0,
  unlimited_quota: true,
  used_quota: 0,
  allow_ips: "",
  model_limits_enabled: false,
  model_limits: "",
  group: "",
} as any

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((nextResolve, nextReject) => {
    resolve = nextResolve
    reject = nextReject
  })

  return { promise, resolve, reject }
}

describe("ModelKeyDialog", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    fetchAccountTokensMock.mockReset()
    createKeyMock.mockReset()
    prepareCreationMock.mockReset()
    prepareCreationMock.mockResolvedValue({
      kind: "ready",
      create: createKeyMock,
    })
    toastSuccessMock.mockReset()
    toastErrorMock.mockReset()
    resolveDisplayAccountRuntimeKeySecretMock.mockReset()
    openKeysPageMock.mockReset()
    startProductAnalyticsActionMock.mockReset()
    completeProductAnalyticsActionMock.mockReset()
    trackProductAnalyticsActionStartedMock.mockReset()
    createApiCredentialProfileMock.mockReset()
    captureApiCredentialProfileMock.mockReset()
    useProfilesMock
      .mockReset()
      .mockReturnValue({ profiles: [], isLoading: false })
    useLinksMock.mockReset().mockReturnValue({ links: [], isLoading: false })
    startProductAnalyticsActionMock.mockReturnValue({
      complete: completeProductAnalyticsActionMock,
    })
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementation(
      async (_account, runtimeKey) => runtimeKey,
    )
  })

  it("opens the current account in key management", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])

    const user = userEvent.setup()

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "modelList:keyDialog.openKeyManagement",
      }),
    )

    expect(openKeysPageMock).toHaveBeenCalledWith("acc-1")
    expect(trackProductAnalyticsActionStartedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenAccountKeyManagementFromModel,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListKeyDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
  })

  it("copies selected key when exactly one compatible runtime key exists", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])

    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    await user.click(
      await screen.findByRole("button", { name: "common:actions.copyKey" }),
    )

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("sk-test")
    })
    expect(trackProductAnalyticsActionStartedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.CopySelectedModelKey,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListKeyDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
  })

  it("offers an auto-group token when its configured groups support the model", async () => {
    const user = userEvent.setup()
    fetchAccountTokensMock.mockResolvedValueOnce([
      { ...TOKEN, group: "auto", auto_groups: ["vip"] },
    ])
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)

    render(
      <ModelKeyDialog
        isOpen
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["vip"]}
      />,
    )

    await user.click(
      await screen.findByRole("button", { name: "common:actions.copyKey" }),
    )

    await waitFor(() => expect(writeText).toHaveBeenCalledWith("sk-test"))
  })

  it.each([false, true])(
    "shows known group matches before inherited candidates (reversed %s)",
    async (reversed) => {
      const user = userEvent.setup()
      const inherited = {
        ...TOKEN,
        id: 1,
        name: "Inherited auto key",
        key: "sk-auto",
        group: "auto",
        auto_groups: null,
      }
      const vip = {
        ...TOKEN,
        id: 2,
        name: "VIP key",
        key: "sk-vip",
        group: "vip",
      }
      fetchAccountTokensMock.mockResolvedValueOnce(
        reversed ? [vip, inherited] : [inherited, vip],
      )
      const writeText = vi
        .spyOn(navigator.clipboard, "writeText")
        .mockResolvedValue(undefined)

      render(
        <ModelKeyDialog
          isOpen
          onClose={() => {}}
          account={ACCOUNT}
          modelId="gpt-4"
          modelEnableGroups={["vip"]}
        />,
      )

      const select = await screen.findByRole("combobox", {
        name: "modelList:keyDialog.selectLabel",
      })
      expect(
        screen.getByRole("button", { name: "common:actions.copyKey" }),
      ).toBeDisabled()
      await user.click(select)
      expect(
        screen
          .getAllByRole("option")
          .map((option) => option.textContent?.trim()),
      ).toEqual(["VIP key · vip", "Inherited auto key"])
      await user.click(screen.getByRole("option", { name: "VIP key · vip" }))
      await user.click(
        screen.getByRole("button", { name: "common:actions.copyKey" }),
      )

      await waitFor(() => expect(writeText).toHaveBeenCalledWith("sk-vip"))
    },
  )

  it("warns before copying a GPT-GOD profile that contradicts the visible key suffix", async () => {
    const account = {
      ...ACCOUNT,
      authType: AuthTypeEnum.Cookie,
      siteType: SITE_TYPES.GPTGOD,
      baseUrl: "https://gptgod.online",
    }
    const ref = {
      accountId: account.id,
      siteType: account.siteType,
      resourceId: "123",
      scopeKey: "account",
    }
    fetchAccountTokensMock.mockResolvedValue([
      {
        ref,
        displayName: "Saved key",
        status: "enabled",
        maskedLabel: "***tail",
        keyMask: { prefix: "", suffix: "tail" },
        runtimeKey: {
          baseUrl: "https://api.gptgod.online/v1",
          modelAccess: {
            groups: null,
            allowedModelIds: null,
            suggestedModelIds: [],
          },
        },
        actions: { canDelete: true, canUpdate: true },
        displayFacts: [],
      },
    ])
    useProfilesMock.mockReturnValue({
      profiles: [{ id: "local", apiKey: "sk-wrong-secret" }],
      isLoading: false,
    })
    useLinksMock.mockReturnValue({
      links: [
        {
          id: "link",
          profileId: "local",
          state: "active",
          locator: { source: "account_key_resource", ref },
        },
      ],
      isLoading: false,
    })
    render(
      <ModelKeyDialog
        isOpen
        onClose={vi.fn()}
        account={account}
        modelId="gpt-4"
      />,
    )
    expect(
      await screen.findByText(
        "apiCredentialProfiles:association.needsConfirmation",
      ),
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "common:actions.copyKey" }),
    ).toBeDisabled()
  })

  it("lists a compatible masked key and offers copy only with an exact local link", async () => {
    const maskedToken = { ...TOKEN, key: "", name: "masked key" }
    const runtimeKey = buildNewApiRuntimeKey(AIHUBMIX_ACCOUNT, maskedToken)
    fetchAccountTokensMock.mockResolvedValue([maskedToken])
    resolveDisplayAccountRuntimeKeySecretMock.mockResolvedValue({
      ...runtimeKey,
      secret: "saved-full-key",
    })
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    const dialog = () => (
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={AIHUBMIX_ACCOUNT}
        modelId="gpt-4"
      />
    )
    const { rerender } = render(dialog())
    expect(await screen.findByText(/^masked key/)).toBeInTheDocument()
    const copy = screen.getByRole("button", { name: "common:actions.copyKey" })
    expect(copy).toBeDisabled()
    expect(
      screen.getByText("keyManagement:keyDetails.createResponseOnlySecret"),
    ).toBeInTheDocument()

    useProfilesMock.mockReturnValue({
      profiles: [{ id: "saved-profile", apiKey: "saved-full-key" }],
      isLoading: false,
    })
    useLinksMock.mockReturnValue({
      links: [
        {
          id: "exact-link",
          profileId: "saved-profile",
          state: "active",
          locator: getAccountRuntimeKeyLocator(runtimeKey),
        },
      ],
      isLoading: false,
    })
    rerender(dialog())
    expect(copy).toBeEnabled()
    await user.click(copy)
    expect(writeText).toHaveBeenCalledWith("saved-full-key")
  })

  it("shows the resolver error message when copying the selected key fails", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])
    resolveDisplayAccountRuntimeKeySecretMock.mockRejectedValueOnce(
      new Error("resolver failed"),
    )

    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    await user.click(
      await screen.findByRole("button", { name: "common:actions.copyKey" }),
    )

    await waitFor(() => {
      expect(writeText).not.toHaveBeenCalled()
      expect(toastErrorMock).toHaveBeenCalledWith("resolver failed")
    })
  })

  it("shows token groups when choosing an existing compatible key", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      { ...TOKEN, id: 1, name: "shared key", group: "default" },
      { ...TOKEN, id: 2, name: "shared key", group: "vip" },
    ])

    const user = userEvent.setup()

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default", "vip"]}
      />,
    )

    await user.click(
      await screen.findByRole("combobox", {
        name: "modelList:keyDialog.selectLabel",
      }),
    )

    expect(screen.getByText("shared key · default")).toBeInTheDocument()
    expect(screen.getByText("shared key · vip")).toBeInTheDocument()
  })

  it("distinguishes same-named keys even when one group alias matches another ID", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      { ...TOKEN, id: 1, name: "shared key", group: "default" },
      { ...TOKEN, id: 2, name: "shared key", group: "vip" },
    ])
    const user = userEvent.setup()
    render(
      <ModelKeyDialog
        isOpen
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default", "vip"]}
        groupDisplayNames={{ default: "vip" }}
      />,
    )
    await user.click(await screen.findByRole("combobox"))
    expect(
      screen.getByRole("option", { name: "shared key · vip (default)" }),
    ).toBeVisible()
    expect(
      screen.getByRole("option", { name: "shared key · vip" }),
    ).toBeVisible()
  })

  it("uses the selected ID for both automatic and custom key name hints", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([])
    prepareCreationMock.mockResolvedValueOnce({ kind: "input-required" })
    const user = userEvent.setup()
    render(
      <ModelKeyDialog
        isOpen
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["standard", "premium"]}
        groupDisplayNames={{ standard: "premium", premium: "standard" }}
      />,
    )
    await user.click(await screen.findByRole("combobox"))
    await user.click(screen.getByRole("option", { name: "standard (premium)" }))
    await user.click(
      screen.getByRole("button", { name: "modelList:keyDialog.createKey" }),
    )
    expect(await screen.findByText("Native key editor")).toHaveAttribute(
      "data-name",
      "premium group (auto)",
    )
    expect(prepareCreationMock).toHaveBeenCalledWith(
      ACCOUNT,
      expect.objectContaining({
        intent: expect.objectContaining({
          nameHint: "premium group (auto)",
          preferredGroup: "premium",
        }),
      }),
    )
  })

  it.each(["🟢".repeat(27), "route-" + "🟢".repeat(40) + "-end"])(
    "keeps Qulink default and custom name hints within the native limit for route %s",
    async (id) => {
      fetchAccountTokensMock.mockResolvedValueOnce([])
      prepareCreationMock.mockResolvedValueOnce({ kind: "input-required" })
      const user = userEvent.setup()
      render(
        <ModelKeyDialog
          isOpen
          onClose={() => {}}
          account={pointsAccount}
          modelId="gpt-4"
          modelEnableGroups={[id]}
          groupDisplayNames={{ [id]: "Alpha" }}
        />,
      )
      await user.click(
        await screen.findByRole("button", {
          name: "modelList:keyDialog.createKey",
        }),
      )
      const editorView = await screen.findByText("Native key editor")
      const { intent } = prepareCreationMock.mock.calls[0]![1]
      expect(intent.preferredGroup).toBe(id)
      expect(editorView).toHaveAttribute("data-name", intent.nameHint)
      expect([...intent.nameHint]).toHaveLength(40)
      expect(intent.nameHint).toBe(
        id.startsWith("route-")
          ? "route-" +
              "🟢".repeat(7) +
              "…" +
              "🟢".repeat(9) +
              "-end group (auto)"
          : id + " group (auto)",
      )
      const editor = createPointsKeyEditor(
        {
          maxPoints: 100,
          routes: [
            { id, asset: "free", public_code: "Alpha", models: ["gpt-4"] },
          ],
        },
        intent,
      )
      expect(editor.validate(editor.initialValues)).toEqual({ valid: true })
      expect(editor.buildCommand(editor.initialValues)).toMatchObject({
        routeChoice: id,
        name: intent.nameHint,
      })
      expect(
        editor.validate({ ...editor.initialValues, name: "🟢".repeat(41) }),
      ).toMatchObject({ valid: false })
    },
  )

  it("shows the original ID for duplicate aliases and creates in the chosen group", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([])
    prepareCreationMock.mockResolvedValueOnce({ kind: "input-required" })
    const user = userEvent.setup()
    render(
      <ModelKeyDialog
        isOpen
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default", "vip"]}
        groupDisplayNames={{ default: "Shared", vip: "Shared" }}
      />,
    )
    const picker = await screen.findByRole("combobox")
    await user.click(picker)
    expect(
      screen.getByRole("option", { name: "Shared (default)" }),
    ).toBeVisible()
    await user.click(screen.getByRole("option", { name: "Shared (vip)" }))
    expect(picker).toHaveTextContent("Shared (vip)")
    await user.click(
      screen.getByRole("button", { name: "modelList:keyDialog.createKey" }),
    )
    expect(prepareCreationMock).toHaveBeenCalledWith(
      ACCOUNT,
      expect.objectContaining({
        intent: expect.objectContaining({ preferredGroup: "vip" }),
      }),
    )
  })

  it.each([false, true])(
    "reserves literal group IDs before appending IDs to aliases (existing keys: %s)",
    async (existing) => {
      const groups = [
        "default",
        "vip (default)",
        "other",
        "one",
        "Gold  (one)",
        "two",
        "Gold\u200b (two)",
      ]
      fetchAccountTokensMock.mockResolvedValueOnce(
        existing
          ? groups.map((group, i) => ({
              ...TOKEN,
              id: i + 1,
              name: "same",
              group,
            }))
          : [],
      )
      const user = userEvent.setup()
      render(
        <ModelKeyDialog
          isOpen
          onClose={() => {}}
          account={ACCOUNT}
          modelId="gpt-4"
          modelEnableGroups={groups}
          groupDisplayNames={{
            default: "vip",
            other: "Standard",
            one: "Gold",
            two: "Gold",
          }}
        />,
      )
      await user.click(await screen.findByRole("combobox"))
      const prefix = existing ? "same · " : ""
      for (const label of [
        "default",
        "vip (default)",
        "Standard (other)",
        "one",
        "Gold (one)",
        "two",
        "Gold\u200b (two)",
      ]) {
        expect(
          screen.getByRole("option", { name: prefix + label }),
        ).toBeVisible()
      }
      if (!existing) {
        prepareCreationMock.mockResolvedValueOnce({ kind: "input-required" })
        await user.click(screen.getByRole("option", { name: "Gold (one)" }))
        await user.click(
          screen.getByRole("button", { name: "modelList:keyDialog.createKey" }),
        )
        expect(prepareCreationMock).toHaveBeenCalledWith(
          ACCOUNT,
          expect.objectContaining({
            intent: expect.objectContaining({ preferredGroup: "Gold  (one)" }),
          }),
        )
      }
    },
  )

  it("disambiguates the complete key label when an alias includes the key separator", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      { ...TOKEN, id: 1, name: "Client", group: "default", key: "sk-first" },
      {
        ...TOKEN,
        id: 2,
        name: "Client · Pro",
        group: "vip (default)",
        key: "sk-second",
      },
    ])
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    render(
      <ModelKeyDialog
        isOpen
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default", "vip (default)"]}
        groupDisplayNames={{ default: "Pro · vip" }}
      />,
    )
    await user.click(await screen.findByRole("combobox"))
    expect(
      screen.getByRole("option", { name: "Client · default" }),
    ).toBeVisible()
    await user.click(
      screen.getByRole("option", { name: "Client · Pro · vip (default)" }),
    )
    await user.click(
      screen.getByRole("button", { name: "common:actions.copyKey" }),
    )
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("sk-second"))
  })

  it("identifies keys when even their unaliased labels collide", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      { ...TOKEN, id: 31, name: "A", group: "x · y", key: "sk-first" },
      { ...TOKEN, id: 42, name: "A · x", group: "y", key: "sk-second" },
      { ...TOKEN, id: 53, name: "A · B", group: "C (x · y)" },
    ])
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    render(
      <ModelKeyDialog
        isOpen
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["x · y", "y", "C (x · y)"]}
        groupDisplayNames={{ "x · y": "B · C", "C (x · y)": "D" }}
      />,
    )
    await user.click(await screen.findByRole("combobox"))
    expect(
      screen.getByRole("option", { name: "#31 · A · B · C (x · y)" }),
    ).toBeVisible()
    await user.click(screen.getByRole("option", { name: "#42 · A · x · y" }))
    await user.click(
      screen.getByRole("button", { name: "common:actions.copyKey" }),
    )
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("sk-second"))
  })

  it("distinguishes visually identical group IDs without aliases and keeps the selected ID", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([])
    prepareCreationMock.mockResolvedValueOnce({ kind: "input-required" })
    const user = userEvent.setup()
    render(
      <ModelKeyDialog
        isOpen
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default", "de\u200bfault", "#1 · default"]}
      />,
    )
    await user.click(await screen.findByRole("combobox"))
    const labels = screen
      .getAllByRole("option")
      .map((option) => option.textContent?.replaceAll("\u200b", ""))
    expect(new Set(labels).size).toBe(3)
    await user.click(screen.getByRole("option", { name: "#2 · de\u200bfault" }))
    await user.click(
      screen.getByRole("button", { name: "modelList:keyDialog.createKey" }),
    )
    expect(prepareCreationMock).toHaveBeenCalledWith(
      ACCOUNT,
      expect.objectContaining({
        intent: expect.objectContaining({ preferredGroup: "de\u200bfault" }),
      }),
    )
  })

  it("copies the runtime key selected from multiple compatible options", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      { ...TOKEN, id: 1, key: "sk-default", name: "shared key", group: null },
      { ...TOKEN, id: 2, key: "sk-vip", name: "shared key", group: "vip" },
    ])

    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default", "vip"]}
      />,
    )

    await user.click(
      await screen.findByRole("combobox", {
        name: "modelList:keyDialog.selectLabel",
      }),
    )
    expect(screen.getByText("shared key · default")).toBeInTheDocument()

    await user.click(
      await screen.findByRole("option", { name: "shared key · vip" }),
    )
    await user.click(
      screen.getByRole("button", { name: "common:actions.copyKey" }),
    )

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("sk-vip")
    })
  })

  it("shows empty state and explicit create actions when no compatible runtime keys exist", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([])

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    expect(
      await screen.findByText("modelList:keyDialog.noCompatibleTitle"),
    ).toBeInTheDocument()

    expect(
      screen.getByRole("button", { name: "modelList:keyDialog.createKey" }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "modelList:keyDialog.createCustomKey",
      }),
    ).toBeInTheDocument()
  })

  it("filters existing keys by model support without claiming or provisioning those groups", async () => {
    const user = userEvent.setup()
    fetchAccountTokensMock.mockResolvedValueOnce([{ ...TOKEN, group: "other" }])
    prepareCreationMock.mockResolvedValueOnce({ kind: "input-required" })

    render(
      <ModelKeyDialog
        isOpen
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        compatibleGroups={["standard", "plus"]}
      />,
    )

    expect(
      await screen.findByText("modelList:keyDialog.noCompatibleTitle"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("modelList:keyDialog.createGroupAutoSelectedHint"),
    ).not.toBeInTheDocument()
    expect(
      screen.getByText("modelList:keyDialog.groupRecovery"),
    ).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", { name: "modelList:keyDialog.createKey" }),
    )
    expect(prepareCreationMock).toHaveBeenCalledWith(
      ACCOUNT,
      expect.objectContaining({
        intent: expect.objectContaining({
          preferredGroup: "default",
          allowedGroups: undefined,
          modelSupportedGroups: ["standard", "plus"],
        }),
      }),
    )
    expect(createKeyMock).not.toHaveBeenCalled()
  })

  it("shows a read-only auto-selected group when only one create group is available", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([])

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["vip"]}
      />,
    )

    expect(
      await screen.findByText("modelList:keyDialog.noCompatibleTitle"),
    ).toBeInTheDocument()

    expect(screen.getByText("vip")).toBeInTheDocument()
    expect(
      screen.getByText("modelList:keyDialog.createGroupAutoSelectedHint"),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("combobox", {
        name: "modelList:keyDialog.createGroupLabel",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "modelList:keyDialog.createKey" }),
    ).toBeInTheDocument()
  })

  const createdKey = (
    overrides: Partial<typeof TOKEN> = {},
    oneTimeSecret?: string,
  ): AccountKeyCreationResult => {
    const token = { ...TOKEN, id: 8, name: "model-key", ...overrides }
    const creation = buildNewApiKeyCreationResult(AIHUBMIX_ACCOUNT, token)
    return {
      ...creation,
      ...(oneTimeSecret
        ? {
            createdSecret: createAccountKeyResourceCreatedRuntimeSecret({
              ref: creation.ref!,
              displayName: token.name,
              secret: oneTimeSecret,
              credential: {
                accountName: AIHUBMIX_ACCOUNT.name,
                baseUrl: AIHUBMIX_ACCOUNT.baseUrl,
                siteType: SITE_TYPES.AIHUBMIX,
                apiType: API_TYPES.OPENAI_COMPATIBLE,
                tagIds: AIHUBMIX_ACCOUNT.tagIds,
              },
            }),
          }
        : {}),
    }
  }
  const beginCreate = async (account = AIHUBMIX_ACCOUNT) => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    const view = render(
      <ModelKeyDialog
        isOpen
        onClose={() => {}}
        account={account}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )
    await user.click(
      await screen.findByRole("button", {
        name: "modelList:keyDialog.createKey",
      }),
    )
    return { user, writeText, ...view }
  }

  it.each(["default", "other"])(
    "explains an unreadable Qulink key only when the selected route matches (%s)",
    async (route) => {
      fetchAccountTokensMock.mockResolvedValue([unreadableKey])
      render(
        <ModelKeyDialog
          isOpen
          onClose={() => {}}
          account={pointsAccount}
          modelId="gpt-4"
          modelEnableGroups={[route]}
        />,
      )
      expect(
        await screen.findByText("modelList:keyDialog.selectedRouteHint"),
      ).toBeVisible()
      if (route === "default") {
        expect(
          screen.getByText("modelList:keyDialog.secretUnavailable"),
        ).toBeVisible()
        expect(
          screen.queryByText("modelList:keyDialog.noCompatibleDescription"),
        ).toBeNull()
      } else {
        expect(
          screen.queryByText("modelList:keyDialog.secretUnavailable"),
        ).toBeNull()
      }
      expect(
        screen.getByRole("button", { name: "modelList:keyDialog.createKey" }),
      ).toBeEnabled()
      expect(
        screen.getByRole("button", {
          name: "modelList:keyDialog.createCustomKey",
        }),
      ).toBeEnabled()
      expect(
        screen.queryByRole("button", { name: "common:actions.copyKey" }),
      ).toBeNull()
    },
  )

  it("does not label a confirmed write as failed when the returned key has a different scope", async () => {
    fetchAccountTokensMock.mockResolvedValue([])
    createKeyMock.mockResolvedValue({
      ref: unreadableKey.ref,
      facts: {
        ...unreadableKey,
        runtimeKey: {
          ...unreadableKey.runtimeKey,
          modelAccess: {
            ...unreadableKey.runtimeKey.modelAccess,
            allowedModelIds: ["another-model"],
          },
        },
      },
    })
    await beginCreate(pointsAccount)
    expect(
      await screen.findByText(
        "modelList:keyDialog.noCompatibleFoundAfterCreate",
      ),
    ).toBeVisible()
    expect(
      screen.queryByText("modelList:keyDialog.createErrorTitle"),
    ).toBeNull()
    expect(
      screen.queryByText("modelList:keyDialog.createdSecretUnavailable"),
    ).toBeNull()
    expect(createKeyMock).toHaveBeenCalledTimes(1)
  })

  it.each(["detail", "reference"])(
    "confirms an unreadable Qulink key created by %s without inviting a duplicate write",
    async (source) => {
      fetchAccountTokensMock
        .mockResolvedValueOnce([])
        .mockResolvedValue([unreadableKey])
      createKeyMock.mockResolvedValue({
        ref: unreadableKey.ref,
        facts: source === "detail" ? unreadableKey : null,
      })
      const { user, writeText } = await beginCreate(pointsAccount)
      expect(
        await screen.findByText(
          "modelList:keyDialog.createSuccess",
          {},
          { timeout: 6000 },
        ),
      ).toBeVisible()
      expect(
        screen.getByText("modelList:keyDialog.createdSecretUnavailable"),
      ).toBeVisible()
      expect(
        screen.queryByText("modelList:keyDialog.createErrorTitle"),
      ).toBeNull()
      expect(
        screen.queryByText("modelList:keyDialog.noCompatibleDescription"),
      ).toBeNull()
      expect(
        screen.queryByRole("button", { name: "common:actions.copyKey" }),
      ).toBeNull()
      expect(
        screen.queryByRole("button", { name: "modelList:keyDialog.createKey" }),
      ).toBeNull()
      await user.click(
        screen.getByRole("button", {
          name: "modelList:keyDialog.openKeyManagement",
        }),
      )
      expect(openKeysPageMock).toHaveBeenCalledWith(pointsAccount.id)
      expect(writeText).not.toHaveBeenCalled()
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Success,
      )
      expect(createKeyMock).toHaveBeenCalledTimes(1)
    },
  )

  it.each(["sk-created-full-secret", "created-full-secret"])(
    "preserves a provider-native one-time secret unchanged: %s",
    async (secret) => {
      fetchAccountTokensMock.mockResolvedValue([])
      createKeyMock.mockResolvedValue(createdKey({}, secret))
      const { writeText } = await beginCreate()
      expect(
        await screen.findByLabelText("keyManagement:oneTimeKey.keyLabel"),
      ).toHaveValue(secret)
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(secret))
      expect(createKeyMock).toHaveBeenCalledTimes(1)
      expect(fetchAccountTokensMock).toHaveBeenCalledTimes(1)
      expect(prepareCreationMock).toHaveBeenCalledWith(
        AIHUBMIX_ACCOUNT,
        expect.objectContaining({
          signal: expect.any(AbortSignal),
          intent: expect.objectContaining({
            preferredGroup: "default",
            allowedGroups: ["default"],
          }),
        }),
      )
      expect(startProductAnalyticsActionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          actionId: PRODUCT_ANALYTICS_ACTION_IDS.CreateCompatibleModelKey,
        }),
      )
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Success,
      )
    },
  )

  it("saves the one-time secret with its native resource association", async () => {
    fetchAccountTokensMock.mockResolvedValue([])
    const creation = createdKey({}, "sk-created-full-secret")
    createKeyMock.mockResolvedValue(creation)
    createApiCredentialProfileMock.mockResolvedValue({ id: "profile-1" })
    const { user } = await beginCreate()
    await user.click(
      await screen.findByTestId(
        TOKEN_PROVISIONING_TEST_IDS.oneTimeKeySaveButton,
      ),
    )
    await waitFor(() =>
      expect(createApiCredentialProfileMock).toHaveBeenCalledWith({
        name: "AIHubMix - model-key",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: AIHUBMIX_ACCOUNT.baseUrl,
        apiKey: "sk-created-full-secret",
        tagIds: AIHUBMIX_ACCOUNT.tagIds,
      }),
    )
    expect(captureApiCredentialProfileMock).toHaveBeenCalledWith(
      expect.objectContaining({
        locator: { source: "account_key_resource", ref: creation.ref },
        linkedBy: "creation-response",
      }),
    )
    expect(
      screen.getByLabelText("keyManagement:oneTimeKey.keyLabel"),
    ).toHaveValue("sk-created-full-secret")
  })

  it("retains the one-time secret when observed model policy denies the requested model", async () => {
    fetchAccountTokensMock.mockResolvedValue([])
    createKeyMock.mockResolvedValue(
      createdKey({ group: "vip" }, "sk-created-full-secret"),
    )
    await beginCreate()
    expect(
      await screen.findByLabelText("keyManagement:oneTimeKey.keyLabel"),
    ).toHaveValue("sk-created-full-secret")
    expect(
      await screen.findByText(
        "modelList:keyDialog.noCompatibleFoundAfterCreate",
      ),
    ).toBeInTheDocument()
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      { errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown },
    )
  })

  it("waits for the returned reference rather than accepting an unrelated compatible key", async () => {
    const token = { ...TOKEN, id: 8, name: "Returned key" }
    const creation = buildNewApiKeyCreationResult(ACCOUNT, token)
    const pending = createDeferred<AccountKeyCreationResult>()
    fetchAccountTokensMock
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...TOKEN, id: 9, name: "Other key" }])
      .mockResolvedValueOnce([token])
    createKeyMock.mockReturnValue(pending.promise)
    await beginCreate(ACCOUNT)

    // Keep the click on real timers and run the 1s retry on a controlled clock.
    vi.useFakeTimers()
    try {
      await act(async () => {
        pending.resolve({ ref: creation.ref, facts: null })
        await vi.runAllTimersAsync()
      })
    } finally {
      vi.useRealTimers()
    }

    expect(fetchAccountTokensMock).toHaveBeenCalledTimes(3)
    expect(
      screen.getByRole("combobox", { name: "modelList:keyDialog.selectLabel" }),
    ).toHaveTextContent("Returned key")
    const copyButton = screen.getByRole("button", {
      name: "common:actions.copyKey",
    })
    expect(copyButton).toBeVisible()
    expect(copyButton).toBeEnabled()
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
    )
  })

  it("explains an existing unreadable key without offering to copy it", async () => {
    const key = buildNewApiRuntimeKey(ACCOUNT, { ...TOKEN, key: "" })
    const inventory = vi
      .spyOn(apiServiceRequest, "fetchDisplayAccountRuntimeKeys")
      .mockResolvedValue([
        { ...key, capabilities: { ...key.capabilities, copy: false } },
      ])
    try {
      render(
        <ModelKeyDialog
          isOpen
          onClose={vi.fn()}
          account={ACCOUNT}
          modelId="gpt-4"
        />,
      )
      expect(
        await screen.findByText("modelList:keyDialog.unreadableTitle"),
      ).toBeVisible()
      expect(
        screen.getByText("modelList:keyDialog.secretUnavailable"),
      ).toBeVisible()
      expect(
        screen.queryByRole("button", { name: "common:actions.copyKey" }),
      ).toBeNull()
      expect(createKeyMock).not.toHaveBeenCalled()
    } finally {
      inventory.mockRestore()
    }
  })

  it("rejects an empty group before preparing a write", async () => {
    fetchAccountTokensMock.mockResolvedValue([])
    const { result } = renderHook(() =>
      useModelKeyDialog({ isOpen: true, account: ACCOUNT, modelId: "model" }),
    )
    await waitFor(() => expect(fetchAccountTokensMock).toHaveBeenCalledOnce())
    await act(async () => {
      expect(await result.current.createDefaultKey(" ")).toBe("skipped")
    })
    expect(result.current.createNotice?.description).toBe(
      "modelList:keyDialog.createGroupRequired",
    )
    expect(prepareCreationMock).not.toHaveBeenCalled()
  })

  it("keeps a confirmed creation visible when its secret cannot be retrieved", async () => {
    const created = createdKey({ key: "" })
    fetchAccountTokensMock.mockResolvedValue([])
    createKeyMock.mockResolvedValue({
      ...created,
      facts: {
        ...created.facts,
        runtimeKey: { ...created.facts!.runtimeKey, secretAvailable: false },
      },
    })
    const { writeText } = await beginCreate()
    expect(
      await screen.findByText("modelList:keyDialog.createdSecretUnavailable"),
    ).toBeVisible()
    expect(screen.getByText("modelList:keyDialog.createSuccess")).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "modelList:keyDialog.createKey" }),
    ).toBeNull()
    expect(writeText).not.toHaveBeenCalled()
    expect(createKeyMock).toHaveBeenCalledOnce()
  })

  it.each(["prepare", "write", "read", "read-error", "retry"] as const)(
    "discards stale %s results after switching the model",
    async (phase) => {
      const pending = createDeferred<unknown>()
      const started = createDeferred<void>()
      const suspend = () => {
        started.resolve()
        return pending.promise
      }
      fetchAccountTokensMock.mockResolvedValue([])
      const created = { ref: createdKey().ref, facts: null }
      createKeyMock.mockResolvedValue(created)
      const { result, rerender } = renderHook(
        ({ modelId }) =>
          useModelKeyDialog({ isOpen: true, account: ACCOUNT, modelId }),
        { initialProps: { modelId: "first" } },
      )
      await waitFor(() => expect(result.current.isLoading).toBe(false))
      if (phase === "prepare")
        prepareCreationMock.mockImplementationOnce(suspend)
      else if (phase === "write") createKeyMock.mockImplementationOnce(suspend)
      else fetchAccountTokensMock.mockImplementationOnce(suspend)
      let creation!: ReturnType<typeof result.current.createDefaultKey>
      await act(async () => {
        creation = result.current.createDefaultKey("default")
        await started.promise
      })
      if (phase === "retry")
        await act(async () => {
          pending.resolve([])
        })
      rerender({ modelId: "second" })
      await act(async () => {
        if (phase === "read-error" || phase === "write")
          pending.reject(new Error("abandoned"))
        else
          pending.resolve(
            phase === "prepare" ? { kind: "ready", create: createKeyMock } : [],
          )
        expect(await creation).toBe("skipped")
      })
      expect(result.current.createNotice).toBeNull()
      expect(result.current.selectedRuntimeKeyId).toBeNull()
      expect(createKeyMock).toHaveBeenCalledTimes(phase === "prepare" ? 0 : 1)
      expect(fetchAccountTokensMock).toHaveBeenCalledTimes(
        phase === "prepare" || phase === "write" ? 2 : 3,
      )
    },
  )

  it.each([null, { ...ACCOUNT, disabled: true }])(
    "rejects create and refresh actions for an ineligible account",
    async (account) => {
      const { result } = renderHook(() =>
        useModelKeyDialog({ isOpen: true, account, modelId: "model" }),
      )
      await waitFor(() => expect(result.current).not.toBeNull())
      await act(async () => {
        expect(await result.current.createDefaultKey("default")).toBe("skipped")
        expect(
          await result.current.refreshRuntimeKeysAfterCreate(createdKey()),
        ).toBe("skipped")
      })
      expect(prepareCreationMock).not.toHaveBeenCalled()
      if (account)
        expect(result.current.createNotice?.description).toBe(
          "modelList:keyDialog.createNotSupported",
        )
    },
  )

  it("reports an unreconciled creation without issuing another write", async () => {
    fetchAccountTokensMock
      .mockResolvedValueOnce([])
      .mockResolvedValue([{ ...TOKEN, id: 9 }])
    createKeyMock.mockResolvedValue({
      ref: buildNewApiKeyCreationResult(ACCOUNT, { ...TOKEN, id: 8 }).ref,
      facts: null,
    })
    const { result } = renderHook(() =>
      useModelKeyDialog({
        isOpen: true,
        account: ACCOUNT,
        modelId: "gpt-4",
        modelEnableGroups: ["default"],
      }),
    )
    await waitFor(() => expect(result.current).not.toBeNull())
    vi.useFakeTimers()
    try {
      await act(async () => {
        const creation = result.current.createDefaultKey("default")
        await vi.advanceTimersByTimeAsync(5000)
        expect(await creation).toBe("failure")
      })
      expect(result.current.createNotice?.description).toBe(
        "modelList:keyDialog.noCompatibleFoundAfterCreate",
      )
      expect(fetchAccountTokensMock).toHaveBeenCalledTimes(6)
      expect(createKeyMock).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it("retains an unattributed one-time secret when inventory recovery fails", async () => {
    fetchAccountTokensMock
      .mockResolvedValueOnce([])
      .mockRejectedValue(new Error("offline"))
    const original = createdKey({}, "sk-created-full-secret").createdSecret!
    createKeyMock.mockResolvedValue({
      ref: null,
      facts: null,
      createdSecret: createUnattributedAccountCreatedRuntimeSecret({
        accountId: AIHUBMIX_ACCOUNT.id,
        displayName: original.displayName,
        secret: original.secret,
        credential: original.credential,
      }),
    })
    await beginCreate()
    expect(
      await screen.findByLabelText("keyManagement:oneTimeKey.keyLabel"),
    ).toHaveValue(original.secret)
    expect(
      await screen.findByText("modelList:keyDialog.loadFailed"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("modelList:keyDialog.createErrorTitle"),
    ).toBeNull()
    expect(createKeyMock).toHaveBeenCalledTimes(1)
  })

  it("allows a definite failure to retry but never repeats an uncertain native write", async () => {
    fetchAccountTokensMock.mockResolvedValue([])
    createKeyMock
      .mockRejectedValueOnce(new Error("not submitted"))
      .mockRejectedValue(
        new AccountKeyResourceError({
          code: failureCodes.MutationStateUncertain,
        }),
      )
    const { result } = renderHook(() =>
      useModelKeyDialog({
        isOpen: true,
        account: ACCOUNT,
        modelId: "gpt-4",
        modelEnableGroups: ["default"],
      }),
    )
    await waitFor(() => expect(result.current).not.toBeNull())
    await act(async () => {
      expect(await result.current.createDefaultKey("default")).toBe("failure")
    })
    await act(async () => {
      expect(await result.current.createDefaultKey("default")).toBe("failure")
    })
    await act(async () => {
      expect(await result.current.createDefaultKey("default")).toBe("skipped")
    })
    expect(createKeyMock).toHaveBeenCalledTimes(2)
  })

  it("does not repeat an uncertain write after changing only the model", async () => {
    fetchAccountTokensMock.mockResolvedValue([])
    createKeyMock.mockRejectedValue(
      new AccountKeyResourceError({
        code: failureCodes.MutationStateUncertain,
      }),
    )
    const { result, rerender } = renderHook(
      ({ modelId }) =>
        useModelKeyDialog({
          isOpen: true,
          account: ACCOUNT,
          modelId,
          modelEnableGroups: ["default"],
        }),
      { initialProps: { modelId: "gpt-4" } },
    )
    await waitFor(() => expect(result.current).not.toBeNull())
    await act(async () => {
      await result.current.createDefaultKey("default")
    })
    rerender({ modelId: "gpt-4o" })
    await act(async () => {
      expect(await result.current.createDefaultKey(" default ")).toBe("skipped")
    })
    expect(createKeyMock).toHaveBeenCalledTimes(1)
  })

  it("preserves a late one-time secret under its original credential after authentication changes", async () => {
    fetchAccountTokensMock.mockResolvedValue([])
    const pending = createDeferred<AccountKeyCreationResult>()
    createKeyMock.mockReturnValue(pending.promise)
    const { rerender, user } = await beginCreate()
    rerender(
      <ModelKeyDialog
        isOpen
        onClose={() => {}}
        account={{ ...AIHUBMIX_ACCOUNT, token: "new-login" }}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )
    await act(async () => {
      pending.resolve(createdKey({}, "sk-obsolete"))
      await pending.promise
    })
    expect(
      screen.getByText("keyManagement:oneTimeKey.title"),
    ).toBeInTheDocument()
    expect(
      screen.getByLabelText("keyManagement:oneTimeKey.keyLabel"),
    ).toHaveValue("sk-obsolete")
    expect(toastSuccessMock).not.toHaveBeenCalledWith(
      "modelList:keyDialog.createSuccess",
    )
    await user.click(
      screen.getByText("common:actions.close", { selector: "button" }),
    )
    expect(
      screen.queryByText("keyManagement:oneTimeKey.title"),
    ).not.toBeInTheDocument()
  })

  it.each(["resolve", "reject"] as const)(
    "ignores a stale copy %s after closing the dialog",
    async (outcome) => {
      fetchAccountTokensMock.mockResolvedValue([TOKEN])
      const pending = createDeferred<any>()
      resolveDisplayAccountRuntimeKeySecretMock.mockReturnValue(pending.promise)
      const user = userEvent.setup()
      const writeText = vi
        .spyOn(navigator.clipboard, "writeText")
        .mockResolvedValue(undefined)
      const { rerender } = render(
        <ModelKeyDialog
          isOpen
          onClose={() => {}}
          account={ACCOUNT}
          modelId="gpt-4"
        />,
      )
      await user.click(
        await screen.findByRole("button", { name: "common:actions.copyKey" }),
      )
      rerender(
        <ModelKeyDialog
          isOpen={false}
          onClose={() => {}}
          account={ACCOUNT}
          modelId="gpt-4"
        />,
      )
      await act(async () => {
        if (outcome === "resolve") pending.resolve({ secret: "sk-obsolete" })
        else pending.reject(new Error("obsolete"))
        await pending.promise.catch(() => {})
      })
      expect(writeText).not.toHaveBeenCalled()
      expect(toastSuccessMock).not.toHaveBeenCalled()
      expect(toastErrorMock).not.toHaveBeenCalled()
    },
  )

  it("treats group mismatch as incompatible and shows empty state", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([{ ...TOKEN, group: "vip" }])

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    expect(
      await screen.findByText("modelList:keyDialog.noCompatibleTitle"),
    ).toBeInTheDocument()
  })

  it("disables create actions and explains when the account is ineligible", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([])

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={{ ...ACCOUNT, disabled: true }}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    expect(
      await screen.findByText("modelList:keyDialog.ineligible.accountDisabled"),
    ).toBeInTheDocument()

    expect(
      screen.getByRole("button", { name: "modelList:keyDialog.createKey" }),
    ).toBeDisabled()
    expect(
      screen.getByRole("button", {
        name: "modelList:keyDialog.createCustomKey",
      }),
    ).toBeDisabled()
  })

  it("explains missing auth when an account has no auth mode", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([])

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={{ ...ACCOUNT, authType: AuthTypeEnum.None, token: "" }}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    expect(
      await screen.findByText("modelList:keyDialog.ineligible.missingAuth"),
    ).toBeInTheDocument()
    expect(fetchAccountTokensMock).not.toHaveBeenCalled()
  })

  it("explains missing credentials when token management credentials are incomplete", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([])

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={{ ...ACCOUNT, token: "", cookieAuthSessionCookie: "" }}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    expect(
      await screen.findByText(
        "modelList:keyDialog.ineligible.missingCredentials",
      ),
    ).toBeInTheDocument()
    expect(fetchAccountTokensMock).not.toHaveBeenCalled()
  })

  it("explains service-credential accounts as read-only instead of missing credentials", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce({
      key: "sk-sharedchat",
      updatedAt: "2026-07-02T00:00:00.000Z",
    })

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={{ ...ACCOUNT, siteType: SITE_TYPES.SHAREDCHAT }}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    expect(
      await screen.findByText(
        "modelList:keyDialog.ineligible.readOnlyRuntimeKeys",
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("modelList:keyDialog.ineligible.missingCredentials"),
    ).not.toBeInTheDocument()
  })

  it("clears loaded runtime-key state when the selected account becomes ineligible", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])

    const { rerender } = render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    expect(
      await screen.findByRole("button", { name: "common:actions.copyKey" }),
    ).toBeInTheDocument()

    rerender(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={{ ...ACCOUNT, authType: AuthTypeEnum.None, token: "" }}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    expect(
      await screen.findByText("modelList:keyDialog.ineligible.missingAuth"),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "common:actions.copyKey" }),
    ).not.toBeInTheDocument()
    expect(fetchAccountTokensMock).toHaveBeenCalledTimes(1)
  })

  it("clears runtime-key hook state when the dialog closes", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])

    const { result, rerender } = renderHook(
      ({ isOpen }: { isOpen: boolean }) =>
        useModelKeyDialog({
          isOpen,
          account: ACCOUNT,
          modelId: "gpt-4",
          modelEnableGroups: ["default"],
        }),
      {
        initialProps: { isOpen: true },
      },
    )

    await waitFor(() => expect(result.current.runtimeKeys).toHaveLength(1))

    rerender({ isOpen: false })

    await waitFor(() => {
      expect(result.current.runtimeKeys).toEqual([])
      expect(result.current.selectedRuntimeKeyId).toBeNull()
      expect(result.current.isLoading).toBe(false)
    })
  })

  it("ignores stale runtime-key fetch completions after the selected account becomes ineligible", async () => {
    const pendingTokens = createDeferred<(typeof TOKEN)[]>()
    fetchAccountTokensMock.mockReturnValueOnce(pendingTokens.promise)

    const { rerender } = render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    await screen.findByText("modelList:keyDialog.loading")

    rerender(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={{ ...ACCOUNT, authType: AuthTypeEnum.None, token: "" }}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    expect(
      await screen.findByText("modelList:keyDialog.ineligible.missingAuth"),
    ).toBeInTheDocument()

    await act(async () => {
      pendingTokens.resolve([TOKEN])
      await pendingTokens.promise
    })

    expect(
      screen.queryByRole("button", { name: "common:actions.copyKey" }),
    ).not.toBeInTheDocument()
    expect(fetchAccountTokensMock).toHaveBeenCalledTimes(1)
  })

  it("uses the unknown fallback when runtime-key inventory payload is invalid", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce(null)

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    expect(
      await screen.findByText("modelList:keyDialog.loadFailed"),
    ).toBeInTheDocument()
  })

  it.each([
    [
      new AccountKeyResourceError({ code: failureCodes.InheritedGroupChanged }),
      "modelList:keyDialog.quickGroupChanged",
    ],
    [
      new AccountKeyResourceError({ code: failureCodes.Unavailable }),
      "keyManagement:native.editor.feedback.unavailable",
    ],
    [new Error(" "), "messages:errors.unknown"],
  ] as const)(
    "explains a rejected quick creation with %s",
    async (error, message) => {
      fetchAccountTokensMock.mockResolvedValueOnce([])
      prepareCreationMock.mockRejectedValueOnce(error)
      const user = userEvent.setup()
      render(
        <ModelKeyDialog
          isOpen
          onClose={vi.fn()}
          account={ACCOUNT}
          modelId="gpt-4"
          modelEnableGroups={["default"]}
        />,
      )
      await user.click(
        await screen.findByRole("button", {
          name: "modelList:keyDialog.createKey",
        }),
      )
      expect(await screen.findByText(message)).toBeVisible()
      expect(createKeyMock).not.toHaveBeenCalled()
    },
  )

  it("does not promise group recovery without effective group checks", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([])
    render(
      <ModelKeyDialog
        isOpen
        onClose={vi.fn()}
        account={{ ...ACCOUNT, siteType: SITE_TYPES.AIHUBMIX }}
        modelId="gpt-4"
        compatibleGroups={["vip"]}
      />,
    )
    expect(
      await screen.findByText("modelList:availability.unknownHint"),
    ).toBeVisible()
    expect(
      screen.queryByText("modelList:keyDialog.groupRecovery"),
    ).not.toBeInTheDocument()
  })

  it("shows a create error when native preparation rejects the request", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([])
    prepareCreationMock.mockRejectedValueOnce(
      new AccountKeyResourceError({
        code: failureCodes.ValidationFailed,
        message: "Invalid group",
      }),
    )

    const user = userEvent.setup()

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "modelList:keyDialog.createKey",
      }),
    )

    expect(await screen.findByText("Invalid group")).toBeInTheDocument()
    expect(
      screen.getByText("modelList:keyDialog.createErrorTitle"),
    ).toBeVisible()
    expect(createKeyMock).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      { errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown },
    )
  })

  it("supports retry when runtime-key loading fails", async () => {
    fetchAccountTokensMock
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce([TOKEN])

    const user = userEvent.setup()

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    expect(
      await screen.findByText("modelList:keyDialog.loadFailed"),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: "common:actions.retry" }),
    )

    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RefreshModelKeyCandidates,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListKeyDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(trackProductAnalyticsActionStartedMock).not.toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RefreshModelKeyCandidates,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListKeyDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    await waitFor(() => {
      expect(fetchAccountTokensMock).toHaveBeenCalledTimes(2)
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
    )

    expect(
      await screen.findByRole("button", { name: "common:actions.copyKey" }),
    ).toBeInTheDocument()
  })

  it("tracks retry completion when runtime-key loading fails again", async () => {
    fetchAccountTokensMock
      .mockRejectedValueOnce(new Error("first boom"))
      .mockRejectedValueOnce(new Error("retry boom"))

    const user = userEvent.setup()

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    expect(
      await screen.findByText("modelList:keyDialog.loadFailed"),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: "common:actions.retry" }),
    )

    await waitFor(() => {
      expect(fetchAccountTokensMock).toHaveBeenCalledTimes(2)
    })
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RefreshModelKeyCandidates,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListKeyDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      { errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown },
    )
  })

  it("leaves native group discovery open for compatible fallback offers", async () => {
    fetchAccountTokensMock.mockResolvedValue([])
    render(
      <ModelKeyDialog
        isOpen
        onClose={vi.fn()}
        account={ACCOUNT}
        modelId="gpt-4"
        compatibleGroups={["vip"]}
      />,
    )
    await userEvent.setup().click(
      await screen.findByRole("button", {
        name: "modelList:keyDialog.createCustomKey",
      }),
    )
    expect(await screen.findByText("Native key editor")).not.toHaveAttribute(
      "data-groups",
    )
  })

  it("tracks opening the custom key creation flow from both key states", async () => {
    fetchAccountTokensMock
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([TOKEN])

    const user = userEvent.setup()

    const { unmount } = render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "modelList:keyDialog.createCustomKey",
      }),
    )

    expect(trackProductAnalyticsActionStartedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.CreateCustomModelKey,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListKeyDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })

    unmount()
    trackProductAnalyticsActionStartedMock.mockReset()

    render(
      <ModelKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={ACCOUNT}
        modelId="gpt-4"
        modelEnableGroups={["default"]}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "modelList:keyDialog.createAnotherKey",
      }),
    )

    expect(trackProductAnalyticsActionStartedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.CreateCustomModelKey,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListKeyDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
  })
})
