import userEvent from "@testing-library/user-event"
import type { ComponentProps } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { KEY_RESOURCE_CARD_STATUSES } from "~/features/KeyManagement/presentation/keyResourceCard"
import { AccountKeyResourceDeleteDialog } from "~/features/KeyManagement/resources/AccountKeyResourceDeleteDialog"
import {
  ACCOUNT_KEY_DISPLAY_FACT_KINDS,
  ACCOUNT_KEY_PERMISSION_ROLES,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { buildApiCredentialProfile } from "~~/tests/test-utils/factories"
import { render, screen, waitFor } from "~~/tests/test-utils/render"

const mocks = vi.hoisted(() => ({ config: vi.fn() }))
vi.mock("~/services/apiAdapters/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/services/apiAdapters/registry")>()),
  getManagedSiteCapabilities: () => ({ config: { get: mocks.config } }),
}))
vi.mock("~/services/managedSites/configuration/runtimeConfig", () => ({
  getCurrentManagedSiteType: async () => "new-api",
}))

type Props = ComponentProps<typeof AccountKeyResourceDeleteDialog>
const createProps = (): Props => ({
  nativeKeys: {
    allRows: [],
    deleteState: {
      isOpen: true,
      isExecuting: false,
      failure: null,
      ref: {
        accountId: "account",
        siteType: SITE_TYPES.NEW_API,
        scopeKey: "default",
        resourceId: "a",
      },
    },
    refresh: vi.fn(),
    confirmDelete: vi.fn().mockResolvedValue(true),
    cancelDelete: vi.fn(),
  },
  accounts: [
    {
      id: "account",
      siteType: SITE_TYPES.NEW_API,
    } as Props["accounts"][number],
  ],
  getProfileForLocator: vi.fn(),
})

beforeEach(() => {
  mocks.config.mockReset().mockResolvedValue({})
})

it("uses revocation-specific failure feedback", async () => {
  const props = createProps()
  props.nativeKeys.deleteState.operation = "revoke"
  props.nativeKeys.deleteState.failure = {
    code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.ValidationFailed,
  }
  render(<AccountKeyResourceDeleteDialog {...props} />)
  expect(
    await screen.findByText("keyManagement:native.revoke.feedback.error"),
  ).toBeVisible()
})

it("looks up the saved GPT-GOD locator even when an inventory refresh lost its row", async () => {
  const props = createProps()
  props.accounts[0]!.siteType = SITE_TYPES.GPTGOD
  const ref = {
    ...props.nativeKeys.deleteState.ref!,
    siteType: SITE_TYPES.GPTGOD,
  }
  props.nativeKeys.deleteState.ref = ref
  render(<AccountKeyResourceDeleteDialog {...props} />)
  await waitFor(() =>
    expect(props.getProfileForLocator).toHaveBeenCalledWith(
      { source: "account_key_resource", ref },
      undefined,
    ),
  )
})

it("confirms record-preserving revocation separately and never offers linked deletion cleanup", async () => {
  const props = createProps()
  props.nativeKeys.deleteState.operation = "revoke"
  render(<AccountKeyResourceDeleteDialog {...props} />)
  expect(
    await screen.findByText("keyManagement:native.revoke.description"),
  ).toBeInTheDocument()
  expect(screen.queryByRole("checkbox")).toBeNull()
  expect(
    screen.getByRole("button", { name: "keyManagement:native.actions.revoke" }),
  ).toHaveClass("bg-(--button-warning-bg)")
  await userEvent.click(
    screen.getByRole("button", { name: "keyManagement:native.actions.revoke" }),
  )
  expect(props.nativeKeys.confirmDelete).toHaveBeenCalledWith(false)
})

it("describes Dahl revocation and the return of remaining token credit", async () => {
  const props = createProps()
  props.nativeKeys.deleteState.ref = {
    ...props.nativeKeys.deleteState.ref!,
    siteType: SITE_TYPES.DAHL,
  }
  props.accounts[0]!.siteType = SITE_TYPES.DAHL
  render(<AccountKeyResourceDeleteDialog {...props} />)
  expect(
    await screen.findByText(
      "keyManagement:native.editor.dahl.revokeDescription",
    ),
  ).toBeInTheDocument()
  expect(
    screen.getByRole("button", {
      name: "keyManagement:native.editor.dahl.revoke",
    }),
  ).toBeInTheDocument()
})

it.each([
  [
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.AuthenticationFailed,
    "authentication_failed",
    "authenticationFailed",
  ],
  [
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.PermissionDenied,
    "interactive_verification",
    "interactiveVerification",
  ],
  [
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.PermissionDenied,
    "permission_denied",
    "permissionDenied",
  ],
  [ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable, "save_failed", "saveFailed"],
  [
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
    "configuration_unavailable",
    "configurationUnavailable",
  ],
  [
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.ConfigurationRequired,
    "configuration_unavailable",
    "configurationRequired",
  ],
  [
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.InvalidConfiguration,
    "configuration_unavailable",
    "invalidConfiguration",
  ],
  [
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
    "source_key_unavailable",
    "sourceKeyUnavailable",
  ],
  [
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
    "unsupported",
    "unsupported",
  ],
  [
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
    "unavailable",
    "unavailable",
  ],
] as const)(
  "keeps checked Dahl cleanup failure guidance aligned with revocation (%s, %s)",
  async (code, reason, messageKey) => {
    const props = createProps()
    props.nativeKeys.deleteState.ref = {
      ...props.nativeKeys.deleteState.ref!,
      siteType: SITE_TYPES.DAHL,
    }
    props.accounts[0]!.siteType = SITE_TYPES.DAHL
    props.nativeKeys.deleteState.failure = { code }
    props.nativeKeys.deleteState.failureContext = {
      stage: "linked_cleanup_prepare",
      reason,
    }
    render(<AccountKeyResourceDeleteDialog {...props} />)

    const checkbox = await screen.findByRole("checkbox")
    await waitFor(() => expect(checkbox).toBeChecked())
    const warning = screen.getByRole("alert")
    expect(warning).toHaveTextContent(
      messageKey === "saveFailed"
        ? "keyManagement:linkedCleanup.revocationSaveFailedTitle"
        : "keyManagement:linkedCleanup.revocationCheckFailedTitle",
    )
    expect(warning).toHaveTextContent(
      "keyManagement:linkedCleanup.revocationReason." + messageKey,
    )
    expect(warning).toHaveTextContent(
      "keyManagement:linkedCleanup.revocationGuidance",
    )
    if (messageKey !== "saveFailed")
      expect(warning).not.toHaveTextContent(
        "keyManagement:linkedCleanup.prepareFailed." + messageKey,
      )
    const confirm = screen.getByRole("button", {
      name: "keyManagement:native.editor.dahl.revoke",
    })
    await userEvent.click(confirm)
    expect(props.nativeKeys.confirmDelete).toHaveBeenCalledWith(true)
    await userEvent.click(
      screen.getByRole("button", {
        name: "keyManagement:linkedCleanup.uncheckOption",
      }),
    )
    expect(checkbox).not.toBeChecked()
    expect(
      screen.getByText(
        "keyManagement:linkedCleanup.uncheckedAfterRevocationFailure",
      ),
    ).toBeVisible()
    expect(props.nativeKeys.confirmDelete).toHaveBeenCalledTimes(1)
    await userEvent.click(confirm)
    expect(props.nativeKeys.confirmDelete).toHaveBeenLastCalledWith(false)
  },
)

it.each([
  ["unavailable", "unavailable"],
  ["permission_denied", "permission_denied"],
] as const)(
  "omits cleanup detail when the message repeats a machine identifier (%s)",
  async (message, reason) => {
    const props = createProps()
    props.nativeKeys.deleteState.failure = {
      code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
      message,
    }
    props.nativeKeys.deleteState.failureContext = {
      stage: "linked_cleanup_prepare",
      reason,
    }
    render(<AccountKeyResourceDeleteDialog {...props} />)

    await screen.findByRole("checkbox")
    expect(screen.queryByText(message, { exact: true })).toBeNull()
  },
)

it("keeps generic checked cleanup failure copy for non-Dahl sites", async () => {
  const props = createProps()
  props.nativeKeys.deleteState.failure = {
    code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.PermissionDenied,
  }
  props.nativeKeys.deleteState.failureContext = {
    stage: "linked_cleanup_prepare",
    reason: "permission_denied",
  }
  render(<AccountKeyResourceDeleteDialog {...props} />)

  const checkbox = await screen.findByRole("checkbox")
  await waitFor(() => expect(checkbox).toBeChecked())
  expect(
    screen.getByText(
      "keyManagement:linkedCleanup.prepareFailed.permissionDenied",
    ),
  ).toBeVisible()
  expect(
    screen.queryByText(
      "keyManagement:linkedCleanup.revocationReason.permissionDenied",
    ),
  ).toBeNull()
})

it.each([
  [
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.ConfigurationRequired,
    "configurationRequired",
  ],
  [
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.InvalidConfiguration,
    "invalidConfiguration",
  ],
] as const)(
  "shows the actionable non-Dahl configuration guidance for %s",
  async (code, messageKey) => {
    const props = createProps()
    props.nativeKeys.deleteState.failure = { code }
    props.nativeKeys.deleteState.failureContext = {
      stage: "linked_cleanup_prepare",
      reason: "configuration_unavailable",
    }
    render(<AccountKeyResourceDeleteDialog {...props} />)

    const checkbox = await screen.findByRole("checkbox")
    await waitFor(() => expect(checkbox).toBeChecked())
    expect(
      screen.getByText(
        `keyManagement:linkedCleanup.prepareFailed.${messageKey}`,
      ),
    ).toBeVisible()
  },
)

it("rechecks cleanup availability when reopening deletion for the same key", async () => {
  const user = userEvent.setup()
  const props = createProps()
  const { rerender } = render(<AccountKeyResourceDeleteDialog {...props} />)
  const checkbox = await screen.findByRole("checkbox")
  await waitFor(() => expect(checkbox).toBeChecked())
  await user.click(
    screen.getByRole("button", { name: "common:actions.cancel" }),
  )
  rerender(
    <AccountKeyResourceDeleteDialog
      {...props}
      nativeKeys={{
        ...props.nativeKeys,
        deleteState: { ...props.nativeKeys.deleteState, isOpen: false },
      }}
    />,
  )
  mocks.config.mockResolvedValue(null)
  rerender(<AccountKeyResourceDeleteDialog {...props} />)
  await waitFor(() => expect(mocks.config).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument()
  await user.click(
    screen.getByRole("button", { name: "keyManagement:native.delete.confirm" }),
  )
  expect(props.nativeKeys.confirmDelete).toHaveBeenCalledWith(false)
})

it("initializes cleanup independently when switching deletion targets", async () => {
  const user = userEvent.setup()
  const props = createProps()
  const { rerender } = render(<AccountKeyResourceDeleteDialog {...props} />)
  const checkbox = await screen.findByRole("checkbox")
  await waitFor(() => expect(checkbox).toBeChecked())
  await user.click(checkbox)
  expect(checkbox).not.toBeChecked()
  rerender(
    <AccountKeyResourceDeleteDialog
      {...props}
      nativeKeys={{
        ...props.nativeKeys,
        deleteState: {
          ...props.nativeKeys.deleteState,
          ref: { ...props.nativeKeys.deleteState.ref!, resourceId: "b" },
        },
      }}
    />,
  )
  await waitFor(() => expect(screen.getByRole("checkbox")).toBeChecked())
})

it.each([
  [
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.AuthenticationFailed,
    "authenticationFailed",
  ],
  [ACCOUNT_KEY_RESOURCE_FAILURE_CODES.PermissionDenied, "permissionDenied"],
  [ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable, "unavailable"],
  [ACCOUNT_KEY_RESOURCE_FAILURE_CODES.ValidationFailed, "error"],
  [ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain, "uncertain"],
])("shows deletion failure %s", async (code, message) => {
  const props = createProps()
  render(
    <AccountKeyResourceDeleteDialog
      {...props}
      nativeKeys={{
        ...props.nativeKeys,
        deleteState: {
          ...props.nativeKeys.deleteState,
          failure: { code, message: "Failure detail" },
        },
      }}
    />,
  )
  expect(
    await screen.findByText(`keyManagement:native.delete.feedback.${message}`),
  ).toBeInTheDocument()
})

describe("account credential deletion guard", () => {
  const createRequestyCredentialProps = (): Props => {
    const props = createProps()
    props.nativeKeys.deleteState.ref = {
      ...props.nativeKeys.deleteState.ref!,
      siteType: SITE_TYPES.REQUESTY,
    }
    props.accounts[0]!.siteType = SITE_TYPES.REQUESTY
    props.nativeKeys.allRows = [
      {
        ref: props.nativeKeys.deleteState.ref!,
        displayName: "account-credential",
        maskedLabel: "masked",
        status: "enabled",
        accountCredentialIdentity: { status: "confirmed", source: "provider" },
        fields: [],
        actions: { canUpdate: true, canDelete: true },
        displayFacts: [
          {
            fieldId: "permissions",
            kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Permission,
            role: ACCOUNT_KEY_PERMISSION_ROLES.Manage,
            granted: true,
          },
        ],
      },
    ]
    return props
  }

  it("blocks confirmation until the account-credential warning is acknowledged", async () => {
    const user = userEvent.setup()
    const props = createRequestyCredentialProps()
    render(<AccountKeyResourceDeleteDialog {...props} />)
    const confirm = await screen.findByRole("button", {
      name: "keyManagement:native.delete.confirm",
    })
    expect(confirm).toBeDisabled()
    expect(
      screen.getByTestId("key-management-native-delete-credential-warning"),
    ).toBeVisible()
    const checkbox = screen.getByTestId(
      "key-management-native-delete-credential-acknowledge",
    )
    await user.click(checkbox)
    expect(confirm).toBeEnabled()
    await user.click(confirm)
    expect(props.nativeKeys.confirmDelete).toHaveBeenCalled()
  })

  it("uses confirmed linked plaintext for the same deletion warning", async () => {
    const props = createRequestyCredentialProps()
    props.accounts[0]!.token = "sk_account-secret"
    props.nativeKeys.allRows = [
      {
        ...props.nativeKeys.allRows[0]!,
        accountCredentialIdentity: {
          status: KEY_RESOURCE_CARD_STATUSES.Unknown,
          source: "none",
        },
      },
    ]
    props.getProfileForLocator = vi
      .fn()
      .mockReturnValue(
        buildApiCredentialProfile({ apiKey: "sk_account-secret" }),
      )
    render(<AccountKeyResourceDeleteDialog {...props} />)
    expect(
      await screen.findByRole("button", {
        name: "keyManagement:native.delete.confirm",
      }),
    ).toBeDisabled()
    expect(
      screen.getByTestId("key-management-native-delete-credential-acknowledge"),
    ).toBeVisible()
  })

  it("shows a warning without a gate for manage keys that are not the account credential", async () => {
    const props = createRequestyCredentialProps()
    props.nativeKeys.allRows = [
      {
        ...props.nativeKeys.allRows[0]!,
        accountCredentialIdentity: undefined,
      },
    ]
    render(<AccountKeyResourceDeleteDialog {...props} />)
    expect(
      await screen.findByTestId(
        "key-management-native-delete-credential-warning",
      ),
    ).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:native.delete.confirm",
      }),
    ).toBeEnabled()
    expect(
      screen.queryByRole("checkbox", {
        name: "keyManagement:native.delete.accountCredentialAcknowledge",
      }),
    ).toBeNull()
  })

  it("requires acknowledgement before revoking the account credential", async () => {
    const props = createRequestyCredentialProps()
    props.nativeKeys.deleteState.operation = "revoke"
    render(<AccountKeyResourceDeleteDialog {...props} />)
    expect(
      await screen.findByText("keyManagement:native.revoke.description"),
    ).toBeInTheDocument()
    expect(
      screen.queryByTestId("key-management-native-delete-credential-warning"),
    ).toBeVisible()
    const confirm = screen.getByRole("button", {
      name: "keyManagement:native.actions.revoke",
    })
    expect(confirm).toBeDisabled()
    await userEvent.click(
      screen.getByRole("checkbox", {
        name: "keyManagement:native.delete.accountCredentialAcknowledge",
      }),
    )
    expect(confirm).toBeEnabled()
    await userEvent.click(confirm)
    expect(props.nativeKeys.confirmDelete).toHaveBeenCalledWith(false)
  })
})

it("keeps deletion available without offering cleanup for an unreadable Qulink resource", async () => {
  const props = createProps()
  const ref = {
    ...props.nativeKeys.deleteState.ref!,
    siteType: SITE_TYPES.QULINK,
  }
  props.nativeKeys.deleteState.ref = ref
  props.accounts[0]!.siteType = ref.siteType
  props.nativeKeys.allRows = [
    {
      ref,
      displayName: "Archive",
      maskedLabel: "sk-••••",
      status: "enabled",
      fields: [],
      actions: { canDelete: true, canUpdate: true },
      runtimeKey: {
        secretAvailable: false,
        modelAccess: {
          groups: null,
          allowedModelIds: null,
          suggestedModelIds: [],
        },
      },
    },
  ]
  render(<AccountKeyResourceDeleteDialog {...props} />)
  const confirm = await screen.findByRole("button", {
    name: "keyManagement:native.delete.confirm",
  })
  expect(screen.queryByRole("checkbox")).toBeNull()
  await userEvent.click(confirm)
  expect(props.nativeKeys.confirmDelete).toHaveBeenCalledWith(false)
})

it("keeps useful cleanup diagnostics while masking credentials", async () => {
  const props = createProps()
  props.nativeKeys.deleteState.failure = {
    code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.PermissionDenied,
    message: "HTTP 403 token=fixture-only Authorization: Bearer private-value",
  }
  props.nativeKeys.deleteState.failureContext = {
    stage: "linked_cleanup_prepare",
    reason: "permission_denied",
  }
  render(<AccountKeyResourceDeleteDialog {...props} />)
  const detail = await screen.findByText(/HTTP 403/)
  expect(detail).toHaveTextContent("[REDACTED]")
  expect(detail).not.toHaveTextContent(/fixture-only|private-value/)
})

it.each([
  ["interactive_verification", "interactiveVerification"],
  ["permission_denied", "permissionDenied"],
  ["authentication_failed", "authenticationFailed"],
  ["unsupported", "unsupported"],
  ["source_key_unavailable", "sourceKeyUnavailable"],
  ["configuration_unavailable", "configurationUnavailable"],
  ["save_failed", "saveFailed"],
  ["unavailable", "unavailable"],
] as const)(
  "explains pre-delete linked channel check failure (%s) without blaming source deletion",
  async (reason, messageKey) => {
    const user = userEvent.setup()
    const props = createProps()
    props.nativeKeys.deleteState.failure = {
      code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
    }
    props.nativeKeys.deleteState.failureContext = {
      stage: "linked_cleanup_prepare",
      reason,
    }
    const title =
      reason === "save_failed"
        ? "keyManagement:linkedCleanup.prepareFailed.saveFailedTitle"
        : "keyManagement:linkedCleanup.prepareFailed.title"
    render(<AccountKeyResourceDeleteDialog {...props} />)
    expect(await screen.findByText(title)).toBeVisible()
    expect(
      screen.getByText(
        `keyManagement:linkedCleanup.prepareFailed.${messageKey}`,
      ),
    ).toBeVisible()
    expect(
      screen.queryByText("keyManagement:native.delete.feedback.error"),
    ).toBeNull()

    const checkbox = screen.getByRole("checkbox")
    await waitFor(() => expect(checkbox).toBeChecked())
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:linkedCleanup.uncheckOption",
      }),
    )
    expect(props.nativeKeys.confirmDelete).not.toHaveBeenCalled()
    expect(checkbox).not.toBeChecked()
    expect(screen.queryByText(title)).toBeNull()
    expect(
      screen.getByText("keyManagement:linkedCleanup.uncheckedAfterFailure"),
    ).toBeVisible()
    await user.click(checkbox)
    expect(screen.getByText(title)).toBeVisible()
  },
)
