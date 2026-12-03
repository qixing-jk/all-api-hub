import { act, fireEvent, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createInstance } from "i18next"
import { useState } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import KeyManagement from "~/entrypoints/options/pages/KeyManagement"
import { KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE } from "~/features/KeyManagement/constants"
import type { AccountKeyResourceRouteTransition } from "~/features/KeyManagement/resources/workflows/useAccountKeyResourceController"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import * as provisioningUi from "~/features/TokenProvisioning/creation/AccountKeyProvisioningDialog"
import { TOKEN_PROVISIONING_TEST_IDS } from "~/features/TokenProvisioning/testIds"
import notify from "~/lib/notify"
import enKeyManagement from "~/locales/en/keyManagement.json"
import zhKeyManagement from "~/locales/zh-CN/keyManagement.json"
import { buildServiceCredentialRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { CREATED_RUNTIME_SECRET_CORRELATION_KINDS as correlationKinds } from "~/services/accounts/keys/createdRuntimeSecret"
import * as siteRouteResolver from "~/services/accounts/utils/siteRouteResolver"
import {
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES,
  AccountKeyResourceError,
  type AccountKeyResourceFacts,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { createNewApiKeyEditor } from "~/services/apiAdapters/newApi/keys/keyResourceEditor"
import { resolveNewApiKeyVariant } from "~/services/apiAdapters/newApi/keys/keyVariant"
import {
  OPENROUTER_KEY_FIELD_IDS,
  OPENROUTER_KEY_LIMIT_MODES,
  OPENROUTER_KEY_LIMIT_RESETS,
} from "~/services/apiAdapters/openrouter/keys/keyResourceFields"
import * as capabilityRegistry from "~/services/apiAdapters/registry"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { AuthTypeEnum } from "~/types"
import * as browserTabs from "~/utils/browser/tabs"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { render, screen, waitFor } from "~~/tests/test-utils/render"
import {
  createAccount,
  createToken,
} from "~~/tests/utils/keyManagementFactories"

const newApiEditorForAccount = (account: ReturnType<typeof createAccount>) =>
  createNewApiKeyEditor(
    {
      ...resolveNewApiKeyVariant(SITE_TYPES.NEW_API),
      transport: {
        fetchUserGroups: vi.fn().mockResolvedValue({}),
        fetchAccountAvailableModels: vi.fn().mockResolvedValue([]),
      } as never,
    },
    {
      baseUrl: account.baseUrl,
      siteType: SITE_TYPES.NEW_API,
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      auth: {
        authType: AuthTypeEnum.AccessToken,
        accessToken: account.token,
        userId: account.userId,
      },
    },
  )

const {
  accountKeyResourceControllerOptionsSpy,
  accountKeyResourceControllerReplaceRouteSpy,
  accountKeyResourceEditorDialogPropsSpy,
  accountSelectorPanelPropsSpy,
  accountSummaryBarPropsSpy,
  countSummaryPropsSpy,
  tokenListPropsSpy,
  addTokenDialogPropsSpy,
  createDisplayAccountApiContextMock,
  captureProfileFromAccountTokenMock,
  oneTimeSecretDialogPropsSpy,
  oneTimeSecretDialogHarnessState,
  replaceWithinOptionsPageMock,
  sendRuntimeActionMessageMock,
  startProductAnalyticsActionMock,
  trackCompleteMock,
  useKeyManagementMock,
  useUserPreferencesContextMock,
  legacyAddTokenSpy,
  refreshServiceCredentialsSpy,
  legacyRetryFailedAccountsSpy,
  toastSuccessMock,
  toastWarningMock,
} = vi.hoisted(() => ({
  accountKeyResourceControllerOptionsSpy: vi.fn(),
  toastSuccessMock: vi.fn(),
  toastWarningMock: vi.fn(),
  accountKeyResourceControllerReplaceRouteSpy: vi.fn(),
  accountKeyResourceEditorDialogPropsSpy: vi.fn(),
  accountSelectorPanelPropsSpy: vi.fn(),
  accountSummaryBarPropsSpy: vi.fn(),
  countSummaryPropsSpy: vi.fn(),
  tokenListPropsSpy: vi.fn(),
  addTokenDialogPropsSpy: vi.fn(),
  createDisplayAccountApiContextMock: vi.fn(),
  captureProfileFromAccountTokenMock: vi.fn(),
  oneTimeSecretDialogPropsSpy: vi.fn(),
  oneTimeSecretDialogHarnessState: { disableAutoCopy: false },
  replaceWithinOptionsPageMock: vi.fn(),
  sendRuntimeActionMessageMock: vi.fn(),
  startProductAnalyticsActionMock: vi.fn(),
  trackCompleteMock: vi.fn(),
  useKeyManagementMock: vi.fn(),
  useUserPreferencesContextMock: vi.fn(),
  legacyAddTokenSpy: vi.fn(),
  refreshServiceCredentialsSpy: vi.fn(),
  legacyRetryFailedAccountsSpy: vi.fn(),
}))

vi.mock("~/lib/notify", () => ({
  default: {
    success: toastSuccessMock,
    error: vi.fn(),
    warning: toastWarningMock,
  },
}))

vi.mock(
  "~/services/apiCredentialProfiles/accountImport/accountTokenImport",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/apiCredentialProfiles/accountImport/accountTokenImport")
      >()

    return {
      ...actual,
      captureProfileFromAccountToken: (...args: unknown[]) =>
        captureProfileFromAccountTokenMock(...args),
    }
  },
)

vi.mock(
  "~/features/KeyManagement/resources/workflows/useAccountKeyResourceController",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/features/KeyManagement/resources/workflows/useAccountKeyResourceController")
      >()

    return {
      ...actual,
      useAccountKeyResourceController: (options: any) => {
        accountKeyResourceControllerOptionsSpy(options)
        return actual.useAccountKeyResourceController({
          ...options,
          replaceRoute: (
            params: Record<string, string>,
            transition?: AccountKeyResourceRouteTransition,
          ) => {
            accountKeyResourceControllerReplaceRouteSpy(params, transition)
            options.replaceRoute?.(params, transition)
          },
        } as never)
      },
    }
  },
)

vi.mock(
  "~/features/KeyManagement/inventory/AccountSummaryBar",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/features/KeyManagement/inventory/AccountSummaryBar")
      >()
    const React = await import("react")
    return {
      ...actual,
      AccountSummaryBar: (props: unknown) => {
        accountSummaryBarPropsSpy(props)
        return React.createElement(actual.AccountSummaryBar, props as never)
      },
    }
  },
)

vi.mock(
  "~/features/KeyManagement/inventory/TokenList",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/features/KeyManagement/inventory/TokenList")
      >()
    const React = await import("react")
    return {
      ...actual,
      TokenList: (props: unknown) => {
        tokenListPropsSpy(props)
        return React.createElement(actual.TokenList, props as never)
      },
    }
  },
)

vi.mock(
  "~/features/KeyManagement/inventory/KeyInventoryCountSummary",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/features/KeyManagement/inventory/KeyInventoryCountSummary")
      >()
    const React = await import("react")
    return {
      ...actual,
      KeyInventoryCountSummary: (props: unknown) => {
        countSummaryPropsSpy(props)
        return React.createElement(
          actual.KeyInventoryCountSummary,
          props as never,
        )
      },
    }
  },
)

vi.mock(
  "~/features/KeyManagement/inventory/AccountSelectorPanel",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/features/KeyManagement/inventory/AccountSelectorPanel")
      >()
    const React = await import("react")
    return {
      ...actual,
      AccountSelectorPanel: (props: unknown) => {
        accountSelectorPanelPropsSpy(props)
        return React.createElement(actual.AccountSelectorPanel, props as never)
      },
    }
  },
)

vi.mock(
  "~/features/TokenProvisioning/creation/AddTokenDialog",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/features/TokenProvisioning/creation/AddTokenDialog")
      >()
    const React = await import("react")
    return {
      ...actual,
      default: (props: unknown) => {
        addTokenDialogPropsSpy(props)
        return React.createElement(actual.default, props as never)
      },
    }
  },
)

vi.mock(
  "~/features/KeyManagement/resources/AccountKeyResourceEditorDialog",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/features/KeyManagement/resources/AccountKeyResourceEditorDialog")
      >()
    const React = await import("react")

    return {
      ...actual,
      AccountKeyResourceEditorDialog: (props: unknown) => {
        accountKeyResourceEditorDialogPropsSpy(props)
        return React.createElement(
          actual.AccountKeyResourceEditorDialog,
          props as never,
        )
      },
    }
  },
)

vi.mock(
  "~/features/TokenProvisioning/secretDelivery/OneTimeSecretDialog",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/features/TokenProvisioning/secretDelivery/OneTimeSecretDialog")
      >()
    const React = await import("react")

    return {
      ...actual,
      OneTimeSecretDialog: (props: unknown) => {
        oneTimeSecretDialogPropsSpy(props)
        return React.createElement(actual.OneTimeSecretDialog, {
          ...(props as object),
          ...(oneTimeSecretDialogHarnessState.disableAutoCopy
            ? { autoCopy: false }
            : {}),
        } as never)
      },
    }
  },
)

vi.mock(
  "~/services/accounts/utils/apiServiceRequest",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/accounts/utils/apiServiceRequest")
      >()

    return {
      ...actual,
      createDisplayAccountApiContext: (...args: unknown[]) =>
        createDisplayAccountApiContextMock(...args),
    }
  },
)

vi.mock("~/services/productAnalytics/actions", () => ({
  resolveProductAnalyticsErrorCategoryFromError: vi.fn(() => "unknown"),
  startProductAnalyticsAction: (...args: unknown[]) =>
    startProductAnalyticsActionMock(...args),
}))

vi.mock("~/features/KeyManagement/inventory/useKeyManagement", () => ({
  useKeyManagement: (...args: unknown[]) => useKeyManagementMock(...args),
}))

vi.mock(
  "~/features/KeyManagement/managedSite/useManagedSiteKeyStatuses",
  () => ({
    useManagedSiteKeyStatuses: () => {
      const fixture = useKeyManagementMock.mock.results.at(-1)?.value
      return {
        states: fixture.managedSiteTokenStatuses ?? {},
        supported: fixture.isManagedSiteChannelStatusSupported ?? true,
        refreshing: fixture.isManagedSiteStatusRefreshing ?? false,
        refresh: fixture.refreshManagedSiteTokenStatuses,
        refreshKey: fixture.refreshManagedSiteTokenStatusForToken,
        confirm: fixture.confirmManagedSiteTokenStatusWithChannelKey,
      }
    },
  }),
)

vi.mock("~/utils/browser/runtimeMessages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/runtimeMessages")>()
  return { ...actual, sendRuntimeActionMessage: sendRuntimeActionMessageMock }
})

vi.mock("~/utils/navigation/optionsPage", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/navigation/optionsPage")>()
  return {
    ...actual,
    replaceWithinOptionsPage: replaceWithinOptionsPageMock,
    pushWithinOptionsPage: vi.fn(),
  }
})
vi.mock("~/utils/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/navigation")>()
  return { ...actual, openModelsPage: vi.fn() }
})

vi.mock("~/contexts/UserPreferencesContext", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/contexts/UserPreferencesContext")>()
  return {
    ...actual,
    useUserPreferencesContext: () => useUserPreferencesContextMock(),
  }
})

vi.mock(
  "~/features/ManagedSiteVerification/useNewApiManagedVerification",
  () => ({
    useNewApiManagedVerification: () => ({
      dialogState: {
        isOpen: false,
        step: "logging-in",
        request: null,
        code: "",
        isBusy: false,
      },
      setCode: vi.fn(),
      closeDialog: vi.fn(),
      openBaseUrl: vi.fn(),
      openNewApiManagedVerification: vi.fn(),
      submitCode: vi.fn(),
      retryVerification: vi.fn(),
      patchRequestConfig: vi.fn(),
    }),
  }),
)

vi.mock(
  "~/features/ManagedSiteVerification/NewApiManagedVerificationDialog",
  () => ({
    NewApiManagedVerificationDialog: () => null,
  }),
)

vi.mock(
  "~/features/ManagedSiteVerification/loadNewApiChannelKeyWithVerification",
  () => ({
    loadNewApiChannelKeyWithVerification: vi.fn(),
  }),
)

type LegacyHarnessConfig = {
  accounts: any[]
  initialSelectedAccount: string
  tokens?: any[]
  accountSummaryItems?: any[]
  tokenLoadProgress?: {
    total: number
    loaded: number
    loading: number
    error: number
  } | null
  failedAccounts?: any[]
  allAccountsFilterAccountIds?: string[]
  isManagedSiteChannelStatusSupported?: boolean
}

let legacyHarnessConfig: LegacyHarnessConfig

function useLegacyKeyManagementHarness() {
  const [selectedAccount, setSelectedAccount] = useState(
    legacyHarnessConfig.initialSelectedAccount,
  )
  const [searchTerm, setSearchTerm] = useState("")
  const [allAccountsFilterAccountIds, setAllAccountsFilterAccountIds] =
    useState(legacyHarnessConfig.allAccountsFilterAccountIds ?? [])
  const [isAddTokenOpen, setIsAddTokenOpen] = useState(false)
  const tokens = legacyHarnessConfig.tokens ?? []
  const entries = tokens.map((seed) => {
    const account = legacyHarnessConfig.accounts.find(
      (candidate) => candidate.id === seed.accountId,
    )
    const runtimeKey = buildServiceCredentialRuntimeKey(account, {
      kind: "singleton_service_key",
      service: "codex",
      label: seed.name,
      key: seed.key,
      baseUrl: account.baseUrl,
      isAuthenticated: true,
    })
    return { id: runtimeKey.id, runtimeKey, uiState: {} }
  })

  return {
    displayData: legacyHarnessConfig.accounts,
    selectedAccount,
    setSelectedAccount,
    searchTerm,
    setSearchTerm,
    tokens,
    isLoading: false,
    visibleKeys: new Set(),
    resolvingVisibleKeys: new Set(),
    isAddTokenOpen,
    editingToken: null,
    serviceCredentials: {},
    currentAccountLoadError: undefined,
    currentAccountUnsupportedKeyManagement: false,
    tokenLoadProgress: legacyHarnessConfig.tokenLoadProgress ?? null,
    failedAccounts: legacyHarnessConfig.failedAccounts ?? [],
    accountSummaryItems: legacyHarnessConfig.accountSummaryItems ?? [],
    managedSiteTokenStatuses: {},
    isManagedSiteChannelStatusSupported:
      legacyHarnessConfig.isManagedSiteChannelStatusSupported ?? true,
    isManagedSiteStatusRefreshing: false,
    allAccountsFilterAccountIds,
    setAllAccountsFilterAccountIds,
    refreshServiceCredentials: refreshServiceCredentialsSpy,
    entries,
    filteredEntries: entries.filter(
      (entry) =>
        !allAccountsFilterAccountIds.length ||
        allAccountsFilterAccountIds.includes(entry.runtimeKey.accountId),
    ),
    getVisibleTokenKey: (token: { key: string }) => token.key,
    refreshManagedSiteTokenStatuses: vi.fn(),
    refreshManagedSiteTokenStatusForToken: vi.fn(),
    confirmManagedSiteTokenStatusWithChannelKey: vi.fn(),
    copyKey: vi.fn(),
    copyServiceCredential: vi.fn(),
    rotateServiceCredential: vi.fn(),
    toggleKeyVisibility: vi.fn(),
    retryFailedAccounts: legacyRetryFailedAccountsSpy,
    handleAddToken: () => {
      legacyAddTokenSpy()
      setIsAddTokenOpen(true)
    },
    handleCloseAddToken: () => setIsAddTokenOpen(false),
    handleEditToken: vi.fn(),
    handleDeleteToken: vi.fn(),
  }
}

const createScope = (
  scopeKey: string,
  routeKey: string,
  displayName: string,
  isDefault: boolean,
) => ({ scopeKey, routeKey, displayName, isDefault })

const createFacts = (
  accountId: string,
  scopeKey: string,
  resourceId: string,
  displayName = "Native key",
  siteType: AccountSiteType = SITE_TYPES.OPENROUTER,
) => ({
  ref: {
    accountId,
    siteType,
    scopeKey,
    resourceId,
  },
  displayName,
  maskedLabel: "sk-or-v1-••••example",
  status: "enabled" as const,
  fields: [],
  actions: { canUpdate: true, canDelete: true },
})

const deferred = <T,>() => {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((nextResolve, nextReject) => {
    resolve = nextResolve
    reject = nextReject
  })
  return { promise, resolve, reject }
}

const createNativeSession = ({
  scopes,
  rows = [],
  createEditor,
  deleteResource = vi.fn().mockResolvedValue(undefined),
}: {
  scopes: ReturnType<typeof createScope>[]
  rows?: AccountKeyResourceFacts[]
  createEditor?: any
  deleteResource?: ReturnType<typeof vi.fn>
}) => {
  const collection = {
    list: vi.fn().mockResolvedValue({ items: rows }),
    get: vi.fn(async (ref) =>
      rows.find((row) => row.ref.resourceId === ref.resourceId),
    ),
    openEditEditor: vi.fn(),
    delete: deleteResource,
  }
  const session = {
    resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
    listScopes: vi.fn().mockResolvedValue(scopes),
    openCollection: vi.fn().mockResolvedValue(collection),
    openCreateEditor: vi.fn().mockResolvedValue(createEditor),
  }
  return { collection, session }
}

const createOpenRouterEditor = ({
  scopes,
  destinationScopeKey,
  submit,
}: {
  scopes: ReturnType<typeof createScope>[]
  destinationScopeKey: string
  submit: ReturnType<typeof vi.fn>
}) => {
  const field = OPENROUTER_KEY_FIELD_IDS
  return {
    fields: [
      { fieldId: field.Name, type: "text" as const, required: true },
      {
        fieldId: field.Workspace,
        type: "select" as const,
        required: true,
        options: scopes.map((scope) => ({
          value: scope.scopeKey,
          displayLabel: scope.displayName,
        })),
      },
      {
        fieldId: field.Creator,
        type: "select" as const,
        nullable: true,
        options: [],
        optionLoader: { dependsOn: [field.Workspace] },
      },
      {
        fieldId: field.LimitMode,
        type: "select" as const,
        required: true,
        options: Object.values(OPENROUTER_KEY_LIMIT_MODES).map((value) => ({
          value,
        })),
      },
      { fieldId: field.Limit, type: "number" as const, nullable: true },
      {
        fieldId: field.LimitReset,
        type: "select" as const,
        required: true,
        options: Object.values(OPENROUTER_KEY_LIMIT_RESETS).map((value) => ({
          value,
        })),
      },
      { fieldId: field.ExpiresAt, type: "date-time" as const, nullable: true },
      { fieldId: field.IncludeByokInLimit, type: "boolean" as const },
    ],
    initialValues: {
      [field.Name]: "Created native key",
      [field.Workspace]: destinationScopeKey,
      [field.Creator]: null,
      [field.LimitMode]: OPENROUTER_KEY_LIMIT_MODES.Unlimited,
      [field.Limit]: null,
      [field.LimitReset]: OPENROUTER_KEY_LIMIT_RESETS.None,
      [field.ExpiresAt]: null,
      [field.IncludeByokInLimit]: false,
    },
    validate: vi.fn().mockReturnValue({ valid: true }),
    resolveDestinationScopeKey: () => destinationScopeKey,
    loadOptions: vi.fn().mockResolvedValue([]),
    submit,
  }
}

async function renderCreatedNativeSecret(
  siteType: AccountSiteType = SITE_TYPES.OPENROUTER,
) {
  const user = userEvent.setup()
  const account = createAccount({
    id: "native-account-private-example",
    name: "Private native key name",
    siteType,
    baseUrl: "https://native.example.invalid",
  })
  const scope = createScope(
    "workspace-private-example",
    "private-workspace-route",
    "Private workspace",
    true,
  )
  const createdFacts = createFacts(
    account.id,
    scope.scopeKey,
    "private-hash-example",
    "Private native key name",
    siteType,
  )
  const createdSecret = {
    correlation: {
      kind: correlationKinds.AccountKeyResource,
      ref: createdFacts.ref,
    },
    displayName: createdFacts.displayName,
    secret: "one-time-private-plaintext-example",
    secretAvailability:
      siteType === SITE_TYPES.DAHL
        ? ("recoverable" as const)
        : ("create-response-only" as const),
    credential: {
      accountName: account.name,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: account.baseUrl,
      siteType: account.siteType,
      tagIds: [],
    },
  }
  const submit = vi
    .fn()
    .mockResolvedValue({ facts: createdFacts, createdSecret })
  const createEditor =
    siteType === SITE_TYPES.DAHL
      ? {
          fields: [{ fieldId: "local_name", type: "text" as const }],
          initialValues: { local_name: "" },
          resolveDestinationScopeKey: () => scope.scopeKey,
          validate: vi.fn().mockReturnValue({ valid: true }),
          submit,
        }
      : createOpenRouterEditor({
          scopes: [scope],
          destinationScopeKey: scope.scopeKey,
          submit,
        })
  const { session, collection } = createNativeSession({
    scopes: [scope],
    createEditor,
  })
  createDisplayAccountApiContextMock.mockReturnValue({
    accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
    request: {},
  })
  legacyHarnessConfig = {
    accounts: [account],
    initialSelectedAccount: account.id,
  }

  render(<KeyManagement routeParams={{ accountId: account.id }} />, {
    withFeatureGuidanceProvider: true,
  })
  await waitFor(() =>
    expect(
      screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton),
    ).toBeEnabled(),
  )
  await user.click(screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton))
  await user.click(
    await screen.findByRole("button", {
      name:
        siteType === SITE_TYPES.DAHL
          ? "keyManagement:native.editor.dahl.create"
          : "keyManagement:native.editor.actions.save",
    }),
  )
  await screen.findByRole("dialog", {
    name:
      siteType === SITE_TYPES.DAHL
        ? "keyManagement:createdKey.title"
        : "keyManagement:oneTimeKey.title",
  })

  // The assertions below are about the secret actions, not the completed create.
  startProductAnalyticsActionMock.mockClear()
  trackCompleteMock.mockClear()

  return { account, createdFacts, createdSecret, user, collection }
}

function expectSecretActionTelemetry(
  actionId:
    | typeof PRODUCT_ANALYTICS_ACTION_IDS.CopyAccountTokenKey
    | typeof PRODUCT_ANALYTICS_ACTION_IDS.SaveAccountTokenToApiCredentialProfile,
  result: "success" | "failure",
) {
  expect(startProductAnalyticsActionMock).toHaveBeenCalledExactlyOnceWith({
    featureId: PRODUCT_ANALYTICS_FEATURE_IDS.KeyManagement,
    actionId,
    surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsKeyManagementRowActions,
    entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
  })
  expect(trackCompleteMock).toHaveBeenCalledExactlyOnceWith(
    result === "success"
      ? PRODUCT_ANALYTICS_RESULTS.Success
      : PRODUCT_ANALYTICS_RESULTS.Failure,
    {
      ...(result === "failure"
        ? { errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown }
        : {}),
      insights: {
        mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
        siteType: SITE_TYPES.OPENROUTER,
        selectedCount: 1,
      },
    },
  )

  const telemetryArguments = JSON.stringify([
    startProductAnalyticsActionMock.mock.calls,
    trackCompleteMock.mock.calls,
  ])
  for (const forbidden of [
    "one-time-private-plaintext-example",
    "native-account-private-example",
    "workspace-private-example",
    "private-workspace-route",
    "Private native key name",
    "private-hash-example",
    "private upstream detail",
  ]) {
    expect(telemetryArguments).not.toContain(forbidden)
  }
}

describe("KeyManagement native page integration", () => {
  it("keeps association scope and status selections unchanged during native creation", async () => {
    const user = userEvent.setup()
    const account = createAccount({
      id: "pending-account",
      siteType: SITE_TYPES.OPENROUTER,
    })
    const first = createScope("first", "first", "First workspace", true)
    const second = createScope("second", "second", "Second workspace", false)
    const submitted = deferred<any>()
    const submit = vi.fn(() => submitted.promise)
    const editor = createOpenRouterEditor({
      scopes: [first, second],
      destinationScopeKey: first.scopeKey,
      submit,
    })
    const { session } = createNativeSession({
      scopes: [first, second],
      createEditor: editor,
    })
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [account],
      initialSelectedAccount: account.id,
    }
    const view = render(
      <KeyManagement
        routeParams={{
          accountId: account.id,
          workspace: first.routeKey,
        }}
      />,
    )
    const status = await screen.findByTestId(
      KEY_MANAGEMENT_TEST_IDS.nativeStatusFilter,
    )
    await user.click(status)
    await user.click(
      await screen.findByRole("option", {
        name: "keyManagement:native.status.enabled",
      }),
    )
    expect(status).toHaveTextContent("keyManagement:native.status.enabled")
    const search = screen.getByPlaceholderText(
      "keyManagement:searchPlaceholder",
    )
    fireEvent.change(search, { target: { value: "pending search" } })
    expect(search).toHaveValue("pending search")
    view.rerender(
      <KeyManagement
        routeParams={{
          accountId: account.id,
          workspace: first.routeKey,
          associationId: "missing-association",
        }}
      />,
    )
    const add = await screen.findByTestId(
      KEY_MANAGEMENT_TEST_IDS.addTokenButton,
    )
    await waitFor(() => expect(add).toBeEnabled())
    await user.click(add)
    await user.click(
      await screen.findByTestId(
        KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton,
      ),
    )
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1))
    replaceWithinOptionsPageMock.mockClear()
    const scope = screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeScopeSelect)
    const currentStatus = screen.getByTestId(
      KEY_MANAGEMENT_TEST_IDS.nativeStatusFilter,
    )
    const initialScope = scope.textContent
    const initialStatus = currentStatus.textContent
    // Component-level event wiring complements Chromium's real keyboard reproduction.
    await user.click(scope)
    await user.click(
      await screen.findByRole("option", { name: /Second workspace/ }),
    )
    await user.click(currentStatus)
    await user.click(
      await screen.findByRole("option", {
        name: "keyManagement:native.status.enabled",
      }),
    )
    expect(scope).toHaveTextContent(initialScope!)
    expect(currentStatus).toHaveTextContent(initialStatus!)
    expect(replaceWithinOptionsPageMock).not.toHaveBeenCalled()
    act(() => {
      tokenListPropsSpy.mock.lastCall?.[0].onClearStatusFilter()
    })
    expect(currentStatus).toHaveTextContent(initialStatus!)
    act(() => {
      tokenListPropsSpy.mock.lastCall?.[0].onClearSearch()
    })
    expect(search).toHaveValue("pending search")
    expect(replaceWithinOptionsPageMock).not.toHaveBeenCalled()
    await act(async () =>
      submitted.reject(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
        }),
      ),
    )
    await waitFor(() =>
      expect(
        screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton),
      ).toBeEnabled(),
    )
    await user.click(
      screen.getByRole("button", {
        name: "common:actions.cancel",
      }),
    )
    await user.click(currentStatus)
    await user.click(
      await screen.findByRole("option", {
        name: "keyManagement:native.status.enabled",
      }),
    )
    expect(currentStatus).toHaveTextContent(
      "keyManagement:native.status.enabled",
    )
    expect(replaceWithinOptionsPageMock).toHaveBeenCalledWith("#keys", {
      accountId: account.id,
    })
    expect(submit).toHaveBeenCalledTimes(1)
    act(() => {
      tokenListPropsSpy.mock.lastCall?.[0].onClearStatusFilter()
    })
    expect(currentStatus).toHaveTextContent("keyManagement:native.status.all")
  })

  afterEach(() => vi.restoreAllMocks())

  it.each(["default", "all-groups"] as const)(
    "completes %s keys for the selected account and refreshes its inventory",
    async (mode) => {
      const user = userEvent.setup()
      const account = createAccount({
        id: "completion-account",
        siteType: SITE_TYPES.NEW_API,
      })
      const { session, collection } = createNativeSession({
        scopes: [createScope("default", "default", "Default", true)],
      })
      createDisplayAccountApiContextMock.mockReturnValue({
        accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
        request: {},
      })
      legacyHarnessConfig = {
        accounts: [account],
        initialSelectedAccount: account.id,
      }
      vi.spyOn(
        provisioningUi,
        "AccountKeyProvisioningDialog",
      ).mockImplementation(({ account: owner, mode: scope, onClose }) => (
        <div role="dialog" aria-label="Key completion">
          <p>
            {owner.id}:{scope}
          </p>
          <button onClick={onClose}>Finish completion</button>
        </div>
      ))
      render(<KeyManagement routeParams={{ accountId: account.id }} />)
      await waitFor(() => expect(collection.list).toHaveBeenCalled())
      await user.click(
        await screen.findByRole("button", {
          name: "keyManagement:tools.title",
        }),
      )
      await user.click(
        screen.getByRole("menuitem", {
          name: `keyManagement:provisioning.actions.${mode === "default" ? "default" : "allGroups"}`,
        }),
      )
      expect(
        await screen.findByRole("dialog", { name: "Key completion" }),
      ).toHaveTextContent(`${account.id}:${mode}`)
      collection.list.mockClear()
      await user.click(
        screen.getByRole("button", { name: "Finish completion" }),
      )
      await waitFor(() => expect(collection.list).toHaveBeenCalled())
      expect(
        screen.queryByRole("dialog", { name: "Key completion" }),
      ).not.toBeInTheDocument()
    },
  )

  it("keeps completion scoped to a selected account even when the all-account filter has one account", async () => {
    const account = createAccount({
      id: "filtered-account",
      siteType: SITE_TYPES.NEW_API,
    })
    const { session } = createNativeSession({
      scopes: [createScope("default", "default", "Default", true)],
    })
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [account],
      initialSelectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      allAccountsFilterAccountIds: [account.id],
    }
    render(<KeyManagement />)
    await waitFor(() => expect(accountSelectorPanelPropsSpy).toHaveBeenCalled())
    expect(
      screen.queryByRole("button", {
        name: "keyManagement:provisioning.actions.title",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:repairMissingKeys.action",
      }),
    ).toBeVisible()
  })

  beforeEach(() => {
    accountKeyResourceControllerOptionsSpy.mockReset()
    accountKeyResourceControllerReplaceRouteSpy.mockReset()
    accountKeyResourceEditorDialogPropsSpy.mockReset()
    accountSelectorPanelPropsSpy.mockReset()
    accountSummaryBarPropsSpy.mockReset()
    countSummaryPropsSpy.mockReset()
    tokenListPropsSpy.mockReset()
    addTokenDialogPropsSpy.mockReset()
    createDisplayAccountApiContextMock.mockReset()
    captureProfileFromAccountTokenMock.mockReset()
    oneTimeSecretDialogPropsSpy.mockReset()
    oneTimeSecretDialogHarnessState.disableAutoCopy = false
    replaceWithinOptionsPageMock.mockReset()
    sendRuntimeActionMessageMock.mockReset()
    startProductAnalyticsActionMock.mockReset()
    trackCompleteMock.mockReset()
    useKeyManagementMock.mockReset()
    useUserPreferencesContextMock.mockReset()
    legacyAddTokenSpy.mockReset()
    refreshServiceCredentialsSpy.mockReset()
    refreshServiceCredentialsSpy.mockResolvedValue(undefined)
    legacyRetryFailedAccountsSpy.mockReset()

    useKeyManagementMock.mockImplementation(useLegacyKeyManagementHarness)
    const newApi = {
      ...DEFAULT_PREFERENCES.newApi,
      baseUrl: "https://managed.example.invalid",
      userId: "1",
      username: "operator",
      password: "placeholder",
      totpSecret: "placeholder",
    }
    useUserPreferencesContextMock.mockReturnValue({
      preferences: {
        ...DEFAULT_PREFERENCES,
        managedSiteType: SITE_TYPES.NEW_API,
        newApi,
      },
      managedSiteType: SITE_TYPES.NEW_API,
      newApiBaseUrl: newApi.baseUrl,
      newApiUserId: newApi.userId,
      newApiUsername: newApi.username,
      newApiPassword: newApi.password,
      newApiTotpSecret: newApi.totpSecret,
    })
    sendRuntimeActionMessageMock.mockResolvedValue({ success: false })
    startProductAnalyticsActionMock.mockReturnValue({
      complete: trackCompleteMock,
    })
    captureProfileFromAccountTokenMock.mockResolvedValue({
      status: "captured",
      profile: { name: "Saved profile" },
    })
    testI18n.addResource(
      "en",
      "keyManagement",
      "native.delete.description",
      enKeyManagement.native.delete.description,
    )
  })

  it.each(["#account", "#balanceHistory"])(
    "does not let an exiting keys page replace the selected %s route",
    async (nextHash) => {
      const originalUrl = window.location.href
      try {
        window.history.replaceState(null, "", "#keys")
        legacyHarnessConfig = {
          accounts: [],
          initialSelectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
        }
        render(<KeyManagement />)
        await waitFor(() =>
          expect(accountKeyResourceControllerOptionsSpy).toHaveBeenCalled(),
        )
        const replaceRoute =
          accountKeyResourceControllerOptionsSpy.mock.calls.at(-1)![0]
            .replaceRoute
        const params = { accountId: "late-account", workspace: "account" }
        act(() => replaceRoute(params))
        expect(replaceWithinOptionsPageMock).toHaveBeenCalledWith(
          "#keys",
          params,
        )
        replaceWithinOptionsPageMock.mockClear()

        window.history.replaceState(null, "", nextHash)
        act(() => replaceRoute(params))
        expect(replaceWithinOptionsPageMock).not.toHaveBeenCalled()
        expect(window.location.hash).toBe(nextHash)
      } finally {
        window.history.replaceState(null, "", originalUrl)
      }
    },
  )

  it.each(["success", "missing", "failed"])(
    "opens the selected Vercel console or reports recovery failure (%s)",
    async (outcome) => {
      vi.mocked(notify.error).mockClear()
      const route = vi.spyOn(siteRouteResolver, "resolveAccountSiteRouteUrl")
      const createTab = vi
        .spyOn(browserTabs, "createTab")
        .mockResolvedValue({} as never)
      if (outcome === "failed") route.mockRejectedValue(new Error("offline"))
      else
        route.mockResolvedValue(
          outcome === "success"
            ? "https://vercel.com/team/~/ai-gateway/api-keys"
            : null,
        )
      const account = createAccount({
        id: "vercel",
        siteType: SITE_TYPES.VERCEL_AI_GATEWAY,
        baseUrl: "https://vercel.com",
      })
      const { session } = createNativeSession({
        scopes: [createScope("account", "account", "Account", true)],
      })
      createDisplayAccountApiContextMock.mockReturnValue({
        accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
        request: {},
      })
      legacyHarnessConfig = {
        accounts: [account],
        initialSelectedAccount: account.id,
      }
      render(<KeyManagement routeParams={{ accountId: account.id }} />)
      const user = userEvent.setup()
      await user.click(
        await screen.findByRole("button", {
          name: /openConsole|Open Vercel console/i,
        }),
      )
      if (outcome === "success") {
        await waitFor(() =>
          expect(createTab).toHaveBeenCalledWith(
            "https://vercel.com/team/~/ai-gateway/api-keys",
            true,
          ),
        )
        expect(notify.error).not.toHaveBeenCalled()
      } else {
        await waitFor(() =>
          expect(notify.error).toHaveBeenCalledExactlyOnceWith(
            "keyManagement:native.editor.vercelAiGateway.consoleFailed",
          ),
        )
        expect(createTab).not.toHaveBeenCalled()
      }
      route.mockRestore()
      createTab.mockRestore()
    },
  )

  it.each([
    SITE_TYPES.NEW_API,
    SITE_TYPES.SUB2API,
    SITE_TYPES.VO_API_V2,
    SITE_TYPES.AIHUBMIX,
    SITE_TYPES.OPENROUTER,
  ])(
    "uses real provider-neutral delete and authentication copy for %s",
    async (siteType) => {
      const user = userEvent.setup()
      const locale = createInstance()
      await locale.init({
        lng: "zh-CN",
        fallbackLng: "en",
        resources: {
          "zh-CN": { keyManagement: zhKeyManagement },
          en: { keyManagement: enKeyManagement },
        },
        interpolation: { escapeValue: false },
      })
      const account = createAccount({
        id: "native-account",
        name: "Example account",
        siteType,
        baseUrl: "https://native.example.invalid",
      })
      const scope = createScope("account", "account", "Example account", true)
      const originalFacts = createFacts(
        account.id,
        scope.scopeKey,
        "private-id",
        "Example key",
      )
      const facts = {
        ...originalFacts,
        ref: { ...originalFacts.ref, siteType },
      }
      const deleteResource = vi
        .fn()
        .mockRejectedValue(
          new AccountKeyResourceError({ code: "authentication_failed" }),
        )
      const { session } = createNativeSession({
        scopes: [scope],
        rows: [facts],
        deleteResource,
      })
      createDisplayAccountApiContextMock.mockReturnValue({
        accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
        request: {},
      })
      legacyHarnessConfig = {
        accounts: [account],
        initialSelectedAccount: account.id,
      }
      render(
        <I18nextProvider i18n={locale}>
          <KeyManagement
            routeParams={{ accountId: account.id, workspace: scope.routeKey }}
          />
        </I18nextProvider>,
        { withFeatureGuidanceProvider: true },
      )
      await user.click(await screen.findByRole("button", { name: "删除密钥" }))
      const description = await screen.findByText(
        "要永久删除密钥 Example key 吗？删除后无法恢复。",
      )
      expect(description).toBeVisible()
      expect(description).not.toHaveTextContent("OpenRouter")
      await user.click(
        screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeDeleteConfirmButton),
      )
      expect(
        await screen.findByText("请重新登录或更新此账号的凭据，然后重试。"),
      ).toBeVisible()
      expect(document.body).not.toHaveTextContent(
        "OpenRouter Management API Key",
      )
      expect(deleteResource).toHaveBeenCalledTimes(1)
    },
  )

  it("echoes the exact applied transition through the real controller and preserves its focus workflow until deliberate secret close", async () => {
    const user = userEvent.setup()
    const account = createAccount({
      id: "native-account",
      name: "Native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native.example.invalid",
    })
    const firstScope = createScope(
      "workspace-first-id",
      "first",
      "First workspace",
      true,
    )
    const secondScope = createScope(
      "workspace-second-id",
      "second",
      "Second workspace",
      false,
    )
    const createdFacts = createFacts(
      account.id,
      secondScope.scopeKey,
      "resource-created-example",
      "Created native key",
    )
    const createdSecret = {
      correlation: {
        kind: correlationKinds.AccountKeyResource,
        ref: createdFacts.ref,
      },
      displayName: createdFacts.displayName,
      secret: "one-time-secret-example",
      secretAvailability: "create-response-only" as const,
      credential: {
        accountName: account.name,
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: account.baseUrl,
        siteType: account.siteType,
        tagIds: [],
      },
    }
    const createEditor = createOpenRouterEditor({
      scopes: [firstScope, secondScope],
      destinationScopeKey: secondScope.scopeKey,
      submit: vi.fn().mockResolvedValue({
        facts: createdFacts,
        createdSecret,
      }),
    })
    const { session } = createNativeSession({
      scopes: [firstScope, secondScope],
      createEditor,
    })
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [account],
      initialSelectedAccount: account.id,
    }

    function RouteHarness() {
      const [routeParams, setRouteParams] = useState<Record<string, string>>({
        accountId: account.id,
        workspace: firstScope.routeKey,
      })
      replaceWithinOptionsPageMock.mockImplementation(
        (_hash: string, params?: Record<string, string>) => {
          if (params) queueMicrotask(() => setRouteParams(params))
        },
      )
      return <KeyManagement routeParams={routeParams} />
    }

    render(<RouteHarness />)

    await waitFor(() =>
      expect(
        screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton),
      ).toBeEnabled(),
    )
    await user.click(screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton))
    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      }),
    )

    await waitFor(() =>
      expect(
        accountKeyResourceControllerReplaceRouteSpy.mock.calls.some(
          ([params, transition]) =>
            params.workspace === secondScope.routeKey && transition,
        ),
      ).toBe(true),
    )
    const [, requestedTransition] =
      accountKeyResourceControllerReplaceRouteSpy.mock.calls.find(
        ([params, transition]) =>
          params.workspace === secondScope.routeKey && transition,
      ) ?? []
    expect(requestedTransition).toBeDefined()
    const echoedOptions = accountKeyResourceControllerOptionsSpy.mock.calls
      .map(([options]) => options as any)
      .find(
        (options) =>
          options.routeParams?.workspace === secondScope.routeKey &&
          options.routeTransition,
      )
    expect(echoedOptions?.routeTransition).toBe(requestedTransition)

    await waitFor(() =>
      expect(
        oneTimeSecretDialogPropsSpy.mock.calls.some(
          ([props]) => (props as any).isOpen,
        ),
      ).toBe(true),
    )
    await screen.findByRole("dialog", {
      name: "keyManagement:oneTimeKey.title",
    })

    const editorWorkflowProps =
      accountKeyResourceEditorDialogPropsSpy.mock.calls
        .map(([props]) => props as any)
        .find((props) => props.focusWorkflowId)
    const secretWorkflowProps = oneTimeSecretDialogPropsSpy.mock.calls
      .map(([props]) => props as any)
      .find((props) => props.isOpen)
    expect(editorWorkflowProps?.focusWorkflowId).toMatch(
      /^account-key-resource-editor-/,
    )
    expect(secretWorkflowProps?.focusWorkflowId).toBe(
      editorWorkflowProps?.focusWorkflowId,
    )
    expect(editorWorkflowProps?.onTerminalCloseSettled).toEqual(
      expect.any(Function),
    )
    expect(secretWorkflowProps?.result).toBe(createdSecret)

    await waitFor(() =>
      expect(oneTimeSecretDialogPropsSpy.mock.lastCall?.[0]).toMatchObject({
        isOpen: true,
        result: createdSecret,
      }),
    )
    act(() => (oneTimeSecretDialogPropsSpy.mock.lastCall?.[0] as any).onClose())
    await waitFor(() =>
      expect(oneTimeSecretDialogPropsSpy.mock.lastCall?.[0]).toMatchObject({
        isOpen: false,
        result: null,
      }),
    )
  })

  it.each([
    { operation: "copy", outcome: "success" },
    { operation: "copy", outcome: "failure" },
    { operation: "save", outcome: "success" },
    { operation: "save", outcome: "failure" },
  ] as const)(
    "wires the real one-time $operation $outcome outcome to exactly one native action span",
    async ({ operation, outcome }) => {
      oneTimeSecretDialogHarnessState.disableAutoCopy = true
      const clipboardWrite = vi.fn()
      if (operation === "copy") {
        clipboardWrite.mockImplementation(() =>
          outcome === "success"
            ? Promise.resolve()
            : Promise.reject(new Error("private upstream detail")),
        )
      } else {
        captureProfileFromAccountTokenMock.mockImplementation(() =>
          outcome === "success"
            ? Promise.resolve({
                status: "captured",
                profile: { name: "Saved profile" },
              })
            : Promise.reject(new Error("private upstream detail")),
        )
      }
      const { user } = await renderCreatedNativeSecret()

      if (operation === "copy") {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: { writeText: clipboardWrite },
        })
        await user.click(
          screen.getByRole("button", {
            name: "keyManagement:oneTimeKey.copy",
          }),
        )
      } else {
        await user.click(
          screen.getByTestId(TOKEN_PROVISIONING_TEST_IDS.oneTimeKeySaveButton),
        )
      }

      await waitFor(() => expect(trackCompleteMock).toHaveBeenCalledTimes(1))
      expectSecretActionTelemetry(
        operation === "copy"
          ? PRODUCT_ANALYTICS_ACTION_IDS.CopyAccountTokenKey
          : PRODUCT_ANALYTICS_ACTION_IDS.SaveAccountTokenToApiCredentialProfile,
        outcome,
      )
    },
  )

  it("hands a recoverable Dahl creation secret directly to Allocate without recommending vault storage", async () => {
    oneTimeSecretDialogHarnessState.disableAutoCopy = true
    const { user, createdFacts, collection } = await renderCreatedNativeSecret(
      SITE_TYPES.DAHL,
    )
    expect(
      screen.queryByTestId(TOKEN_PROVISIONING_TEST_IDS.oneTimeKeySaveButton),
    ).not.toBeInTheDocument()
    expect(oneTimeSecretDialogPropsSpy.mock.lastCall?.[0]).toMatchObject({
      description: "keyManagement:native.editor.dahl.createdHelp",
      nextAction: {
        label: "keyManagement:native.editor.dahl.allocate",
        disabled: false,
      },
    })
    collection.openEditEditor.mockResolvedValue({
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn(),
    })
    await user.click(
      within(
        screen.getByRole("dialog", { name: "keyManagement:createdKey.title" }),
      ).getByRole("button", {
        name: "keyManagement:native.editor.dahl.allocate",
      }),
    )
    await waitFor(() =>
      expect(collection.openEditEditor).toHaveBeenCalledWith(
        createdFacts.ref,
        expect.anything(),
        expect.objectContaining({ action: "allocate" }),
      ),
    )
    expect(
      screen.queryByRole("dialog", { name: "keyManagement:createdKey.title" }),
    ).not.toBeInTheDocument()
  })

  it("deliberately cancels then confirms an unhandled secret close without recording a copy/save action or retaining dialog contents", async () => {
    oneTimeSecretDialogHarnessState.disableAutoCopy = true
    const { createdSecret, user } = await renderCreatedNativeSecret()

    await user.click(
      screen.getByTestId(TOKEN_PROVISIONING_TEST_IDS.oneTimeKeyCloseButton),
    )
    const closeConfirmation = await screen.findByRole("dialog", {
      name: "keyManagement:oneTimeKey.closeConfirm.title",
    })
    await user.click(
      within(closeConfirmation).getByRole("button", {
        name: "keyManagement:oneTimeKey.closeConfirm.cancel",
      }),
    )
    expect(screen.getByDisplayValue(createdSecret.secret)).toBeInTheDocument()
    expect(startProductAnalyticsActionMock).not.toHaveBeenCalled()
    expect(trackCompleteMock).not.toHaveBeenCalled()

    await user.click(
      screen.getByTestId(TOKEN_PROVISIONING_TEST_IDS.oneTimeKeyCloseButton),
    )
    await user.click(
      await screen.findByTestId(
        TOKEN_PROVISIONING_TEST_IDS.oneTimeKeyConfirmCloseButton,
      ),
    )

    await waitFor(() =>
      expect(
        screen.queryByDisplayValue(createdSecret.secret),
      ).not.toBeInTheDocument(),
    )
    expect(startProductAnalyticsActionMock).not.toHaveBeenCalled()
    expect(trackCompleteMock).not.toHaveBeenCalled()
  })

  it("echoes a native route transition only when its requested route is applied", async () => {
    const user = userEvent.setup()
    const account = createAccount({
      id: "native-account",
      name: "Native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native.example.invalid",
    })
    const firstScope = createScope(
      "workspace-first-id",
      "first",
      "First workspace",
      true,
    )
    const secondScope = createScope(
      "workspace-second-id",
      "second",
      "Second workspace",
      false,
    )
    const createdFacts = createFacts(
      account.id,
      secondScope.scopeKey,
      "resource-created-example",
      "Created native key",
    )
    const createdSecret = {
      correlation: {
        kind: correlationKinds.AccountKeyResource,
        ref: createdFacts.ref,
      },
      displayName: createdFacts.displayName,
      secret: "one-time-secret-example",
      secretAvailability: "create-response-only" as const,
      credential: {
        accountName: account.name,
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: account.baseUrl,
        siteType: account.siteType,
        tagIds: [],
      },
    }
    const createEditor = createOpenRouterEditor({
      scopes: [firstScope, secondScope],
      destinationScopeKey: secondScope.scopeKey,
      submit: vi.fn().mockResolvedValue({
        facts: createdFacts,
        createdSecret,
      }),
    })
    const { session } = createNativeSession({
      scopes: [firstScope, secondScope],
      createEditor,
    })
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [account],
      initialSelectedAccount: account.id,
    }

    let applyRoute!: (params: Record<string, string>) => void
    let pendingTransitionRoute: Record<string, string> | undefined
    function RouteHarness() {
      const [routeParams, setRouteParams] = useState<Record<string, string>>({
        accountId: account.id,
        workspace: firstScope.routeKey,
      })
      applyRoute = setRouteParams
      return <KeyManagement routeParams={routeParams} />
    }
    replaceWithinOptionsPageMock.mockImplementation(
      (_hash: string, params?: Record<string, string>) => {
        if (params?.workspace === secondScope.routeKey) {
          pendingTransitionRoute = params
        }
      },
    )

    render(<RouteHarness />)

    await waitFor(() =>
      expect(
        screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton),
      ).toBeEnabled(),
    )
    await user.click(screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton))
    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      }),
    )
    await waitFor(() =>
      expect(pendingTransitionRoute).toEqual({
        accountId: account.id,
        workspace: secondScope.routeKey,
      }),
    )

    const pendingTransition = accountKeyResourceControllerOptionsSpy.mock.calls
      .map(([options]) => (options as any).routeTransition)
      .find(Boolean) as AccountKeyResourceRouteTransition | undefined
    expect(pendingTransition).toBeUndefined()

    act(() =>
      applyRoute({
        ...pendingTransitionRoute!,
        unrelated: "must-not-acknowledge",
      }),
    )
    await waitFor(() =>
      expect(
        (accountKeyResourceControllerOptionsSpy.mock.lastCall?.[0] as any)
          .routeParams,
      ).toEqual({
        ...pendingTransitionRoute,
        unrelated: "must-not-acknowledge",
      }),
    )
    expect(
      (accountKeyResourceControllerOptionsSpy.mock.lastCall?.[0] as any)
        .routeTransition,
    ).toBeUndefined()
    await waitFor(() =>
      expect(oneTimeSecretDialogPropsSpy.mock.lastCall?.[0]).toMatchObject({
        isOpen: false,
        result: null,
      }),
    )
    act(() => applyRoute(pendingTransitionRoute!))

    await waitFor(() =>
      expect(
        (accountKeyResourceControllerOptionsSpy.mock.lastCall?.[0] as any)
          .routeParams,
      ).toEqual(pendingTransitionRoute),
    )
    expect(
      (accountKeyResourceControllerOptionsSpy.mock.lastCall?.[0] as any)
        .routeTransition,
    ).toBeUndefined()
  })

  it("publishes settled native accounts incrementally with honest per-account summary counts", async () => {
    const user = userEvent.setup()
    const loadedAccount = createAccount({
      id: "native-loaded-account",
      name: "Loaded native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://loaded.example.invalid",
    })
    const emptyAccount = createAccount({
      id: "native-empty-account",
      name: "Empty native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://empty.example.invalid",
    })
    const failedAccount = createAccount({
      id: "native-failed-account",
      name: "Failed native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://failed.example.invalid",
    })
    const scope = createScope(
      "workspace-example-id",
      "default",
      "Default workspace",
      true,
    )
    const loadedList = deferred<{ items: ReturnType<typeof createFacts>[] }>()
    const emptyList = deferred<{ items: ReturnType<typeof createFacts>[] }>()
    const failedList = deferred<{ items: ReturnType<typeof createFacts>[] }>()
    const lists = new Map([
      [loadedAccount.id, loadedList],
      [emptyAccount.id, emptyList],
      [failedAccount.id, failedList],
    ])
    createDisplayAccountApiContextMock.mockImplementation((account: any) => ({
      accountKeyResources: {
        open: vi.fn().mockResolvedValue({
          resolveDefaultScope: vi.fn().mockResolvedValue(scope),
          openCollection: vi.fn().mockResolvedValue({
            list: vi.fn(() => lists.get(account.id)!.promise),
          }),
        }),
      },
      request: {},
    }))
    legacyHarnessConfig = {
      accounts: [loadedAccount, emptyAccount, failedAccount],
      initialSelectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      accountSummaryItems: [
        { accountId: loadedAccount.id, name: loadedAccount.name, count: 0 },
        { accountId: emptyAccount.id, name: emptyAccount.name, count: 0 },
        { accountId: failedAccount.id, name: failedAccount.name, count: 0 },
      ],
    }

    render(
      <KeyManagement
        routeParams={{ accountId: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE }}
      />,
    )

    await waitFor(() =>
      expect(accountSummaryBarPropsSpy.mock.lastCall?.[0]).toMatchObject({
        items: expect.arrayContaining([
          expect.objectContaining({ accountId: loadedAccount.id, count: null }),
          expect.objectContaining({
            accountId: emptyAccount.id,
            count: null,
            hasData: false,
            isLoading: true,
          }),
          expect.objectContaining({ accountId: failedAccount.id, count: null }),
        ]),
      }),
    )

    act(() =>
      loadedList.resolve({
        items: [
          createFacts(
            loadedAccount.id,
            scope.scopeKey,
            "resource-loaded",
            "Incrementally visible native key",
          ),
        ],
      }),
    )
    await user.click(
      await screen.findByTestId(KEY_MANAGEMENT_TEST_IDS.expandAllButton),
    )
    await waitFor(() =>
      expect(
        screen.getByText("Incrementally visible native key"),
      ).toBeVisible(),
    )
    expect(accountSummaryBarPropsSpy.mock.lastCall?.[0]).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          accountId: loadedAccount.id,
          count: 1,
          hasData: true,
          isLoading: false,
        }),
        expect.objectContaining({
          accountId: emptyAccount.id,
          count: null,
          hasData: false,
          isLoading: true,
        }),
        expect.objectContaining({ accountId: failedAccount.id, count: null }),
      ]),
    })

    act(() => emptyList.resolve({ items: [] }))
    expect(screen.getByText(scope.displayName)).toBeVisible()
    await waitFor(() =>
      expect(accountSummaryBarPropsSpy.mock.lastCall?.[0]).toMatchObject({
        items: expect.arrayContaining([
          expect.objectContaining({
            accountId: emptyAccount.id,
            count: 0,
            hasData: false,
            isLoading: false,
          }),
        ]),
      }),
    )

    act(() => failedList.reject(new Error("failed")))
    await waitFor(() =>
      expect(accountSummaryBarPropsSpy.mock.lastCall?.[0]).toMatchObject({
        items: expect.arrayContaining([
          expect.objectContaining({
            accountId: loadedAccount.id,
            count: 1,
            hasData: true,
            isLoading: false,
          }),
          expect.objectContaining({
            accountId: failedAccount.id,
            count: null,
            errorType: "load-failed",
          }),
        ]),
      }),
    )
    expect(screen.getByText("Incrementally visible native key")).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:actions.retryFailed",
      }),
    ).toBeEnabled()
  })

  it.each([SITE_TYPES.OPENROUTER, SITE_TYPES.NEW_API])(
    "routes Add and refresh through registered native key management for %s",
    async (siteType) => {
      // Registration, not the provider name, opts an account into the native UI.
      const originalGetCapabilities = capabilityRegistry.getSiteTypeCapabilities
      const nativeCapability = originalGetCapabilities(SITE_TYPES.OPENROUTER)
        .account!.keyResourceManagement
      vi.spyOn(
        capabilityRegistry,
        "getSiteTypeCapabilities",
      ).mockImplementation((type) => {
        const capabilities = originalGetCapabilities(type)
        return type === siteType
          ? {
              ...capabilities,
              account: {
                ...capabilities.account,
                keyResourceManagement: nativeCapability,
              },
            }
          : capabilities
      })
      const user = userEvent.setup()
      const account = createAccount({
        id: "native-account",
        name: "Native account",
        siteType,
        baseUrl: "https://native.example.invalid",
      })
      const scope = createScope(
        "workspace-example-id",
        "default",
        "Default workspace",
        true,
      )
      const createEditor = createOpenRouterEditor({
        scopes: [scope],
        destinationScopeKey: scope.scopeKey,
        submit: vi.fn(),
      })
      if (siteType === SITE_TYPES.NEW_API) {
        const nativeEditor = newApiEditorForAccount(account)
        Object.assign(createEditor, nativeEditor)
      }
      const { session } = createNativeSession({
        scopes: [scope],
        createEditor,
      })
      createDisplayAccountApiContextMock.mockReturnValue({
        accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
        request: {},
      })
      legacyHarnessConfig = {
        accounts: [account],
        initialSelectedAccount: account.id,
        isManagedSiteChannelStatusSupported: true,
      }

      render(
        <KeyManagement
          routeParams={{ accountId: account.id, workspace: scope.routeKey }}
        />,
      )

      const addButton = await screen.findByTestId(
        KEY_MANAGEMENT_TEST_IDS.addTokenButton,
      )
      await waitFor(() => expect(addButton).toBeEnabled())
      expect(
        screen.queryByText("keyManagement:managedSiteStatus.pageUnsupported"),
      ).toBeNull()
      expect(
        screen.getByTestId(
          KEY_MANAGEMENT_TEST_IDS.openSelectedAccountModelsButton,
        ),
      ).toBeVisible()
      expect(
        screen.getByRole("button", {
          name: "keyManagement:tools.title",
        }),
      ).toBeVisible()
      expect(
        screen.queryByText(
          "keyManagement:managedSiteStatus.nativeResourceUnsupported",
        ),
      ).toBeNull()
      expect(
        screen.getByRole("button", {
          name: "keyManagement:managedSiteStatus.actions.refresh",
        }),
      ).toBeVisible()

      refreshServiceCredentialsSpy.mockClear()
      await user.click(
        screen.getByRole("button", { name: "keyManagement:refreshTokenList" }),
      )
      await waitFor(() =>
        expect(session.openCollection).toHaveBeenCalledTimes(2),
      )
      expect(refreshServiceCredentialsSpy).not.toHaveBeenCalled()

      await user.click(addButton)

      await waitFor(() =>
        expect(session.openCreateEditor).toHaveBeenCalledTimes(1),
      )
      expect(legacyAddTokenSpy).not.toHaveBeenCalled()
      expect(addTokenDialogPropsSpy.mock.lastCall?.[0]).toMatchObject({
        isOpen: false,
      })
    },
  )

  it("keeps the default workspace usable while exposing and retrying a partial workspace inventory", async () => {
    const user = userEvent.setup()
    const account = createAccount({
      id: "native-account",
      name: "Native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native.example.invalid",
    })
    const defaultScope = {
      ...createScope(
        "workspace-default-id",
        "default",
        "Default workspace",
        true,
      ),
      secondaryLabel: "Workspace owner",
    }
    const teamScope = {
      ...createScope("workspace-team-id", "team", "Team workspace", false),
      secondaryLabel: "Team member",
    }
    const facts = createFacts(
      account.id,
      defaultScope.scopeKey,
      "opaque-resource-example",
    )
    const { collection, session } = createNativeSession({
      scopes: [defaultScope],
      rows: [facts],
    })
    const listScopeInventory = vi.fn().mockResolvedValue({
      scopes: [defaultScope],
      partialFailure: {
        code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
      },
    })
    const refreshScopeInventory = vi.fn().mockResolvedValue({
      scopes: [defaultScope, teamScope],
    })
    Object.assign(session, { listScopeInventory, refreshScopeInventory })
    const open = vi.fn().mockResolvedValue(session)
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [account],
      initialSelectedAccount: account.id,
    }

    render(
      <KeyManagement
        routeParams={{
          accountId: account.id,
          workspace: defaultScope.routeKey,
        }}
      />,
    )

    expect(
      await screen.findByText("keyManagement:openRouter.workspace.partial"),
    ).toBeVisible()
    expect(screen.getByText(facts.displayName)).toBeVisible()
    const selector = screen.getByRole("combobox", {
      name: "keyManagement:openRouter.workspace.label",
    })
    expect(selector).toBeEnabled()
    await user.click(selector)
    const defaultOption = await screen.findByRole("option", {
      name: /Default workspace/,
    })
    expect(defaultOption).toHaveTextContent("Workspace owner")
    await user.click(defaultOption)

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:openRouter.workspace.retry",
      }),
    )

    await waitFor(() => expect(refreshScopeInventory).toHaveBeenCalledOnce())
    await waitFor(() =>
      expect(
        screen.queryByText("keyManagement:openRouter.workspace.partial"),
      ).toBeNull(),
    )
    expect(screen.getByText(facts.displayName)).toBeVisible()
    expect(open).toHaveBeenCalledOnce()
    expect(collection.list).toHaveBeenCalledOnce()
  })

  it("opens the native editor for an ordinary New API account without an implicit scope selector", async () => {
    const account = createAccount({
      id: "new-api-account",
      siteType: SITE_TYPES.NEW_API,
    })
    const scope = createScope("account", "account", "Account", true)
    const createEditor = newApiEditorForAccount(account)
    const { session } = createNativeSession({
      scopes: [scope],
      createEditor: { ...createEditor, submit: vi.fn() },
    })
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [account],
      initialSelectedAccount: account.id,
    }
    render(<KeyManagement routeParams={{ accountId: account.id }} />)
    expect(
      screen.queryByRole("combobox", {
        name: "keyManagement:native.scope.label",
      }),
    ).not.toBeInTheDocument()
    const addButton = await screen.findByTestId(
      KEY_MANAGEMENT_TEST_IDS.addTokenButton,
    )
    await waitFor(() => expect(addButton).toBeEnabled())
    expect(
      screen.queryByRole("combobox", {
        name: "keyManagement:native.scope.label",
      }),
    ).not.toBeInTheDocument()
    await userEvent.setup().click(addButton)
    await waitFor(() => expect(session.openCreateEditor).toHaveBeenCalledOnce())
    expect(addTokenDialogPropsSpy.mock.lastCall?.[0].isOpen).toBe(false)
    await waitFor(() =>
      expect(
        accountKeyResourceEditorDialogPropsSpy.mock.lastCall?.[0].editor,
      ).not.toBeNull(),
    )
  })

  it("opens one native editor for the sole filtered account in all-account mode", async () => {
    const user = userEvent.setup()
    const account = createAccount({
      id: "native-account",
      name: "Native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native.example.invalid",
    })
    const scope = createScope(
      "workspace-example-id",
      "default",
      "Default workspace",
      true,
    )
    const createEditor = createOpenRouterEditor({
      scopes: [scope],
      destinationScopeKey: scope.scopeKey,
      submit: vi.fn(),
    })
    const { session } = createNativeSession({ scopes: [scope], createEditor })
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [account],
      initialSelectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      allAccountsFilterAccountIds: [account.id],
    }

    render(
      <KeyManagement
        routeParams={{ accountId: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE }}
      />,
    )

    const addButton = await screen.findByTestId(
      KEY_MANAGEMENT_TEST_IDS.addTokenButton,
    )
    await waitFor(() => expect(addButton).toBeEnabled())
    await user.click(addButton)

    expect(
      await screen.findByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditor),
    ).toBeVisible()
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    expect(session.openCreateEditor).toHaveBeenCalledOnce()
    expect(legacyAddTokenSpy).not.toHaveBeenCalled()
    expect(addTokenDialogPropsSpy.mock.lastCall?.[0]).toMatchObject({
      isOpen: true,
      preSelectedAccountId: account.id,
    })
  })

  it("keeps Add disabled when the selected native scope cannot be loaded", async () => {
    const user = userEvent.setup()
    const account = createAccount({
      id: "native-account",
      name: "Native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native.example.invalid",
    })
    const open = vi.fn().mockRejectedValue(
      new AccountKeyResourceError({
        code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.AuthenticationFailed,
      }),
    )
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [account],
      initialSelectedAccount: account.id,
    }

    render(<KeyManagement routeParams={{ accountId: account.id }} />)

    await waitFor(() => expect(open).toHaveBeenCalledTimes(1))
    expect(
      await screen.findByText("keyManagement:loadError.title"),
    ).toBeVisible()
    expect(screen.queryByText("keyManagement:native.scope.error")).toBeNull()
    expect(
      screen.queryByText("keyManagement:openRouter.workspace.error"),
    ).toBeNull()
    expect(
      screen.queryByRole("combobox", {
        name: "keyManagement:openRouter.workspace.label",
      }),
    ).toBeNull()
    expect(screen.queryByText("keyManagement:noKeys")).toBeNull()
    expect(screen.queryByText("keyManagement:createFirstKey")).toBeNull()
    const addButton = screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton)
    expect(addButton).toBeDisabled()
    await user.click(addButton)
    expect(legacyAddTokenSpy).not.toHaveBeenCalled()
    expect(
      accountKeyResourceEditorDialogPropsSpy.mock.lastCall?.[0],
    ).toMatchObject({
      editor: null,
    })
  })

  it.each([
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.AuthenticationFailed,
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.PermissionDenied,
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
  ])(
    "retries a workspace scope request after %s without showing a second key load error",
    async (code) => {
      const user = userEvent.setup()
      const account = createAccount({
        id: "native-retry-account",
        name: "Native retry account",
        siteType: SITE_TYPES.OPENROUTER,
        baseUrl: "https://native-retry.example.invalid",
      })
      const scope = createScope(
        "workspace-retry-id",
        "retry-workspace",
        "Retry workspace",
        true,
      )
      const facts = createFacts(
        account.id,
        scope.scopeKey,
        "retry-resource-example",
        "Recovered native key",
      )
      const { session } = createNativeSession({
        scopes: [scope],
        rows: [facts],
      })
      session.listScopes.mockRejectedValueOnce(
        new AccountKeyResourceError({ code }),
      )
      createDisplayAccountApiContextMock.mockReturnValue({
        accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
        request: {},
      })
      legacyHarnessConfig = {
        accounts: [account],
        initialSelectedAccount: account.id,
      }

      render(<KeyManagement routeParams={{ accountId: account.id }} />)

      await waitFor(() => expect(session.listScopes).toHaveBeenCalledOnce())
      const workspaceError = await screen.findByText(
        "keyManagement:openRouter.workspace.error",
      )
      expect(workspaceError).toBeVisible()
      expect(screen.queryByText("keyManagement:loadError.title")).toBeNull()
      expect(screen.queryByText("keyManagement:noKeys")).toBeNull()
      expect(screen.queryByText("keyManagement:createFirstKey")).toBeNull()
      expect(
        screen.getByRole("combobox", {
          name: "keyManagement:openRouter.workspace.label",
        }),
      ).toBeDisabled()

      await user.click(
        screen.getByRole("button", {
          name: "keyManagement:openRouter.workspace.retry",
        }),
      )

      await waitFor(() => expect(session.listScopes).toHaveBeenCalledTimes(2))
      await waitFor(() =>
        expect(
          screen.queryByText("keyManagement:openRouter.workspace.error"),
        ).toBeNull(),
      )
      expect(screen.getByText(facts.displayName)).toBeVisible()
      expect(
        screen.getByRole("combobox", {
          name: "keyManagement:openRouter.workspace.label",
        }),
      ).toBeEnabled()
    },
  )

  it("clears workspace routing when switching from a native account to another account or all accounts", async () => {
    const user = userEvent.setup()
    const nativeAccount = createAccount({
      id: "native-account",
      name: "Native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native.example.invalid",
    })
    const legacyAccount = createAccount({
      id: "legacy-account",
      name: "Legacy account",
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://legacy.example.invalid",
    })
    const scope = createScope(
      "workspace-example-id",
      "default",
      "Default workspace",
      true,
    )
    const { session } = createNativeSession({ scopes: [scope] })
    createDisplayAccountApiContextMock.mockImplementation((account: any) => ({
      ...(account.siteType === SITE_TYPES.OPENROUTER
        ? { accountKeyResources: { open: vi.fn().mockResolvedValue(session) } }
        : {}),
      request: {},
    }))
    legacyHarnessConfig = {
      accounts: [nativeAccount, legacyAccount],
      initialSelectedAccount: nativeAccount.id,
    }

    render(
      <KeyManagement
        routeParams={{
          accountId: nativeAccount.id,
          workspace: scope.routeKey,
        }}
      />,
    )

    const accountSelect = await screen.findByTestId(
      KEY_MANAGEMENT_TEST_IDS.accountScopeSelect,
    )
    await user.click(accountSelect)
    await user.click(
      await screen.findByRole("option", { name: legacyAccount.name }),
    )
    expect(replaceWithinOptionsPageMock).toHaveBeenLastCalledWith("#keys", {
      accountId: legacyAccount.id,
    })

    await user.click(accountSelect)
    await user.click(
      await screen.findByTestId(KEY_MANAGEMENT_TEST_IDS.accountScopeAllOption),
    )
    expect(replaceWithinOptionsPageMock).toHaveBeenLastCalledWith("#keys", {
      accountId: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
    })
  })

  it("shows enabled native rows after a single-account status filter is hidden in all-account mode", async () => {
    const user = userEvent.setup()
    const nativeAccount = createAccount({
      id: "native-filter-account",
      name: "Native filter account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native-filter.example.invalid",
    })
    const scope = createScope(
      "workspace-filter-id",
      "filter",
      "Filter workspace",
      true,
    )
    const enabledRow = createFacts(
      nativeAccount.id,
      scope.scopeKey,
      "resource-enabled",
      "Enabled native key",
    )
    const disabledRow = {
      ...createFacts(
        nativeAccount.id,
        scope.scopeKey,
        "resource-disabled",
        "Disabled native key",
      ),
      status: "disabled" as const,
    }
    const { session } = createNativeSession({
      scopes: [scope],
      rows: [enabledRow, disabledRow] as any,
    })
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [nativeAccount],
      initialSelectedAccount: nativeAccount.id,
    }

    render(<KeyManagement routeParams={{ accountId: nativeAccount.id }} />)

    const statusFilter = await screen.findByRole("combobox", {
      name: "keyManagement:native.statusFilter.label",
    })
    await waitFor(() =>
      expect(screen.getByText(enabledRow.displayName)).toBeVisible(),
    )
    await user.click(statusFilter)
    await user.click(
      await screen.findByRole("option", {
        name: "keyManagement:native.status.disabled",
      }),
    )
    await waitFor(() =>
      expect(screen.queryByText(enabledRow.displayName)).toBeNull(),
    )
    expect(screen.getByText(disabledRow.displayName)).toBeVisible()

    const accountSelect = screen.getByTestId(
      KEY_MANAGEMENT_TEST_IDS.accountScopeSelect,
    )
    await user.click(accountSelect)
    await user.click(
      await screen.findByTestId(KEY_MANAGEMENT_TEST_IDS.accountScopeAllOption),
    )
    await user.click(
      await screen.findByTestId(KEY_MANAGEMENT_TEST_IDS.expandAllButton),
    )

    await waitFor(() =>
      expect(screen.getByText(enabledRow.displayName)).toBeVisible(),
    )
    expect(screen.getByText(disabledRow.displayName)).toBeVisible()
    expect(
      screen.queryByRole("combobox", {
        name: "keyManagement:native.statusFilter.label",
      }),
    ).toBeNull()
    expect(
      (accountKeyResourceControllerOptionsSpy.mock.lastCall?.[0] as any)
        .selectedAccount,
    ).toBe(KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE)
  })

  it("does not refresh native accounts when only a service credential failed", async () => {
    const user = userEvent.setup()
    const nativeAccount = createAccount({
      id: "native",
      siteType: SITE_TYPES.OPENROUTER,
    })
    const serviceAccount = createAccount({
      id: "service",
      siteType: SITE_TYPES.SHAREDCHAT,
    })
    const scope = createScope("scope", "default", "Default", true)
    const native = createNativeSession({ scopes: [scope], rows: [] })
    const open = vi.fn().mockResolvedValue(native.session)
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [nativeAccount, serviceAccount],
      initialSelectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      tokenLoadProgress: { total: 1, loaded: 0, loading: 0, error: 1 },
      failedAccounts: [
        { accountId: serviceAccount.id, accountName: serviceAccount.name },
      ],
    }
    render(
      <KeyManagement
        routeParams={{ accountId: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE }}
      />,
    )
    const retry = await screen.findByRole("button", {
      name: "keyManagement:actions.retryFailed",
    })
    await waitFor(() => expect(retry).toBeEnabled())
    await user.click(retry)
    expect(legacyRetryFailedAccountsSpy).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it("integrates native rows, counts, progress, partial failures, and retry into the all-account page", async () => {
    const user = userEvent.setup()
    const nativeAccount = createAccount({
      id: "native-account",
      name: "Native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native.example.invalid",
    })
    const failedNativeAccount = createAccount({
      id: "failed-native-account",
      name: "Failed native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://failed-native.example.invalid",
    })
    const legacyAccount = createAccount({
      id: "legacy-account",
      name: "Legacy account",
      siteType: SITE_TYPES.SHAREDCHAT,
      baseUrl: "https://legacy.example.invalid",
    })
    const scope = createScope(
      "workspace-example-id",
      "default",
      "Default workspace",
      true,
    )
    const nativeRows = [
      createFacts(
        nativeAccount.id,
        scope.scopeKey,
        "resource-one",
        "Native one",
      ),
      createFacts(
        nativeAccount.id,
        scope.scopeKey,
        "resource-two",
        "Native two",
      ),
    ]
    const successful = createNativeSession({
      scopes: [scope],
      rows: nativeRows,
    })
    const recovered = createNativeSession({ scopes: [scope], rows: [] })
    const successfulOpen = vi.fn().mockResolvedValue(successful.session)
    const failedOpen = vi
      .fn()
      .mockRejectedValueOnce(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
        }),
      )
      .mockResolvedValue(recovered.session)
    createDisplayAccountApiContextMock.mockImplementation((account: any) => ({
      ...(account.id === nativeAccount.id
        ? { accountKeyResources: { open: successfulOpen } }
        : account.id === failedNativeAccount.id
          ? { accountKeyResources: { open: failedOpen } }
          : {}),
      request: {},
    }))
    const legacyToken = createToken({
      id: 1,
      name: "Legacy key",
      accountId: legacyAccount.id,
      accountName: legacyAccount.name,
    })
    legacyHarnessConfig = {
      accounts: [nativeAccount, failedNativeAccount, legacyAccount],
      initialSelectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      tokens: [legacyToken],
      accountSummaryItems: [
        {
          accountId: legacyAccount.id,
          name: legacyAccount.name,
          count: 1,
        },
      ],
      tokenLoadProgress: { total: 1, loaded: 1, loading: 0, error: 0 },
    }

    render(
      <KeyManagement
        routeParams={{ accountId: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE }}
      />,
      { withFeatureGuidanceProvider: true },
    )

    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "keyManagement:managedSiteStatus.actions.refresh",
        }),
      ).toBeEnabled(),
    )
    await waitFor(() => expect(failedOpen).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(accountSummaryBarPropsSpy.mock.lastCall?.[0]).toMatchObject({
        items: expect.arrayContaining([
          expect.objectContaining({
            accountId: legacyAccount.id,
            count: 1,
          }),
          expect.objectContaining({
            accountId: nativeAccount.id,
            count: 2,
          }),
          expect.objectContaining({
            accountId: failedNativeAccount.id,
            count: null,
            errorType: "load-failed",
          }),
        ]),
      }),
    )
    expect(accountSummaryBarPropsSpy.mock.lastCall?.[0]).toMatchObject({
      failedAccounts: [
        {
          accountId: failedNativeAccount.id,
          accountName: failedNativeAccount.name,
        },
      ],
      tokenLoadProgress: {
        total: 3,
        loaded: 2,
        loading: 0,
        error: 1,
      },
    })
    const countSummary = screen.getByTestId("key-management-inventory-counts")
    expect(countSummary).toHaveTextContent("keyManagement:knownTotalKeys")
    expect(countSummary).toHaveTextContent("keyManagement:showingCount")
    expect(countSummaryPropsSpy.mock.lastCall?.[0]).toMatchObject({
      counts: {
        total: null,
        enabled: null,
        showing: null,
        knownTotal: 3,
        knownEnabled: 3,
        knownShowing: 3,
      },
    })

    act(() => {
      accountSummaryBarPropsSpy.mock.lastCall?.[0].onAccountClick(
        nativeAccount.id,
      )
    })
    await waitFor(() =>
      expect(
        screen.getByTestId("key-management-inventory-counts"),
      ).toHaveTextContent("keyManagement:totalKeys"),
    )
    expect(countSummaryPropsSpy.mock.lastCall?.[0]).toMatchObject({
      counts: { total: 2, enabled: 2, showing: 2 },
    })
    act(() => {
      accountSummaryBarPropsSpy.mock.lastCall?.[0].onAccountClick(
        nativeAccount.id,
      )
    })
    expect(screen.getByTestId("key-management-inventory-counts")).toBeVisible()
    expect(screen.getAllByText(nativeAccount.name).length).toBeGreaterThan(0)
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:accountSummary.unavailableAccounts",
      }),
    )
    expect(
      screen.getAllByText(failedNativeAccount.name).length,
    ).toBeGreaterThan(0)
    expect(
      screen.getByText("keyManagement:accountSummary.loadFailed"),
    ).toBeVisible()
    expect(
      screen.getAllByRole("button", {
        name: "keyManagement:native.actions.edit",
      }),
    ).toHaveLength(2)
    for (const button of screen.getAllByRole("button", {
      name: "keyManagement:native.actions.edit",
    })) {
      expect(button).toBeEnabled()
    }

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:actions.retryFailed",
      }),
    )
    await waitFor(() => expect(failedOpen).toHaveBeenCalledTimes(2))
    expect(successfulOpen).toHaveBeenCalledTimes(1)
    expect(legacyRetryFailedAccountsSpy).toHaveBeenCalledTimes(1)

    await user.click(
      atIndex(
        screen.getAllByRole("button", {
          name: "keyManagement:actions.detailsFor",
        }),
        0,
      ),
    )
    expect(screen.getByText("keyManagement:details.empty")).toBeVisible()
    expect(successful.collection.get).not.toHaveBeenCalled()

    fireEvent.change(
      screen.getByPlaceholderText("keyManagement:searchPlaceholder"),
      {
        target: { value: "Native one" },
      },
    )
    await waitFor(() =>
      expect(accountSummaryBarPropsSpy.mock.lastCall?.[0]).toMatchObject({
        items: expect.arrayContaining([
          expect.objectContaining({
            accountId: nativeAccount.id,
            count: 2,
          }),
        ]),
      }),
    )
  }, 30_000)

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.OPENROUTER])(
    "retries a failed %s key list without reporting a scope error",
    async (siteType) => {
      const user = userEvent.setup()
      const nativeAccount = createAccount({
        id: "native-failed-account",
        name: "Failed native account",
        siteType,
        baseUrl: "https://native-failed.example.invalid",
      })
      const scope = createScope("default", "default", "Default", true)
      const facts = createFacts(
        nativeAccount.id,
        scope.scopeKey,
        "recovered-key",
        "Recovered key",
        siteType,
      )
      const { session, collection } = createNativeSession({
        scopes: [scope],
        rows: [facts],
      })
      collection.list.mockRejectedValueOnce(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
        }),
      )
      createDisplayAccountApiContextMock.mockReturnValue({
        accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
        request: {},
      })
      legacyHarnessConfig = {
        accounts: [nativeAccount],
        initialSelectedAccount: nativeAccount.id,
      }

      render(<KeyManagement routeParams={{ accountId: nativeAccount.id }} />, {
        withFeatureGuidanceProvider: true,
      })

      expect(
        await screen.findByText("keyManagement:loadError.title"),
      ).toBeVisible()
      expect(screen.queryByText("keyManagement:native.scope.error")).toBeNull()
      expect(
        screen.queryByText("keyManagement:openRouter.workspace.error"),
      ).toBeNull()
      expect(
        screen.getByText("keyManagement:loadError.description"),
      ).toBeVisible()
      expect(screen.queryByText("keyManagement:noKeys")).toBeNull()
      expect(screen.queryByText("keyManagement:createFirstKey")).toBeNull()
      const retryButtons = screen.getAllByRole("button", {
        name: "keyManagement:refreshTokenList",
      })
      await user.click(retryButtons[retryButtons.length - 1]!)
      expect(await screen.findByText(facts.displayName)).toBeVisible()
      expect(screen.queryByText("keyManagement:loadError.title")).toBeNull()
    },
  )

  it("shows a failed refresh beside cached keys and clears the error after retry", async () => {
    const user = userEvent.setup()
    const account = createAccount({ siteType: SITE_TYPES.OPENROUTER })
    const scope = createScope("workspace", "default", "Default", true)
    const facts = createFacts(
      account.id,
      scope.scopeKey,
      "cached",
      "Cached key",
    )
    const freshFacts = createFacts(
      account.id,
      scope.scopeKey,
      "fresh",
      "Fresh key",
    )
    const { session, collection } = createNativeSession({ scopes: [scope] })
    collection.list
      .mockResolvedValueOnce({ items: [facts] })
      .mockRejectedValueOnce(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
        }),
      )
      .mockResolvedValue({ items: [freshFacts] })
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [account],
      initialSelectedAccount: account.id,
    }

    render(
      <KeyManagement
        routeParams={{ accountId: account.id, workspace: scope.routeKey }}
      />,
    )

    expect(await screen.findByText(facts.displayName)).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "keyManagement:refreshTokenList" }),
    )

    const error = await screen.findByText("keyManagement:loadError.description")
    expect(error).toBeVisible()
    expect(error.closest('[role="alert"]')).not.toBeNull()
    expect(screen.getByText(facts.displayName)).toBeVisible()
    expect(
      screen.queryByText("keyManagement:openRouter.workspace.error"),
    ).not.toBeInTheDocument()

    await user.click(
      within(error.closest('[role="alert"]')!).getByRole("button", {
        name: "keyManagement:refreshTokenList",
      }),
    )
    expect(await screen.findByText(freshFacts.displayName)).toBeVisible()
    expect(error).not.toBeInTheDocument()
    expect(screen.queryByText(facts.displayName)).not.toBeInTheDocument()
  })

  it("keeps an all-account partial native failure distinct from a proven empty inventory", async () => {
    const loadedAccount = createAccount({
      id: "native-loaded-empty-account",
      name: "Loaded empty native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native-loaded.example.invalid",
    })
    const failedAccount = createAccount({
      id: "native-unknown-account",
      name: "Unknown native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native-unknown.example.invalid",
    })
    const scope = createScope(
      "workspace-example-id",
      "default",
      "Default workspace",
      true,
    )
    const loaded = createNativeSession({ scopes: [scope], rows: [] })
    createDisplayAccountApiContextMock.mockImplementation((account: any) => ({
      accountKeyResources: {
        open:
          account.id === loadedAccount.id
            ? vi.fn().mockResolvedValue(loaded.session)
            : vi.fn().mockRejectedValue(
                new AccountKeyResourceError({
                  code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
                }),
              ),
      },
      request: {},
    }))
    legacyHarnessConfig = {
      accounts: [loadedAccount, failedAccount],
      initialSelectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
    }

    render(
      <KeyManagement
        routeParams={{ accountId: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE }}
      />,
    )

    expect(
      await screen.findByText("keyManagement:loadError.title"),
    ).toBeVisible()
    expect(screen.queryByText("keyManagement:noKeys")).toBeNull()
    expect(screen.queryByText("keyManagement:createFirstKey")).toBeNull()
    expect(
      screen.getAllByRole("button", {
        name: "keyManagement:refreshTokenList",
      }).length,
    ).toBeGreaterThan(0)
  })

  it("disables Header refresh while the native inventory is loading", async () => {
    const nativeAccount = createAccount({
      id: "native-loading-account",
      name: "Native loading account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native-loading.example.invalid",
    })
    const scope = createScope(
      "workspace-loading-id",
      "loading",
      "Loading workspace",
      true,
    )
    const { session } = createNativeSession({ scopes: [scope] })
    let resolveOpen!: (value: typeof session) => void
    const pendingOpen = new Promise<typeof session>((resolve) => {
      resolveOpen = resolve
    })
    const openResources = vi.fn(() => pendingOpen)
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open: openResources },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [nativeAccount],
      initialSelectedAccount: nativeAccount.id,
    }

    render(<KeyManagement routeParams={{ accountId: nativeAccount.id }} />)
    await waitFor(() => expect(openResources).toHaveBeenCalledTimes(1))
    expect(
      screen.getByTestId("key-management-inventory-counts"),
    ).toHaveTextContent("keyManagement:showingCount")
    expect(
      screen.getByRole("button", {
        name: "keyManagement:refreshTokenList",
      }),
    ).toBeDisabled()

    resolveOpen(session)
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "keyManagement:refreshTokenList",
        }),
      ).toBeEnabled(),
    )
    const countSummary = screen.getByTestId("key-management-inventory-counts")
    expect(countSummary).toHaveTextContent("keyManagement:totalKeys")
    expect(countSummary).toHaveTextContent("keyManagement:enabledCount")
    expect(countSummaryPropsSpy.mock.lastCall?.[0]).toMatchObject({
      counts: { total: 0, enabled: 0, showing: 0 },
    })
  })

  it("refreshes both legacy and native inventories in all-account mode and stays busy until both settle", async () => {
    const user = userEvent.setup()
    const legacyAccount = createAccount({
      id: "legacy-refresh-account",
      name: "Legacy refresh account",
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://legacy-refresh.example.invalid",
    })
    const nativeAccount = createAccount({
      id: "native-refresh-account",
      name: "Native refresh account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native-refresh.example.invalid",
    })
    const scope = createScope(
      "workspace-refresh-id",
      "refresh",
      "Refresh workspace",
      true,
    )
    const { session } = createNativeSession({ scopes: [scope] })
    let resolveNativeRefresh!: (value: typeof session) => void
    const pendingNativeRefresh = new Promise<typeof session>((resolve) => {
      resolveNativeRefresh = resolve
    })
    const openResources = vi
      .fn()
      .mockResolvedValueOnce(session)
      .mockImplementationOnce(() => pendingNativeRefresh)
    createDisplayAccountApiContextMock.mockImplementation((account: any) => ({
      ...(account.id === nativeAccount.id
        ? { accountKeyResources: { open: openResources } }
        : {}),
      request: {},
    }))
    legacyHarnessConfig = {
      accounts: [legacyAccount, nativeAccount],
      initialSelectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      tokenLoadProgress: { total: 1, loaded: 1, loading: 0, error: 0 },
    }
    refreshServiceCredentialsSpy.mockRejectedValueOnce(
      new Error("Legacy refresh unavailable"),
    )

    render(
      <KeyManagement
        routeParams={{ accountId: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE }}
      />,
    )
    await waitFor(() => expect(openResources).toHaveBeenCalledTimes(1))
    const refreshButton = screen.getByRole("button", {
      name: "keyManagement:refreshTokenList",
    })
    await user.click(refreshButton)

    await waitFor(() => {
      expect(refreshServiceCredentialsSpy).toHaveBeenCalledWith(undefined, {
        protectionBypassExecution: expect.any(Object),
      })
      expect(openResources).toHaveBeenCalledTimes(2)
    })
    expect(
      screen.getByRole("button", { name: "common:status.refreshing" }),
    ).toBeDisabled()

    resolveNativeRefresh(session)
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "keyManagement:refreshTokenList",
        }),
      ).toBeEnabled(),
    )
  })

  it.each(["Visible key", ""])(
    "announces deletion of '%s' before the inventory refresh completes",
    async (name) => {
      toastSuccessMock.mockClear()
      const user = userEvent.setup()
      const account = createAccount({
        id: "native-account",
        siteType: SITE_TYPES.OPENROUTER,
      })
      const scope = createScope("workspace", "default", "Default", true)
      const facts = createFacts(account.id, scope.scopeKey, "key", name)
      const reload = deferred<{ items: AccountKeyResourceFacts[] }>()
      const { session, collection } = createNativeSession({
        scopes: [scope],
        rows: [facts],
        deleteResource: vi.fn().mockResolvedValue(undefined),
      })
      collection.list
        .mockResolvedValueOnce({ items: [facts] })
        .mockImplementationOnce(() => reload.promise)
      createDisplayAccountApiContextMock.mockReturnValue({
        accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
        request: {},
      })
      legacyHarnessConfig = {
        accounts: [account],
        initialSelectedAccount: account.id,
      }
      render(
        <KeyManagement
          routeParams={{ accountId: account.id, workspace: scope.routeKey }}
        />,
      )
      await user.click(
        await screen.findByRole("button", {
          name: "keyManagement:native.actions.delete",
        }),
      )
      await user.click(
        screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeDeleteConfirmButton),
      )
      await waitFor(() =>
        expect(toastSuccessMock).toHaveBeenCalledWith(
          name
            ? "keyManagement:messages.keyDeleted"
            : "keyManagement:messages.keyDeletedSimple",
        ),
      )
      expect(screen.queryByRole("dialog")).toBeNull()
      await act(async () => reload.resolve({ items: [] }))
    },
  )

  it("shows safe native delete detail and permits a deliberate retry without exposing the resource id", async () => {
    const user = userEvent.setup()
    const account = createAccount({
      id: "native-account",
      name: "Native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native.example.invalid",
    })
    const scope = createScope(
      "workspace-example-id",
      "default",
      "Default workspace",
      true,
    )
    const facts = createFacts(
      account.id,
      scope.scopeKey,
      "private-resource-id-example",
      "Visible native key",
    )
    const deleteResource = vi
      .fn()
      .mockRejectedValueOnce(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
          message: "Remote service temporarily unavailable",
        }),
      )
      .mockResolvedValueOnce(undefined)
    const { session } = createNativeSession({
      scopes: [scope],
      rows: [facts],
      deleteResource,
    })
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open: vi.fn().mockResolvedValue(session) },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [account],
      initialSelectedAccount: account.id,
    }

    render(
      <KeyManagement
        routeParams={{ accountId: account.id, workspace: scope.routeKey }}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:native.actions.delete",
      }),
    )
    expect(
      await screen.findByText(
        "Permanently delete the API key Visible native key? This cannot be undone.",
      ),
    ).toBeVisible()
    expect(document.body).not.toHaveTextContent("private-resource-id-example")

    await user.click(
      screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeDeleteConfirmButton),
    )
    expect(
      await screen.findByText("Remote service temporarily unavailable"),
    ).toBeVisible()
    expect(deleteResource).toHaveBeenCalledTimes(1)

    await user.click(
      screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeDeleteConfirmButton),
    )
    await waitFor(() => expect(deleteResource).toHaveBeenCalledTimes(2))
  })

  it("reconciles an uncertain native delete and retains its warning without retrying deletion", async () => {
    const user = userEvent.setup()
    const account = createAccount({
      id: "native-account",
      name: "Native account",
      siteType: SITE_TYPES.OPENROUTER,
      baseUrl: "https://native.example.invalid",
    })
    const scope = createScope(
      "workspace-example-id",
      "default",
      "Default workspace",
      true,
    )
    const facts = createFacts(
      account.id,
      scope.scopeKey,
      "private-resource-id-example",
      "Visible native key",
    )
    const deleteResource = vi.fn().mockRejectedValue(
      new AccountKeyResourceError({
        code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
        message: "The provider response was interrupted",
      }),
    )
    const { session } = createNativeSession({
      scopes: [scope],
      rows: [facts],
      deleteResource,
    })
    const open = vi.fn().mockResolvedValue(session)
    createDisplayAccountApiContextMock.mockReturnValue({
      accountKeyResources: { open },
      request: {},
    })
    legacyHarnessConfig = {
      accounts: [account],
      initialSelectedAccount: account.id,
    }

    render(
      <KeyManagement
        routeParams={{ accountId: account.id, workspace: scope.routeKey }}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:native.actions.delete",
      }),
    )
    const openCountBeforeDelete = open.mock.calls.length
    await user.click(
      screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeDeleteConfirmButton),
    )
    await waitFor(() => expect(deleteResource).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(open.mock.calls.length).toBeGreaterThan(openCountBeforeDelete),
    )
    await waitFor(() =>
      expect(
        screen.queryByTestId(KEY_MANAGEMENT_TEST_IDS.nativeDeleteConfirmButton),
      ).not.toBeInTheDocument(),
    )
    expect(deleteResource).toHaveBeenCalledTimes(1)
    expect(toastWarningMock).toHaveBeenCalledWith(
      "keyManagement:native.editor.feedback.uncertain\nThe provider response was interrupted",
      { duration: Infinity },
    )
  })
})
