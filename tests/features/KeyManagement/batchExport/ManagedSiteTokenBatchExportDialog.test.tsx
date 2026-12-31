import { act } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import {
  StrictMode,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ConfirmDialog } from "~/components/ui"
import { BASIC_SETTINGS_TAB_IDS } from "~/constants/basicSettingsTabs"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { SITE_TYPES } from "~/constants/siteType"
import { ManagedSiteTokenBatchExportDialog } from "~/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportDialog"
import { ManagedSiteTokenBatchExportFooter } from "~/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportFooter"
import { NEW_API_MANAGED_VERIFICATION_CLOSE_MODES } from "~/features/ManagedSiteVerification/useNewApiManagedVerification"
import type { ManagedResourceRef } from "~/services/apiAdapters/contracts/managedResourceNative"
import {
  magpieEditor,
  magpieImportProjection,
} from "~/services/apiAdapters/managedResources/magpie/editorProjection"
import type { executeManagedSiteTokenBatchExport } from "~/services/managedSites/batchImport/tokenBatchImportExecution"
import { planManagedSiteTokenBatchImport } from "~/services/managedSites/batchImport/tokenBatchImportPlan"
import { getManagedResourceRefKey } from "~/services/managedSites/managedResourceIdentity"
import type { UserPreferences } from "~/services/preferences/preferencesSchema"
import { PREFERENCE_WRITE_FAILURE_TYPES } from "~/services/preferences/preferencesStore"
import { userPreferences } from "~/services/preferences/userPreferences"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_MANAGED_SITE_BATCH_IMPORT_SOURCES,
  PRODUCT_ANALYTICS_RESULTS,
} from "~/services/productAnalytics/contracts"
import {
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  PROTECTION_BYPASS_EXECUTION_KINDS,
  PROTECTION_BYPASS_FEATURES,
  PROTECTION_BYPASS_SURFACES,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import { API_TYPES } from "~/services/verification/aiApiVerification/types"
import {
  MANAGED_SITE_TOKEN_BATCH_IMPORT_MODES as IMPORT_MODES,
  isExecutableManagedSiteTokenBatchExportPreviewItem,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_DETAIL_CODES,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_EXECUTION_RESULTS,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES,
  MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES,
  MANAGED_SITE_TOKEN_BATCH_IMPORT_SOURCES,
  type ManagedSiteTokenBatchExportExecutionResult,
  type ManagedSiteTokenBatchExportPreview,
  type ManagedSiteTokenBatchExportPreviewItem,
} from "~/types/managedSiteTokenBatchExport"
import { buildNewApiRuntimeKey } from "~~/tests/test-utils/accountKeyFixtures"
import { createDeferred } from "~~/tests/test-utils/deferred"
import {
  buildDisplaySiteData,
  buildNewApiToken,
} from "~~/tests/test-utils/factories"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { matchingResourceRef } from "~~/tests/test-utils/managedResourceMatching"
import { render, screen, waitFor, within } from "~~/tests/test-utils/render"

const manualPreviewTarget = {
  intent: {
    source: "manual-selection",
    verification: "complete",
  } as const,
  targetFingerprint: "test-target-fingerprint",
  targetSummary: {
    siteType: SITE_TYPES.NEW_API,
    baseUrl: "https://target.example.invalid",
  },
}

const trustedRepairIntent = {
  source: MANAGED_SITE_TOKEN_BATCH_IMPORT_SOURCES.REPAIR_CREATED,
  verification: "trusted-new",
} as const

const {
  mockAllowDisabledBatchActionClicks,
  mockAllowDisabledVerificationButtonClicks,
  mockConfirmDialogRender,
  mockExecuteBatchExport,
  mockCloseNewApiManagedVerification,
  mockGetPreviewVerificationTargets,
  mockLoadNewApiChannelKeyWithVerification,
  mockOpenNewApiManagedVerification,
  mockOpenSettingsTab,
  mockOpenSettingsTabInNewTab,
  mockOpenManagedSiteChannelsPage,
  mockPreparePreview,
  mockPushWithinOptionsPage,
  mockTrackProductAnalyticsActionCompleted,
  mockTrackProductAnalyticsActionStarted,
  mockToastSuccess,
  mockToastWarning,
  mockToastError,
  mockUserPreferencesContextValue,
  mockVerificationDialogState,
} = vi.hoisted(() => ({
  mockAllowDisabledBatchActionClicks: {
    current: false,
  },
  mockAllowDisabledVerificationButtonClicks: {
    current: false,
  },
  mockConfirmDialogRender: vi.fn(),
  mockExecuteBatchExport: vi.fn(),
  mockCloseNewApiManagedVerification: vi.fn(),
  mockGetPreviewVerificationTargets: vi.fn(),
  mockLoadNewApiChannelKeyWithVerification: vi.fn(),
  mockOpenNewApiManagedVerification: vi.fn(),
  mockOpenSettingsTab: vi.fn(),
  mockOpenSettingsTabInNewTab: vi.fn(),
  mockOpenManagedSiteChannelsPage: vi.fn(),
  mockPreparePreview: vi.fn(),
  mockPushWithinOptionsPage: vi.fn(),
  mockTrackProductAnalyticsActionCompleted: vi.fn(),
  mockTrackProductAnalyticsActionStarted: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockToastWarning: vi.fn(),
  mockToastError: vi.fn(),
  mockUserPreferencesContextValue: {
    current: {} as Record<string, unknown>,
  },
  mockVerificationDialogState: {
    isOpen: false,
  },
}))

vi.mock("~/utils/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/navigation")>()

  return {
    ...actual,
    openSettingsTab: mockOpenSettingsTab,
    openSettingsTabInNewTab: mockOpenSettingsTabInNewTab,
    openManagedSiteChannelsPage: mockOpenManagedSiteChannelsPage,
  }
})
vi.mock("~/utils/navigation/optionsPage", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/navigation/optionsPage")>()

  return { ...actual, pushWithinOptionsPage: mockPushWithinOptionsPage }
})

vi.mock(
  "~/features/KeyManagement/batchExport/managedSiteTokenBatchExportPreview",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/features/KeyManagement/batchExport/managedSiteTokenBatchExportPreview")
      >()

    return {
      ...actual,
      getPreviewVerificationTargets: (...args: unknown[]) => {
        const implementation =
          mockGetPreviewVerificationTargets.getMockImplementation()
        return implementation
          ? mockGetPreviewVerificationTargets(...args)
          : actual.getPreviewVerificationTargets(
              args[0] as Parameters<
                typeof actual.getPreviewVerificationTargets
              >[0],
            )
      },
    }
  },
)

vi.mock(
  "~/services/managedSites/batchImport/tokenBatchImportPreview",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/managedSites/batchImport/tokenBatchImportPreview")
    >()),
    prepareManagedSiteTokenBatchExportPreview: mockPreparePreview,
  }),
)

vi.mock(
  "~/services/managedSites/batchImport/tokenBatchImportExecution",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/managedSites/batchImport/tokenBatchImportExecution")
    >()),
    executeManagedSiteTokenBatchExport: mockExecuteBatchExport,
  }),
)

vi.mock(
  "~/features/ManagedSiteVerification/loadNewApiChannelKeyWithVerification",
  () => ({
    loadNewApiChannelKeyWithVerification:
      mockLoadNewApiChannelKeyWithVerification,
  }),
)

vi.mock(
  "~/features/ManagedSiteVerification/useNewApiManagedVerification",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/features/ManagedSiteVerification/useNewApiManagedVerification")
      >()

    return {
      ...actual,
      useNewApiManagedVerification: () => ({
        dialogState: {
          isOpen: mockVerificationDialogState.isOpen,
          step: actual.NEW_API_MANAGED_VERIFICATION_STEPS.LOGGING_IN,
          request: null,
          code: "",
          isBusy: false,
        },
        setCode: vi.fn(),
        closeDialog: mockCloseNewApiManagedVerification,
        openBaseUrl: vi.fn(),
        openNewApiManagedVerification: mockOpenNewApiManagedVerification,
        submitCode: vi.fn(),
        retryVerification: vi.fn(),
        patchRequestConfig: vi.fn(),
      }),
    }
  },
)

vi.mock(
  "~/features/ManagedSiteVerification/NewApiManagedVerificationDialog",
  () => ({
    NewApiManagedVerificationDialog: ({ isOpen }: { isOpen: boolean }) =>
      isOpen ? <div role="dialog">New API verification</div> : null,
  }),
)

vi.mock("~/contexts/UserPreferencesContext", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/contexts/UserPreferencesContext")>()

  return {
    ...actual,
    useUserPreferencesContext: () => mockUserPreferencesContextValue.current,
  }
})

vi.mock("~/services/productAnalytics/actions", () => ({
  trackProductAnalyticsActionStarted: mockTrackProductAnalyticsActionStarted,
  trackProductAnalyticsActionCompleted:
    mockTrackProductAnalyticsActionCompleted,
}))

vi.mock("~/lib/notify", () => ({
  default: {
    success: mockToastSuccess,
    warning: mockToastWarning,
    error: mockToastError,
  },
}))

vi.mock("~/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/components/ui")>()
  const ActualButton = actual.Button

  return {
    ...actual,
    Badge: ({
      children,
      variant,
    }: {
      children: ReactNode
      variant?: string
    }) => <span data-variant={variant}>{children}</span>,
    Button: ({
      children,
      disabled,
      ...props
    }: ComponentProps<typeof ActualButton>) => {
      const isVerificationButton =
        children ===
          "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh" ||
        children === "keyManagement:batchManagedSiteExport.actions.verifying"

      return (
        <ActualButton
          {...props}
          disabled={
            mockAllowDisabledBatchActionClicks.current ||
            (isVerificationButton &&
              mockAllowDisabledVerificationButtonClicks.current)
              ? false
              : disabled
          }
        >
          {children}
        </ActualButton>
      )
    },
    Checkbox: ({
      checked,
      disabled,
      "aria-label": ariaLabel,
      onCheckedChange,
    }: {
      checked?: boolean | "indeterminate"
      disabled?: boolean
      "aria-label"?: string
      onCheckedChange?: (checked: boolean) => void
    }) => (
      <button
        type="button"
        role="checkbox"
        aria-checked={checked === "indeterminate" ? "mixed" : checked === true}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => onCheckedChange?.(checked !== true)}
      />
    ),
    CompactMultiSelect: ({
      selected,
      onChange,
      "aria-label": ariaLabel,
    }: {
      selected: string[]
      onChange: (values: string[]) => void
      "aria-label"?: string
    }) => (
      <div>
        <div data-testid={ariaLabel}>{selected.join(",")}</div>
        <button
          type="button"
          onClick={() => onChange(["gpt-4o-mini", "custom-model"])}
        >
          Set editable models
        </button>
        <button type="button" onClick={() => onChange([])}>
          Clear editable models
        </button>
      </div>
    ),
    ConfirmDialog: ({
      isOpen,
      onClose,
      onConfirm,
      title,
      confirmLabel,
      cancelLabel,
      isWorking,
      icon,
      intent,
    }: ComponentProps<typeof ConfirmDialog>) => {
      mockConfirmDialogRender({
        isOpen,
        onConfirm,
        icon,
        intent,
      })
      return isOpen ? (
        <div role="dialog" aria-label={title}>
          <button type="button" onClick={onClose} disabled={isWorking}>
            {cancelLabel}
          </button>
          <button type="button" onClick={onConfirm} disabled={isWorking}>
            {confirmLabel}
          </button>
        </div>
      ) : null
    },
    Modal: ({
      isOpen,
      children,
      footer,
      header,
    }: {
      isOpen: boolean
      children?: ReactNode
      footer?: ReactNode
      header?: ReactNode
    }) =>
      isOpen ? (
        <div role="dialog">
          <div>{header}</div>
          <div>{children}</div>
          <div>{footer}</div>
        </div>
      ) : null,
  }
})

const account = buildDisplaySiteData({
  id: "account-1",
  name: "Account 1",
})
const token = {
  ...buildNewApiToken({
    id: 1,
    name: "Token 1",
  }),
  accountId: account.id,
  accountName: account.name,
}
const runtimeKey = buildNewApiRuntimeKey(account, token)

const buildDialogPreviewItem = (
  tokenId: number,
  runtimeKeyName: string,
  fields: Omit<
    ManagedSiteTokenBatchExportPreviewItem,
    "id" | "accountId" | "accountName" | "runtimeKeyId" | "runtimeKeyName"
  >,
): ManagedSiteTokenBatchExportPreviewItem => {
  const runtimeKeyId = `account_token:account-1:${tokenId}`
  return {
    id: runtimeKeyId,
    accountId: "account-1",
    accountName: "Account 1",
    runtimeKeyId,
    runtimeKeyName,
    ...fields,
  }
}

const buildRecoverablePreviewItem = (
  item: ManagedSiteTokenBatchExportPreviewItem,
  channel: { ref: ManagedResourceRef; name: string },
): ManagedSiteTokenBatchExportPreviewItem => ({
  ...item,
  status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.WARNING,
  warningCodes: [
    MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.EXACT_VERIFICATION_UNAVAILABLE,
  ],
  matchedChannel: channel,
  verificationCandidate: channel,
  assessment: {
    searchBaseUrl: "https://example.com",
    searchCompleted: true,
    url: {
      matched: true,
      candidateCount: 1,
      channel,
    },
    key: {
      comparable: false,
      matched: false,
      reason: "comparison-unavailable",
    },
    models: {
      comparable: true,
      matched: true,
      reason: "exact",
      channel,
      similarityScore: 1,
    },
  },
})

const preview: ManagedSiteTokenBatchExportPreview = {
  ...manualPreviewTarget,
  siteType: SITE_TYPES.NEW_API,
  totalCount: 2,
  readyCount: 2,
  warningCount: 0,
  skippedCount: 0,
  blockedCount: 0,
  items: [
    buildDialogPreviewItem(1, "Token 1", {
      status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.READY,
      warningCodes: [],
      draft: {
        name: "Account 1 - Token 1",
        type: 1,
        key: "test-key",
        base_url: "https://example.com",
        models: ["gpt-4o"],
        groups: ["default"],
        enabled: true,
      },
    }),
    buildDialogPreviewItem(2, "Token 2", {
      status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.READY,
      warningCodes: [],
      draft: {
        name: "Account 1 - Token 2",
        type: 1,
        key: "test-key-2",
        base_url: "https://example.com",
        models: ["gpt-4o"],
        groups: ["default"],
        enabled: true,
      },
    }),
  ],
}

/** The second credential duplicates the first; counts reflect the service projection. */
const buildBatchDuplicatePreview = (): ManagedSiteTokenBatchExportPreview => ({
  ...preview,
  readyCount: 1,
  skippedCount: 1,
  items: [
    atIndex(preview.items, 0),
    {
      ...atIndex(preview.items, 1),
      status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.SKIPPED,
      duplicateOfItemId: atIndex(preview.items, 0).id,
      duplicateOfItemName: "Account 1 | Token 1",
      draft: { ...atIndex(preview.items, 1).draft!, key: "test-key" },
    },
  ],
})

const buildSingleRecoverablePreview =
  (): ManagedSiteTokenBatchExportPreview => ({
    ...preview,
    totalCount: 1,
    readyCount: 0,
    warningCount: 1,
    skippedCount: 0,
    blockedCount: 0,
    items: [
      buildRecoverablePreviewItem(atIndex(preview.items, 0), {
        ref: matchingResourceRef(7),
        name: "Potential channel",
      }),
    ],
  })

const richPreview: ManagedSiteTokenBatchExportPreview = {
  ...manualPreviewTarget,
  siteType: SITE_TYPES.NEW_API,
  totalCount: 4,
  readyCount: 1,
  warningCount: 1,
  skippedCount: 1,
  blockedCount: 1,
  items: [
    atIndex(preview.items, 0),
    {
      ...atIndex(preview.items, 1),
      status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.WARNING,
      warningCodes: [
        MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.MODEL_PREFILL_FAILED,
        MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.MATCH_REQUIRES_CONFIRMATION,
        MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.EXACT_VERIFICATION_UNAVAILABLE,
        MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.BACKEND_SEARCH_FAILED,
        MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.DEDUPE_UNSUPPORTED,
      ],
    },
    buildDialogPreviewItem(3, "Token 3", {
      status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.SKIPPED,
      warningCodes: [],
      draft: {
        name: "Account 1 - Token 3",
        type: 1,
        key: "test-key-3",
        base_url: "https://example.com",
        models: ["gpt-4o-mini"],
        groups: ["default"],
        enabled: true,
      },
      matchedChannel: {
        ref: matchingResourceRef(8),
        name: "Existing channel",
      },
    }),
    buildDialogPreviewItem(4, "Token 4", {
      status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
      warningCodes: [],
      blockingReasonCode:
        MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.BASE_URL_REQUIRED,
      blockingMessage: "missing base URL",
      draft: null,
    }),
  ],
}

const modelsRequiredPreview: ManagedSiteTokenBatchExportPreview = {
  ...manualPreviewTarget,
  siteType: SITE_TYPES.NEW_API,
  totalCount: 3,
  readyCount: 0,
  warningCount: 0,
  skippedCount: 1,
  blockedCount: 2,
  items: [
    buildDialogPreviewItem(9, "Token 9", {
      status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
      warningCodes: [],
      blockingReasonCode:
        MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.MODELS_REQUIRED,
      draft: {
        name: "Account 1 - Token 9",
        type: 1,
        key: "test-key-9",
        base_url: "https://example.com",
        models: [],
        groups: ["default"],
        enabled: true,
      },
    }),
    buildDialogPreviewItem(3, "Token 3", {
      status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.SKIPPED,
      warningCodes: [],
      draft: {
        name: "Account 1 - Token 3",
        type: 1,
        key: "test-key-3",
        base_url: "https://example.com",
        models: ["gpt-4o-mini"],
        groups: ["default"],
        enabled: true,
      },
      matchedChannel: {
        ref: matchingResourceRef(8),
        name: "Existing channel",
      },
    }),
    buildDialogPreviewItem(4, "Token 4", {
      status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
      warningCodes: [],
      blockingReasonCode:
        MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.BASE_URL_REQUIRED,
      blockingMessage: "missing base URL",
      draft: null,
    }),
  ],
}

const sub2ApiPreview: ManagedSiteTokenBatchExportPreview = {
  ...preview,
  siteType: SITE_TYPES.SUB2API,
  totalCount: 1,
  readyCount: 1,
  items: [
    buildDialogPreviewItem(1, "Token 1", {
      status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.READY,
      warningCodes: [],
      draft: {
        name: "Imported account",
        type: 1,
        key: "test-key",
        base_url: "https://api.example.invalid/v1",
        models: [],
        groups: [],
        priority: 1,
        weight: 1,
        enabled: true,
        notes: "",
      } as any,
    }),
  ],
}

const renderDialog = (props?: {
  isPopup?: boolean
  onClose?: () => void
  onCompleted?: (result: unknown) => void
  intent?: typeof manualPreviewTarget.intent | typeof trustedRepairIntent
  items?: ComponentProps<typeof ManagedSiteTokenBatchExportDialog>["items"]
}) =>
  render(
    <ManagedSiteTokenBatchExportDialog
      isOpen={true}
      isPopup={props?.isPopup}
      onClose={props?.onClose ?? vi.fn()}
      items={props?.items ?? [{ account, runtimeKey }]}
      intent={props?.intent}
      onCompleted={props?.onCompleted as any}
    />,
  )

const getBatchImportConfirmDialog = () =>
  screen.getByRole("dialog", {
    name: "keyManagement:batchManagedSiteExport.confirm.title",
  })

const getBatchImportConfirmButton = () =>
  within(getBatchImportConfirmDialog()).getByRole("button", {
    name: "keyManagement:batchManagedSiteExport.actions.start",
  })

describe("ManagedSiteTokenBatchExportDialog", () => {
  afterEach(() => vi.restoreAllMocks())

  it("keeps the selected import mode and reports a preference save failure", async () => {
    vi.spyOn(userPreferences, "savePreferences").mockResolvedValue({
      ok: false,
      reason: {
        type: PREFERENCE_WRITE_FAILURE_TYPES.StorageError,
        error: new Error("storage unavailable"),
      },
    })
    mockPreparePreview.mockResolvedValue(preview)
    const user = userEvent.setup()
    renderDialog()
    await screen.findByRole("checkbox", { name: "Account 1 / Token 1" })
    await user.click(
      screen.getByRole("combobox", {
        name: "keyManagement:batchManagedSiteExport.importMode.label",
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "keyManagement:batchManagedSiteExport.importMode.grouped",
      }),
    )
    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "keyManagement:batchManagedSiteExport.importMode.saveFailed",
      ),
    )
    expect(screen.getByTestId("managed-site-import-group")).toHaveTextContent(
      "Token 2",
    )
  })

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.SUB2API])(
    "shows model differences or unsupported grouping for %s",
    async (siteType) => {
      mockUserPreferencesContextValue.current.preferences = {
        ...(mockUserPreferencesContextValue.current
          .preferences as UserPreferences),
        managedSiteTokenBatchImportModes: {
          "test-target-fingerprint": "grouped",
        },
      }
      mockPreparePreview.mockResolvedValue({
        ...preview,
        siteType,
        items: preview.items.map((item, index) => ({
          ...item,
          draft: { ...item.draft!, models: [`model-${index}`] },
        })),
      })
      renderDialog()
      await screen.findByRole("checkbox", { name: "Account 1 / Token 1" })
      const warning =
        siteType === SITE_TYPES.NEW_API ? "modelDifferences" : "unsupported"
      expect(
        await screen.findAllByText(
          `keyManagement:batchManagedSiteExport.importMode.${warning}`,
        ),
      ).not.toHaveLength(0)
    },
  )
  beforeEach(() => {
    vi.clearAllMocks()
    mockUserPreferencesContextValue.current = {
      managedSiteType: SITE_TYPES.NEW_API,
      preferences: {
        managedSiteType: SITE_TYPES.NEW_API,
        newApi: {
          baseUrl: "https://managed.example",
          adminToken: "admin-token",
          userId: "1",
          username: "admin",
          password: "secret",
          totpSecret: "JBSWY3DPEHPK3PXP",
        },
      },
      updateManagedSiteType: vi.fn().mockResolvedValue(true),
      newApiBaseUrl: "https://managed.example",
      newApiUserId: "1",
      newApiUsername: "admin",
      newApiPassword: "secret",
      newApiTotpSecret: "JBSWY3DPEHPK3PXP",
    }
    mockExecuteBatchExport.mockReset()
    mockCloseNewApiManagedVerification.mockReset()
    mockCloseNewApiManagedVerification.mockImplementation(() => {
      mockVerificationDialogState.isOpen = false
    })
    mockGetPreviewVerificationTargets.mockReset()
    mockLoadNewApiChannelKeyWithVerification.mockReset()
    mockPreparePreview.mockReset()
    mockAllowDisabledBatchActionClicks.current = false
    mockAllowDisabledVerificationButtonClicks.current = false
    mockVerificationDialogState.isOpen = false
    mockLoadNewApiChannelKeyWithVerification.mockImplementation(
      async (params) => {
        await Promise.resolve(params.onLoaded?.())
        return true
      },
    )
  })

  it("explains when a row is skipped as a duplicate within the batch", async () => {
    mockPreparePreview.mockResolvedValue(buildBatchDuplicatePreview())
    renderDialog()
    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.messages.batchDuplicate",
      ),
    ).toBeVisible()
    expect(
      screen.getByText("keyManagement:batchManagedSiteExport.status.skipped"),
    ).toBeVisible()
  })

  it("shows the grouped key count using real Chinese translations", async () => {
    testI18n.addResourceBundle(
      "zh-CN",
      "keyManagement",
      (await import("~/locales/zh-CN/keyManagement.json")).default,
    )
    try {
      await testI18n.changeLanguage("zh-CN")
      mockUserPreferencesContextValue.current.preferences = {
        ...(mockUserPreferencesContextValue.current
          .preferences as Partial<UserPreferences>),
        managedSiteTokenBatchImportModes: {
          [manualPreviewTarget.targetFingerprint]: IMPORT_MODES.GROUPED,
        },
      }
      mockPreparePreview.mockResolvedValue(preview)
      renderDialog()
      expect(
        await screen.findByTestId("managed-site-import-group"),
      ).toHaveTextContent("Account 1 · 2 个密钥")
      expect(
        screen.getByRole("combobox", { name: "密钥导入方式" }),
      ).toHaveTextContent("同站点密钥合并到一个新渠道")
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "keyManagement")
    }
  })

  it("shows the existing target and submits its identity when adding Magpie keys", async () => {
    const user = userEvent.setup()
    const target = {
      name: "Coding group",
      ref: matchingResourceRef("existing", {
        siteType: SITE_TYPES.MAGPIE,
        scopeKey: "https://managed.example",
      }),
    }
    mockPreparePreview.mockResolvedValue({
      ...preview,
      siteType: SITE_TYPES.MAGPIE,
      items: preview.items.map((item) => ({
        ...item,
        existingImportTargets: [target],
        draft: item.draft ? { ...item.draft, type: "chat" } : null,
      })),
    })
    render(
      <ManagedSiteTokenBatchExportDialog
        isOpen
        items={[{ account, runtimeKey }]}
        onClose={vi.fn()}
        staleRuntimeKeyIds={new Set()}
      />,
    )
    await screen.findByRole("checkbox", { name: "Account 1 / Token 1" })
    expect(
      within(
        screen.getByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.start",
        }),
      ).getByAltText("MAGPIE logo"),
    ).toBeInTheDocument()
    await user.click(
      screen.getByRole("combobox", {
        name: "keyManagement:batchManagedSiteExport.importMode.label",
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "keyManagement:batchManagedSiteExport.importMode.reuse",
      }),
    )
    expect(screen.getByTestId("managed-site-import-group")).toHaveTextContent(
      "Coding group",
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())
    expect(mockExecuteBatchExport).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: IMPORT_MODES.REUSE,
        targetsByGroupId: { [preview.items[0]!.id]: target.ref },
      }),
    )
    const { runtimeKeySignals } = mockExecuteBatchExport.mock.calls[0]![0]
    expect(new Set(runtimeKeySignals.values()).size).toBe(2)
  })

  it.each(["existing", "new"])(
    "requires an explicit target when several Magpie channels match (%s)",
    async (choice) => {
      const user = userEvent.setup()
      const targets = ["First", "Second"].map((name) => ({
        name,
        ref: matchingResourceRef(name, {
          siteType: SITE_TYPES.MAGPIE,
          scopeKey: "https://managed.example",
        }),
      }))
      mockPreparePreview.mockResolvedValue({
        ...preview,
        siteType: SITE_TYPES.MAGPIE,
        items: preview.items.map((item) => ({
          ...item,
          existingImportTargets: targets,
          draft: item.draft ? { ...item.draft, type: "chat" } : null,
        })),
      })
      mockUserPreferencesContextValue.current.preferences = {
        ...(mockUserPreferencesContextValue.current
          .preferences as Partial<UserPreferences>),
        managedSiteTokenBatchImportModes: {
          [manualPreviewTarget.targetFingerprint]: IMPORT_MODES.REUSE,
        },
      }
      renderDialog()
      await screen.findByRole("checkbox", { name: "Account 1 / Token 1" })
      const start = screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      })
      expect(start).toBeDisabled()
      await user.click(
        screen.getByRole("combobox", {
          name: "keyManagement:batchManagedSiteExport.importMode.target",
        }),
      )
      await user.click(
        screen.getByRole("option", {
          name:
            choice === "existing"
              ? "Second"
              : "keyManagement:batchManagedSiteExport.importMode.createNew",
        }),
      )
      expect(start).toBeEnabled()
      if (choice === "existing")
        expect(
          screen.queryByRole("textbox", {
            name: "keyManagement:batchManagedSiteExport.importMode.resourceName",
          }),
        ).not.toBeInTheDocument()
      await user.click(start)
      await user.click(getBatchImportConfirmButton())
      expect(mockExecuteBatchExport).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: IMPORT_MODES.REUSE,
          targetsByGroupId: {
            [preview.items[0]!.id]:
              choice === "existing" ? targets[1]!.ref : null,
          },
        }),
      )
    },
  )

  it("lets users group same-site keys and updates the resource plan when a key is deselected", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(preview)
    renderDialog()
    await screen.findByRole("checkbox", { name: "Account 1 / Token 1" })
    await user.click(
      screen.getByRole("combobox", {
        name: "keyManagement:batchManagedSiteExport.importMode.label",
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "keyManagement:batchManagedSiteExport.importMode.grouped",
      }),
    )
    expect(screen.getByTestId("managed-site-import-group")).toHaveTextContent(
      "Account 1",
    )
    expect(screen.getByTestId("managed-site-import-group")).toHaveTextContent(
      "Token 2",
    )
    const name = screen.getByRole("textbox", {
      name: "keyManagement:batchManagedSiteExport.importMode.resourceName",
    })
    await user.clear(name)
    expect(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    ).toBeDisabled()
    await user.type(name, "Shared provider")
    expect(name).toHaveValue("Shared provider")
    await user.click(
      screen.getByRole("checkbox", { name: "Account 1 / Token 2" }),
    )
    expect(
      screen.getByTestId("managed-site-import-group"),
    ).not.toHaveTextContent("Token 2")
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 1,
      attemptedCount: 1,
      createdCount: 1,
      failedCount: 0,
      uncertainCount: 0,
      skippedCount: 0,
      items: [
        {
          id: preview.items[0]!.id,
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          result: "created",
          success: true,
          skipped: false,
        },
      ],
    })
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(
      within(getBatchImportConfirmDialog()).getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await waitFor(() =>
      expect(mockExecuteBatchExport).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: IMPORT_MODES.GROUPED,
          resourceNamesByItemId: { [preview.items[0]!.id]: "Shared provider" },
        }),
      ),
    )
    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.importMode.resultSummary",
      ),
    ).toBeVisible()
  })

  it.each([IMPORT_MODES.GROUPED, IMPORT_MODES.INDEPENDENT] as const)(
    "restores %s only for the current target connection",
    async (mode) => {
      const preferences = mockUserPreferencesContextValue.current
        .preferences as UserPreferences
      mockUserPreferencesContextValue.current = {
        ...mockUserPreferencesContextValue.current,
        preferences: {
          ...preferences,
          managedSiteTokenBatchImportModes: {
            "test-target-fingerprint": mode,
            "different-target":
              mode === IMPORT_MODES.GROUPED
                ? IMPORT_MODES.INDEPENDENT
                : IMPORT_MODES.GROUPED,
          },
        },
      }
      mockPreparePreview.mockResolvedValue(preview)
      renderDialog()
      expect(
        await screen.findByRole("combobox", {
          name: "keyManagement:batchManagedSiteExport.importMode.label",
        }),
      ).toHaveTextContent(
        `keyManagement:batchManagedSiteExport.importMode.${mode}`,
      )
    },
  )

  it("lets users select another batch representative after deselecting the first", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(buildBatchDuplicatePreview())
    renderDialog()
    const first = await screen.findByRole("checkbox", {
      name: "Account 1 / Token 1",
    })
    await user.click(first)
    const second = screen.getByRole("checkbox", { name: "Account 1 / Token 2" })
    expect(second).not.toBeDisabled()
    await user.click(second)
    expect(second).toHaveAttribute("aria-checked", "true")
    expect(first).toHaveAttribute("aria-checked", "false")
    expect(first).toBeDisabled()
  })

  it("makes a batch duplicate selectable when the representative's models change", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(buildBatchDuplicatePreview())
    renderDialog()
    await screen.findByRole("checkbox", { name: "Account 1 / Token 1" })
    await user.click(screen.getByText("Set editable models"))
    const second = screen.getByRole("checkbox", { name: "Account 1 / Token 2" })
    expect(second).not.toBeDisabled()
    await user.click(second)
    expect(second).toHaveAttribute("aria-checked", "true")
    expect(
      screen.getByRole("checkbox", { name: "Account 1 / Token 1" }),
    ).toHaveAttribute("aria-checked", "true")
  })

  it("keeps Sub2API batch previews lightweight with an optional model whitelist", async () => {
    mockPreparePreview.mockResolvedValue(sub2ApiPreview)

    renderDialog()

    expect(await screen.findByText("Imported account")).toBeVisible()
    expect(
      screen.getByText("keyManagement:batchManagedSiteExport.fields.models"),
    ).toBeVisible()
    expect(screen.getByText("Set editable models")).toBeVisible()
    expect(
      screen.queryByLabelText(
        /managedSiteChannels:editor.fields.concurrency.label/,
      ),
    ).toBeNull()
  })

  it("passes an explicitly configured Sub2API model whitelist to batch execution", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(sub2ApiPreview)
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 1,
      attemptedCount: 1,
      createdCount: 1,
      failedCount: 0,
      skippedCount: 0,
      items: [
        {
          id: "account_token:account-1:1",
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          success: true,
          skipped: false,
        },
      ],
    })
    renderDialog()

    expect(await screen.findByText("Imported account")).toBeVisible()
    await user.click(screen.getByText("Set editable models"))
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    await waitFor(() => expect(mockExecuteBatchExport).toHaveBeenCalledOnce())
    expect(
      atIndex(mockExecuteBatchExport.mock.calls, 0)[0].preview.items[0].draft,
    ).toMatchObject({
      models: ["gpt-4o-mini", "custom-model"],
    })
  })

  it("keeps automatic preview loading off the stable start control", async () => {
    const automaticPreview =
      createDeferred<ManagedSiteTokenBatchExportPreview>()
    mockPreparePreview.mockReturnValueOnce(automaticPreview.promise)

    renderDialog()

    const startButton = await screen.findByRole("button", {
      name: "keyManagement:batchManagedSiteExport.actions.start",
    })
    expect(startButton).toBeDisabled()
    expect(startButton).not.toHaveAttribute("aria-busy")

    await act(async () => {
      automaticPreview.resolve(preview)
      await automaticPreview.promise
    })
    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
  })

  it("runs a trusted repair review directly without a second confirmation", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue({
      ...preview,
      intent: trustedRepairIntent,
    })
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 2,
      attemptedCount: 2,
      createdCount: 2,
      failedCount: 0,
      uncertainCount: 0,
      skippedCount: 0,
      items: [],
    })

    renderDialog({ intent: trustedRepairIntent })

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    const startButton = screen.getByRole("button", {
      name: "keyManagement:batchManagedSiteExport.actions.start",
    })
    expect(startButton).toBeEnabled()

    await user.click(startButton)

    expect(
      screen.queryByRole("dialog", {
        name: "keyManagement:batchManagedSiteExport.confirm.title",
      }),
    ).toBeNull()
    await waitFor(() => {
      expect(mockExecuteBatchExport).toHaveBeenCalledOnce()
    })
    expect(atIndex(mockExecuteBatchExport.mock.calls, 0)[0]).toMatchObject({
      selectedItemIds: [
        "account_token:account-1:1",
        "account_token:account-1:2",
      ],
    })
    expect(
      atIndex(mockExecuteBatchExport.mock.calls, 0)[0].preview.intent,
    ).toEqual(trustedRepairIntent)
  })

  it("renders uncertain execution outcomes as warnings", async () => {
    const user = userEvent.setup()
    const singlePreview = {
      ...preview,
      totalCount: 1,
      readyCount: 1,
      items: [preview.items[0]],
    }
    mockPreparePreview.mockResolvedValue(singlePreview)
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 1,
      attemptedCount: 1,
      createdCount: 0,
      failedCount: 0,
      uncertainCount: 1,
      skippedCount: 0,
      items: [
        {
          id: atIndex(preview.items, 0).id,
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          result: "uncertain",
          success: false,
          skipped: false,
        },
      ],
    })

    renderDialog()

    await screen.findByText("Account 1 / Token 1")
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.results.status.uncertain",
      ),
    ).toHaveAttribute("data-variant", "warning")
  })

  it("adopts a trusted repair intent when opening from the closed state", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockImplementation(async ({ intent }) => ({
      ...preview,
      intent,
    }))
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 2,
      attemptedCount: 2,
      createdCount: 2,
      failedCount: 0,
      uncertainCount: 0,
      skippedCount: 0,
      items: [],
    })

    const BatchedOpenHarness = () => {
      const [isOpen, setIsOpen] = useState(false)
      const [intent, setIntent] = useState<typeof trustedRepairIntent>()

      return (
        <>
          <button
            type="button"
            onClick={() => {
              setIntent(trustedRepairIntent)
              setIsOpen(true)
            }}
          >
            Open trusted repair review
          </button>
          <ManagedSiteTokenBatchExportDialog
            isOpen={isOpen}
            onClose={vi.fn()}
            items={[{ account, runtimeKey }]}
            intent={intent}
          />
        </>
      )
    }

    render(<BatchedOpenHarness />, {
      withUserPreferencesProvider: false,
    })
    await user.click(
      screen.getByRole("button", { name: "Open trusted repair review" }),
    )

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    expect(mockPreparePreview).toHaveBeenCalledOnce()
    expect(atIndex(mockPreparePreview.mock.calls, 0)[0].intent).toEqual(
      trustedRepairIntent,
    )

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )

    expect(
      screen.queryByRole("dialog", {
        name: "keyManagement:batchManagedSiteExport.confirm.title",
      }),
    ).toBeNull()
    await waitFor(() => {
      expect(mockExecuteBatchExport).toHaveBeenCalledOnce()
    })
  })

  it.each([
    {
      label: "manual selection",
      intent: undefined,
      source:
        PRODUCT_ANALYTICS_MANAGED_SITE_BATCH_IMPORT_SOURCES.ManualSelection,
    },
    {
      label: "repair-created",
      intent: trustedRepairIntent,
      source: PRODUCT_ANALYTICS_MANAGED_SITE_BATCH_IMPORT_SOURCES.RepairCreated,
    },
  ])(
    "records the controlled source for $label batch import completion",
    async ({ intent, source }) => {
      const user = userEvent.setup()
      const effectiveIntent = intent ?? manualPreviewTarget.intent
      mockPreparePreview.mockResolvedValue({
        ...preview,
        intent: effectiveIntent,
      })
      mockExecuteBatchExport.mockResolvedValue({
        totalSelected: 2,
        attemptedCount: 2,
        createdCount: 2,
        failedCount: 0,
        uncertainCount: 0,
        skippedCount: 0,
        items: preview.items.map((item) => ({
          id: item.id,
          accountName: item.accountName,
          runtimeKeyName: item.runtimeKeyName,
          result: "created",
          success: true,
          skipped: false,
        })),
      })

      renderDialog({ intent })

      await screen.findByText("Account 1 / Token 1")
      await user.click(
        screen.getByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.start",
        }),
      )

      if (!intent) {
        const confirmDialog = screen.getByRole("dialog", {
          name: "keyManagement:batchManagedSiteExport.confirm.title",
        })
        await user.click(
          within(confirmDialog).getByRole("button", {
            name: "keyManagement:batchManagedSiteExport.actions.start",
          }),
        )
      }

      await waitFor(() => {
        expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledWith(
          expect.objectContaining({
            result: PRODUCT_ANALYTICS_RESULTS.Success,
            insights: expect.objectContaining({
              managedSiteBatchImportSource: source,
            }),
          }),
        )
      })
    },
  )

  it("keeps selection and edited models when repair review switches to complete checks", async () => {
    const user = userEvent.setup()
    const completeIntent = {
      source: MANAGED_SITE_TOKEN_BATCH_IMPORT_SOURCES.REPAIR_CREATED,
      verification: "complete",
    } as const
    const trustedPreview = {
      ...preview,
      intent: trustedRepairIntent,
    }
    const completePreview = {
      ...preview,
      intent: completeIntent,
      items: preview.items.map((item) => ({
        ...item,
        draft: item.draft
          ? { ...item.draft, models: ["refreshed-model"] }
          : item.draft,
      })),
    }
    mockPreparePreview
      .mockResolvedValueOnce(trustedPreview)
      .mockResolvedValueOnce(completePreview)

    renderDialog({ intent: trustedRepairIntent })

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(atIndex(screen.getAllByText("Set editable models"), 0))
    await user.click(
      screen.getByRole("checkbox", { name: "Account 1 / Token 2" }),
    )
    await user.click(
      screen.getByTestId(
        "key-management-managed-site-batch-export-use-complete-checks-button",
      ),
    )

    await waitFor(() => {
      expect(mockPreparePreview).toHaveBeenCalledTimes(2)
    })
    expect(atIndex(mockPreparePreview.mock.calls, 1)[0].intent).toEqual(
      completeIntent,
    )
    expect(
      screen.getByRole("checkbox", { name: "Account 1 / Token 1" }),
    ).toHaveAttribute("aria-checked", "true")
    expect(
      screen.getByRole("checkbox", { name: "Account 1 / Token 2" }),
    ).toHaveAttribute("aria-checked", "false")
    expect(screen.getByText("gpt-4o-mini,custom-model")).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    expect(
      screen.getByRole("dialog", {
        name: "keyManagement:batchManagedSiteExport.confirm.title",
      }),
    ).toBeInTheDocument()
  })

  it("shows the current target with an in-place managed-site switcher", async () => {
    mockPreparePreview.mockResolvedValue(preview)

    renderDialog()

    expect(
      await screen.findByText("https://target.example.invalid"),
    ).toBeInTheDocument()
    expect(
      screen.getByTestId(
        "key-management-managed-site-batch-export-target-switcher",
      ),
    ).toHaveAttribute("role", "combobox")
    expect(mockOpenSettingsTab).not.toHaveBeenCalled()
  })

  it("refreshes the preview when the selected managed site changes", async () => {
    mockPreparePreview.mockResolvedValue(preview)
    const stableItems = [{ account, runtimeKey }]

    const view = renderDialog({ items: stableItems })
    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    const firstSignal = mockPreparePreview.mock.calls[0]?.[0]
      .signal as AbortSignal
    expect(firstSignal.aborted).toBe(false)

    mockUserPreferencesContextValue.current = {
      managedSiteType: SITE_TYPES.DONE_HUB,
      preferences: {
        managedSiteType: SITE_TYPES.DONE_HUB,
      },
      updateManagedSiteType: vi.fn().mockResolvedValue(true),
      newApiBaseUrl: "https://managed.example",
      newApiUserId: "1",
      newApiUsername: "admin",
      newApiPassword: "secret",
      newApiTotpSecret: "JBSWY3DPEHPK3PXP",
    }
    view.rerender(
      <ManagedSiteTokenBatchExportDialog
        isOpen
        onClose={vi.fn()}
        items={stableItems}
      />,
    )

    await waitFor(() => {
      expect(mockPreparePreview).toHaveBeenCalledTimes(2)
    })
    expect(firstSignal.aborted).toBe(true)
    const nextSignal = mockPreparePreview.mock.calls[1]?.[0]
      .signal as AbortSignal
    expect(nextSignal.aborted).toBe(false)
    expect(
      screen.getByTestId(
        "key-management-managed-site-batch-export-target-switcher",
      ),
    ).toHaveTextContent("settings:managedSite.doneHub")
    view.unmount()
    expect(nextSignal.aborted).toBe(true)
  })

  it.each([
    ["adminToken", "newApiAdminToken", "replacement-admin-token"],
    ["userId", "newApiUserId", "2"],
    ["username", "newApiUsername", "replacement-user"],
    ["password", "newApiPassword", "replacement-password"],
    ["totpSecret", "newApiTotpSecret", "replacement-totp"],
  ] as const)(
    "discards cached verification keys when the active %s changes",
    async (field, contextField, value) => {
      const user = userEvent.setup()
      const recoverablePreview = buildSingleRecoverablePreview()
      mockPreparePreview.mockResolvedValue(recoverablePreview)
      mockLoadNewApiChannelKeyWithVerification.mockImplementationOnce(
        async (params) => {
          params.setKey("test-key")
          await params.onLoaded?.()
          return true
        },
      )
      const items = [{ account, runtimeKey }]
      const view = renderDialog({ items })
      await user.click(
        await screen.findByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
        }),
      )
      expect(
        await screen.findByText(
          "keyManagement:batchManagedSiteExport.status.skipped",
        ),
      ).toBeVisible()

      const context = mockUserPreferencesContextValue.current
      const preferences = context.preferences as UserPreferences
      mockUserPreferencesContextValue.current = {
        ...context,
        [contextField]: value,
        preferences: {
          ...preferences,
          newApi: { ...preferences.newApi, [field]: value },
        },
      }
      view.rerender(
        <ManagedSiteTokenBatchExportDialog
          isOpen
          onClose={vi.fn()}
          items={items}
        />,
      )

      await waitFor(() => expect(mockPreparePreview).toHaveBeenCalledTimes(2))
      expect(mockPreparePreview).toHaveBeenLastCalledWith(
        expect.objectContaining({ resolvedChannelKeysByItemId: {} }),
      )
      expect(
        await screen.findByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
        }),
      ).toBeEnabled()
      expect(
        screen.queryByText(
          "keyManagement:batchManagedSiteExport.status.skipped",
        ),
      ).not.toBeInTheDocument()
    },
  )

  it("preserves verified keys when unrelated preferences change", async () => {
    const user = userEvent.setup()
    const recoverablePreview = buildSingleRecoverablePreview()
    mockPreparePreview.mockResolvedValue(recoverablePreview)
    mockLoadNewApiChannelKeyWithVerification.mockImplementationOnce(
      async (params) => {
        params.setKey("test-key")
        await params.onLoaded?.()
        return true
      },
    )
    const items = [{ account, runtimeKey }]
    const view = renderDialog({ items })
    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
      }),
    )
    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.status.skipped",
      ),
    ).toBeVisible()

    const context = mockUserPreferencesContextValue.current
    const preferences = context.preferences as UserPreferences
    mockUserPreferencesContextValue.current = {
      ...context,
      preferences: { ...preferences, language: "zh-CN" },
    }
    view.rerender(
      <ManagedSiteTokenBatchExportDialog
        isOpen
        onClose={vi.fn()}
        items={items}
      />,
    )

    expect(mockPreparePreview).toHaveBeenCalledOnce()
    expect(
      screen.getByText("keyManagement:batchManagedSiteExport.status.skipped"),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.refreshPreview",
      }),
    )
    expect(mockPreparePreview).toHaveBeenLastCalledWith(
      expect.objectContaining({
        resolvedChannelKeysByItemId: {
          [atIndex(recoverablePreview.items, 0).id]: {
            [getManagedResourceRefKey(
              atIndex(recoverablePreview.items, 0).verificationCandidate!.ref,
            )]: "test-key",
          },
        },
      }),
    )
  })

  it.each(["success", "failure"])(
    "discards late preview %s when the active runtime configuration changes",
    async (outcome) => {
      const stalePreview = createDeferred<ManagedSiteTokenBatchExportPreview>()
      mockPreparePreview
        .mockReturnValueOnce(stalePreview.promise)
        .mockResolvedValue(preview)
      const items = [{ account, runtimeKey }]
      const view = renderDialog({ items })
      await waitFor(() => expect(mockPreparePreview).toHaveBeenCalledOnce())

      const context = mockUserPreferencesContextValue.current
      const preferences = context.preferences as UserPreferences
      mockUserPreferencesContextValue.current = {
        ...context,
        newApiUserId: "2",
        preferences: {
          ...preferences,
          newApi: { ...preferences.newApi, userId: "2" },
        },
      }
      view.rerender(
        <ManagedSiteTokenBatchExportDialog
          isOpen
          onClose={vi.fn()}
          items={items}
        />,
      )
      expect(await screen.findByText("Account 1 / Token 1")).toBeVisible()

      await act(async () => {
        if (outcome === "failure") {
          stalePreview.reject(new Error("stale preview failed"))
          await stalePreview.promise.catch(() => undefined)
        } else {
          stalePreview.resolve(buildSingleRecoverablePreview())
          await stalePreview.promise
        }
      })

      expect(screen.getByText("Account 1 / Token 1")).toBeVisible()
      expect(
        screen.queryByText(
          "keyManagement:batchManagedSiteExport.preview.loadFailed",
        ),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
        }),
      ).not.toBeInTheDocument()
      expect(mockPreparePreview).toHaveBeenCalledTimes(2)
    },
  )

  it.each(["success", "failure"] as const)(
    "discards deferred verification %s after the active account changes",
    async (outcome) => {
      const user = userEvent.setup()
      const staleVerification = createDeferred<void>()
      const recoverablePreview = buildSingleRecoverablePreview()
      mockPreparePreview.mockResolvedValue(recoverablePreview)
      mockLoadNewApiChannelKeyWithVerification.mockImplementationOnce(
        async (params) => {
          await staleVerification.promise
          if (outcome === "failure")
            throw new Error("stale verification failed")
          params.setKey("test-key")
          params.openVerification({})
          await params.onLoaded?.()
          return false
        },
      )
      const items = [{ account, runtimeKey }]
      const view = renderDialog({ items })
      await user.click(
        await screen.findByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
        }),
      )
      expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledOnce()

      const context = mockUserPreferencesContextValue.current
      const preferences = context.preferences as UserPreferences
      mockUserPreferencesContextValue.current = {
        ...context,
        newApiUserId: "2",
        preferences: {
          ...preferences,
          newApi: { ...preferences.newApi, userId: "2" },
        },
      }
      view.rerender(
        <ManagedSiteTokenBatchExportDialog
          isOpen
          onClose={vi.fn()}
          items={items}
        />,
      )
      await act(async () => {
        staleVerification.resolve()
        await staleVerification.promise
      })

      expect(mockOpenNewApiManagedVerification).not.toHaveBeenCalled()
      expect(
        screen.queryByText(
          "keyManagement:batchManagedSiteExport.status.skipped",
        ),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText(
          "keyManagement:batchManagedSiteExport.messages.executionFailed",
        ),
      ).not.toBeInTheDocument()
      expect(
        await screen.findByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
        }),
      ).toBeEnabled()
      expect(mockPreparePreview).toHaveBeenLastCalledWith(
        expect.objectContaining({ resolvedChannelKeysByItemId: {} }),
      )
    },
  )

  it("assigns manual preview loading only to the visible refresh control", async () => {
    const user = userEvent.setup()
    const manualPreview = createDeferred<ManagedSiteTokenBatchExportPreview>()
    mockPreparePreview
      .mockResolvedValueOnce(preview)
      .mockReturnValueOnce(manualPreview.promise)

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.refreshPreview",
      }),
    )

    const busyRefresh = screen.queryByRole("button", {
      name: "keyManagement:batchManagedSiteExport.preview.loading",
    })
    const busyRefreshState = busyRefresh
      ? {
          ariaBusy: busyRefresh.getAttribute("aria-busy"),
          disabled: busyRefresh.hasAttribute("disabled"),
        }
      : null
    const loadingLabelCount = screen.queryAllByText(
      "keyManagement:batchManagedSiteExport.preview.loading",
    ).length
    const lockedStart = screen.getByRole("button", {
      name: "keyManagement:batchManagedSiteExport.actions.start",
    })
    const lockedStartState = {
      ariaBusy: lockedStart.getAttribute("aria-busy"),
      disabled: lockedStart.hasAttribute("disabled"),
    }
    if (busyRefresh) await user.click(busyRefresh)

    await act(async () => {
      manualPreview.resolve(preview)
      await manualPreview.promise
    })
    expect(busyRefreshState).toEqual({ ariaBusy: "true", disabled: true })
    expect(loadingLabelCount).toBe(1)
    expect(lockedStartState).toEqual({ ariaBusy: null, disabled: true })
    expect(mockPreparePreview).toHaveBeenCalledTimes(2)
    expect(mockPreparePreview.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        protectionBypassExecution: expect.objectContaining({
          kind: PROTECTION_BYPASS_EXECUTION_KINDS.Automatic,
          feature: PROTECTION_BYPASS_FEATURES.KeyManagement,
          trigger: PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.UiLifecycle,
          surface: PROTECTION_BYPASS_SURFACES.Options,
        }),
      }),
    )
    expect(mockPreparePreview.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        protectionBypassExecution: expect.objectContaining({
          kind: PROTECTION_BYPASS_EXECUTION_KINDS.UserCommand,
          command: PROTECTION_BYPASS_USER_COMMANDS.ManageApiKeys,
          surface: PROTECTION_BYPASS_SURFACES.Options,
        }),
      }),
    )
    expect(
      await screen.findByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.refreshPreview",
      }),
    ).toBeEnabled()
  })

  it("restores rejected manual preview refresh and allows a second retry", async () => {
    const user = userEvent.setup()
    const failedManualRefresh =
      createDeferred<ManagedSiteTokenBatchExportPreview>()
    const successfulRetry = createDeferred<ManagedSiteTokenBatchExportPreview>()
    let busyErrorActionAtPreviewBoundary = false
    let loadingOwnerCountAtPreviewBoundary = 0
    mockPreparePreview
      .mockRejectedValueOnce(new Error("preview failed"))
      .mockImplementationOnce(() => {
        busyErrorActionAtPreviewBoundary = Boolean(
          screen.queryByRole("button", {
            name: "keyManagement:batchManagedSiteExport.preview.loading",
          }),
        )
        loadingOwnerCountAtPreviewBoundary = screen.queryAllByText(
          "keyManagement:batchManagedSiteExport.preview.loading",
        ).length
        return failedManualRefresh.promise
      })
      .mockReturnValueOnce(successfulRetry.promise)

    renderDialog()

    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.preview.loadFailed",
      ),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.refreshPreview",
      }),
    )

    await waitFor(() => {
      expect(mockPreparePreview).toHaveBeenCalledTimes(2)
    })
    await act(async () => {
      failedManualRefresh.reject(new Error("manual refresh failed"))
      await failedManualRefresh.promise.catch(() => undefined)
    })

    const restoredRefresh = await screen.findByRole("button", {
      name: "keyManagement:batchManagedSiteExport.actions.refreshPreview",
    })
    expect(restoredRefresh).toBeEnabled()
    expect(restoredRefresh).not.toHaveAttribute("aria-busy")
    await user.click(restoredRefresh)
    await waitFor(() => {
      expect(mockPreparePreview).toHaveBeenCalledTimes(3)
    })
    const retryLoadingButton = screen.queryByRole("button", {
      name: "keyManagement:batchManagedSiteExport.preview.loading",
    })
    const hasRetryLoadingStatus = screen.queryByText(
      "keyManagement:batchManagedSiteExport.preview.loading",
    )

    await act(async () => {
      successfulRetry.resolve(preview)
      await successfulRetry.promise
    })
    expect(busyErrorActionAtPreviewBoundary).toBe(false)
    expect(loadingOwnerCountAtPreviewBoundary).toBe(1)
    expect(retryLoadingButton).toBeNull()
    expect(hasRetryLoadingStatus).not.toBeNull()
    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
  })

  it("hands confirmed execution loading to the stable start control", async () => {
    const user = userEvent.setup()
    const execution =
      createDeferred<Awaited<ReturnType<typeof mockExecuteBatchExport>>>()
    mockPreparePreview.mockResolvedValueOnce(preview)
    mockExecuteBatchExport.mockReturnValueOnce(execution.promise)

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    const confirmation = screen.getByRole("dialog", {
      name: "keyManagement:batchManagedSiteExport.confirm.title",
    })
    await user.click(
      within(confirmation).getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )

    expect(
      screen.queryByRole("dialog", {
        name: "keyManagement:batchManagedSiteExport.confirm.title",
      }),
    ).toBeNull()
    const runningStart = screen.getByRole("button", {
      name: "keyManagement:batchManagedSiteExport.actions.running",
    })
    const runningStartState = {
      ariaBusy: runningStart.getAttribute("aria-busy"),
      disabled: runningStart.hasAttribute("disabled"),
    }
    const lockedCancel = screen.getByRole("button", {
      name: "common:actions.cancel",
    })
    const lockedCancelState = {
      ariaBusy: lockedCancel.getAttribute("aria-busy"),
      disabled: lockedCancel.hasAttribute("disabled"),
    }
    await user.click(runningStart)

    await act(async () => {
      execution.reject(new Error("execute failed"))
      await execution.promise.catch(() => undefined)
    })

    const restoredStart = await screen.findByRole("button", {
      name: "keyManagement:batchManagedSiteExport.actions.start",
    })
    expect(runningStartState).toEqual({ ariaBusy: "true", disabled: true })
    expect(lockedCancelState).toEqual({ ariaBusy: null, disabled: true })
    expect(mockExecuteBatchExport).toHaveBeenCalledTimes(1)
    expect(restoredStart).toBeEnabled()
    expect(restoredStart).not.toHaveAttribute("aria-busy")
  })

  it("resets transient state when the dialog closes and lets the confirm dialog cancel cleanly", async () => {
    const user = userEvent.setup()
    mockPreparePreview
      .mockRejectedValueOnce(new Error("preview failed"))
      .mockResolvedValueOnce(preview)

    const { rerender } = render(
      <ManagedSiteTokenBatchExportDialog
        isOpen={true}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )

    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.preview.loadFailed",
      ),
    ).toBeInTheDocument()
    const previewSignal = mockPreparePreview.mock.calls[0]?.[0]
      .signal as AbortSignal
    expect(previewSignal.aborted).toBe(false)

    rerender(
      <ManagedSiteTokenBatchExportDialog
        isOpen={false}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )

    expect(screen.queryByRole("dialog")).toBeNull()
    expect(previewSignal.aborted).toBe(true)

    rerender(
      <ManagedSiteTokenBatchExportDialog
        isOpen={true}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    expect(
      screen.queryByText(
        "keyManagement:batchManagedSiteExport.preview.loadFailed",
      ),
    ).toBeNull()

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    expect(
      screen.getByRole("dialog", {
        name: "keyManagement:batchManagedSiteExport.confirm.title",
      }),
    ).toBeInTheDocument()
    expect(mockConfirmDialogRender.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({
        intent: "confirm",
        icon: expect.anything(),
      }),
    )

    await user.click(
      within(getBatchImportConfirmDialog()).getByRole("button", {
        name: "common:actions.cancel",
      }),
    )
    expect(
      screen.queryByRole("dialog", {
        name: "keyManagement:batchManagedSiteExport.confirm.title",
      }),
    ).toBeNull()
  })

  it("never exposes a nested confirmation render after the parent closes", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(preview)

    const { rerender } = render(
      <ManagedSiteTokenBatchExportDialog
        isOpen={true}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    expect(
      screen.getByRole("dialog", {
        name: "keyManagement:batchManagedSiteExport.confirm.title",
      }),
    ).toBeInTheDocument()
    const capturedConfirm = mockConfirmDialogRender.mock.calls.at(-1)?.[0]
      .onConfirm as () => Promise<void>

    const renderCountBeforeClose = mockConfirmDialogRender.mock.calls.length
    rerender(
      <ManagedSiteTokenBatchExportDialog
        isOpen={false}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )

    const closedRenderStates = mockConfirmDialogRender.mock.calls
      .slice(renderCountBeforeClose)
      .map(([props]) => props.isOpen)
    expect(closedRenderStates).not.toContain(true)
    expect(
      screen.queryByRole("dialog", {
        name: "keyManagement:batchManagedSiteExport.confirm.title",
      }),
    ).toBeNull()
    await act(async () => {
      await capturedConfirm()
    })
    expect(mockExecuteBatchExport).not.toHaveBeenCalled()
  })

  it("closes verification state when the parent dialog is invalidated", async () => {
    mockVerificationDialogState.isOpen = true
    mockPreparePreview.mockResolvedValue(preview)

    const { rerender } = render(
      <ManagedSiteTokenBatchExportDialog
        isOpen={true}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )

    expect(await screen.findByText("New API verification")).toBeInTheDocument()

    rerender(
      <ManagedSiteTokenBatchExportDialog
        isOpen={false}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )

    expect(screen.queryByText("New API verification")).toBeNull()
    expect(mockCloseNewApiManagedVerification).toHaveBeenCalledTimes(1)

    rerender(
      <ManagedSiteTokenBatchExportDialog
        isOpen={true}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    expect(screen.queryByText("New API verification")).toBeNull()
  })

  it("keeps the opened item batch stable across parent rerenders while open", async () => {
    mockPreparePreview.mockResolvedValue(preview)

    const { rerender } = render(
      <ManagedSiteTokenBatchExportDialog
        isOpen={true}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    expect(mockPreparePreview).toHaveBeenCalledTimes(1)
    mockPreparePreview.mockClear()

    rerender(
      <ManagedSiteTokenBatchExportDialog
        isOpen={true}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )

    await act(async () => {
      await Promise.resolve()
    })
    expect(mockPreparePreview).not.toHaveBeenCalled()
  })

  it("executes selected preview rows and reports success", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(preview)
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 1,
      attemptedCount: 1,
      createdCount: 1,
      failedCount: 0,
      skippedCount: 1,
      items: [
        {
          id: "account_token:account-1:1",
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          success: true,
          skipped: false,
        },
        {
          id: "account_token:account-1:2",
          accountName: "Account 1",
          runtimeKeyName: "Token 2",
          success: false,
          skipped: true,
        },
      ],
    })

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("checkbox", {
        name: "Account 1 / Token 2",
      }),
    )
    expect(
      screen.getByRole("checkbox", {
        name: "keyManagement:batchManagedSiteExport.actions.selectAll",
      }),
    ).toHaveAttribute("aria-checked", "mixed")
    await user.click(
      screen.getByRole("checkbox", {
        name: "keyManagement:batchManagedSiteExport.actions.selectAll",
      }),
    )
    await user.click(
      screen.getByRole("checkbox", {
        name: "keyManagement:batchManagedSiteExport.actions.selectAll",
      }),
    )

    expect(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    ).toBeDisabled()

    await user.click(
      screen.getByRole("checkbox", {
        name: "Account 1 / Token 1",
      }),
    )

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    const confirmDialog = screen.getByRole("dialog", {
      name: "keyManagement:batchManagedSiteExport.confirm.title",
    })
    await user.click(
      within(confirmDialog).getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockExecuteBatchExport).toHaveBeenCalledWith({
        preview,
        selectedItemIds: ["account_token:account-1:1"],
      })
    })
    expect(mockToastSuccess).toHaveBeenCalledWith(
      "keyManagement:batchManagedSiteExport.messages.completed",
    )
    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.results.summary",
      ),
    ).toBeInTheDocument()
  })

  it("passes count to the selected-key summary so i18next can pluralize it", () => {
    const t = vi.fn((key: string) => key)

    ManagedSiteTokenBatchExportFooter({
      t: t as any,
      selectedItemCount: 1,
      preview: null,
      previewError: null,
      executionResult: null,
      isLoadingPreview: false,
      isRunning: false,
      selectedExecutableCount: 0,
      canRetry: false,
      onClose: vi.fn(),
      onStart: vi.fn(),
      onRetry: vi.fn(),
      onViewChannels: vi.fn(),
    })

    expect(t).toHaveBeenCalledWith(
      "keyManagement:batchManagedSiteExport.preview.selected",
      { count: 1 },
    )
  })

  it("reflows the preview summary and actions in narrow dialogs", async () => {
    mockPreparePreview.mockResolvedValue(preview)
    renderDialog()

    const actions = (
      await screen.findByRole("button", { name: "common:actions.cancel" })
    ).parentElement
    expect(actions).toHaveClass("flex-wrap")
    expect(actions?.parentElement).toHaveClass("flex-col", "sm:flex-row")
  })

  it("cancels pending credential writes when the preview unmounts", async () => {
    const user = userEvent.setup()
    const execution =
      createDeferred<ManagedSiteTokenBatchExportExecutionResult>()
    mockPreparePreview.mockResolvedValue({
      ...preview,
      items: preview.items.map((item) => ({
        ...item,
        credentialSource: {
          baseUrl: "https://example.com",
          apiType: API_TYPES.OPENAI,
        },
      })),
    })
    mockExecuteBatchExport.mockReturnValueOnce(execution.promise)
    const { unmount } = renderDialog({ isPopup: true })
    await screen.findByText("Account 1 / Token 1")
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())
    await waitFor(() => expect(mockExecuteBatchExport).toHaveBeenCalledOnce())
    const signal: AbortSignal = atIndex(mockExecuteBatchExport.mock.calls, 0)[0]
      .credentialSessionSignal
    expect(signal.aborted).toBe(false)
    unmount()
    expect(signal.aborted).toBe(true)
    await act(async () => {
      execution.reject(new Error("cancelled"))
      await execution.promise.catch(() => undefined)
    })
    expect(mockToastError).not.toHaveBeenCalled()
  })

  it("keeps unconfigured rows blocked and offers settings recovery after a failed navigation", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue({
      ...preview,
      readyCount: 0,
      blockedCount: preview.totalCount,
      items: preview.items.map((item) => ({
        ...item,
        draft: undefined,
        status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
        blockingReasonCode:
          MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.CONFIG_MISSING,
      })),
    })
    mockOpenSettingsTabInNewTab.mockRejectedValueOnce(
      new Error("cannot open tab"),
    )
    renderDialog({ isPopup: true })
    const configure = await screen.findByRole("button", {
      name: "keyManagement:managedSiteSetupRecovery.configureManagedSite",
    })
    for (const item of preview.items)
      expect(screen.getByText(item.runtimeKeyName)).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    ).toBeDisabled()
    await user.click(configure)
    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "keyManagement:repairMissingKeys.managedSiteImport.configurationOpenFailed",
      ),
    )
    await user.click(configure)
    expect(mockOpenSettingsTabInNewTab).toHaveBeenCalledTimes(2)
    expect(mockOpenSettingsTabInNewTab).toHaveBeenLastCalledWith(
      BASIC_SETTINGS_TAB_IDS.ManagedSite,
      { anchor: SETTINGS_ANCHORS.MANAGED_SITE_SELECTOR },
    )
    expect(mockExecuteBatchExport).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    "closes the completed dialog before navigating to managed-site channels (popup %s)",
    async (isPopup) => {
      const user = userEvent.setup()
      const onClose = vi.fn()
      mockPreparePreview.mockResolvedValue(preview)
      mockExecuteBatchExport.mockResolvedValue({
        totalSelected: 1,
        attemptedCount: 1,
        createdCount: 1,
        failedCount: 0,
        skippedCount: 0,
        items: [
          {
            id: "account_token:account-1:1",
            accountName: "Account 1",
            runtimeKeyName: "Token 1",
            success: true,
            skipped: false,
          },
        ],
      })

      renderDialog({ onClose, isPopup })

      expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
      await user.click(
        screen.getByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.start",
        }),
      )
      const confirmDialog = screen.getByRole("dialog", {
        name: "keyManagement:batchManagedSiteExport.confirm.title",
      })
      await user.click(
        within(confirmDialog).getByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.start",
        }),
      )
      await user.click(
        await screen.findByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.viewChannels",
        }),
      )

      expect(onClose).toHaveBeenCalledTimes(1)
      if (isPopup) {
        expect(mockOpenManagedSiteChannelsPage).toHaveBeenCalledOnce()
        expect(mockPushWithinOptionsPage).not.toHaveBeenCalled()
      } else {
        expect(mockPushWithinOptionsPage).toHaveBeenCalledWith(
          "#managedSiteChannels",
        )
        expect(mockOpenManagedSiteChannelsPage).not.toHaveBeenCalled()
      }
      const navigate = isPopup
        ? mockOpenManagedSiteChannelsPage
        : mockPushWithinOptionsPage
      expect(onClose.mock.invocationCallOrder[0]).toBeLessThan(
        atIndex(navigate.mock.invocationCallOrder, 0),
      )
    },
  )

  it("keeps only Close in the result footer when no channels were created", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(preview)
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 1,
      attemptedCount: 1,
      createdCount: 0,
      failedCount: 1,
      skippedCount: 0,
      items: [
        {
          id: "account_token:account-1:1",
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          success: false,
          skipped: false,
          error: "channel creation failed",
        },
      ],
    })

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    const confirmDialog = screen.getByRole("dialog", {
      name: "keyManagement:batchManagedSiteExport.confirm.title",
    })
    await user.click(
      within(confirmDialog).getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.results.summary",
      ),
    ).toBeVisible()

    expect(
      screen.queryByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.viewChannels",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "common:actions.close" }),
    ).toBeVisible()
  })

  it("disables selection controls while an export is running", async () => {
    const user = userEvent.setup()
    let resolveExport:
      | ((result: Awaited<ReturnType<typeof mockExecuteBatchExport>>) => void)
      | undefined
    mockPreparePreview.mockResolvedValue(preview)
    mockExecuteBatchExport.mockReturnValue(
      new Promise((resolve) => {
        resolveExport = resolve
      }),
    )

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(
      within(
        screen.getByRole("dialog", {
          name: "keyManagement:batchManagedSiteExport.confirm.title",
        }),
      ).getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockExecuteBatchExport).toHaveBeenCalledTimes(1)
    })
    expect(
      screen.getByRole("checkbox", {
        name: "keyManagement:batchManagedSiteExport.actions.selectAll",
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole("checkbox", {
        name: "Account 1 / Token 1",
      }),
    ).toBeDisabled()

    await act(async () => {
      resolveExport?.({
        totalSelected: 2,
        attemptedCount: 2,
        createdCount: 2,
        failedCount: 0,
        skippedCount: 0,
        items: [],
      })
    })
  })

  it("does not auto-select warning rows that need duplicate-risk confirmation", async () => {
    mockPreparePreview.mockResolvedValue(richPreview)

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 2")).toBeInTheDocument()
    expect(
      screen.getByRole("checkbox", {
        name: "Account 1 / Token 1",
      }),
    ).toHaveAttribute("aria-checked", "true")
    expect(
      screen.getByRole("checkbox", {
        name: "Account 1 / Token 2",
      }),
    ).toHaveAttribute("aria-checked", "false")
  })

  it("lets users verify recoverable warning rows and update the preview locally", async () => {
    const user = userEvent.setup()
    mockLoadNewApiChannelKeyWithVerification.mockImplementation(
      async (params) => {
        const keysByResourceKey: Record<string, string> = {
          [getManagedResourceRefKey(matchingResourceRef(7))]: "test-key",
          [getManagedResourceRefKey(matchingResourceRef(8))]: "test-key-2",
        }
        await Promise.resolve(
          params.setKey(
            keysByResourceKey[getManagedResourceRefKey(params.resourceRef)],
          ),
        )
        await Promise.resolve(params.onLoaded?.())
        return true
      },
    )
    const recoverablePreview: ManagedSiteTokenBatchExportPreview = {
      ...preview,
      totalCount: 2,
      readyCount: 0,
      warningCount: 2,
      skippedCount: 0,
      blockedCount: 0,
      items: [
        buildRecoverablePreviewItem(atIndex(preview.items, 0), {
          ref: matchingResourceRef(7),
          name: "Potential channel",
        }),
        buildRecoverablePreviewItem(atIndex(preview.items, 1), {
          ref: matchingResourceRef(8),
          name: "Second potential channel",
        }),
      ],
    }
    mockPreparePreview.mockResolvedValueOnce(recoverablePreview)

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      atIndex(
        screen.getAllByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
        }),
        0,
      ),
    )

    await waitFor(() => {
      expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledWith(
        expect.objectContaining({
          resourceRef: matchingResourceRef(7),
          label: "Potential channel",
          requestKind: "channel",
          config: {
            baseUrl: "https://managed.example",
            userId: "1",
            username: "admin",
            password: "secret",
            totpSecret: "JBSWY3DPEHPK3PXP",
          },
          openVerification: expect.any(Function),
        }),
      )
    })
    await waitFor(() => {
      expect(
        screen.getAllByText(
          "keyManagement:batchManagedSiteExport.status.skipped",
        ),
      ).toHaveLength(2)
    })
    expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceRef: matchingResourceRef(8),
        label: "Second potential channel",
      }),
    )
    expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledTimes(2)
    expect(mockPreparePreview).toHaveBeenCalledTimes(1)
  })

  it("marks only the active verification row busy and restores sibling actions after settlement", async () => {
    const user = userEvent.setup()
    const deferredVerification = createDeferred<boolean>()
    const recoverablePreview: ManagedSiteTokenBatchExportPreview = {
      ...preview,
      totalCount: 2,
      readyCount: 0,
      warningCount: 2,
      skippedCount: 0,
      blockedCount: 0,
      items: [
        buildRecoverablePreviewItem(atIndex(preview.items, 0), {
          ref: matchingResourceRef(7),
          name: "Potential channel",
        }),
        buildRecoverablePreviewItem(atIndex(preview.items, 1), {
          ref: matchingResourceRef(8),
          name: "Second potential channel",
        }),
      ],
    }
    mockPreparePreview.mockResolvedValueOnce(recoverablePreview)
    mockLoadNewApiChannelKeyWithVerification.mockReturnValueOnce(
      deferredVerification.promise,
    )

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    const [firstVerifyButton] = screen.getAllByRole("button", {
      name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
    })
    await user.click(firstVerifyButton!)

    const verifyingButton = screen.getByRole("button", {
      name: "keyManagement:batchManagedSiteExport.actions.verifying",
    })
    const siblingVerifyButton = screen.getByRole("button", {
      name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
    })
    expect(verifyingButton).toHaveAttribute("aria-busy", "true")
    expect(verifyingButton).toBeDisabled()
    expect(siblingVerifyButton).toBeDisabled()
    expect(siblingVerifyButton).not.toHaveAttribute("aria-busy")

    await user.click(verifyingButton)
    expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledTimes(1)

    deferredVerification.resolve(false)

    await waitFor(() => {
      expect(
        screen.getAllByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
        }),
      ).toHaveLength(2)
    })
    for (const button of screen.getAllByRole("button", {
      name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
    })) {
      expect(button).toBeEnabled()
      expect(button).not.toHaveAttribute("aria-busy")
    }
  })

  it("discards deferred verification success after close and reopen", async () => {
    const user = userEvent.setup()
    const staleVerification = createDeferred<void>()
    const recoverablePreview = buildSingleRecoverablePreview()
    mockPreparePreview.mockResolvedValue(recoverablePreview)
    mockLoadNewApiChannelKeyWithVerification.mockImplementationOnce(
      async (params) => {
        await staleVerification.promise
        params.setKey("stale-key")
        params.openVerification({})
        await Promise.resolve(params.onLoaded?.())
        return false
      },
    )

    const { rerender } = render(
      <ManagedSiteTokenBatchExportDialog
        isOpen={true}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
      }),
    )
    await waitFor(() => {
      expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledOnce()
    })

    rerender(
      <ManagedSiteTokenBatchExportDialog
        isOpen={false}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )
    rerender(
      <ManagedSiteTokenBatchExportDialog
        isOpen={true}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )
    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()

    await act(async () => {
      staleVerification.resolve()
      await staleVerification.promise
      await Promise.resolve()
    })

    expect(mockOpenNewApiManagedVerification).not.toHaveBeenCalled()
    expect(
      screen.queryByText("keyManagement:batchManagedSiteExport.status.skipped"),
    ).toBeNull()
  })

  it("discards deferred verification failure after close and reopen", async () => {
    const user = userEvent.setup()
    const staleVerification = createDeferred<void>()
    const recoverablePreview = buildSingleRecoverablePreview()
    mockPreparePreview.mockResolvedValue(recoverablePreview)
    mockLoadNewApiChannelKeyWithVerification.mockImplementationOnce(
      async () => {
        await staleVerification.promise
        throw new Error("stale verification failed")
      },
    )

    const { rerender } = render(
      <ManagedSiteTokenBatchExportDialog
        isOpen={true}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
      }),
    )
    await waitFor(() => {
      expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledOnce()
    })

    rerender(
      <ManagedSiteTokenBatchExportDialog
        isOpen={false}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )
    rerender(
      <ManagedSiteTokenBatchExportDialog
        isOpen={true}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
      />,
    )
    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()

    await act(async () => {
      staleVerification.resolve()
      await staleVerification.promise
      await Promise.resolve()
    })

    expect(
      screen.queryByText(
        "keyManagement:batchManagedSiteExport.messages.executionFailed",
      ),
    ).toBeNull()
  })

  it("discards deferred verification success after unmount", async () => {
    const user = userEvent.setup()
    const staleVerification = createDeferred<void>()
    const recoverablePreview = buildSingleRecoverablePreview()
    mockPreparePreview.mockResolvedValue(recoverablePreview)
    mockLoadNewApiChannelKeyWithVerification.mockImplementationOnce(
      async (params) => {
        await staleVerification.promise
        params.setKey("stale-key")
        params.openVerification({})
        await Promise.resolve(params.onLoaded?.())
        return false
      },
    )

    const { unmount } = renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
      }),
    )
    await waitFor(() => {
      expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledOnce()
    })

    unmount()
    await act(async () => {
      staleVerification.resolve()
      await staleVerification.promise
      await Promise.resolve()
    })

    expect(mockOpenNewApiManagedVerification).not.toHaveBeenCalled()
  })

  it("does not interpret deferred verification failures after unmount", async () => {
    const user = userEvent.setup()
    const staleVerification = createDeferred<void>()
    const readStaleFailureMessage = vi.fn(() => "stale verification failed")
    const staleFailure = new Error()
    Object.defineProperty(staleFailure, "message", {
      configurable: true,
      get: readStaleFailureMessage,
    })
    const recoverablePreview = buildSingleRecoverablePreview()
    mockPreparePreview.mockResolvedValue(recoverablePreview)
    mockLoadNewApiChannelKeyWithVerification.mockImplementationOnce(
      async () => {
        await staleVerification.promise
        throw staleFailure
      },
    )

    const { unmount } = renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
      }),
    )
    await waitFor(() => {
      expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledOnce()
    })

    unmount()
    await act(async () => {
      staleVerification.resolve()
      await staleVerification.promise
      await Promise.resolve()
    })

    expect(readStaleFailureMessage).not.toHaveBeenCalled()
  })

  it("keeps the active workflow valid through StrictMode effect replay", async () => {
    mockPreparePreview.mockResolvedValue(preview)

    render(
      <StrictMode>
        <ManagedSiteTokenBatchExportDialog
          isOpen={true}
          onClose={vi.fn()}
          items={[{ account, runtimeKey }]}
        />
      </StrictMode>,
    )

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    ).toBeEnabled()
  })

  it("removes verified skipped rows from execution selection using the current preview item", async () => {
    const user = userEvent.setup()
    mockLoadNewApiChannelKeyWithVerification.mockImplementation(
      async (params) => {
        await Promise.resolve(params.setKey("test-key"))
        await Promise.resolve(params.onLoaded?.())
        return true
      },
    )
    const recoverableItem = buildRecoverablePreviewItem(
      atIndex(preview.items, 0),
      {
        ref: matchingResourceRef(7),
        name: "Potential channel",
      },
    )
    const staleVerificationTarget = {
      ...recoverableItem,
      assessment: undefined,
    }
    const recoverablePreview: ManagedSiteTokenBatchExportPreview = {
      ...preview,
      totalCount: 2,
      readyCount: 1,
      warningCount: 1,
      skippedCount: 0,
      blockedCount: 0,
      items: [recoverableItem, atIndex(preview.items, 1)],
    }
    mockGetPreviewVerificationTargets.mockReturnValue([
      {
        item: staleVerificationTarget,
        candidate: recoverableItem.verificationCandidate,
      },
    ])
    mockPreparePreview.mockResolvedValueOnce(recoverablePreview)
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 1,
      attemptedCount: 1,
      createdCount: 1,
      failedCount: 0,
      skippedCount: 1,
      items: [
        {
          id: "account_token:account-1:2",
          accountName: "Account 1",
          runtimeKeyName: "Token 2",
          success: true,
          skipped: false,
        },
      ],
    })

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("checkbox", {
        name: "Account 1 / Token 1",
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
      }),
    )
    await waitFor(() => {
      expect(
        screen.getByText("keyManagement:batchManagedSiteExport.status.skipped"),
      ).toBeInTheDocument()
    })

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(
      within(
        screen.getByRole("dialog", {
          name: "keyManagement:batchManagedSiteExport.confirm.title",
        }),
      ).getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )

    await waitFor(() => {
      expect(mockExecuteBatchExport).toHaveBeenCalledWith(
        expect.objectContaining({
          selectedItemIds: ["account_token:account-1:2"],
        }),
      )
    })
  })

  it("continues verifying remaining warning rows after two-step verification completes", async () => {
    const user = userEvent.setup()
    mockLoadNewApiChannelKeyWithVerification
      .mockImplementationOnce(async (params) => {
        await Promise.resolve(
          params.openVerification({
            kind: "channel",
            label: "Potential channel",
            config: {
              baseUrl: "https://managed.example",
              userId: "1",
              username: "admin",
              password: "secret",
              totpSecret: "JBSWY3DPEHPK3PXP",
            },
            onVerified: async () => {
              await Promise.resolve(params.setKey("test-key"))
              await Promise.resolve(params.onLoaded?.())
            },
          }),
        )
        return false
      })
      .mockImplementationOnce(async (params) => {
        await Promise.resolve(params.setKey("test-key-2"))
        await Promise.resolve(params.onLoaded?.())
        return true
      })
    const recoverablePreview: ManagedSiteTokenBatchExportPreview = {
      ...preview,
      totalCount: 2,
      readyCount: 0,
      warningCount: 2,
      skippedCount: 0,
      blockedCount: 0,
      items: [
        buildRecoverablePreviewItem(atIndex(preview.items, 0), {
          ref: matchingResourceRef(7),
          name: "Potential channel",
        }),
        buildRecoverablePreviewItem(atIndex(preview.items, 1), {
          ref: matchingResourceRef(8),
          name: "Second potential channel",
        }),
      ],
    }
    mockPreparePreview.mockResolvedValueOnce(recoverablePreview)

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      atIndex(
        screen.getAllByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
        }),
        0,
      ),
    )

    await waitFor(() => {
      expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledTimes(1)
    })
    expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceRef: matchingResourceRef(7),
      }),
    )

    const openedVerificationRequest =
      mockOpenNewApiManagedVerification.mock.calls[0]?.[0]
    expect(openedVerificationRequest?.closeMode).toBe(
      NEW_API_MANAGED_VERIFICATION_CLOSE_MODES.CLOSE_AFTER_VERIFICATION,
    )
    await act(async () => {
      await openedVerificationRequest?.onVerified?.()
    })

    await waitFor(() => {
      expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledWith(
        expect.objectContaining({
          resourceRef: matchingResourceRef(8),
          label: "Second potential channel",
        }),
      )
    })
    await waitFor(() => {
      expect(
        screen.getAllByText(
          "keyManagement:batchManagedSiteExport.status.skipped",
        ),
      ).toHaveLength(2)
    })
    expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledTimes(2)
    expect(mockPreparePreview).toHaveBeenCalledTimes(1)
  })

  it("closes an open verification dialog before closing the batch dialog", async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    mockVerificationDialogState.isOpen = true
    mockPreparePreview.mockResolvedValue(preview)

    renderDialog({ onClose })

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "common:actions.cancel",
      }),
    )

    expect(mockCloseNewApiManagedVerification).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("shows a verification error when channel key loading fails", async () => {
    const user = userEvent.setup()
    const recoverablePreview: ManagedSiteTokenBatchExportPreview = {
      ...preview,
      totalCount: 1,
      readyCount: 0,
      warningCount: 1,
      skippedCount: 0,
      blockedCount: 0,
      items: [
        buildRecoverablePreviewItem(atIndex(preview.items, 0), {
          ref: matchingResourceRef(7),
          name: "Potential channel",
        }),
      ],
    }
    mockPreparePreview.mockResolvedValueOnce(recoverablePreview)
    mockLoadNewApiChannelKeyWithVerification.mockRejectedValue(
      new Error("verification failed"),
    )

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
      }),
    )

    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.messages.executionFailed",
      ),
    ).toBeInTheDocument()
  })

  it("ignores verify clicks while the verification dialog is already open", async () => {
    const user = userEvent.setup()
    const recoverablePreview: ManagedSiteTokenBatchExportPreview = {
      ...preview,
      totalCount: 1,
      readyCount: 0,
      warningCount: 1,
      skippedCount: 0,
      blockedCount: 0,
      items: [
        buildRecoverablePreviewItem(atIndex(preview.items, 0), {
          ref: matchingResourceRef(7),
          name: "Potential channel",
        }),
      ],
    }
    mockVerificationDialogState.isOpen = true
    mockAllowDisabledVerificationButtonClicks.current = true
    mockPreparePreview.mockResolvedValueOnce(recoverablePreview)

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
      }),
    )

    expect(mockLoadNewApiChannelKeyWithVerification).not.toHaveBeenCalled()
  })

  it("disables preview refresh while the verification dialog is open", async () => {
    mockVerificationDialogState.isOpen = true
    mockPreparePreview.mockResolvedValue(preview)

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.refreshPreview",
      }),
    ).toBeDisabled()
  })

  it("falls back to the clicked item when the preview has no verification targets", async () => {
    const user = userEvent.setup()
    const recoverablePreview: ManagedSiteTokenBatchExportPreview = {
      ...preview,
      totalCount: 1,
      readyCount: 0,
      warningCount: 1,
      skippedCount: 0,
      blockedCount: 0,
      items: [
        buildRecoverablePreviewItem(atIndex(preview.items, 0), {
          ref: matchingResourceRef(7),
          name: "Potential channel",
        }),
      ],
    }
    mockPreparePreview.mockResolvedValueOnce(recoverablePreview)
    mockGetPreviewVerificationTargets.mockReturnValue([])

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
      }),
    )

    expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceRef: matchingResourceRef(7),
        label: "Potential channel",
      }),
    )
  })

  it("shows a fallback verification error when the verification target list cannot be read", async () => {
    const user = userEvent.setup()
    const recoverablePreview: ManagedSiteTokenBatchExportPreview = {
      ...preview,
      totalCount: 1,
      readyCount: 0,
      warningCount: 1,
      skippedCount: 0,
      blockedCount: 0,
      items: [
        buildRecoverablePreviewItem(atIndex(preview.items, 0), {
          ref: matchingResourceRef(7),
          name: "Potential channel",
        }),
      ],
    }
    mockPreparePreview.mockResolvedValueOnce(recoverablePreview)
    let lengthReads = 0
    mockGetPreviewVerificationTargets.mockReturnValue(
      new Proxy(
        [
          {
            item: recoverablePreview.items[0],
            candidate: atIndex(recoverablePreview.items, 0)
              .verificationCandidate,
          },
        ],
        {
          get(target, property, receiver) {
            if (property === "length") {
              lengthReads += 1
              if (lengthReads > 1) {
                throw new Error("target unavailable")
              }
            }

            return Reflect.get(target, property, receiver)
          },
        },
      ),
    )

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
      }),
    )

    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.messages.executionFailed",
      ),
    ).toBeInTheDocument()
  })

  it("tracks analytics only around confirmed batch export execution success", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(preview)
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 2,
      attemptedCount: 2,
      createdCount: 1,
      failedCount: 1,
      uncertainCount: 0,
      skippedCount: 0,
      items: [
        {
          id: "account_token:account-1:1",
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          success: true,
          skipped: false,
        },
        {
          id: "account_token:account-1:2",
          accountName: "Account 1",
          runtimeKeyName: "Token 2",
          success: false,
          skipped: false,
          error: "backend detail",
        },
      ],
    })

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )

    expect(mockTrackProductAnalyticsActionStarted).not.toHaveBeenCalled()

    await user.click(getBatchImportConfirmButton())

    await waitFor(() => {
      expect(mockExecuteBatchExport).toHaveBeenCalledTimes(1)
    })
    expect(mockTrackProductAnalyticsActionStarted).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteChannels,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ExportManagedSiteTokenChannels,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteChannels,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ExportManagedSiteTokenChannels,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      insights: {
        managedSiteBatchImportSource:
          PRODUCT_ANALYTICS_MANAGED_SITE_BATCH_IMPORT_SOURCES.ManualSelection,
        selectedCount: 2,
        itemCount: 2,
        successCount: 1,
        failureCount: 1,
      },
    })
    expect(
      mockTrackProductAnalyticsActionCompleted.mock.calls[0]?.[0],
    ).not.toHaveProperty("durationMs")
  })

  it("tracks failed confirmed batch export execution without raw error details", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(preview)
    mockExecuteBatchExport.mockRejectedValue(new Error("execute failed"))

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("checkbox", {
        name: "Account 1 / Token 2",
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    await waitFor(() => {
      expect(mockExecuteBatchExport).toHaveBeenCalledTimes(1)
    })
    expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteChannels,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ExportManagedSiteTokenChannels,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      insights: {
        managedSiteBatchImportSource:
          PRODUCT_ANALYTICS_MANAGED_SITE_BATCH_IMPORT_SOURCES.ManualSelection,
        selectedCount: 1,
        itemCount: 1,
      },
    })
    for (const [payload] of mockTrackProductAnalyticsActionCompleted.mock
      .calls) {
      expect(payload).not.toHaveProperty("error")
      expect(payload).not.toHaveProperty("message")
    }
    expect(
      mockTrackProductAnalyticsActionCompleted.mock.calls[0]?.[0],
    ).not.toHaveProperty("durationMs")
  })

  it("tracks deferred execution success after workflow invalidation without stale UI feedback", async () => {
    const user = userEvent.setup()
    const deferredExecution =
      createDeferred<ManagedSiteTokenBatchExportExecutionResult>()
    const onCompleted = vi.fn()
    const executionResult: ManagedSiteTokenBatchExportExecutionResult = {
      totalSelected: 2,
      attemptedCount: 2,
      createdCount: 1,
      failedCount: 1,
      uncertainCount: 0,
      skippedCount: 0,
      items: [],
    }
    mockPreparePreview.mockResolvedValue(preview)
    mockExecuteBatchExport.mockReturnValueOnce(deferredExecution.promise)

    const { rerender } = render(
      <ManagedSiteTokenBatchExportDialog
        isOpen={true}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
        onCompleted={onCompleted}
      />,
    )

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(
      within(
        screen.getByRole("dialog", {
          name: "keyManagement:batchManagedSiteExport.confirm.title",
        }),
      ).getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await waitFor(() => {
      expect(mockExecuteBatchExport).toHaveBeenCalledOnce()
    })

    rerender(
      <ManagedSiteTokenBatchExportDialog
        isOpen={false}
        onClose={vi.fn()}
        items={[{ account, runtimeKey }]}
        onCompleted={onCompleted}
      />,
    )
    await act(async () => {
      deferredExecution.resolve(executionResult)
      await deferredExecution.promise
      await Promise.resolve()
    })

    expect(mockTrackProductAnalyticsActionStarted).toHaveBeenCalledOnce()
    expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledOnce()
    expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteChannels,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ExportManagedSiteTokenChannels,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      insights: {
        managedSiteBatchImportSource:
          PRODUCT_ANALYTICS_MANAGED_SITE_BATCH_IMPORT_SOURCES.ManualSelection,
        selectedCount: 2,
        itemCount: 2,
        successCount: 1,
        failureCount: 1,
      },
    })
    expect(onCompleted).not.toHaveBeenCalled()
    expect(mockToastSuccess).not.toHaveBeenCalled()
  })

  it("tracks deferred execution failure after unmount without stale error handling", async () => {
    const user = userEvent.setup()
    const deferredExecution = createDeferred<never>()
    const onCompleted = vi.fn()
    const readStaleFailureMessage = vi.fn(() => "execute failed")
    const staleFailure = new Error()
    Object.defineProperty(staleFailure, "message", {
      configurable: true,
      get: readStaleFailureMessage,
    })
    mockPreparePreview.mockResolvedValue(preview)
    mockExecuteBatchExport.mockReturnValueOnce(deferredExecution.promise)

    const { unmount } = renderDialog({ onCompleted })

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("checkbox", {
        name: "Account 1 / Token 2",
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(
      within(
        screen.getByRole("dialog", {
          name: "keyManagement:batchManagedSiteExport.confirm.title",
        }),
      ).getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await waitFor(() => {
      expect(mockExecuteBatchExport).toHaveBeenCalledOnce()
    })

    unmount()
    await act(async () => {
      deferredExecution.reject(staleFailure)
      await deferredExecution.promise.catch(() => undefined)
      await Promise.resolve()
    })

    expect(mockTrackProductAnalyticsActionStarted).toHaveBeenCalledOnce()
    expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledOnce()
    expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteChannels,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ExportManagedSiteTokenChannels,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      insights: {
        managedSiteBatchImportSource:
          PRODUCT_ANALYTICS_MANAGED_SITE_BATCH_IMPORT_SOURCES.ManualSelection,
        selectedCount: 1,
        itemCount: 1,
      },
    })
    expect(readStaleFailureMessage).not.toHaveBeenCalled()
    expect(onCompleted).not.toHaveBeenCalled()
    expect(mockToastSuccess).not.toHaveBeenCalled()
  })

  it("passes edited models to batch execution", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(preview)
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 2,
      attemptedCount: 2,
      createdCount: 2,
      failedCount: 0,
      skippedCount: 0,
      items: [
        {
          id: "account_token:account-1:1",
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          success: true,
          skipped: false,
        },
        {
          id: "account_token:account-1:2",
          accountName: "Account 1",
          runtimeKeyName: "Token 2",
          success: true,
          skipped: false,
        },
      ],
    })

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(atIndex(screen.getAllByText("Set editable models"), 0))
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    await waitFor(() => {
      expect(mockExecuteBatchExport).toHaveBeenCalledTimes(1)
    })
    const call = atIndex(mockExecuteBatchExport.mock.calls, 0)[0]
    expect(call.preview.items[0].draft.models).toEqual([
      "gpt-4o-mini",
      "custom-model",
    ])
    expect(call.selectedItemIds).toEqual([
      "account_token:account-1:1",
      "account_token:account-1:2",
    ])
  })

  it("uses the Magpie provider catalogue by default and sends the selected source", async () => {
    const user = userEvent.setup()
    const magpiePreview = {
      ...preview,
      siteType: SITE_TYPES.MAGPIE,
      items: preview.items.map((item) => ({
        ...item,
        draft: item.draft
          ? {
              ...item.draft,
              modelSource: "provider-catalog" as const,
            }
          : null,
      })),
    }
    mockPreparePreview.mockResolvedValue(magpiePreview)
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 2,
      attemptedCount: 2,
      createdCount: 2,
      failedCount: 0,
      skippedCount: 0,
      items: [],
    })

    renderDialog()
    await screen.findByRole("checkbox", { name: "Account 1 / Token 1" })
    const sourceSelector = screen.getAllByRole("combobox", {
      name: "keyManagement:batchManagedSiteExport.fields.modelSource",
    })[0]!
    expect(sourceSelector).toHaveTextContent(
      "managedSiteChannels:editor.fields.magpieModelSource.providerCatalog",
    )
    await user.click(sourceSelector)
    await user.click(
      screen.getByRole("option", {
        name: "managedSiteChannels:editor.fields.magpieModelSource.latestPerFamily",
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())
    await waitFor(() => expect(mockExecuteBatchExport).toHaveBeenCalledTimes(1))
    expect(
      mockExecuteBatchExport.mock.calls[0]![0].preview.items[0].draft,
    ).toMatchObject({
      modelSource: "latest-per-family",
      models: ["gpt-4o"],
    })
  })

  describe("Magpie model source changes", () => {
    const buildMagpiePreview = (models: string[], risk = false) => ({
      ...preview,
      siteType: SITE_TYPES.MAGPIE,
      items: preview.items.map((item, index) => ({
        ...item,
        draft: {
          ...item.draft!,
          models,
          modelSource: "provider-catalog" as const,
        },
        ...(index === 1 && risk
          ? {
              status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.WARNING,
              warningCodes: [
                MANAGED_SITE_TOKEN_BATCH_EXPORT_WARNING_CODES.MATCH_REQUIRES_CONFIRMATION,
              ],
            }
          : {}),
      })),
    })
    const secondKey = () =>
      screen.getByRole("checkbox", { name: "Account 1 / Token 2" })
    const changeSource = async (
      user: ReturnType<typeof userEvent.setup>,
      source: string,
      index = 1,
    ) => {
      await user.click(
        screen.getAllByRole("combobox", {
          name: "keyManagement:batchManagedSiteExport.fields.modelSource",
        })[index]!,
      )
      await user.click(
        screen.getByRole("option", {
          name: `managedSiteChannels:editor.fields.magpieModelSource.${source}`,
        }),
      )
    }
    const submit = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(
        screen.getByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.start",
        }),
      )
      await user.click(getBatchImportConfirmButton())
    }
    const refresh = async (user: ReturnType<typeof userEvent.setup>) => {
      const button = screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.refreshPreview",
      })
      await user.click(button)
      await waitFor(() => expect(button).toBeEnabled())
    }
    const result = (failSecond = false) => ({
      totalSelected: 2,
      attemptedCount: 2,
      createdCount: failSecond ? 1 : 2,
      failedCount: failSecond ? 1 : 0,
      skippedCount: 0,
      items: preview.items.map((item, index) => ({
        id: item.id,
        accountName: item.accountName,
        runtimeKeyName: item.runtimeKeyName,
        result:
          failSecond && index === 1
            ? MANAGED_SITE_TOKEN_BATCH_EXPORT_EXECUTION_RESULTS.FAILED
            : MANAGED_SITE_TOKEN_BATCH_EXPORT_EXECUTION_RESULTS.CREATED,
        success: !failSecond || index === 0,
        skipped: false,
      })),
    })

    it.each([
      [false, "before"],
      [false, "after"],
      [true, "before"],
      [true, "after"],
    ] as const)(
      "keeps selection intent with match warning %s and toggle %s recovery",
      async (risk, order) => {
        const user = userEvent.setup()
        mockPreparePreview.mockResolvedValue(buildMagpiePreview([], risk))
        mockExecuteBatchExport.mockResolvedValue(result())
        renderDialog()
        await screen.findByRole("checkbox", { name: "Account 1 / Token 2" })
        if (order === "before") await user.click(secondKey())
        await changeSource(user, "explicit")
        expect(secondKey()).toBeDisabled()
        expect(secondKey()).not.toBeChecked()
        await changeSource(user, "providerCatalog")
        if (order === "after") await user.click(secondKey())
        if (risk) expect(secondKey()).toBeChecked()
        else expect(secondKey()).not.toBeChecked()
        await submit(user)
        expect(
          mockExecuteBatchExport.mock.lastCall?.[0].selectedItemIds,
        ).toEqual(
          risk ? preview.items.map((item) => item.id) : [preview.items[0]!.id],
        )
      },
    )

    it.each(["before", "after", "cleared", "manual"] as const)(
      "uses the explicit choice when refresh is %s",
      async (order) => {
        const user = userEvent.setup()
        mockPreparePreview
          .mockResolvedValueOnce(buildMagpiePreview(["old"]))
          .mockResolvedValue(buildMagpiePreview(["new"]))
        mockExecuteBatchExport.mockResolvedValue(result())
        renderDialog()
        await screen.findByRole("checkbox", { name: "Account 1 / Token 2" })
        if (order === "before") await refresh(user)
        await changeSource(user, "explicit")
        if (order === "cleared")
          await user.click(screen.getByText("Clear editable models"))
        if (order === "manual")
          await user.click(screen.getByText("Set editable models"))
        if (order !== "before") await refresh(user)
        if (order === "cleared") expect(secondKey()).toBeDisabled()
        await submit(user)
        const call = mockExecuteBatchExport.mock.lastCall?.[0]
        expect(call?.preview.items[1]?.draft?.models).toEqual(
          order === "before"
            ? ["new"]
            : order === "cleared"
              ? []
              : order === "manual"
                ? ["gpt-4o-mini", "custom-model"]
                : ["old"],
        )
        expect(call?.selectedItemIds).toEqual(
          preview.items
            .slice(0, order === "cleared" ? 1 : 2)
            .map((item) => item.id),
        )
      },
    )

    it.each([{ models: ["new"] }, { models: [] }])(
      "retries only the failed key with its submitted models when discovery returns $models",
      async ({ models }) => {
        const user = userEvent.setup()
        const original = buildMagpiePreview(["old"])
        mockPreparePreview.mockResolvedValueOnce(original).mockResolvedValue({
          ...original,
          items: buildMagpiePreview(models).items.slice(1),
        })
        mockExecuteBatchExport
          .mockResolvedValueOnce(result(true))
          .mockResolvedValue(result())
        renderDialog({
          items: [
            { account, runtimeKey },
            {
              account,
              runtimeKey: { ...runtimeKey, id: original.items[1]!.id },
            },
          ],
        })
        await screen.findByRole("checkbox", { name: "Account 1 / Token 2" })
        await changeSource(user, "explicit")
        await submit(user)
        expect(
          mockExecuteBatchExport.mock.lastCall?.[0].preview.items[1]?.draft
            ?.models,
        ).toEqual(["old"])
        await user.click(
          await screen.findByTestId(
            "key-management-managed-site-batch-export-retry-button",
          ),
        )
        await waitFor(() => expect(secondKey()).toBeChecked())
        expect(mockPreparePreview.mock.lastCall?.[0].items).toHaveLength(1)
        await submit(user)
        expect(mockExecuteBatchExport.mock.lastCall?.[0]).toMatchObject({
          selectedItemIds: [original.items[1]!.id],
          preview: {
            items: [
              expect.anything(),
              { draft: { models: ["old"], modelSource: "explicit" } },
            ],
          },
        })
      },
    )

    const ids = preview.items.map((item) => item.id)
    const changeMode = async (
      user: ReturnType<typeof userEvent.setup>,
      mode: string,
    ) => {
      await user.click(
        screen.getByRole("combobox", {
          name: "keyManagement:batchManagedSiteExport.importMode.label",
        }),
      )
      await user.click(
        screen.getByRole("option", {
          name: "keyManagement:batchManagedSiteExport.importMode." + mode,
        }),
      )
    }
    // Check the final plan and native commands, including the identity of every key.
    const submitted = () => {
      const call: Parameters<typeof executeManagedSiteTokenBatchExport>[0] =
        mockExecuteBatchExport.mock.lastCall?.[0]
      const selected = call.preview.items
        .filter((item) => call.selectedItemIds.includes(item.id))
        .filter(isExecutableManagedSiteTokenBatchExportPreviewItem)
      const groups = planManagedSiteTokenBatchImport(
        call.preview.siteType,
        selected,
        call.mode ?? IMPORT_MODES.INDEPENDENT,
        call.targetsByGroupId,
      )
      return {
        ids: call.selectedItemIds,
        commands: groups.map(({ target, draft, requiresTargetSelection }) => {
          expect(requiresTargetSelection).toBe(false)
          if (target)
            return {
              append: target.ref,
              keys: draft.credentials ?? [draft.key],
            }
          const command = magpieEditor().buildCommand(
            magpieImportProjection({
              kind: "managed-channel-import",
              name: draft.name,
              channelType: String(draft.type),
              credential: draft.key,
              credentials: draft.credentials,
              baseUrl: draft.base_url,
              enabled: draft.enabled,
              models: draft.models,
              modelSource: draft.modelSource,
              notes: "",
            }),
          )
          return {
            keys: command.keyPool?.add.map((entry) => entry.key) ?? [
              command.fields.key,
            ],
            models: command.fields.models,
            bestInFamily: command.fields.bestInFamily,
          }
        }),
      }
    }
    const create = (keys: string[], models: string[] = []) => ({
      keys,
      models,
      bestInFamily: false,
    })
    const first = create(["test-key"])
    const second = create(["test-key-2"])
    it.each(["grouped", "first only", "independent"])(
      "replans a failed group with separate model picks for %s",
      async (retry) => {
        const user = userEvent.setup()
        const original = buildMagpiePreview(["model-one"])
        original.items[1]!.draft.models = ["model-two"]
        mockPreparePreview
          .mockResolvedValueOnce(original)
          .mockResolvedValue(buildMagpiePreview(["new"]))
        mockExecuteBatchExport
          .mockResolvedValueOnce({
            ...result(),
            createdCount: 0,
            failedCount: 2,
            items: result().items.map((item) => ({
              ...item,
              result: MANAGED_SITE_TOKEN_BATCH_EXPORT_EXECUTION_RESULTS.FAILED,
              success: false,
            })),
          })
          .mockResolvedValue(result())
        renderDialog({
          items: [
            { account, runtimeKey },
            {
              account,
              runtimeKey: { ...runtimeKey, id: original.items[1]!.id },
            },
          ],
        })
        await screen.findByRole("checkbox", { name: "Account 1 / Token 2" })
        await changeSource(user, "explicit", 0)
        await changeSource(user, "explicit")
        await changeMode(user, "grouped")
        expect(screen.getAllByTestId("managed-site-import-group")).toHaveLength(
          1,
        )
        await submit(user)
        const union = create(
          ["test-key", "test-key-2"],
          ["model-one", "model-two"],
        )
        expect(submitted()).toEqual({ ids, commands: [union] })
        await user.click(
          await screen.findByTestId(
            "key-management-managed-site-batch-export-retry-button",
          ),
        )
        await waitFor(() => expect(secondKey()).toBeChecked())
        expect(
          screen.getByText(
            "keyManagement:batchManagedSiteExport.importMode.modelDifferences",
          ),
        ).toBeVisible()
        if (retry === "first only") await user.click(secondKey())
        if (retry === "independent") await changeMode(user, "independent")
        await submit(user)
        const a = create(["test-key"], ["model-one"])
        const b = create(["test-key-2"], ["model-two"])
        expect(submitted()).toEqual({
          ids: retry === "first only" ? ids.slice(0, 1) : ids,
          commands:
            retry === "grouped"
              ? [union]
              : retry === "first only"
                ? [a]
                : [a, b],
        })
      },
    )

    it.each([
      [false, "before"],
      [false, "after"],
      [true, "before"],
      [true, "after"],
    ] as const)(
      "keeps match warning %s toggle %s recovery from whole-preview failure",
      async (risk, order) => {
        const user = userEvent.setup()
        const initial = buildMagpiePreview([], risk)
        mockPreparePreview
          .mockResolvedValueOnce(initial)
          .mockRejectedValueOnce(new Error("whole preview failed"))
          .mockResolvedValue(initial)
        mockExecuteBatchExport.mockResolvedValue(result())
        renderDialog()
        await screen.findByRole("checkbox", { name: "Account 1 / Token 2" })
        if (order === "before") await user.click(secondKey())
        await changeSource(user, "explicit")
        expect(secondKey()).toBeDisabled()
        const refreshButton = () =>
          screen.getByRole("button", {
            name: "keyManagement:batchManagedSiteExport.actions.refreshPreview",
          })
        await user.click(refreshButton())
        await screen.findByText(
          "keyManagement:batchManagedSiteExport.preview.loadFailed",
        )
        await user.click(refreshButton())
        expect(
          await screen.findByRole("checkbox", { name: "Account 1 / Token 2" }),
        ).toBeDisabled()
        await changeSource(user, "providerCatalog")
        if (order === "after") await user.click(secondKey())
        await submit(user)
        expect(submitted()).toEqual(
          risk
            ? { ids, commands: [first, second] }
            : { ids: ids.slice(0, 1), commands: [first] },
        )
      },
    )

    it.each(["before", "after"])(
      "keeps the visible suggestions when unchecked %s switching to explicit",
      async (order) => {
        const user = userEvent.setup()
        mockPreparePreview
          .mockResolvedValueOnce(buildMagpiePreview(["old"]))
          .mockResolvedValue(buildMagpiePreview(["new"]))
        mockExecuteBatchExport.mockResolvedValue(result())
        renderDialog()
        await screen.findByRole("checkbox", { name: "Account 1 / Token 2" })
        if (order === "before") await user.click(secondKey())
        await changeSource(user, "explicit")
        expect(screen.getByText("old")).toBeVisible()
        if (order === "after") await user.click(secondKey())
        expect(secondKey()).not.toBeChecked()
        await refresh(user)
        expect(mockPreparePreview).toHaveBeenCalledTimes(2)
        expect(secondKey()).not.toBeChecked()
        expect.soft(screen.queryByText("old")).toBeVisible()
        await user.click(secondKey())
        await submit(user)
        expect(submitted()).toEqual({
          ids,
          commands: [first, create(["test-key-2"], ["old"])],
        })
      },
    )

    it.each(["before", "after", "select all", "still selected", "unaccepted"])(
      "accepts late explicit suggestions on selection (%s)",
      async (order) => {
        const user = userEvent.setup()
        mockPreparePreview
          .mockResolvedValueOnce(buildMagpiePreview([]))
          .mockResolvedValueOnce(buildMagpiePreview(["old"]))
          .mockResolvedValue(buildMagpiePreview(["new"]))
        mockExecuteBatchExport.mockResolvedValue(result())
        renderDialog()
        await screen.findByRole("checkbox", { name: "Account 1 / Token 2" })
        if (order !== "still selected") await user.click(secondKey())
        if (order === "before") await refresh(user)
        await changeSource(user, "explicit")
        if (order !== "before") await refresh(user)
        if (order === "select all")
          await user.click(
            screen.getByRole("checkbox", {
              name: "keyManagement:batchManagedSiteExport.actions.selectAll",
            }),
          )
        else if (order !== "still selected" && order !== "unaccepted")
          await user.click(secondKey())
        await refresh(user)
        if (order === "unaccepted") await user.click(secondKey())
        await submit(user)
        expect(submitted()).toEqual({
          ids,
          commands: [
            first,
            create(["test-key-2"], [order === "unaccepted" ? "new" : "old"]),
          ],
        })
      },
    )

    const channel = (name: string, scopeKey = "https://managed.example") => ({
      name,
      ref: matchingResourceRef(name, { siteType: SITE_TYPES.MAGPIE, scopeKey }),
    })
    it.each([
      "same",
      "changed",
      "new scope",
      "confirm after",
      "unrelated",
      "chosen",
    ])(
      "binds reuse confirmation to the actual chat target (%s)",
      async (order) => {
        const user = userEvent.setup()
        const old = channel("old")
        const next =
          order === "new scope"
            ? channel("old", "https://second.example")
            : order === "changed" || order === "confirm after"
              ? channel("new")
              : old
        const withTarget = (updated: boolean) => {
          const initial = buildMagpiePreview([], true)
          const row = initial.items[1]!
          const summary = channel(
            updated && order === "unrelated" ? "other responses" : "responses",
          )
          const assessment = buildRecoverablePreviewItem(
            row,
            summary,
          ).assessment!
          return {
            ...initial,
            items: [
              initial.items[0],
              {
                ...row,
                draft: { ...row.draft, type: "chat" },
                assessment: {
                  ...assessment,
                  models: {
                    ...assessment.models,
                    channel: undefined,
                    matched: false,
                  },
                },
                existingImportTargets:
                  order === "chosen"
                    ? [old, channel(updated ? "other" : "another")]
                    : [updated ? next : old],
              },
            ],
          }
        }
        mockPreparePreview
          .mockResolvedValueOnce(withTarget(false))
          .mockResolvedValue(withTarget(true))
        mockExecuteBatchExport.mockResolvedValue(result())
        renderDialog()
        await screen.findByRole("checkbox", { name: "Account 1 / Token 2" })
        await changeMode(user, "reuse")
        if (order !== "confirm after") await user.click(secondKey())
        if (order === "chosen") {
          await user.click(
            screen.getByRole("combobox", {
              name: "keyManagement:batchManagedSiteExport.importMode.target",
            }),
          )
          await user.click(screen.getByRole("option", { name: "old" }))
        }
        await changeSource(user, "explicit")
        expect(secondKey()).toBeDisabled()
        await refresh(user)
        await changeSource(user, "providerCatalog")
        if (order === "confirm after") await user.click(secondKey())
        await submit(user)
        expect(submitted()).toEqual(
          order === "changed" || order === "new scope"
            ? { ids: ids.slice(0, 1), commands: [first] }
            : {
                ids,
                commands: [first, { append: next.ref, keys: ["test-key-2"] }],
              },
        )
      },
    )

    it("does not carry selection through a newly discovered match risk", async () => {
      const user = userEvent.setup()
      mockPreparePreview
        .mockResolvedValueOnce(buildMagpiePreview([]))
        .mockResolvedValue(buildMagpiePreview([], true))
      renderDialog()
      await screen.findByRole("checkbox", { name: "Account 1 / Token 2" })
      await changeSource(user, "explicit")
      await refresh(user)
      await changeSource(user, "providerCatalog")
      expect(secondKey()).not.toBeChecked()
    })
  })

  it("lets users unblock rows that only lack models", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(modelsRequiredPreview)
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 1,
      attemptedCount: 1,
      createdCount: 1,
      failedCount: 0,
      skippedCount: 0,
      items: [
        {
          id: "account_token:account-1:9",
          accountName: "Account 1",
          runtimeKeyName: "Token 9",
          success: true,
          skipped: false,
        },
      ],
    })

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 9")).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    ).toBeDisabled()

    await user.click(screen.getByText("Set editable models"))
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    await waitFor(() => {
      expect(mockExecuteBatchExport).toHaveBeenCalledTimes(1)
    })
    const call = atIndex(mockExecuteBatchExport.mock.calls, 0)[0]
    expect(call.preview.items[0]).toMatchObject({
      status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.WARNING,
      blockingReasonCode: undefined,
    })
    expect(call.preview.items[0].draft.models).toEqual([
      "gpt-4o-mini",
      "custom-model",
    ])
    expect(call.selectedItemIds).toEqual(["account_token:account-1:9"])
  })

  it("re-blocks edited rows when models are cleared", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(modelsRequiredPreview)

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 9")).toBeInTheDocument()

    await user.click(screen.getByText("Set editable models"))
    await user.click(screen.getByText("Clear editable models"))

    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.start",
        }),
      ).toBeDisabled()
    })

    expect(mockExecuteBatchExport).not.toHaveBeenCalled()
  })

  it("renders warning, skipped, blocked, and execution result details", async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const onCompleted = vi.fn()
    mockPreparePreview.mockResolvedValue(richPreview)
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 2,
      attemptedCount: 2,
      createdCount: 1,
      failedCount: 1,
      skippedCount: 2,
      items: [
        {
          id: "account_token:account-1:1",
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          success: true,
          skipped: false,
        },
        {
          id: "account_token:account-1:2",
          accountName: "Account 1",
          runtimeKeyName: "Token 2",
          success: false,
          skipped: false,
          error: "warning item failed",
        },
        {
          id: "account_token:account-1:3",
          accountName: "Account 1",
          runtimeKeyName: "Token 3",
          success: false,
          skipped: true,
        },
        {
          id: "account_token:account-1:4",
          accountName: "Account 1",
          runtimeKeyName: "Token 4",
          success: false,
          skipped: true,
        },
      ],
    })

    renderDialog({ onClose, onCompleted })

    expect(await screen.findByText("Account 1 / Token 4")).toBeInTheDocument()
    expect(
      screen.getByText("keyManagement:batchManagedSiteExport.status.warning"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("keyManagement:batchManagedSiteExport.status.skipped"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("keyManagement:batchManagedSiteExport.status.blocked"),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.warnings.modelPrefillFailed",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.warnings.matchRequiresConfirmation",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.warnings.exactVerificationUnavailable",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.warnings.backendSearchFailed",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.warnings.dedupeUnsupported",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.messages.duplicate",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        /keyManagement:batchManagedSiteExport.blockedReasons.baseUrlRequired/,
      ),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    await waitFor(() => {
      expect(onCompleted).toHaveBeenCalledTimes(1)
    })
    expect(onCompleted).toHaveBeenCalledWith(expect.anything(), {
      alreadyPresentItemIds: ["account_token:account-1:3"],
    })
    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.results.status.success",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.results.status.failed",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getAllByText(
        "keyManagement:batchManagedSiteExport.results.status.skipped",
      ),
    ).toHaveLength(2)
    expect(screen.getByText("warning item failed")).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "common:actions.close",
      }),
    )
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("verifies only failed retry rows while preserving completed warning rows", async () => {
    const user = userEvent.setup()
    const warningItems = preview.items.map((item, index) =>
      buildRecoverablePreviewItem(item, {
        ref: matchingResourceRef(7 + index),
        name: `Potential channel ${index}`,
      }),
    )
    mockPreparePreview
      .mockResolvedValueOnce({
        ...preview,
        items: warningItems,
        readyCount: 0,
        warningCount: 2,
      })
      .mockResolvedValueOnce({
        ...preview,
        items: [warningItems[1]!],
        totalCount: 1,
        readyCount: 0,
        warningCount: 1,
      })
    mockExecuteBatchExport.mockResolvedValueOnce({
      totalSelected: 2,
      attemptedCount: 2,
      createdCount: 1,
      failedCount: 1,
      uncertainCount: 0,
      skippedCount: 0,
      items: preview.items.map((item, index) => ({
        id: item.id,
        accountName: item.accountName,
        runtimeKeyName: item.runtimeKeyName,
        result: index === 0 ? "created" : "failed",
        success: index === 0,
        skipped: false,
      })),
    })
    mockLoadNewApiChannelKeyWithVerification.mockImplementation(
      async (params) => {
        await params.setKey("different-key")
        await params.onLoaded?.()
        return true
      },
    )
    renderDialog({
      items: [
        { account, runtimeKey },
        { account, runtimeKey: { ...runtimeKey, id: preview.items[1]!.id } },
      ],
    })
    await user.click(
      await screen.findByRole("checkbox", { name: "Account 1 / Token 1" }),
    )
    await user.click(
      screen.getByRole("checkbox", { name: "Account 1 / Token 2" }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())
    await user.click(
      await screen.findByTestId(
        "key-management-managed-site-batch-export-retry-button",
      ),
    )
    await waitFor(() => expect(mockPreparePreview).toHaveBeenCalledTimes(2))
    expect(atIndex(mockPreparePreview.mock.calls, 1)[0].items).toEqual([
      { account, runtimeKey: { ...runtimeKey, id: preview.items[1]!.id } },
    ])
    const verifyButtons = await screen.findAllByRole("button", {
      name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
    })
    await user.click(
      verifyButtons.find((button) => !button.hasAttribute("disabled"))!,
    )
    await waitFor(() =>
      expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledTimes(1),
    )
    expect(mockLoadNewApiChannelKeyWithVerification).toHaveBeenCalledWith(
      expect.objectContaining({ resourceRef: matchingResourceRef(8) }),
    )
    expect(
      screen.getByRole("checkbox", { name: "Account 1 / Token 1" }),
    ).toBeDisabled()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.results.status.success",
      ),
    ).toBeVisible()
  })

  it.each([
    "before retry",
    "during retry",
    "with preview recovery",
    "in a skipped group",
  ])("retries only unchanged keys when another rotates %s", async (timing) => {
    const skipped = timing === "in a skipped group"
    const user = userEvent.setup()
    const onClose = vi.fn()
    const items = preview.items.map(({ id }) => ({
      account,
      runtimeKey: { ...runtimeKey, id },
    }))
    const dialog = (ids: string[]) => (
      <ManagedSiteTokenBatchExportDialog
        isOpen
        onClose={onClose}
        items={items}
        staleRuntimeKeyIds={new Set(ids)}
      />
    )
    const [changed, unchanged] = [
      atIndex(preview.items, 0),
      atIndex(preview.items, 1),
    ]
    mockPreparePreview.mockResolvedValueOnce(preview)
    if (timing === "during retry")
      mockPreparePreview.mockResolvedValueOnce(preview)
    if (timing === "with preview recovery")
      mockPreparePreview.mockRejectedValueOnce(new Error("offline"))
    mockPreparePreview.mockResolvedValueOnce({
      ...preview,
      totalCount: 1,
      readyCount: 1,
      items: [unchanged],
    })
    mockExecuteBatchExport
      .mockResolvedValueOnce({
        totalSelected: 2,
        attemptedCount: skipped ? 0 : 2,
        createdCount: 0,
        failedCount: skipped ? 0 : 2,
        uncertainCount: 0,
        skippedCount: skipped ? 2 : 0,
        items: preview.items.map(({ id, accountName, runtimeKeyName }) => ({
          id,
          accountName,
          runtimeKeyName,
          result: skipped ? "skipped" : "failed",
          success: false,
          skipped,
        })),
      })
      .mockResolvedValueOnce({
        totalSelected: 1,
        attemptedCount: 1,
        createdCount: 1,
        failedCount: 0,
        uncertainCount: 0,
        skippedCount: 0,
        items: [
          {
            id: unchanged.id,
            result: "created",
            success: true,
            skipped: false,
          },
        ],
      })
    const { rerender } = render(dialog([]))
    const confirm = async () => {
      await user.click(
        screen.getByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.start",
        }),
      )
      await user.click(getBatchImportConfirmButton())
    }
    await screen.findByText("Account 1 / Token 1")
    await confirm()
    const retry = () =>
      user.click(
        screen.getByTestId(
          "key-management-managed-site-batch-export-retry-button",
        ),
      )
    if (timing === "during retry") await retry()
    rerender(dialog([changed.id]))
    if (skipped)
      expect(
        screen.getByTestId(
          "key-management-managed-site-batch-export-retry-button",
        ),
      ).toHaveTextContent("common:actions.retry")
    await retry()
    if (timing === "with preview recovery") {
      await user.click(
        await screen.findByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.refreshPreview",
        }),
      )
    }
    expect(onClose).not.toHaveBeenCalled()
    expect(mockPreparePreview.mock.calls.at(-1)![0].items).toEqual([items[1]])
    await confirm()
    expect(mockExecuteBatchExport.mock.calls[1]![0].selectedItemIds).toEqual([
      unchanged.id,
    ])
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.results.status.success",
      ),
    ).toBeVisible()
    expect(
      screen.getByText(
        skipped
          ? "keyManagement:batchManagedSiteExport.results.status.skipped"
          : "keyManagement:batchManagedSiteExport.results.status.failed",
      ),
    ).toBeVisible()
    expect(
      screen.queryByTestId(
        "key-management-managed-site-batch-export-retry-button",
      ),
    ).toBeNull()
  })

  it.each(["skipped", "failed"])(
    "retains unchecked %s rows for a later retry",
    async (status) => {
      const user = userEvent.setup()
      const [stale, submitted] = [
        atIndex(preview.items, 0),
        atIndex(preview.items, 1),
      ]
      const third = {
        ...stale,
        id: "account_token:account-1:3",
        runtimeKeyId: "account_token:account-1:3",
        runtimeKeyName: "Token 3",
        draft: { ...stale.draft!, key: "third-key" },
      }
      const rows = [stale, submitted, third]
      const items = rows.map(({ id }) => ({
        account,
        runtimeKey: { ...runtimeKey, id },
      }))
      const dialog = (ids: string[]) => (
        <ManagedSiteTokenBatchExportDialog
          isOpen
          items={items}
          staleRuntimeKeyIds={new Set(ids)}
          onClose={vi.fn()}
        />
      )
      mockPreparePreview
        .mockResolvedValueOnce({
          ...preview,
          totalCount: 3,
          readyCount: 3,
          items: rows,
        })
        .mockResolvedValueOnce({ ...preview, items: [submitted, third] })
        .mockResolvedValueOnce({
          ...preview,
          totalCount: 1,
          readyCount: 1,
          items: [third],
        })
      const skipped = status === "skipped"
      mockExecuteBatchExport
        .mockResolvedValueOnce({
          totalSelected: 3,
          attemptedCount: skipped ? 0 : 3,
          createdCount: 0,
          failedCount: skipped ? 0 : 3,
          uncertainCount: 0,
          skippedCount: skipped ? 3 : 0,
          items: rows.map(({ id, accountName, runtimeKeyName }) => ({
            id,
            accountName,
            runtimeKeyName,
            result: status,
            success: false,
            skipped,
          })),
        })
        .mockResolvedValueOnce({
          totalSelected: 1,
          attemptedCount: 1,
          createdCount: 1,
          failedCount: 0,
          uncertainCount: 0,
          skippedCount: 0,
          items: [
            {
              id: submitted.id,
              result: "created",
              success: true,
              skipped: false,
            },
          ],
        })
      const { rerender } = render(dialog([]))
      const confirm = async () => {
        await user.click(
          await screen.findByRole("button", {
            name: "keyManagement:batchManagedSiteExport.actions.start",
          }),
        )
        await user.click(getBatchImportConfirmButton())
      }
      const retry = () =>
        user.click(
          screen.getByTestId(
            "key-management-managed-site-batch-export-retry-button",
          ),
        )
      await screen.findByText("Account 1 / Token 3")
      await confirm()
      rerender(dialog([stale.id]))
      await retry()
      await user.click(
        await screen.findByRole("checkbox", { name: "Account 1 / Token 3" }),
      )
      await confirm()
      expect(mockExecuteBatchExport.mock.calls[1]![0].selectedItemIds).toEqual([
        submitted.id,
      ])
      expect(
        screen.getAllByText(
          `keyManagement:batchManagedSiteExport.results.status.${status}`,
        ),
      ).toHaveLength(2)
      await retry()
      expect(mockPreparePreview.mock.calls[2]![0].items).toEqual([items[2]])
    },
  )

  it("restores the receipt when rotation invalidates a pending retry preview", async () => {
    const user = userEvent.setup()
    const pending = createDeferred<typeof preview>()
    mockPreparePreview
      .mockResolvedValueOnce(preview)
      .mockReturnValueOnce(pending.promise)
    mockExecuteBatchExport.mockResolvedValueOnce({
      totalSelected: 2,
      attemptedCount: 2,
      createdCount: 1,
      failedCount: 1,
      uncertainCount: 0,
      skippedCount: 0,
      items: preview.items.map(
        ({ id, accountName, runtimeKeyName }, index) => ({
          id,
          accountName,
          runtimeKeyName,
          result: index ? "failed" : "created",
          success: !index,
          skipped: false,
        }),
      ),
    })
    const onClose = vi.fn()
    const onCompleted = vi.fn()
    const items = preview.items.map(({ id }) => ({
      account,
      runtimeKey: { ...runtimeKey, id },
    }))
    const dialog = (ids: string[]) => (
      <ManagedSiteTokenBatchExportDialog
        isOpen
        onClose={onClose}
        items={items}
        onCompleted={onCompleted}
        staleRuntimeKeyIds={new Set(ids)}
      />
    )
    const { rerender } = render(dialog([]))
    await screen.findByText("Account 1 / Token 1")
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())
    await user.click(
      await screen.findByTestId(
        "key-management-managed-site-batch-export-retry-button",
      ),
    )
    await waitFor(() => expect(mockPreparePreview).toHaveBeenCalledTimes(2))
    rerender(dialog([preview.items[1]!.id]))
    expect(onClose).not.toHaveBeenCalled()
    expect(mockPreparePreview.mock.calls[1]![0].signal.aborted).toBe(true)
    await act(async () => pending.resolve(preview))
    for (const status of ["success", "failed"]) {
      expect(
        screen.getByText(
          `keyManagement:batchManagedSiteExport.results.status.${status}`,
        ),
      ).toBeVisible()
    }
    expect(
      screen.queryByTestId(
        "key-management-managed-site-batch-export-retry-button",
      ),
    ).toBeNull()
    expect(mockExecuteBatchExport).toHaveBeenCalledOnce()
    expect(onCompleted).toHaveBeenCalledOnce()
  })

  it("retries only failed rows and keeps confirmed successes visible", async () => {
    const user = userEvent.setup()
    const firstResult = {
      totalSelected: 2,
      attemptedCount: 2,
      createdCount: 1,
      failedCount: 1,
      uncertainCount: 0,
      skippedCount: 0,
      items: [
        {
          id: "account_token:account-1:1",
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          result: "created",
          success: true,
          skipped: false,
        },
        {
          id: "account_token:account-1:2",
          accountName: "Account 1",
          runtimeKeyName: "Token 2",
          result: "failed",
          success: false,
          skipped: false,
          error: "first attempt failed",
        },
      ],
    }
    const retryResult = {
      totalSelected: 1,
      attemptedCount: 1,
      createdCount: 1,
      failedCount: 0,
      uncertainCount: 0,
      skippedCount: 0,
      items: [
        {
          id: "account_token:account-1:2",
          accountName: "Account 1",
          runtimeKeyName: "Token 2",
          result: "created",
          success: true,
          skipped: false,
        },
      ],
    }
    mockPreparePreview.mockResolvedValueOnce(preview).mockResolvedValueOnce({
      ...preview,
      items: [preview.items[1]],
      totalCount: 1,
      readyCount: 1,
    })
    mockExecuteBatchExport
      .mockResolvedValueOnce(firstResult)
      .mockResolvedValueOnce(retryResult)

    renderDialog({
      items: [
        { account, runtimeKey },
        { account, runtimeKey: { ...runtimeKey, id: preview.items[1]!.id } },
      ],
    })

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    expect(
      await screen.findByTestId(
        "key-management-managed-site-batch-export-retry-button",
      ),
    ).toBeInTheDocument()
    expect(mockToastWarning).toHaveBeenCalledWith(
      "keyManagement:batchManagedSiteExport.messages.completed",
    )
    expect(mockToastSuccess).not.toHaveBeenCalled()
    await user.click(
      screen.getByTestId(
        "key-management-managed-site-batch-export-retry-button",
      ),
    )
    await waitFor(() => {
      expect(mockPreparePreview).toHaveBeenCalledTimes(2)
    })
    expect(atIndex(mockPreparePreview.mock.calls, 1)[0].items).toEqual([
      { account, runtimeKey: { ...runtimeKey, id: preview.items[1]!.id } },
    ])
    expect(
      screen.getByRole("checkbox", { name: "Account 1 / Token 1" }),
    ).toBeDisabled()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.results.status.success",
      ),
    ).toBeVisible()
    expect(
      screen.getByRole("checkbox", { name: "Account 1 / Token 1" }),
    ).toHaveAttribute("aria-checked", "false")
    expect(
      screen.getByRole("checkbox", { name: "Account 1 / Token 2" }),
    ).toHaveAttribute("aria-checked", "true")

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())
    await waitFor(() => {
      expect(mockExecuteBatchExport).toHaveBeenCalledTimes(2)
    })
    expect(
      atIndex(mockExecuteBatchExport.mock.calls, 1)[0].selectedItemIds,
    ).toEqual(["account_token:account-1:2"])
    expect(
      screen.getAllByText(
        "keyManagement:batchManagedSiteExport.results.status.success",
      ),
    ).toHaveLength(2)
    expect(mockToastSuccess).toHaveBeenCalledOnce()
    for (const name of ["Account 1 / Token 1", "Account 1 / Token 2"]) {
      expect(screen.getByRole("checkbox", { name })).not.toBeChecked()
    }
    expect(
      screen.queryByTestId(
        "key-management-managed-site-batch-export-retry-button",
      ),
    ).toBeNull()
  })

  it.each([false, true])(
    "preserves the retry baseline after a preview error (target changed: %s)",
    async (targetChanged) => {
      const user = userEvent.setup()
      const third = {
        ...preview.items[0]!,
        id: "account_token:account-1:3",
        runtimeKeyId: "account_token:account-1:3",
        runtimeKeyName: "Token 3",
        draft: { ...preview.items[0]!.draft!, key: "third-key" },
      }
      const baseline = {
        ...preview,
        items: [...preview.items, third],
        totalCount: 3,
        readyCount: 3,
      }
      const results = ["created", "failed", "uncertain"] as const
      mockExecuteBatchExport.mockResolvedValueOnce({
        totalSelected: 3,
        attemptedCount: 3,
        createdCount: 1,
        failedCount: 1,
        uncertainCount: 1,
        skippedCount: 0,
        items: baseline.items.map((item, index) => ({
          id: item.id,
          accountName: item.accountName,
          runtimeKeyName: item.runtimeKeyName,
          result: results[index],
          success: index === 0,
          skipped: false,
        })),
      })
      mockPreparePreview
        .mockResolvedValueOnce(baseline)
        .mockRejectedValueOnce(new Error("retry preview offline"))
        .mockResolvedValueOnce({
          ...preview,
          targetFingerprint: targetChanged
            ? "different-target"
            : preview.targetFingerprint,
          items: [preview.items[1]!],
          totalCount: 1,
          readyCount: 1,
        })
      renderDialog({
        items: baseline.items.map((item) => ({
          account,
          runtimeKey: { ...runtimeKey, id: item.id },
        })),
      })
      await screen.findByText("Account 1 / Token 1")
      await user.click(
        screen.getByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.start",
        }),
      )
      await user.click(getBatchImportConfirmButton())
      await user.click(
        await screen.findByTestId(
          "key-management-managed-site-batch-export-retry-button",
        ),
      )
      const refresh = await screen.findByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.refreshPreview",
      })
      await user.click(refresh)
      if (targetChanged) {
        await waitFor(() =>
          expect(
            screen.getByRole("button", {
              name: "keyManagement:batchManagedSiteExport.actions.start",
            }),
          ).toBeDisabled(),
        )
        expect(
          screen.queryByRole("checkbox", {
            name: "Account 1 / Token 2",
          }),
        ).toBeNull()
      } else {
        expect(
          await screen.findByRole("checkbox", {
            name: "Account 1 / Token 1",
          }),
        ).toBeDisabled()
        expect(
          screen.getByRole("checkbox", {
            name: "Account 1 / Token 3",
          }),
        ).toBeDisabled()
        expect(
          screen.getByRole("checkbox", {
            name: "Account 1 / Token 2",
          }),
        ).toHaveAttribute("aria-checked", "true")
        expect(
          screen.getByText(
            "keyManagement:batchManagedSiteExport.results.status.success",
          ),
        ).toBeVisible()
        expect(
          screen.getByText(
            "keyManagement:batchManagedSiteExport.results.status.uncertain",
          ),
        ).toBeVisible()
      }
      expect(mockExecuteBatchExport).toHaveBeenCalledOnce()
      expect(mockPreparePreview.mock.calls[2]?.[0].items).toEqual([
        { account, runtimeKey: { ...runtimeKey, id: preview.items[1]!.id } },
      ])
    },
  )

  it("does not offer blind retry for uncertain rows", async () => {
    const user = userEvent.setup()
    const uncertainResult: ManagedSiteTokenBatchExportExecutionResult = {
      totalSelected: 1,
      attemptedCount: 1,
      createdCount: 0,
      failedCount: 0,
      uncertainCount: 1,
      skippedCount: 0,
      items: [
        {
          id: "account_token:account-1:1",
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          result: "uncertain",
          success: false,
          skipped: false,
        },
      ],
    }
    mockPreparePreview.mockResolvedValueOnce(preview)
    mockExecuteBatchExport.mockResolvedValueOnce(uncertainResult)

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    await screen.findByText(
      "keyManagement:batchManagedSiteExport.results.status.uncertain",
    )
    expect(
      screen.queryByTestId(
        "key-management-managed-site-batch-export-retry-button",
      ),
    ).toBeNull()
  })

  it("selects only failed rows when failed and uncertain results are mixed", async () => {
    const user = userEvent.setup()
    const mixedResult: ManagedSiteTokenBatchExportExecutionResult = {
      totalSelected: 2,
      attemptedCount: 2,
      createdCount: 0,
      failedCount: 1,
      uncertainCount: 1,
      skippedCount: 0,
      items: [
        {
          id: "account_token:account-1:1",
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          result: "failed",
          success: false,
          skipped: false,
        },
        {
          id: "account_token:account-1:2",
          accountName: "Account 1",
          runtimeKeyName: "Token 2",
          result: "uncertain",
          success: false,
          skipped: false,
        },
      ],
    }
    mockPreparePreview
      .mockResolvedValueOnce(preview)
      .mockResolvedValueOnce(preview)
    mockExecuteBatchExport.mockResolvedValueOnce(mixedResult)

    const failedInput = {
      account,
      runtimeKey: { ...runtimeKey, id: preview.items[0]!.id },
    }
    renderDialog({
      items: [
        failedInput,
        { account, runtimeKey: { ...runtimeKey, id: preview.items[1]!.id } },
      ],
    })

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())
    await user.click(
      await screen.findByTestId(
        "key-management-managed-site-batch-export-retry-button",
      ),
    )

    await waitFor(() => {
      expect(mockPreparePreview).toHaveBeenCalledTimes(2)
    })
    expect(
      screen.getByRole("checkbox", { name: "Account 1 / Token 1" }),
    ).toHaveAttribute("aria-checked", "true")
    expect(
      screen.getByRole("checkbox", { name: "Account 1 / Token 2" }),
    ).toHaveAttribute("aria-checked", "false")
    expect(
      screen.getByRole("checkbox", { name: "Account 1 / Token 2" }),
    ).toBeDisabled()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.results.status.uncertain",
      ),
    ).toBeVisible()
    expect(atIndex(mockPreparePreview.mock.calls, 1)[0].items).toEqual([
      failedInput,
    ])
  })

  it.each(["verification-dialog", "item-verification"] as const)(
    "ignores retry while %s is active",
    async (verificationState) => {
      const user = userEvent.setup()
      const recoverablePreview = buildSingleRecoverablePreview()
      const failedResult: ManagedSiteTokenBatchExportExecutionResult = {
        totalSelected: 1,
        attemptedCount: 1,
        createdCount: 0,
        failedCount: 1,
        uncertainCount: 0,
        skippedCount: 0,
        items: [
          {
            id: atIndex(recoverablePreview.items, 0).id,
            accountName: "Account 1",
            runtimeKeyName: "Token 1",
            result: "failed",
            success: false,
            skipped: false,
          },
        ],
      }
      const pendingVerification = createDeferred<boolean>()
      mockPreparePreview.mockResolvedValue(recoverablePreview)
      mockExecuteBatchExport.mockResolvedValue(failedResult)
      const stableItems = [{ account, runtimeKey }]
      const view = renderDialog({ items: stableItems })

      expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
      await user.click(
        screen.getByRole("checkbox", { name: "Account 1 / Token 1" }),
      )
      await user.click(
        screen.getByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.start",
        }),
      )
      await user.click(getBatchImportConfirmButton())
      const retryButton = await screen.findByTestId(
        "key-management-managed-site-batch-export-retry-button",
      )

      if (verificationState === "verification-dialog") {
        mockVerificationDialogState.isOpen = true
        view.rerender(
          <ManagedSiteTokenBatchExportDialog
            isOpen
            onClose={vi.fn()}
            items={stableItems}
          />,
        )
      } else {
        mockAllowDisabledVerificationButtonClicks.current = true
        mockLoadNewApiChannelKeyWithVerification.mockReturnValueOnce(
          pendingVerification.promise,
        )
        view.rerender(
          <ManagedSiteTokenBatchExportDialog
            isOpen
            onClose={vi.fn()}
            items={stableItems}
          />,
        )
        await user.click(
          screen.getByRole("button", {
            name: "keyManagement:batchManagedSiteExport.actions.verifyAndRefresh",
          }),
        )
        expect(
          await screen.findByRole("button", {
            name: "keyManagement:batchManagedSiteExport.actions.verifying",
          }),
        ).toBeInTheDocument()
      }

      await user.click(retryButton)

      expect(mockPreparePreview).toHaveBeenCalledTimes(1)
      expect(retryButton).toBeInTheDocument()

      if (verificationState === "item-verification") {
        await act(async () => {
          pendingVerification.resolve(false)
          await pendingVerification.promise
        })
      }
    },
  )

  it("restores the previous results when retry execution throws", async () => {
    const user = userEvent.setup()
    const firstResult: ManagedSiteTokenBatchExportExecutionResult = {
      totalSelected: 2,
      attemptedCount: 2,
      createdCount: 1,
      failedCount: 1,
      uncertainCount: 0,
      skippedCount: 0,
      items: [
        {
          id: atIndex(preview.items, 0).id,
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          result: "created",
          success: true,
          skipped: false,
        },
        {
          id: atIndex(preview.items, 1).id,
          accountName: "Account 1",
          runtimeKeyName: "Token 2",
          result: "failed",
          success: false,
          skipped: false,
          error: "first attempt failed",
        },
      ],
    }
    mockPreparePreview.mockResolvedValue(preview)
    mockExecuteBatchExport
      .mockResolvedValueOnce(firstResult)
      .mockRejectedValueOnce(new Error("retry execution failed"))

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())
    await user.click(
      await screen.findByTestId(
        "key-management-managed-site-batch-export-retry-button",
      ),
    )
    await waitFor(() => expect(mockPreparePreview).toHaveBeenCalledTimes(2))
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.messages.executionFailed",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByTestId(
        "key-management-managed-site-batch-export-retry-button",
      ),
    ).toBeInTheDocument()
    expect(screen.getByText("first attempt failed")).toBeInTheDocument()
  })

  it("keeps deselected rows visible without inventing an execution result", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(preview)
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 1,
      attemptedCount: 1,
      createdCount: 1,
      failedCount: 0,
      uncertainCount: 0,
      skippedCount: 0,
      items: [
        {
          id: "account_token:account-1:1",
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          result: "created",
          success: true,
          skipped: false,
        },
      ],
    })

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("checkbox", { name: "Account 1 / Token 2" }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.results.status.notSelected",
      ),
    ).toBeInTheDocument()
    expect(
      atIndex(mockExecuteBatchExport.mock.calls, 0)[0].selectedItemIds,
    ).toEqual(["account_token:account-1:1"])
  })

  it("shows execution errors without replacing the preview error state", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(preview)
    mockExecuteBatchExport.mockRejectedValue(new Error("execute failed"))

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.messages.executionFailed",
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(
        "keyManagement:batchManagedSiteExport.preview.loadFailed",
      ),
    ).toBeNull()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    ).toBeEnabled()
  })

  it("retranslates target recovery feedback without preparing or executing the import again", async () => {
    const user = userEvent.setup()
    const targetChanged = Object.assign(new Error("stale target"), {
      code: "managed-site-token-import-target-changed",
    })
    mockPreparePreview.mockResolvedValue(preview)
    mockExecuteBatchExport.mockRejectedValue(targetChanged)

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.messages.targetChanged",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.refreshPreview",
      }),
    ).toBeEnabled()
    expect(
      screen.getByTestId(
        "key-management-managed-site-batch-export-target-switcher",
      ),
    ).toBeEnabled()
    const prepareCount = mockPreparePreview.mock.calls.length
    const executeCount = mockExecuteBatchExport.mock.calls.length
    testI18n.addResourceBundle(
      "zh-CN",
      "keyManagement",
      (await import("~/locales/zh-CN/keyManagement.json")).default,
    )
    try {
      await act(async () => {
        await testI18n.changeLanguage("zh-CN")
      })
      expect(
        screen.getByText(
          testI18n.t(
            "keyManagement:batchManagedSiteExport.messages.targetChanged",
          ),
        ),
      ).toBeVisible()
      expect(mockPreparePreview).toHaveBeenCalledTimes(prepareCount)
      expect(mockExecuteBatchExport).toHaveBeenCalledTimes(executeCount)
      expect(
        screen.getByTestId(
          "key-management-managed-site-batch-export-target-switcher",
        ),
      ).toBeEnabled()
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "keyManagement")
    }
  })

  it("maps known execution error codes to user-facing text", async () => {
    const user = userEvent.setup()
    mockPreparePreview.mockResolvedValue(preview)
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 1,
      attemptedCount: 1,
      createdCount: 0,
      failedCount: 1,
      skippedCount: 1,
      items: [
        {
          id: "account_token:account-1:1",
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          success: false,
          skipped: false,
          error:
            MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.CONFIG_MISSING,
        },
        {
          id: "account_token:account-1:2",
          accountName: "Account 1",
          runtimeKeyName: "Token 2",
          success: false,
          skipped: true,
        },
      ],
    })

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 1")).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.blockedReasons.configMissing",
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText("config-missing")).toBeNull()
  })

  it("falls back to generic localized text for unknown errors and blocked reasons", async () => {
    const user = userEvent.setup()
    mockPreparePreview
      .mockResolvedValueOnce({
        ...preview,
        totalCount: 1,
        readyCount: 0,
        blockedCount: 1,
        items: [
          buildDialogPreviewItem(5, "Token 5", {
            status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
            warningCodes: [],
            blockingReasonCode: "unknown-reason" as any,
            blockingMessage: "custom detail",
            draft: null,
          }),
        ],
      })
      .mockResolvedValueOnce(preview)
    mockExecuteBatchExport.mockResolvedValue({
      totalSelected: 1,
      attemptedCount: 1,
      createdCount: 0,
      failedCount: 1,
      skippedCount: 1,
      items: [
        {
          id: "account_token:account-1:1",
          accountName: "Account 1",
          runtimeKeyName: "Token 1",
          success: false,
          skipped: false,
          error: "   ",
        },
        {
          id: "account_token:account-1:2",
          accountName: "Account 1",
          runtimeKeyName: "Token 2",
          success: false,
          skipped: true,
        },
      ],
    })

    renderDialog()

    expect(await screen.findByText("Account 1 / Token 5")).toBeInTheDocument()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.blockedReasons.inputPreparationFailed: custom detail",
      ),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.refreshPreview",
      }),
    )

    await screen.findByText("Account 1 / Token 1")
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    await user.click(getBatchImportConfirmButton())

    expect(
      await screen.findByText(
        "keyManagement:batchManagedSiteExport.results.channelCreationFailed",
      ),
    ).toBeInTheDocument()
  })

  it.each([
    [
      MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_DETAIL_CODES.SOURCE_ACCOUNT_UNAVAILABLE,
      "sourceAccountUnavailable",
    ],
    [
      MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_DETAIL_CODES.SOURCE_KEY_INVENTORY_UNAVAILABLE,
      "sourceKeyInventoryUnavailable",
    ],
    [
      MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_DETAIL_CODES.CREATED_KEY_UNAVAILABLE,
      "createdKeyUnavailable",
    ],
    [
      MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_DETAIL_CODES.CREATED_KEY_REFERENCE_AMBIGUOUS,
      "createdKeyReferenceAmbiguous",
    ],
  ])(
    "localizes repair-created blocked detail %s and an empty created-key label",
    async (blockingDetailCode, detailTranslationKey) => {
      mockPreparePreview.mockResolvedValue({
        ...preview,
        totalCount: 1,
        readyCount: 0,
        blockedCount: 1,
        items: [
          buildDialogPreviewItem(6, "", {
            status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
            warningCodes: [],
            blockingReasonCode:
              MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.INPUT_PREPARATION_FAILED,
            blockingDetailCode,
            draft: null,
          }),
        ],
      })

      renderDialog()

      expect(
        await screen.findByText(
          "Account 1 / keyManagement:batchManagedSiteExport.fallbackLabels.createdKey",
        ),
      ).toBeInTheDocument()
      expect(
        screen.getByText(
          `keyManagement:batchManagedSiteExport.blockedReasons.inputPreparationFailed: keyManagement:batchManagedSiteExport.blockedDetails.${detailTranslationKey}`,
        ),
      ).toBeInTheDocument()
    },
  )

  it("ignores a complete-check switch while verification is active", async () => {
    const user = userEvent.setup()
    mockAllowDisabledBatchActionClicks.current = true
    mockVerificationDialogState.isOpen = true
    mockPreparePreview.mockResolvedValue({
      ...preview,
      intent: trustedRepairIntent,
    })

    renderDialog({ intent: trustedRepairIntent })

    await screen.findByText("Account 1 / Token 1")
    await user.click(
      screen.getByTestId(
        "key-management-managed-site-batch-export-use-complete-checks-button",
      ),
    )

    expect(mockPreparePreview).toHaveBeenCalledTimes(1)
    expect(atIndex(mockPreparePreview.mock.calls, 0)[0].intent).toEqual(
      trustedRepairIntent,
    )
  })

  it("ignores a stale start action when no rows are selected", async () => {
    const user = userEvent.setup()
    mockAllowDisabledBatchActionClicks.current = true
    mockPreparePreview.mockResolvedValue(preview)

    renderDialog()

    await screen.findByText("Account 1 / Token 1")
    await user.click(
      screen.getByRole("checkbox", {
        name: "keyManagement:batchManagedSiteExport.actions.selectAll",
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )

    expect(
      screen.queryByRole("dialog", {
        name: "keyManagement:batchManagedSiteExport.confirm.title",
      }),
    ).toBeNull()
    expect(mockExecuteBatchExport).not.toHaveBeenCalled()
  })

  it("renders localized text for every blocked reason code", async () => {
    mockPreparePreview.mockResolvedValue({
      ...manualPreviewTarget,
      siteType: SITE_TYPES.NEW_API,
      totalCount: 6,
      readyCount: 0,
      warningCount: 0,
      skippedCount: 0,
      blockedCount: 6,
      items: [
        buildDialogPreviewItem(11, "Token 11", {
          status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
          warningCodes: [],
          blockingReasonCode:
            MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.SECRET_RESOLUTION_FAILED,
          blockingMessage: "secret issue",
          draft: null,
        }),
        buildDialogPreviewItem(12, "Token 12", {
          status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
          warningCodes: [],
          blockingReasonCode:
            MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.NAME_REQUIRED,
          draft: null,
        }),
        buildDialogPreviewItem(13, "Token 13", {
          status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
          warningCodes: [],
          blockingReasonCode:
            MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.KEY_REQUIRED,
          draft: null,
        }),
        buildDialogPreviewItem(14, "Token 14", {
          status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
          warningCodes: [],
          blockingReasonCode:
            MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.REAL_KEY_REQUIRED,
          draft: null,
        }),
        buildDialogPreviewItem(15, "Token 15", {
          status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
          warningCodes: [],
          blockingReasonCode:
            MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.MODELS_REQUIRED,
          draft: null,
        }),
        buildDialogPreviewItem(16, "Token 16", {
          status: MANAGED_SITE_TOKEN_BATCH_EXPORT_PREVIEW_STATUSES.BLOCKED,
          warningCodes: [],
          blockingReasonCode:
            MANAGED_SITE_TOKEN_BATCH_EXPORT_BLOCKED_REASON_CODES.INPUT_PREPARATION_FAILED,
          draft: null,
        }),
      ],
    })

    renderDialog()

    expect(
      await screen.findByText(
        /keyManagement:batchManagedSiteExport\.blockedReasons\.secretResolutionFailed/,
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.blockedReasons.nameRequired",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.blockedReasons.keyRequired",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.blockedReasons.realKeyRequired",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.blockedReasons.modelsRequired",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.blockedReasons.inputPreparationFailed",
      ),
    ).toBeInTheDocument()
    expect(screen.getByText(/secret issue/)).toBeInTheDocument()
  })
})
