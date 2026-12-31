import { act, renderHook, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { StrictMode, useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_KEY_RESOURCE_CONTROLLER_MODES as controllerModes,
  ACCOUNT_KEY_RESOURCE_EDITOR_MODES as editorModes,
  KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
} from "~/features/KeyManagement/constants"
import { AccountKeyResourceEditorDialog } from "~/features/KeyManagement/resources/AccountKeyResourceEditorDialog"
import { isAccountKeyResourceRouteTransitionAcknowledged } from "~/features/KeyManagement/resources/workflows/accountKeyResourceWorkflowSupport"
import { useAccountKeyResourceController } from "~/features/KeyManagement/resources/workflows/useAccountKeyResourceController"
import { useKeyManagementRouteCoordinator } from "~/features/KeyManagement/workspace/useKeyManagementRouteCoordinator"
import { NATIVE_RESOURCE_EDITOR_LOADING_REVEALS } from "~/features/ResourceEditor/opening/nativeResourceEditorOpeningState"
import { buildAccountKeyResourceRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { accountRuntimeKeySecretCache } from "~/services/accounts/keys/accountRuntimeKeySecretCache"
import { CREATED_RUNTIME_SECRET_CORRELATION_KINDS as correlationKinds } from "~/services/accounts/keys/createdRuntimeSecret"
import {
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES,
  ACCOUNT_KEY_RESOURCE_LOCAL_METADATA,
  AccountKeyResourceError,
  ACCOUNT_KEY_RESOURCE_EDIT_ACTIONS as editActions,
  type ResourceFieldOption,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { DAHL_KEY_RESOURCE_FIELDS as fields } from "~/services/apiAdapters/dahl/keyResourceFields"
import { createPointsKeyEditor } from "~/services/apiAdapters/newApi/keys/qulinkEditor"
import {
  POINTS_KEY_FIELDS,
  POINTS_KEY_STRATEGIES,
} from "~/services/apiAdapters/newApi/keys/qulinkKeyFields"
import {
  OPENROUTER_KEY_FIELD_IDS,
  OPENROUTER_KEY_LIMIT_MODES,
  OPENROUTER_KEY_LIMIT_RESETS,
} from "~/services/apiAdapters/openrouter/keys/keyResourceFields"
import { createPmplanKeyEditor } from "~/services/apiAdapters/pmplan/keyEditor"
import { createRefableKeyEditor } from "~/services/apiAdapters/refable/keyEditor"
import { REFABLE_GROUP_BILLING_MODES } from "~/services/apiService/refable/constants"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
} from "~/services/productAnalytics/contracts"
import { canLeaveOptionsWorkflow } from "~/utils/navigation/optionsNavigationProtection"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { render, screen } from "~~/tests/test-utils/render"

const {
  createDisplayAccountApiContextMock,
  startProductAnalyticsActionMock,
  trackCompleteMock,
  toastSuccessMock,
  toastWarningMock,
  toastDismissMock,
  toastErrorMock,
} = vi.hoisted(() => ({
  createDisplayAccountApiContextMock: vi.fn(),
  startProductAnalyticsActionMock: vi.fn(),
  trackCompleteMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  toastWarningMock: vi.fn(),
  toastDismissMock: vi.fn(),
  toastErrorMock: vi.fn(),
}))

vi.mock("~/lib/notify", () => ({
  default: {
    success: toastSuccessMock,
    warning: toastWarningMock,
    dismiss: toastDismissMock,
    error: toastErrorMock,
  },
}))

vi.mock("~/services/accounts/utils/apiServiceRequest", () => ({
  createDisplayAccountApiContext: (...args: unknown[]) =>
    createDisplayAccountApiContextMock(...args),
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  resolveProductAnalyticsErrorCategoryFromError: vi.fn(() => "unknown"),
  startProductAnalyticsAction: (...args: unknown[]) =>
    startProductAnalyticsActionMock(...args),
}))

const cleanupMocks = vi.hoisted(() => ({ prepare: vi.fn(), finish: vi.fn() }))
vi.mock(
  "~/services/managedSites/linkedChannelCleanup",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/managedSites/linkedChannelCleanup")
      >()
    return {
      ...actual,
      deleteWithLinkedChannelCleanup: async (
        input: unknown,
        deleteSource: () => Promise<void>,
      ) => {
        const task = input ? await cleanupMocks.prepare(input) : null
        await deleteSource()
        return (await cleanupMocks.finish(task)) ?? { pendingTargetsCount: 0 }
      },
      prepareLinkedChannelCleanup: cleanupMocks.prepare,
      finishLinkedChannelCleanup: cleanupMocks.finish,
    }
  },
)

const createAccount = (id: string) =>
  ({
    id,
    name: "Example account",
    siteType: "openrouter" as const,
    baseUrl: "https://example.invalid",
  }) as any

const createFacts = (scopeKey: string, resourceId: string) => ({
  ref: {
    accountId: "account-example",
    siteType: "openrouter" as const,
    scopeKey,
    resourceId,
  },
  displayName: "Example key",
  maskedLabel: "sk-…example",
  status: "enabled",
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

const mockNativeResourceSession = (open: ReturnType<typeof vi.fn>) => {
  createDisplayAccountApiContextMock.mockImplementation(
    (_account, protectionBypassExecution) => ({
      accountKeyResources: { open },
      request: { protectionBypassExecution },
    }),
  )
}

describe("useAccountKeyResourceController", () => {
  it("does not clear an association route before a pending native submission completes", async () => {
    const submitted = deferred<any>()
    const scope = {
      scopeKey: "default",
      routeKey: "default",
      displayName: "Default",
      isDefault: true,
    }
    const editor = {
      fields: [],
      initialValues: {},
      validate: () => ({ valid: true }),
      resolveDestinationScopeKey: () => scope.scopeKey,
      submit: vi.fn(() => submitted.promise),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    window.history.replaceState(
      null,
      "",
      "/options.html?accountId=account-example&workspace=default&associationId=missing#keys",
    )
    const setSearchTerm = vi.fn()
    const setSelectedAccount = vi.fn()
    const setAllAccountsFilterAccountIds = vi.fn()
    const { result } = renderHook(() =>
      useKeyManagementRouteCoordinator({
        routeParams: {
          accountId: "account-example",
          workspace: "default",
          associationId: "missing",
        },
        credentialProfileLinks: [],
        inventory: {
          displayData: [createAccount("account-example")],
          selectedAccount: "account-example",
          setSelectedAccount,
          searchTerm: "",
          setSearchTerm,
          setAllAccountsFilterAccountIds,
        },
      }),
    )
    await waitFor(() =>
      expect(result.current.nativeKeys.selectedScope).not.toBeNull(),
    )
    await act(async () => result.current.nativeKeys.openCreate())
    let pending!: Promise<unknown>
    act(() => {
      pending = result.current.nativeKeys.submitEditor(
        result.current.nativeKeys.editor!.editorId,
        {},
      )
    })
    const protectedUrl = window.location.href
    act(() => result.current.clearAssociationTarget())
    expect(window.location.href).toBe(protectedUrl)
    act(() => result.current.handleSearchTermChange("other key"))
    expect(setSearchTerm).not.toHaveBeenCalled()
    act(() => result.current.handleSelectedAccountChange("other-account"))
    act(() => result.current.handleAccountSummaryClick("other-account"))
    act(() => result.current.handleClearAccountSummaryFilters())
    expect(setSelectedAccount).not.toHaveBeenCalled()
    expect(setAllAccountsFilterAccountIds).not.toHaveBeenCalled()
    expect(window.location.href).toBe(protectedUrl)
    await act(async () => {
      submitted.reject(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
        }),
      )
      await pending
    })
    act(() => result.current.clearAssociationTarget())
    expect(
      new URL(window.location.href).searchParams.has("associationId"),
    ).toBe(false)
    act(() => result.current.handleSelectedAccountChange("other-account"))
    expect(setSelectedAccount).toHaveBeenCalledWith("other-account")
    act(() => result.current.handleAccountSummaryClick("other-account"))
    expect(setAllAccountsFilterAccountIds).toHaveBeenCalledTimes(1)
    act(() => result.current.handleClearAccountSummaryFilters())
    expect(setAllAccountsFilterAccountIds).toHaveBeenLastCalledWith([])
  })

  it.each([false, true])(
    "clears account filters with no selected account (association: %s)",
    (hasAssociation) => {
      const originalUrl = hasAssociation
        ? "/options.html?associationId=missing#keys"
        : "/options.html#keys"
      window.history.replaceState(null, "", originalUrl)
      const setAllAccountsFilterAccountIds = vi.fn()
      const { result } = renderHook(() =>
        useKeyManagementRouteCoordinator({
          routeParams: hasAssociation
            ? { associationId: "missing" }
            : undefined,
          credentialProfileLinks: [],
          inventory: {
            displayData: [],
            selectedAccount: "",
            setSelectedAccount: vi.fn(),
            searchTerm: "",
            setSearchTerm: vi.fn(),
            setAllAccountsFilterAccountIds,
          },
        }),
      )

      act(() => result.current.handleClearAccountSummaryFilters())

      expect(setAllAccountsFilterAccountIds).toHaveBeenCalledWith([])
      expect(
        new URL(window.location.href).searchParams.has("associationId"),
      ).toBe(false)
      expect(new URL(window.location.href).searchParams.has("accountId")).toBe(
        false,
      )
    },
  )

  it.each(["secret", "no-secret", "failure"])(
    "protects pending scope/navigation changes and releases after %s completion",
    async (outcome) => {
      const submitted = deferred<any>()
      const facts = createFacts("workspace-default-id", "key-example")
      const scopes = [
        {
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        },
        {
          scopeKey: "workspace-other-id",
          routeKey: "other",
          displayName: "Other",
        },
      ]
      const editor = {
        fields: [],
        initialValues: {},
        validate: vi.fn().mockReturnValue({ valid: true }),
        resolveDestinationScopeKey: () => scopes[0]!.scopeKey,
        submit: vi.fn(() => submitted.promise),
      }
      mockNativeResourceSession(
        vi.fn().mockResolvedValue({
          resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
          listScopes: vi.fn().mockResolvedValue(scopes),
          openCollection: vi.fn().mockResolvedValue({
            list: vi.fn().mockResolvedValue({ items: [] }),
          }),
          openCreateEditor: vi.fn().mockResolvedValue(editor),
        }),
      )
      const replaceRoute = vi.fn()
      const onCreated = vi.fn(() => {
        // The owner protects plaintext before the secret dialog can commit.
        if (outcome === "secret") expect(canLeaveOptionsWorkflow()).toBe(false)
      })
      const { result, unmount } = renderHook(
        () =>
          useAccountKeyResourceController({
            accounts: [createAccount("account-example")],
            selectedAccount: "account-example",
            routeParams: { accountId: "account-example", workspace: "team" },
            replaceRoute,
            onCreated,
          }),
        { wrapper: StrictMode },
      )
      await waitFor(() => expect(result.current.selectedScope).not.toBeNull())
      expect(canLeaveOptionsWorkflow()).toBe(true)
      await act(async () => result.current.openCreate())
      const editorId = result.current.editor!.editorId
      let pending!: Promise<unknown>
      act(() => {
        pending = result.current.submitEditor(editorId, {})
      })
      expect(canLeaveOptionsWorkflow()).toBe(false)
      await act(async () => {
        expect(await result.current.refresh()).toBe(false)
      })
      expect(toastWarningMock).toHaveBeenCalledWith(
        "common:status.processing",
        {
          id: "native-key-navigation",
        },
      )
      replaceRoute.mockClear()
      expect(result.current.selectScope(scopes[1]!.scopeKey)).toBe(false)
      expect(replaceRoute).not.toHaveBeenCalled()
      act(() => {
        void result.current.submitEditor(editorId, {})
      })
      expect(editor.submit).toHaveBeenCalledTimes(1)
      await act(async () => {
        if (outcome === "failure")
          submitted.reject(
            new AccountKeyResourceError({
              code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
            }),
          )
        else
          submitted.resolve({
            facts,
            ...(outcome === "secret"
              ? {
                  createdSecret: {
                    correlation: {
                      kind: correlationKinds.AccountKeyResource,
                      ref: facts.ref,
                    },
                    displayName: "Created key",
                    secret: "synthetic-key",
                    secretAvailability: "create-response-only",
                    credential: {},
                  },
                }
              : {}),
          })
        await pending
      })
      if (outcome === "secret") {
        expect(result.current.createdSecret?.secret).toBe("synthetic-key")
        expect(onCreated).toHaveBeenCalledTimes(1)
        expect(canLeaveOptionsWorkflow()).toBe(false)
        act(() => result.current.closeCreatedSecret())
      }
      expect(canLeaveOptionsWorkflow()).toBe(true)
      await act(async () => {
        expect(await result.current.refresh()).toBe(true)
      })
      expect(result.current.selectScope(scopes[1]!.scopeKey)).toBe(true)
      expect(replaceRoute).toHaveBeenCalledWith({
        accountId: "account-example",
        workspace: "other",
      })
      unmount()
      expect(canLeaveOptionsWorkflow()).toBe(true)
    },
  )

  it.each(["rotate", "delete"] as const)(
    "forgets the previous secret on %s even when the ID and mask don't change",
    async (action) => {
      const account = createAccount("account-example")
      const facts = createFacts("default", `invalidate-${action}`)
      const key = buildAccountKeyResourceRuntimeKey(account, {
        ref: facts.ref,
        label: facts.displayName,
        secret: "",
      })
      const scope = {
        scopeKey: "default",
        routeKey: "default",
        displayName: "Default",
        isDefault: true,
      }
      const submit = vi.fn().mockResolvedValue({ facts })
      const remove = vi.fn().mockResolvedValue(undefined)
      mockNativeResourceSession(
        vi.fn().mockResolvedValue({
          resolveDefaultScope: async () => scope,
          listScopes: async () => [scope],
          openCollection: async () => ({
            list: async () => ({ items: [facts] }),
            delete: remove,
            openEditEditor: async () => ({
              action: editActions.Rotate,
              fields: [],
              initialValues: {},
              validate: () => ({ valid: true }),
              submit,
            }),
          }),
        }),
      )
      const { result } = renderHook(() =>
        useAccountKeyResourceController({
          accounts: [account],
          selectedAccount: account.id,
          routeParams: { accountId: account.id },
        }),
      )
      await waitFor(() => expect(result.current.rows).toHaveLength(1))
      await accountRuntimeKeySecretCache.resolve(
        account,
        key,
        async () => "before-change",
      )
      if (action === "rotate") {
        await act(async () =>
          result.current.openEdit(facts.ref, editActions.Rotate),
        )
        await act(async () =>
          result.current.submitEditor(result.current.editor!.editorId, {}),
        )
        expect(submit).toHaveBeenCalledOnce()
      } else {
        act(() => result.current.openDelete(facts.ref))
        await act(async () => {
          expect(await result.current.confirmDelete()).toBe(true)
        })
        expect(remove).toHaveBeenCalledOnce()
      }
      expect(accountRuntimeKeySecretCache.peek(account, key)).toBeUndefined()
    },
  )

  it("reports a competing lifecycle mutation and lets deletion retry after it settles", async () => {
    const facts = createFacts("default", "key-example")
    const scope = {
      scopeKey: "default",
      routeKey: "default",
      displayName: "Default",
      isDefault: true,
    }
    const pending = deferred<any>()
    const submit = vi.fn(() => pending.promise)
    const deleteKey = vi.fn().mockResolvedValue(undefined)
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [facts] }),
          delete: deleteKey,
          openEditEditor: vi.fn().mockResolvedValue({
            action: "enable",
            fields: [],
            initialValues: {},
            validate: () => ({ valid: true }),
            submit,
          }),
        }),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example" },
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    let enabling!: Promise<void>
    act(() => {
      enabling = result.current.openEdit(facts.ref, "enable")
    })
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1))
    act(() => {
      result.current.openDelete(facts.ref)
    })
    let deletion!: Promise<boolean>
    act(() => {
      deletion = result.current.confirmDelete()
    })
    await act(async () => {
      pending.resolve({ facts })
      await enabling
      await deletion
    })
    expect(deleteKey).not.toHaveBeenCalled()
    expect(result.current.deleteState).toMatchObject({
      isOpen: true,
      isExecuting: false,
      failure: { code: "unavailable" },
    })
    await act(async () => {
      expect(await result.current.confirmDelete()).toBe(true)
    })
    expect(deleteKey).toHaveBeenCalledTimes(1)
    expect(result.current.deleteState.isOpen).toBe(false)
  })

  it.each([true, false])(
    "retains Refable model restrictions through a group change (compatible: %s)",
    async (compatible) => {
      const user = userEvent.setup()
      const nextOptions = deferred<readonly ResourceFieldOption[]>()
      const definition = createRefableKeyEditor({
        detail: {
          id: 1,
          name: "Restricted key",
          maskedKey: "sk-prefix",
          secret: null,
          status: 1,
          groupId: 43,
          groupName: "Original group",
          groupMultiplier: 1,
          groupBillingMode: REFABLE_GROUP_BILLING_MODES.Token,
          modelIds: ["restricted-model"],
          quotaLimitUsd: null,
          usedAmountUsd: 0,
          rpmLimit: 0,
          concurrencyLimit: 0,
          ipWhitelist: [],
          expiresAt: null,
          lastUsedAt: null,
          createdAt: "2026-11-27T12:00:00Z",
        },
        groups: [
          {
            id: 43,
            name: "Original group",
            rateMultiplier: 1,
            billingMode: REFABLE_GROUP_BILLING_MODES.Token,
          },
          {
            id: 44,
            name: "Next group",
            rateMultiplier: 1,
            billingMode: REFABLE_GROUP_BILLING_MODES.Token,
          },
        ],
        models: [
          {
            name: "restricted-model",
            displayName: "Restricted model",
            providerType: "",
          },
          {
            name: "replacement-model",
            displayName: "Replacement model",
            providerType: "",
          },
        ],
        modelsByGroup: {
          "43": ["restricted-model"],
          "44": compatible ? ["restricted-model"] : ["replacement-model"],
        },
      })
      const scope = {
        scopeKey: "account",
        routeKey: "account",
        displayName: "Account",
        isDefault: true,
      }
      const facts = {
        ...createFacts("account", "key"),
        ref: {
          ...createFacts("account", "key").ref,
          siteType: SITE_TYPES.REFABLE,
        },
      }
      const submit = vi.fn().mockResolvedValue({ facts })
      const loadOptions = vi.fn(async (fieldId, values) =>
        values.groupId === "44"
          ? nextOptions.promise
          : definition.loadOptions!(fieldId, values),
      )
      const nativeEditor = {
        ...definition,
        initialValues: {
          ...definition.initialValues,
          groupId: "43",
          modelIds: ["restricted-model"],
        },
        loadOptions,
        submit,
      }
      mockNativeResourceSession(
        vi.fn().mockResolvedValue({
          resolveDefaultScope: vi.fn().mockResolvedValue(scope),
          listScopes: vi.fn().mockResolvedValue([scope]),
          openCollection: vi.fn().mockResolvedValue({
            list: vi.fn().mockResolvedValue({ items: [facts] }),
            openEditEditor: vi.fn().mockResolvedValue(nativeEditor),
          }),
        }),
      )
      const accounts = [
        { ...createAccount("account-example"), siteType: SITE_TYPES.REFABLE },
      ]
      const Harness = () => {
        const controller = useAccountKeyResourceController({
          accounts,
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example" },
        })
        return (
          <>
            <button
              disabled={!controller.rows.length}
              onClick={() => void controller.openEdit(facts.ref)}
            >
              Open restricted key
            </button>
            <AccountKeyResourceEditorDialog
              editor={controller.editor}
              onClose={controller.closeEditor}
              onSubmit={controller.submitEditor}
              onValuesChange={controller.setEditorValues}
              onLoadOptions={controller.loadEditorOptions}
            />
          </>
        )
      }
      render(<Harness />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })
      const open = screen.getByRole("button", { name: "Open restricted key" })
      await waitFor(() => expect(open).toBeEnabled())
      await user.click(open)
      const models = await screen.findByRole("combobox", {
        name: "keyManagement:native.editor.refable.allowedModels",
      })
      await screen.findByText("Restricted model")
      await user.click(
        screen.getByRole("combobox", {
          name: /keyManagement:dialog.groupLabel/,
        }),
      )
      await user.click(screen.getByRole("option", { name: /^Next group/ }))
      await waitFor(() =>
        expect(loadOptions).toHaveBeenLastCalledWith(
          "modelIds",
          expect.objectContaining({
            groupId: "44",
            modelIds: ["restricted-model"],
          }),
          expect.anything(),
        ),
      )
      await act(async () =>
        nextOptions.resolve(
          await definition.loadOptions!("modelIds", {
            ...nativeEditor.initialValues,
            groupId: "44",
          }),
        ),
      )
      const save = screen.getByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      })
      await user.click(save)
      if (compatible) {
        expect(submit).toHaveBeenCalledWith(
          expect.objectContaining({
            groupId: "44",
            modelIds: ["restricted-model"],
          }),
          expect.anything(),
        )
      } else {
        expect(submit).not.toHaveBeenCalled()
        expect(screen.getByRole("alert")).toHaveTextContent(
          "keyManagement:native.editor.issues.unsupportedOption",
        )
        expect(screen.getByText("restricted-model")).toBeVisible()
        // An unsupported restriction stays visible until the user clears it.
        await user.click(
          screen.getByRole("button", { name: "ui:multiSelect.cancelSelected" }),
        )
        await user.click(models)
        await user.click(
          screen.getByRole("option", { name: "Replacement model" }),
        )
        await user.keyboard("{Escape}")
        await user.click(save)
        expect(submit).toHaveBeenCalledWith(
          expect.objectContaining({
            groupId: "44",
            modelIds: ["replacement-model"],
          }),
          expect.anything(),
        )
      }
    },
  )

  it.each(["throw", "wrong-action", "editable-fields"])(
    "rejects unsafe immediate-action preparation: %s",
    async (scenario) => {
      const facts = createFacts("default", "key-example")
      const scope = {
        scopeKey: "default",
        routeKey: "default",
        displayName: "Default",
        isDefault: true,
      }
      const submit = vi.fn()
      const openEditEditor =
        scenario === "throw"
          ? vi.fn().mockRejectedValue(new Error("offline"))
          : vi.fn().mockResolvedValue({
              action: scenario === "wrong-action" ? "enable" : "disable",
              fields:
                scenario === "editable-fields"
                  ? [{ fieldId: "name", type: "text" }]
                  : [],
              initialValues: {},
              validate: () => ({ valid: true }),
              submit,
            })
      mockNativeResourceSession(
        vi.fn().mockResolvedValue({
          resolveDefaultScope: vi.fn().mockResolvedValue(scope),
          listScopes: vi.fn().mockResolvedValue([scope]),
          openCollection: vi.fn().mockResolvedValue({
            list: vi.fn().mockResolvedValue({ items: [facts] }),
            openEditEditor,
          }),
        }),
      )
      const { result } = renderHook(() =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example" },
        }),
      )
      await waitFor(() => expect(result.current.rows).toHaveLength(1))
      await act(async () => result.current.openEdit(facts.ref, "disable"))
      expect(submit).not.toHaveBeenCalled()
      expect(toastErrorMock).toHaveBeenCalled()
      if (scenario !== "throw")
        expect(toastErrorMock.mock.calls.at(-1)?.[0]).toBe(
          "keyManagement:native.editor.feedback.unexpected",
        )
      expect(result.current.editor).toBeNull()
      expect(result.current.editorOpening.status).toBe("idle")
    },
  )
  it.each(["enable", "disable"] as const)(
    "executes %s directly once without opening an editor",
    async (action) => {
      const facts = createFacts("default", "key-example")
      const scope = {
        scopeKey: "default",
        routeKey: "default",
        displayName: "Default",
        isDefault: true,
      }
      const pending = deferred<any>()
      const submit = vi.fn(() => pending.promise)
      const collection = {
        list: vi.fn().mockResolvedValue({ items: [facts] }),
        openEditEditor: vi.fn().mockResolvedValue({
          action,
          fields: [],
          initialValues: {},
          validate: () => ({ valid: true }),
          submit,
        }),
      }
      mockNativeResourceSession(
        vi.fn().mockResolvedValue({
          resolveDefaultScope: vi.fn().mockResolvedValue(scope),
          listScopes: vi.fn().mockResolvedValue([scope]),
          openCollection: vi.fn().mockResolvedValue(collection),
        }),
      )
      const { result } = renderHook(() =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example" },
        }),
      )
      await waitFor(() => expect(result.current.rows).toHaveLength(1))
      let command!: Promise<void>
      act(() => {
        command = result.current.openEdit(facts.ref, action)
      })
      await waitFor(() => expect(submit).toHaveBeenCalledTimes(1))
      expect(result.current.editor).toBeNull()
      expect(result.current.editorOpening.status).toBe("idle")
      await act(async () => {
        await result.current.openEdit(facts.ref, action)
      })
      expect(submit).toHaveBeenCalledTimes(1)
      await act(async () => {
        pending.resolve({
          facts: {
            ...facts,
            status: action === "enable" ? "enabled" : "disabled",
          },
        })
        await command
      })
      expect(result.current.editor).toBeNull()
      expect(result.current.terminalCloseEditor).toBeNull()
      expect(result.current.rows[0]?.status).toBe(
        action === "enable" ? "enabled" : "disabled",
      )
    },
  )

  it.each([
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.PermissionDenied,
    ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
  ])(
    "reports immediate action failure %s without leaving a hidden editor",
    async (code) => {
      const facts = createFacts("default", "key-example")
      const scope = {
        scopeKey: "default",
        routeKey: "default",
        displayName: "Default",
        isDefault: true,
      }
      const submit = vi
        .fn()
        .mockRejectedValue(new AccountKeyResourceError({ code }))
      const collection = {
        list: vi.fn().mockResolvedValue({ items: [facts] }),
        openEditEditor: vi.fn().mockResolvedValue({
          action: "disable",
          fields: [],
          initialValues: {},
          validate: () => ({ valid: true }),
          submit,
        }),
      }
      mockNativeResourceSession(
        vi.fn().mockResolvedValue({
          resolveDefaultScope: vi.fn().mockResolvedValue(scope),
          listScopes: vi.fn().mockResolvedValue([scope]),
          openCollection: vi.fn().mockResolvedValue(collection),
        }),
      )
      const { result } = renderHook(() =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example" },
        }),
      )
      await waitFor(() => expect(result.current.rows).toHaveLength(1))
      await act(async () => {
        await result.current.openEdit(facts.ref, "disable")
      })
      expect(submit).toHaveBeenCalledTimes(1)
      expect(toastErrorMock).toHaveBeenCalled()
      expect(result.current.editor).toBeNull()
      expect(result.current.editorOpening.status).toBe("idle")
      expect(result.current.rows[0]?.status).toBe("enabled")
    },
  )

  it("opens a direct rename with its own initial values rather than an unsaved transfer-mode change", async () => {
    const facts = {
      ...createFacts("default", "7"),
      ref: {
        accountId: "account-example",
        siteType: "dahl" as const,
        scopeKey: "default",
        resourceId: "7",
      },
    }
    const scope = {
      scopeKey: "default",
      routeKey: "default",
      displayName: "Dahl",
      isDefault: true,
    }
    const editor = {
      fields: [
        {
          fieldId: fields.TransferDirection,
          type: "select",
          options: [
            { value: editActions.Allocate },
            { value: editActions.Return },
            { value: editActions.Rename },
          ],
        },
        { fieldId: fields.Name, type: "text" },
      ],
      initialValues: {
        transfer_direction: editActions.Rename,
        local_name: "Work",
      },
      validate: () => ({ valid: true }),
      submit: vi.fn(),
    }
    const list = vi.fn().mockResolvedValue({ items: [facts] })
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue({
          list,
          openEditEditor: vi.fn().mockResolvedValue(editor),
        }),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [{ ...createAccount("account-example"), siteType: "dahl" }],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example" },
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(async () =>
      result.current.openEdit(facts.ref, editActions.Rename),
    )
    expect(result.current.editor?.initialValues).toEqual({
      transfer_direction: editActions.Rename,
      local_name: "Work",
    })
    expect(result.current.editor?.values).toEqual(
      result.current.editor?.initialValues,
    )
    editor.submit.mockResolvedValue({
      facts: { ...facts, displayName: "Renamed" },
      refreshPolicy: ACCOUNT_KEY_RESOURCE_LOCAL_METADATA,
    })
    await act(async () =>
      result.current.submitEditor(result.current.editor!.editorId, {
        local_name: "Renamed",
      }),
    )
    expect(result.current.rows[0]?.displayName).toBe("Renamed")
    expect(result.current.editor).toBeNull()
    expect(result.current.isLoading).toBe(false)
    expect(list).toHaveBeenCalledTimes(1)
  })
  const recoveryScope = {
    scopeKey: "workspace-example",
    routeKey: "team",
    displayName: "Team",
    isDefault: true,
  }
  const renderRecoveryController = (session: any, onCreated?: () => void) => {
    mockNativeResourceSession(vi.fn().mockResolvedValue(session))
    return renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
        onCreated,
      }),
    )
  }
  const recoverySession = (overrides: Record<string, unknown> = {}) => ({
    resolveDefaultScope: vi.fn().mockResolvedValue(recoveryScope),
    listScopes: vi.fn().mockResolvedValue([recoveryScope]),
    openCollection: vi.fn().mockResolvedValue({
      list: vi.fn().mockResolvedValue({
        items: [createFacts(recoveryScope.scopeKey, "key-example")],
      }),
    }),
    ...overrides,
  })

  it("preselects all Qulink models only when switching providers, including back to automatic routing", async () => {
    const editor = createPointsKeyEditor(
      {
        maxPoints: 1250,
        routes: [
          { id: "a", asset: "free", public_code: "A", models: ["one", "two"] },
          { id: "b", asset: "free", public_code: "B", models: ["three"] },
        ],
      },
      { modelContext: { modelId: "one" } },
    )
    const { result } = renderRecoveryController(
      recoverySession({ openCreateEditor: vi.fn().mockResolvedValue(editor) }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(async () => result.current.openCreate())
    const id = result.current.editor!.editorId
    const change = async (pointsRoute: string, models: string[]) => {
      const values = {
        ...editor.initialValues,
        [POINTS_KEY_FIELDS.Route]: pointsRoute,
        [POINTS_KEY_FIELDS.Models]: models,
      }
      act(() => result.current.setEditorValues(id, values))
      await act(async () =>
        result.current.loadEditorOptions(id, POINTS_KEY_FIELDS.Models, values),
      )
      return result.current.editor?.values[POINTS_KEY_FIELDS.Models]
    }
    expect(await change(POINTS_KEY_STRATEGIES.Marketplace, ["one"])).toEqual([
      "one",
    ])
    expect(await change("a", [])).toEqual(["one", "two"])
    expect(await change("a", ["two"])).toEqual(["two"])
    expect(await change(POINTS_KEY_STRATEGIES.Marketplace, [])).toEqual([
      "one",
      "three",
      "two",
    ])
  })

  it("shows a validation exception without dispatching a mutation", async () => {
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn(() => {
        throw new Error("validation unavailable")
      }),
      submit: vi.fn(),
    }
    const { result } = renderRecoveryController(
      recoverySession({
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(async () => result.current.openCreate())
    await act(async () =>
      result.current.submitEditor(result.current.editor!.editorId, {}),
    )
    expect(editor.submit).not.toHaveBeenCalled()
    expect(result.current.editor?.feedback).toMatchObject({
      code: "unexpected",
    })
    act(() =>
      result.current.setEditorValues(result.current.editor!.editorId, {
        name: "Changed",
      }),
    )
    expect(result.current.editor?.feedback).toMatchObject({
      code: "unexpected",
    })
    expect(toastWarningMock).not.toHaveBeenCalled()
  })

  it.each(["delete", "revoke"] as const)(
    "retains an uncertain %s warning after reconciliation without replay",
    async (operation) => {
      const facts = {
        ...createFacts(recoveryScope.scopeKey, "key-example"),
        actions: { canUpdate: true, canDelete: true, canRevoke: true },
      }
      const mutation = vi.fn().mockRejectedValue(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
          message: "write outcome unknown",
        }),
      )
      const list = vi.fn().mockResolvedValue({ items: [facts] })
      const { result } = renderRecoveryController(
        recoverySession({
          openCollection: vi
            .fn()
            .mockResolvedValue({ list, [operation]: mutation }),
        }),
      )
      await waitFor(() => expect(result.current.rows).toHaveLength(1))
      act(() => {
        if (operation === "delete") result.current.openDelete(facts.ref)
        else result.current.openRevoke(facts.ref)
      })
      await act(async () => {
        await result.current.confirmDelete()
      })
      expect(list).toHaveBeenCalledTimes(2)
      expect(result.current.freshReadRequired).toBe(false)
      expect(toastWarningMock).toHaveBeenCalledWith(
        expect.stringContaining("write outcome unknown"),
        expect.objectContaining({ duration: Infinity }),
      )
      expect(mutation).toHaveBeenCalledTimes(1)
      expect(toastSuccessMock).not.toHaveBeenCalled()
    },
  )

  it("closing a pending detail prevents a late response reopening the detail", async () => {
    const pending = deferred<any>()
    const get = vi.fn().mockReturnValue(pending.promise)
    const facts = createFacts(recoveryScope.scopeKey, "key-example")
    const { result } = renderRecoveryController(
      recoverySession({
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [facts] }),
          get,
        }),
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    act(() => void result.current.openDetail(facts.ref))
    await waitFor(() => expect(get).toHaveBeenCalledOnce())
    act(() => result.current.closeDetail())
    expect(result.current.isDetailLoading).toBe(false)
    await act(async () => pending.resolve(facts))
    expect(result.current.detail).toBeNull()
    expect(result.current.detailFailure).toBeNull()
  })

  it("reports validation issues without submitting or closing the editor", async () => {
    const issues = [{ fieldId: "name", code: "required" }]
    const submit = vi.fn()
    const { result } = renderRecoveryController(
      recoverySession({
        openCreateEditor: vi.fn().mockResolvedValue({
          fields: [],
          initialValues: {},
          validate: () => ({ valid: false, issues }),
          resolveDestinationScopeKey: () => recoveryScope.scopeKey,
          submit,
        }),
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(async () => result.current.openCreate())
    const editorId = result.current.editor!.editorId
    await act(async () => result.current.submitEditor(editorId, {}))
    expect(result.current.editor).toMatchObject({
      editorId,
      feedback: { code: "validation_failed", fieldIssues: issues },
    })
    expect(submit).not.toHaveBeenCalled()
  })

  it("clears corrected native field errors while preserving untouched validation errors", async () => {
    const definition = createPmplanKeyEditor(["model-a"])
    const invalid = {
      expiry: "custom",
      expiresAt: "2001-01-01T00:00",
      models: ["invalid"],
    }
    const submit = vi.fn().mockResolvedValue({
      facts: createFacts(recoveryScope.scopeKey, "key-created"),
    })
    const { result } = renderRecoveryController(
      recoverySession({
        openCreateEditor: vi.fn().mockResolvedValue({
          ...definition,
          initialValues: invalid,
          resolveDestinationScopeKey: () => recoveryScope.scopeKey,
          submit,
        }),
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(async () => result.current.openCreate())
    const editorId = result.current.editor!.editorId
    await act(async () => result.current.submitEditor(editorId, invalid))
    expect(result.current.editor?.feedback?.fieldIssues).toEqual([
      { fieldId: "expiresAt", code: "invalid_value" },
      { fieldId: "models", code: "unsupported_option" },
    ])
    const corrected = {
      ...invalid,
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    }
    act(() => result.current.setEditorValues(editorId - 1, corrected))
    expect(result.current.editor?.values).toEqual(invalid)
    expect(result.current.editor?.feedback?.fieldIssues).toHaveLength(2)
    act(() => result.current.setEditorValues(editorId, corrected))
    expect(result.current.editor?.feedback?.fieldIssues).toEqual([
      { fieldId: "models", code: "unsupported_option" },
    ])
    act(() =>
      result.current.setEditorValues(editorId, { ...corrected, models: [] }),
    )
    expect(result.current.editor?.feedback).toBeNull()
    expect(submit).not.toHaveBeenCalled()
    await act(async () =>
      result.current.submitEditor(editorId, { ...corrected, models: [] }),
    )
    expect(submit).toHaveBeenCalledOnce()
  })

  it.each(["partial", "rejected"])(
    "retains loaded keys when scope retry is %s",
    async (outcome) => {
      const failure = { code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable }
      const refreshScopeInventory =
        outcome === "partial"
          ? vi.fn().mockResolvedValue({ scopes: [], partialFailure: failure })
          : vi.fn().mockRejectedValue(new AccountKeyResourceError(failure))
      const { result } = renderRecoveryController(
        recoverySession({ refreshScopeInventory }),
      )
      await waitFor(() => expect(result.current.rows).toHaveLength(1))
      await act(async () =>
        expect(result.current.retryScopeInventory()).resolves.toBe(false),
      )
      expect(result.current.rows).toHaveLength(1)
      expect(result.current.selectedScope).toEqual(recoveryScope)
      expect(result.current.scopeInventoryFailure).toEqual(failure)
      expect(result.current.isScopeInventoryLoading).toBe(false)
    },
  )

  it("retains the selected scope when recovered discovery omits it", async () => {
    const other = {
      scopeKey: "other",
      routeKey: "other",
      displayName: "Other",
      isDefault: false,
    }
    const { result } = renderRecoveryController(
      recoverySession({
        refreshScopeInventory: vi.fn().mockResolvedValue({ scopes: [other] }),
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(async () =>
      expect(result.current.retryScopeInventory()).resolves.toBe(true),
    )
    expect(result.current.selectedScope).toEqual(recoveryScope)
    expect(result.current.scopes).toEqual([recoveryScope, other])
    expect(result.current.scopeInventoryFailure).toBeNull()
  })

  it("cancels a deletion confirmation without sending a deletion", async () => {
    const facts = createFacts(recoveryScope.scopeKey, "key-example")
    const deleteKey = vi.fn()
    const { result } = renderRecoveryController(
      recoverySession({
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [facts] }),
          delete: deleteKey,
        }),
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    act(() => result.current.openDelete(facts.ref))
    expect(result.current.deleteState).toMatchObject({
      isOpen: true,
      ref: facts.ref,
    })
    act(() => result.current.cancelDelete())
    expect(result.current.deleteState).toMatchObject({
      isOpen: false,
      ref: null,
    })
    expect(deleteKey).not.toHaveBeenCalled()
    await act(async () =>
      expect(result.current.retryScopeInventory()).resolves.toBe(false),
    )
  })

  it("does not replay a successful creation when the consumer handoff rejects", async () => {
    const facts = createFacts(recoveryScope.scopeKey, "key-created")
    const submit = vi.fn().mockResolvedValue({ facts })
    const onCreated = vi.fn().mockRejectedValue(new Error("handoff failed"))
    const session = recoverySession({
      openCreateEditor: vi.fn().mockResolvedValue({
        fields: [],
        initialValues: {},
        validate: () => ({ valid: true }),
        resolveDestinationScopeKey: () => recoveryScope.scopeKey,
        submit,
      }),
    })
    const { result } = renderRecoveryController(session, onCreated)
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(async () => result.current.openCreate())
    const editorId = result.current.editor!.editorId
    await act(async () => result.current.submitEditor(editorId, {}))
    expect(onCreated).toHaveBeenCalledOnce()
    expect(submit).toHaveBeenCalledOnce()
    expect(result.current.editor).toBeNull()
    expect(session.openCollection).toHaveBeenCalledTimes(1)
    await act(async () => result.current.submitEditor(editorId, {}))
    expect(submit).toHaveBeenCalledOnce()
  })

  it("does not load options for an editor that was already closed", async () => {
    const loadOptions = vi.fn().mockResolvedValue([])
    const { result } = renderRecoveryController(
      recoverySession({
        openCreateEditor: vi.fn().mockResolvedValue({
          fields: [],
          initialValues: {},
          validate: () => ({ valid: true }),
          resolveDestinationScopeKey: () => recoveryScope.scopeKey,
          submit: vi.fn(),
          loadOptions,
        }),
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(async () => result.current.openCreate())
    const editorId = result.current.editor!.editorId
    act(() => result.current.closeEditor(editorId))
    await act(async () => result.current.loadEditorOptions(editorId, "group"))
    expect(loadOptions).not.toHaveBeenCalled()
    expect(result.current.editor).toBeNull()
    act(() =>
      result.current.retryEditorOpening(result.current.editorOpening.attemptId),
    )
    expect(result.current.editorOpening.status).toBe("idle")
  })

  it("loads a selected account when it arrives after the route and reports an empty refresh accurately", async () => {
    const session = recoverySession()
    const open = vi.fn().mockResolvedValue(session)
    mockNativeResourceSession(open)
    const { result, rerender } = renderHook(
      ({ accounts }) =>
        useAccountKeyResourceController({
          accounts,
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace: "team" },
        }),
      { initialProps: { accounts: [] as ReturnType<typeof createAccount>[] } },
    )
    await act(async () => expect(result.current.refresh()).resolves.toBe(false))
    expect(open).not.toHaveBeenCalled()
    expect(trackCompleteMock).toHaveBeenCalledWith(
      "failure",
      expect.objectContaining({
        insights: expect.objectContaining({ selectedCount: 0 }),
      }),
    )
    rerender({ accounts: [createAccount("account-example")] })
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    expect(result.current.selectedScope).toEqual(recoveryScope)
  })

  it("keeps sibling keys unchanged when the edited key is accepted without a refresh", async () => {
    const facts = createFacts(recoveryScope.scopeKey, "key-example")
    const sibling = createFacts(recoveryScope.scopeKey, "key-sibling")
    const updated = { ...facts, displayName: "Updated" }
    const refresh = deferred<any>()
    const list = vi
      .fn()
      .mockResolvedValueOnce({ items: [facts, sibling] })
      .mockReturnValueOnce(refresh.promise)
    const { result } = renderRecoveryController(
      recoverySession({
        openCollection: vi.fn().mockResolvedValue({
          list,
          openEditEditor: vi.fn().mockResolvedValue({
            fields: [],
            initialValues: {},
            validate: () => ({ valid: true }),
            submit: vi.fn().mockResolvedValue({ facts: updated }),
          }),
        }),
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(2))
    await act(async () => result.current.openEdit(facts.ref))
    act(
      () =>
        void result.current.submitEditor(result.current.editor!.editorId, {}),
    )
    await waitFor(() => expect(result.current.editor).toBeNull())
    expect(list).toHaveBeenCalledOnce()
    expect(result.current.rows).toEqual([updated, sibling])
    await act(async () => refresh.resolve({ items: [updated, sibling] }))
    expect(list).toHaveBeenCalledOnce()
    expect(result.current.rows).toEqual([updated, sibling])
  })

  it("ignores combined inventory results after its account selection is replaced", async () => {
    const pending = deferred<any>()
    const resolveDefaultScope = vi.fn().mockReturnValue(pending.promise)
    mockNativeResourceSession(
      vi.fn().mockResolvedValue(recoverySession({ resolveDefaultScope })),
    )
    const { result, rerender } = renderHook(
      ({ selectedAccount }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount,
        }),
      {
        initialProps: {
          selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE as string,
        },
      },
    )
    await waitFor(() => expect(resolveDefaultScope).toHaveBeenCalledOnce())
    rerender({ selectedAccount: "missing-account" })
    await act(async () => pending.resolve(recoveryScope))
    expect(result.current.rows).toEqual([])
    expect(result.current.failures).toEqual({})
    expect(result.current.mode).toBe(controllerModes.Single)
  })

  it("rejects a post-create refresh into a workspace removed from discovery", async () => {
    const destination = {
      ...recoveryScope,
      scopeKey: "other",
      routeKey: "other",
      isDefault: false,
    }
    const listScopes = vi
      .fn()
      .mockResolvedValueOnce([recoveryScope, destination])
      .mockResolvedValue([recoveryScope])
    const submit = vi.fn().mockResolvedValue({
      facts: createFacts(destination.scopeKey, "key-created"),
    })
    const session = recoverySession({
      listScopes,
      openCreateEditor: vi.fn().mockResolvedValue({
        fields: [],
        initialValues: {},
        validate: () => ({ valid: true }),
        resolveDestinationScopeKey: () => destination.scopeKey,
        submit,
      }),
    })
    const { result } = renderRecoveryController(session)
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(async () => result.current.openCreate())
    const editorId = result.current.editor!.editorId
    await act(async () => result.current.submitEditor(editorId, {}))
    expect(result.current.failures["account-example"]).toMatchObject({
      code: "validation_failed",
    })
    expect(session.openCollection).toHaveBeenCalledOnce()
    await act(async () => result.current.submitEditor(editorId, {}))
    expect(submit).toHaveBeenCalledOnce()
  })

  it("keeps a one-time secret when another account is added without changing its route", async () => {
    const facts = createFacts(recoveryScope.scopeKey, "key-created")
    const createdSecret = {
      correlation: {
        kind: correlationKinds.AccountKeyResource,
        ref: facts.ref,
      },
      displayName: "Created",
      secret: "one-time-key",
      secretAvailability: "create-response-only",
      credential: {},
    }
    const session = recoverySession({
      openCreateEditor: vi.fn().mockResolvedValue({
        fields: [],
        initialValues: {},
        validate: () => ({ valid: true }),
        resolveDestinationScopeKey: () => recoveryScope.scopeKey,
        submit: vi.fn().mockResolvedValue({ facts, createdSecret }),
      }),
    })
    const open = vi.fn().mockResolvedValue(session)
    mockNativeResourceSession(open)
    const account = createAccount("account-example")
    const { result, rerender } = renderHook(
      ({ accounts }) =>
        useAccountKeyResourceController({
          accounts,
          selectedAccount: account.id,
          routeParams: { accountId: account.id, workspace: "team" },
        }),
      { initialProps: { accounts: [account] } },
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(async () => result.current.openCreate())
    await act(async () =>
      result.current.submitEditor(result.current.editor!.editorId, {}),
    )
    const previousCalls = open.mock.calls.length
    rerender({ accounts: [account, createAccount("unrelated")] })
    expect(result.current.createdSecret).toEqual(createdSecret)
    expect(open).toHaveBeenCalledTimes(previousCalls)
  })

  beforeEach(() => {
    createDisplayAccountApiContextMock.mockReset()
    startProductAnalyticsActionMock.mockReset()
    trackCompleteMock.mockReset()
    toastSuccessMock.mockReset()
    toastWarningMock.mockReset()
    startProductAnalyticsActionMock.mockReturnValue({
      complete: trackCompleteMock,
    })
  })

  it.each([controllerModes.Single, controllerModes.All] as const)(
    "recovers %s inventory through an explicit refresh when automatic fallback is denied",
    async (mode) => {
      const account = createAccount("account-example")
      const scope = {
        scopeKey: "workspace-example",
        routeKey: "team",
        displayName: "Team",
        isDefault: true,
      }
      const facts = createFacts(scope.scopeKey, "key-example")
      const open = vi.fn(async ({ request }) => {
        if (request.protectionBypassExecution?.kind !== "user_command") {
          throw new AccountKeyResourceError({
            code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.AuthenticationFailed,
          })
        }
        return {
          resolveDefaultScope: vi.fn().mockResolvedValue(scope),
          listScopes: vi.fn().mockResolvedValue([scope]),
          openCollection: vi.fn().mockResolvedValue({
            list: vi.fn().mockResolvedValue({ items: [facts] }),
          }),
        }
      })
      mockNativeResourceSession(open)
      const { result } = renderHook(() =>
        useAccountKeyResourceController({
          accounts: [account],
          selectedAccount:
            mode === controllerModes.Single
              ? account.id
              : KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
        }),
      )

      await waitFor(() => expect(result.current.isLoading).toBe(false))
      expect(result.current.rows).toEqual([])
      expect(result.current.failures[account.id]).toBeDefined()
      expect(
        atIndex(open.mock.calls, 0)[0].request.protectionBypassExecution,
      ).toEqual({
        version: 2,
        kind: "automatic",
        feature: "key_management",
        trigger: "ui_lifecycle",
        surface: "options",
      })

      await act(async () => {
        await result.current.refresh()
      })

      expect(result.current.rows).toEqual([facts])
      expect(result.current.failures).toEqual({})
      expect(open.mock.lastCall?.[0].request.protectionBypassExecution).toEqual(
        {
          version: 2,
          kind: "user_command",
          command: "manage_api_keys",
          surface: "options",
        },
      )
    },
  )

  it("tracks a native refresh with controlled insights only", async () => {
    startProductAnalyticsActionMock.mockReturnValue({
      complete: trackCompleteMock,
    })
    const account = {
      ...createAccount("account-raw-example"),
      name: "Account Raw Name",
      siteType: "openrouter",
    }
    const scope = {
      scopeKey: "workspace-raw-id",
      routeKey: "team",
      displayName: "Workspace Raw Name",
      isDefault: true,
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi.fn(),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [account],
        selectedAccount: account.id,
        routeParams: { accountId: account.id, workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.isLoading).toBe(false))
    await act(async () => {
      await result.current.refresh()
    })

    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.RefreshAccountTokens,
      }),
    )
    expect(trackCompleteMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({ insights: expect.any(Object) }),
    )
    const calls = JSON.stringify([
      startProductAnalyticsActionMock.mock.calls,
      trackCompleteMock.mock.calls,
    ])
    for (const value of [
      "account-raw-example",
      "workspace-raw-id",
      "Account Raw Name",
      "Workspace Raw Name",
      "hash-example",
      "secret-example",
      "limit-example",
      "upstream message",
    ]) {
      expect(calls).not.toContain(value)
    }
  })

  it("falls back from an invalid workspace route without opening the stale scope", async () => {
    const openCollection = vi.fn().mockResolvedValue({
      list: vi.fn().mockResolvedValue({
        items: [createFacts("workspace-default-id", "key-example")],
      }),
    })
    const session = {
      resolveDefaultScope: vi.fn().mockResolvedValue({
        scopeKey: "workspace-default-id",
        routeKey: "team",
        displayName: "Team",
        isDefault: true,
      }),
      listScopes: vi.fn().mockResolvedValue([
        {
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        },
      ]),
      openCollection,
      openCreateEditor: vi.fn(),
    }
    const open = vi.fn().mockResolvedValue(session)
    const replaceRoute = vi.fn()
    mockNativeResourceSession(open)

    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "stale" },
        replaceRoute,
      }),
    )

    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    expect(openCollection).toHaveBeenCalledWith("workspace-default-id", {
      signal: expect.any(AbortSignal),
    })
    expect(openCollection).not.toHaveBeenCalledWith("stale", expect.anything())
    expect(replaceRoute).toHaveBeenCalledWith({
      accountId: "account-example",
      workspace: "team",
    })
    expect(result.current.notice?.kind).toBe("workspace-fallback")
  })

  it("keeps default-scope rows usable while retrying a partial workspace inventory", async () => {
    const defaultScope = {
      scopeKey: "workspace-default-id",
      routeKey: "default",
      displayName: "Default workspace",
      isDefault: true,
    }
    const teamScope = {
      scopeKey: "workspace-team-id",
      routeKey: "team",
      displayName: "Team workspace",
      secondaryLabel: "team",
      isDefault: false,
    }
    const renamedScope = { ...defaultScope, displayName: "Renamed scope" }
    const facts = createFacts(defaultScope.scopeKey, "key-example")
    const list = vi.fn().mockResolvedValue({ items: [facts] })
    const session = {
      resolveDefaultScope: vi.fn().mockResolvedValue(defaultScope),
      listScopes: vi.fn().mockResolvedValue([defaultScope]),
      listScopeInventory: vi.fn().mockResolvedValue({
        scopes: [defaultScope],
        partialFailure: {
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
          message: "Controlled workspace inventory failure",
        },
      }),
      refreshScopeInventory: vi.fn().mockResolvedValue({
        scopes: [renamedScope, teamScope],
      }),
      openCollection: vi.fn().mockResolvedValue({ list }),
      openCreateEditor: vi.fn(),
    }
    mockNativeResourceSession(vi.fn().mockResolvedValue(session))

    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: {
          accountId: "account-example",
          workspace: defaultScope.routeKey,
        },
      }),
    )

    await waitFor(() => expect(result.current.rows).toEqual([facts]))
    expect((result.current as any).scopeInventoryFailure).toMatchObject({
      code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
    })
    expect(result.current.failures).toEqual({})
    expect(result.current.scopes).toEqual([defaultScope])
    expect(result.current.getResourceScope(facts.ref)).toEqual(defaultScope)

    await act(async () => {
      await (result.current as any).retryScopeInventory()
    })

    expect(session.refreshScopeInventory).toHaveBeenCalledOnce()
    expect(result.current.scopes).toEqual([renamedScope, teamScope])
    expect(result.current.getResourceScope(facts.ref)).toEqual(renamedScope)
    expect((result.current as any).scopeInventoryFailure).toBeNull()
    expect(result.current.rows).toEqual([facts])
    expect(list).toHaveBeenCalledOnce()
    expect(session.openCollection).toHaveBeenCalledOnce()
  })

  it("ignores a late workspace-inventory retry after the account session changes", async () => {
    const retry = deferred<any>()
    const firstScope = {
      scopeKey: "workspace-first-id",
      routeKey: "first",
      displayName: "First workspace",
      isDefault: true,
    }
    const secondScope = {
      scopeKey: "workspace-second-id",
      routeKey: "second",
      displayName: "Second workspace",
      isDefault: true,
    }
    const staleScope = {
      scopeKey: "workspace-stale-id",
      routeKey: "stale",
      displayName: "Stale workspace",
      isDefault: false,
    }
    const firstSession = {
      resolveDefaultScope: vi.fn().mockResolvedValue(firstScope),
      listScopes: vi.fn().mockResolvedValue([firstScope]),
      listScopeInventory: vi.fn().mockResolvedValue({
        scopes: [firstScope],
        partialFailure: {
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
        },
      }),
      refreshScopeInventory: vi.fn(() => retry.promise),
      openCollection: vi.fn().mockResolvedValue({
        list: vi.fn().mockResolvedValue({ items: [] }),
      }),
      openCreateEditor: vi.fn(),
    }
    const secondSession = {
      resolveDefaultScope: vi.fn().mockResolvedValue(secondScope),
      listScopes: vi.fn().mockResolvedValue([secondScope]),
      listScopeInventory: vi.fn().mockResolvedValue({ scopes: [secondScope] }),
      refreshScopeInventory: vi.fn(),
      openCollection: vi.fn().mockResolvedValue({
        list: vi.fn().mockResolvedValue({ items: [] }),
      }),
      openCreateEditor: vi.fn(),
    }
    mockNativeResourceSession(
      vi.fn((input: { account: { id: string } }) =>
        Promise.resolve(
          input.account.id === "account-one" ? firstSession : secondSession,
        ),
      ),
    )
    const accounts = [
      createAccount("account-one"),
      createAccount("account-two"),
    ]
    const { result, rerender } = renderHook(
      ({ selectedAccount, workspace }) =>
        useAccountKeyResourceController({
          accounts,
          selectedAccount,
          routeParams: { accountId: selectedAccount, workspace },
        }),
      { initialProps: { selectedAccount: "account-one", workspace: "first" } },
    )

    await waitFor(() =>
      expect(result.current.selectedScope).toEqual(firstScope),
    )
    act(() => {
      void (result.current as any).retryScopeInventory()
    })
    await waitFor(() =>
      expect(firstSession.refreshScopeInventory).toHaveBeenCalledOnce(),
    )

    rerender({ selectedAccount: "account-two", workspace: "second" })
    await waitFor(() =>
      expect(result.current.selectedScope).toEqual(secondScope),
    )
    await act(async () => retry.resolve({ scopes: [firstScope, staleScope] }))

    expect(result.current.selectedScope).toEqual(secondScope)
    expect(result.current.scopes).toEqual([secondScope])
    expect((result.current as any).scopeInventoryFailure).toBeNull()
  })

  it("rejects an unauthorized route scope when it names a different account", async () => {
    const openCollection = vi.fn().mockResolvedValue({
      list: vi.fn().mockResolvedValue({ items: [] }),
    })
    const replaceRoute = vi.fn()
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "default",
          displayName: "Default",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([
          {
            scopeKey: "workspace-unauthorized-id",
            routeKey: "unauthorized",
            displayName: "Unauthorized",
            isDefault: false,
          },
        ]),
        openCollection,
        openCreateEditor: vi.fn(),
      }),
    )

    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: {
          accountId: "another-account",
          workspace: "unauthorized",
        },
        replaceRoute,
      }),
    )

    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(openCollection).toHaveBeenCalledWith("workspace-default-id", {
      signal: expect.any(AbortSignal),
    })
    expect(openCollection).not.toHaveBeenCalledWith(
      "workspace-unauthorized-id",
      expect.anything(),
    )
    expect(replaceRoute).toHaveBeenCalledWith({
      accountId: "account-example",
      workspace: "default",
    })
    expect(result.current.notice?.kind).toBe("workspace-fallback")
  })

  it("canonicalizes a missing workspace without reporting a fallback", async () => {
    const scope = {
      scopeKey: "workspace-default-id",
      routeKey: "default",
      displayName: "Default",
      isDefault: true,
    }
    const replaceRoute = vi.fn()
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi.fn(),
      }),
    )

    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example" },
        replaceRoute,
      }),
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scope))
    expect(replaceRoute).toHaveBeenCalledWith({
      accountId: "account-example",
      workspace: "default",
    })
    expect(result.current.notice).toBeNull()
  })

  it("reloads and canonicalizes when only the route account id changes", async () => {
    const openCollection = vi.fn().mockResolvedValue({
      list: vi.fn().mockResolvedValue({ items: [] }),
    })
    const open = vi.fn().mockResolvedValue({
      resolveDefaultScope: vi.fn().mockResolvedValue({
        scopeKey: "workspace-default-id",
        routeKey: "team",
        displayName: "Team",
        isDefault: true,
      }),
      listScopes: vi.fn().mockResolvedValue([]),
      openCollection,
      openCreateEditor: vi.fn(),
    })
    const replaceRoute = vi.fn()
    mockNativeResourceSession(open)
    const { rerender } = renderHook(
      ({ routeAccountId }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: routeAccountId, workspace: "team" },
          replaceRoute,
        }),
      { initialProps: { routeAccountId: "account-example" } },
    )

    await waitFor(() => expect(openCollection).toHaveBeenCalledTimes(1))
    expect(replaceRoute).not.toHaveBeenCalled()

    rerender({ routeAccountId: "stale-account" })

    await waitFor(() => expect(openCollection).toHaveBeenCalledTimes(2))
    expect(open).toHaveBeenCalledTimes(2)
    expect(replaceRoute).toHaveBeenCalledWith({
      accountId: "account-example",
      workspace: "team",
    })
  })

  it("rebuilds and aborts when request context changes for the same account identity", async () => {
    const firstList = deferred<any>()
    const scope = {
      scopeKey: "workspace-default-id",
      routeKey: "team",
      displayName: "Team",
      isDefault: true,
    }
    const open = vi
      .fn()
      .mockResolvedValueOnce({
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn(() => firstList.promise),
        }),
        openCreateEditor: vi.fn(),
      })
      .mockResolvedValueOnce({
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({
            items: [createFacts(scope.scopeKey, "key-current")],
          }),
        }),
        openCreateEditor: vi.fn(),
      })
    mockNativeResourceSession(open)
    const firstAccount = {
      ...createAccount("account-example"),
      baseUrl: "https://first.example.invalid",
      authType: "access_token",
      userId: "user-first",
      token: "secret-first",
    }
    const secondAccount = {
      ...firstAccount,
      baseUrl: "https://second.example.invalid",
      userId: "user-second",
      token: "secret-second",
      cookieAuthSessionCookie: "secret-cookie-second",
    }
    const { result, rerender } = renderHook(
      ({ account }) =>
        useAccountKeyResourceController({
          accounts: [account as any],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace: "team" },
        }),
      { initialProps: { account: firstAccount } },
    )
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1))
    const firstSignal = open.mock.calls[0]?.[1]?.signal as
      AbortSignal | undefined

    rerender({ account: secondAccount })

    await waitFor(() => expect(open).toHaveBeenCalledTimes(2))
    await waitFor(() =>
      expect(result.current.rows.map((row) => row.ref.resourceId)).toEqual([
        "key-current",
      ]),
    )
    expect(firstSignal?.aborted).toBe(true)
    expect(createDisplayAccountApiContextMock.mock.lastCall?.[0]).toMatchObject(
      {
        id: "account-example",
        siteType: "openrouter",
        baseUrl: "https://second.example.invalid",
        authType: "access_token",
        userId: "user-second",
      },
    )
    await act(async () => firstList.resolve({ items: [] }))
    expect(result.current.rows[0]?.ref.resourceId).toBe("key-current")
  })

  it("defers a same-route context reload until a created secret closes", async () => {
    const staleList = deferred<any>()
    const currentList = deferred<any>()
    const scope = {
      scopeKey: "workspace-default-id",
      routeKey: "team",
      displayName: "Team",
      isDefault: true,
    }
    const initialFacts = createFacts(scope.scopeKey, "key-initial")
    const staleFacts = createFacts(scope.scopeKey, "key-stale")
    const currentFacts = createFacts(scope.scopeKey, "key-current")
    const createdSecret = {
      correlation: {
        kind: correlationKinds.AccountKeyResource,
        ref: initialFacts.ref,
      },
      displayName: "Created key",
      secret: "one-time-secret-example",
      secretAvailability: "create-response-only" as const,
      credential: {},
    }
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => scope.scopeKey,
      submit: vi.fn().mockResolvedValue({
        facts: null,
        createdSecret,
      }),
    }
    const initialCollection = {
      list: vi.fn().mockResolvedValue({ items: [initialFacts] }),
      get: vi.fn(),
      openEditEditor: vi.fn(),
      delete: vi.fn(),
    }
    const staleCollection = {
      list: vi.fn(() => staleList.promise),
      get: vi.fn(),
      openEditEditor: vi.fn(),
      delete: vi.fn(),
    }
    const currentCollection = {
      list: vi.fn(() => currentList.promise),
      get: vi.fn(),
      openEditEditor: vi.fn(),
      delete: vi.fn(),
    }
    const createSession = (collection: typeof initialCollection) => ({
      resolveDefaultScope: vi.fn().mockResolvedValue(scope),
      listScopes: vi.fn().mockResolvedValue([scope]),
      openCollection: vi.fn().mockResolvedValue(collection),
      openCreateEditor: vi.fn().mockResolvedValue(editor),
    })
    const open = vi.fn(async ({ request }) =>
      createSession(
        request.baseUrl === "https://second.example.invalid"
          ? currentCollection
          : editor.submit.mock.calls.length
            ? staleCollection
            : initialCollection,
      ),
    )
    createDisplayAccountApiContextMock.mockImplementation((account) => ({
      accountKeyResources: { open },
      request: { baseUrl: account.baseUrl },
    }))
    const firstAccount = {
      ...createAccount("account-example"),
      baseUrl: "https://first.example.invalid",
      authType: "access_token",
      userId: "user-first",
      token: "secret-first",
    }
    const secondAccount = {
      ...firstAccount,
      baseUrl: "https://second.example.invalid",
      userId: "user-second",
      token: "secret-second",
    }
    const { result, rerender } = renderHook(
      ({ account }) =>
        useAccountKeyResourceController({
          accounts: [account],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace: "team" },
        }),
      { initialProps: { account: firstAccount } },
    )

    await waitFor(() => expect(result.current.rows).toEqual([initialFacts]))
    await act(async () => result.current.openCreate())
    act(() => {
      void result.current.submitEditor(result.current.editor!.editorId, {})
    })
    await waitFor(() => expect(staleCollection.list).toHaveBeenCalledOnce())
    expect(result.current.createdSecret).toBe(createdSecret)
    const opensBeforeContextChange = open.mock.calls.length

    rerender({ account: secondAccount })

    await waitFor(() =>
      expect(result.current.createdSecret).toBe(createdSecret),
    )
    expect(open).toHaveBeenCalledTimes(opensBeforeContextChange)
    expect(result.current.openDelete(initialFacts.ref)).toBe(false)

    act(() => {
      result.current.closeCreatedSecret()
      void result.current.openDetail(initialFacts.ref)
      expect(result.current.openDelete(initialFacts.ref)).toBe(false)
    })

    await waitFor(() =>
      expect(open).toHaveBeenCalledTimes(opensBeforeContextChange + 1),
    )
    await waitFor(() => expect(currentCollection.list).toHaveBeenCalledOnce())
    expect(initialCollection.get).not.toHaveBeenCalled()
    expect(result.current.isLoading).toBe(true)
    expect(createDisplayAccountApiContextMock.mock.lastCall?.[0]).toMatchObject(
      {
        baseUrl: "https://second.example.invalid",
        authType: "access_token",
        userId: "user-second",
        token: "secret-second",
      },
    )

    await act(async () => currentList.resolve({ items: [currentFacts] }))
    await waitFor(() => expect(result.current.rows).toEqual([currentFacts]))
    await act(async () => staleList.resolve({ items: [staleFacts] }))
    expect(result.current.rows).toEqual([currentFacts])
    expect(open).toHaveBeenCalledTimes(opensBeforeContextChange + 1)
  })

  it("aborts an obsolete workspace list and ignores its late rows", async () => {
    const firstList = deferred<any>()
    const firstCollection = {
      list: vi.fn((..._args: unknown[]) => firstList.promise),
    }
    const secondCollection = {
      list: vi.fn().mockResolvedValue({
        items: [createFacts("workspace-second-id", "key-second")],
      }),
    }
    const scopes = [
      {
        scopeKey: "workspace-default-id",
        routeKey: "team",
        displayName: "Team",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const session = {
      resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
      listScopes: vi.fn().mockResolvedValue(scopes),
      openCollection: vi.fn((scopeKey: string) =>
        Promise.resolve(
          scopeKey === "workspace-default-id"
            ? firstCollection
            : secondCollection,
        ),
      ),
      openCreateEditor: vi.fn(),
    }
    mockNativeResourceSession(vi.fn().mockResolvedValue(session))

    const { result, rerender } = renderHook(
      ({ workspace }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace },
        }),
      { initialProps: { workspace: "team" } },
    )

    await waitFor(() => expect(firstCollection.list).toHaveBeenCalledTimes(1))
    const firstSignal = (
      firstCollection.list.mock.calls[0]?.[1] as
        { signal?: AbortSignal } | undefined
    )?.signal
    rerender({ workspace: "second" })
    await waitFor(() => expect(secondCollection.list).toHaveBeenCalledTimes(1))
    expect(firstSignal?.aborted).toBe(true)

    await act(async () => {
      firstList.resolve({
        items: [createFacts("workspace-default-id", "late-key")],
      })
    })

    await waitFor(() =>
      expect(result.current.rows.map((row) => row.ref.resourceId)).toEqual([
        "key-second",
      ]),
    )
  })

  it("rehydrates an OpenRouter create editor for the selected workspace", async () => {
    const field = OPENROUTER_KEY_FIELD_IDS
    const previousOptions = deferred<any>()
    const nextOptions = deferred<any>()
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const fields = [
      {
        fieldId: field.Name,
        type: "text" as const,
        required: true,
      },
      {
        fieldId: field.Workspace,
        type: "select" as const,
        required: true,
        options: scopes.map((scope) => ({ value: scope.scopeKey })),
      },
      {
        fieldId: field.Creator,
        type: "select" as const,
        nullable: true,
        options: [],
        optionLoader: { dependsOn: [field.Workspace] },
      },
    ]
    const firstEditor = {
      fields,
      initialValues: {
        [field.Name]: "",
        [field.Workspace]: "workspace-first-id",
        [field.Creator]: null,
      },
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-first-id",
      loadOptions: vi.fn(() => previousOptions.promise),
      submit: vi.fn(),
    }
    const secondSubmit = vi.fn().mockResolvedValue({
      facts: createFacts("workspace-second-id", "key-second"),
    })
    const secondEditor = {
      fields,
      initialValues: {
        [field.Name]: "",
        [field.Workspace]: "workspace-second-id",
        [field.Creator]: null,
      },
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-second-id",
      loadOptions: vi.fn(() => nextOptions.promise),
      submit: secondSubmit,
    }
    const replaceRoute = vi.fn()
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi
          .fn()
          .mockResolvedValueOnce(firstEditor)
          .mockResolvedValueOnce(secondEditor),
      }),
    )
    const { result, rerender } = renderHook(
      ({ workspace }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace },
          replaceRoute,
        }),
      { initialProps: { workspace: "first" } },
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scopes[0]))
    await act(async () => result.current.openCreate())
    const firstEditorId = result.current.editor!.editorId
    act(() =>
      result.current.setEditorValues(result.current.editor!.editorId, {
        [field.Name]: "User key name",
        [field.Workspace]: "workspace-first-id",
        [field.Creator]: "member-first",
      }),
    )
    act(() => {
      void result.current.loadEditorOptions(
        result.current.editor!.editorId,
        field.Creator,
      )
    })
    await waitFor(() =>
      expect(firstEditor.loadOptions).toHaveBeenCalledTimes(1),
    )
    const firstSignal = (
      firstEditor.loadOptions.mock.calls[0] as unknown as
        [unknown, unknown, { signal?: AbortSignal }] | undefined
    )?.[2]?.signal
    expect(result.current.selectScope(scopes[1]!.scopeKey)).toBe(true)
    expect(replaceRoute).toHaveBeenCalledWith({
      accountId: "account-example",
      workspace: "second",
    })

    rerender({ workspace: "second" })
    await waitFor(() =>
      expect(result.current.selectedScope?.scopeKey).toBe(
        "workspace-second-id",
      ),
    )
    await waitFor(() =>
      expect(result.current.editor?.editorId).not.toBe(firstEditorId),
    )
    // The keyed dialog owns dependent option loading after rehydration. The
    // controller only exposes the rehydrated editor session.
    expect(secondEditor.loadOptions).not.toHaveBeenCalled()
    act(() => {
      void result.current.loadEditorOptions(
        result.current.editor!.editorId,
        field.Creator,
      )
    })
    await waitFor(() => expect(secondEditor.loadOptions).toHaveBeenCalledOnce())
    expect(secondEditor.loadOptions).toHaveBeenCalledWith(
      field.Creator,
      {
        [field.Name]: "User key name",
        [field.Workspace]: "workspace-second-id",
        [field.Creator]: null,
      },
      { signal: expect.any(AbortSignal) },
    )
    expect(firstSignal?.aborted).toBe(true)
    expect(result.current.editor?.mode).toBe(editorModes.Create)
    nextOptions.resolve([{ value: "member-second" }])
    await waitFor(() =>
      expect(result.current.editor?.optionsByField[field.Creator]).toEqual([
        { value: "member-second" },
      ]),
    )
    expect(result.current.editor?.values).toEqual({
      [field.Name]: "User key name",
      [field.Workspace]: "workspace-second-id",
      [field.Creator]: null,
    })

    await act(async () => previousOptions.resolve([{ value: "member-first" }]))
    expect(result.current.editor?.optionsByField[field.Creator]).toEqual([
      { value: "member-second" },
    ])
    expect(result.current.editor?.values[field.Creator]).toBeNull()
    expect(result.current.editor?.feedback).toBeNull()
    expect(firstEditor.submit).not.toHaveBeenCalled()

    await act(async () => {
      await result.current.submitEditor(
        result.current.editor!.editorId,
        result.current.editor!.values,
      )
    })
    expect(secondSubmit).toHaveBeenCalledWith(
      {
        [field.Name]: "User key name",
        [field.Workspace]: "workspace-second-id",
        [field.Creator]: null,
      },
      { signal: expect.any(AbortSignal) },
    )
  })

  it("keeps a dialog's typed projection through controller workspace rehydration and cannot submit an invalidated creator", async () => {
    const field = OPENROUTER_KEY_FIELD_IDS
    const user = userEvent.setup()
    const firstOptions = deferred<any>()
    const secondOptions = deferred<any>()
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First team",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Next team",
        isDefault: false,
      },
    ]
    const fields = [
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
    ]
    const createInitialValues = (workspace: string) => ({
      [field.Name]: "",
      [field.Workspace]: workspace,
      [field.Creator]: null,
      [field.LimitMode]: OPENROUTER_KEY_LIMIT_MODES.Unlimited,
      [field.Limit]: null,
      [field.LimitReset]: OPENROUTER_KEY_LIMIT_RESETS.None,
      [field.ExpiresAt]: null,
      [field.IncludeByokInLimit]: false,
    })
    const firstEditor = {
      fields,
      initialValues: createInitialValues("workspace-first-id"),
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-first-id",
      loadOptions: vi.fn(() => firstOptions.promise),
      submit: vi.fn(),
    }
    const secondSubmit = vi.fn().mockResolvedValue({
      facts: createFacts("workspace-second-id", "key-second"),
    })
    const secondEditor = {
      fields,
      initialValues: createInitialValues("workspace-second-id"),
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-second-id",
      loadOptions: vi.fn(() => secondOptions.promise),
      submit: secondSubmit,
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi
          .fn()
          .mockResolvedValueOnce(firstEditor)
          .mockResolvedValueOnce(secondEditor),
      }),
    )

    const ControllerDialogHarness = () => {
      const [workspace, setWorkspace] = useState("first")
      const controller = useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace },
        replaceRoute: (params) => setWorkspace(params.workspace ?? "first"),
      })
      return (
        <>
          <button type="button" onClick={() => void controller.openCreate()}>
            Open editor
          </button>
          <button
            type="button"
            onClick={() => controller.selectScope("workspace-second-id")}
          >
            Rehydrate workspace
          </button>
          <AccountKeyResourceEditorDialog
            editor={controller.editor}
            onClose={controller.closeEditor}
            onSubmit={controller.submitEditor}
            onValuesChange={controller.setEditorValues}
            onLoadOptions={controller.loadEditorOptions}
          />
        </>
      )
    }
    render(<ControllerDialogHarness />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await user.click(screen.getByRole("button", { name: "Open editor" }))
    await waitFor(() => expect(firstEditor.loadOptions).toHaveBeenCalled())
    await act(async () =>
      firstOptions.resolve([
        { value: "member-first", displayLabel: "First member" },
      ]),
    )
    const name = await screen.findByRole("textbox", {
      name: /keyManagement:openRouter\.editor\.fields\.name\.label/,
    })
    await user.type(name, "Typed key")
    await user.click(
      screen.getByRole("combobox", {
        name: /keyManagement:openRouter\.editor\.fields\.creator\.label/,
      }),
    )
    await user.click(screen.getByRole("option", { name: "First member" }))

    await user.click(
      screen.getByRole("button", { name: "Rehydrate workspace" }),
    )
    await waitFor(() => expect(secondEditor.loadOptions).toHaveBeenCalled())
    expect(name).toHaveValue("Typed key")
    await act(async () =>
      secondOptions.resolve([
        { value: "member-second", displayLabel: "Next member" },
      ]),
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      }),
    )

    expect(secondSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        [field.Name]: "Typed key",
        [field.Workspace]: "workspace-second-id",
        [field.Creator]: null,
      }),
      { signal: expect.any(AbortSignal) },
    )
  })

  it("does not submit the obsolete editor while a workspace transition is loading", async () => {
    const secondCollection = deferred<any>()
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const firstEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-first-id",
      submit: vi.fn().mockResolvedValue({}),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection: vi.fn((scopeKey: string) =>
          scopeKey === "workspace-first-id"
            ? Promise.resolve({
                list: vi.fn().mockResolvedValue({ items: [] }),
              })
            : secondCollection.promise,
        ),
        openCreateEditor: vi.fn().mockResolvedValue(firstEditor),
      }),
    )
    const { result, rerender } = renderHook(
      ({ workspace }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace },
        }),
      { initialProps: { workspace: "first" } },
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scopes[0]))
    await act(async () => result.current.openCreate())

    rerender({ workspace: "second" })
    await waitFor(() => expect(result.current.selectedScope).toBeNull())
    act(() => {
      void result.current.submitEditor(
        result.current.editor?.editorId ?? -1,
        {},
      )
    })

    expect(firstEditor.submit).not.toHaveBeenCalled()
  })

  it("keeps an open editor's save disabled while a later inventory read runs", async () => {
    const secondCollection = deferred<any>()
    const scope = {
      scopeKey: "account",
      routeKey: "account",
      displayName: "Account",
      isDefault: true,
    }
    const submit = vi.fn().mockResolvedValue({})
    const editor = {
      fields: [{ fieldId: "name", type: "text" as const, required: true }],
      initialValues: { name: "" },
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => scope.scopeKey,
      submit,
    }
    let collectionReads = 0
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn(() => {
          collectionReads += 1
          return collectionReads === 1
            ? Promise.resolve({
                list: vi.fn().mockResolvedValue({ items: [] }),
              })
            : secondCollection.promise
        }),
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    const user = userEvent.setup()
    const ReloadingHarness = () => {
      const [workspace, setWorkspace] = useState<string | undefined>("account")
      const controller = useAccountKeyResourceController({
        accounts: [
          buildDisplaySiteData({
            id: "account-example",
            name: "Name-only account",
            siteType: SITE_TYPES.FREEMODEL,
            baseUrl: "https://freemodel.dev",
          }),
        ],
        selectedAccount: "account-example",
        routeParams: {
          accountId: "account-example",
          ...(workspace ? { workspace } : {}),
        },
        replaceRoute: (params) => setWorkspace(params.workspace ?? "account"),
      })
      return (
        <>
          <button type="button" onClick={() => void controller.openCreate()}>
            Open editor
          </button>
          <button type="button" onClick={() => setWorkspace(undefined)}>
            Drop route
          </button>
          <AccountKeyResourceEditorDialog
            isInventoryRefreshing={controller.isLoading}
            editor={controller.editor}
            onClose={controller.closeEditor}
            onSubmit={controller.submitEditor}
            onValuesChange={controller.setEditorValues}
            onLoadOptions={controller.loadEditorOptions}
          />
        </>
      )
    }
    render(<ReloadingHarness />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const save = () =>
      screen.getByRole("button", {
        name: "keyManagement:native.editor.actions.save",
      })

    await waitFor(() => expect(collectionReads).toBe(1))
    await user.click(screen.getByRole("button", { name: "Open editor" }))
    await screen.findByRole("button", {
      name: "keyManagement:native.editor.actions.save",
    })
    // A route observation restarts the inventory read while the editor is open.
    await user.click(screen.getByRole("button", { name: "Drop route" }))
    await waitFor(() => expect(collectionReads).toBeGreaterThan(1))
    // Submitting into that read is dropped without feedback, so the control
    // stays pressed until the inventory it reads from has settled.
    expect(save()).toBeDisabled()
    expect(submit).not.toHaveBeenCalled()

    await act(async () =>
      secondCollection.resolve({
        list: vi.fn().mockResolvedValue({ items: [] }),
      }),
    )
    await waitFor(() => expect(save()).toBeEnabled())
    await user.click(save())
    await waitFor(() => expect(submit).toHaveBeenCalled())
  })

  it("preserves edits made while a workspace transition is still loading", async () => {
    const secondCollection = deferred<any>()
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const fields = [{ fieldId: "name", type: "text" as const }]
    const firstEditor = {
      fields,
      initialValues: { name: "" },
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn(),
    }
    const secondEditor = {
      fields,
      initialValues: { name: "" },
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn(),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection: vi.fn((scopeKey: string) =>
          scopeKey === "workspace-first-id"
            ? Promise.resolve({
                list: vi.fn().mockResolvedValue({ items: [] }),
              })
            : secondCollection.promise,
        ),
        openCreateEditor: vi
          .fn()
          .mockResolvedValueOnce(firstEditor)
          .mockResolvedValueOnce(secondEditor),
      }),
    )
    const { result, rerender } = renderHook(
      ({ workspace }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace },
        }),
      { initialProps: { workspace: "first" } },
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scopes[0]))
    await act(async () => result.current.openCreate())

    rerender({ workspace: "second" })
    await waitFor(() => expect(result.current.selectedScope).toBeNull())
    act(() =>
      result.current.setEditorValues(result.current.editor!.editorId, {
        name: "Edited during load",
      }),
    )

    await act(async () =>
      secondCollection.resolve({
        list: vi.fn().mockResolvedValue({ items: [] }),
      }),
    )
    await waitFor(() =>
      expect(result.current.editor?.mode).toBe(editorModes.Create),
    )
    expect(result.current.editor?.values).toEqual({
      name: "Edited during load",
    })
  })

  it("does not resurrect an editor closed while a workspace transition is loading", async () => {
    const secondCollection = deferred<any>()
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const firstEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn(),
    }
    const secondEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn(),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection: vi.fn((scopeKey: string) =>
          scopeKey === "workspace-first-id"
            ? Promise.resolve({
                list: vi.fn().mockResolvedValue({ items: [] }),
              })
            : secondCollection.promise,
        ),
        openCreateEditor: vi
          .fn()
          .mockResolvedValueOnce(firstEditor)
          .mockResolvedValueOnce(secondEditor),
      }),
    )
    const { result, rerender } = renderHook(
      ({ workspace }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace },
        }),
      { initialProps: { workspace: "first" } },
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scopes[0]))
    await act(async () => result.current.openCreate())

    rerender({ workspace: "second" })
    await waitFor(() => expect(result.current.selectedScope).toBeNull())
    act(() => {
      // Keep these in one React turn: the rehydration promise must observe the
      // close synchronously rather than restoring the stale rendered editor.
      result.current.closeEditor(result.current.editor!.editorId)
      secondCollection.resolve({
        list: vi.fn().mockResolvedValue({ items: [] }),
      })
    })
    await act(async () => {})
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.editor).toBeNull()
  })

  it("closes the preserved editor and surfaces a collection failure during workspace replacement", async () => {
    const replacementCollection = deferred<any>()
    const collectionFailure = new AccountKeyResourceError({
      code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
    })
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const firstEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn(),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection: vi.fn((scopeKey: string) =>
          scopeKey === "workspace-first-id"
            ? Promise.resolve({
                list: vi.fn().mockResolvedValue({ items: [] }),
              })
            : replacementCollection.promise,
        ),
        openCreateEditor: vi.fn().mockResolvedValue(firstEditor),
      }),
    )
    const { result, rerender } = renderHook(
      ({ workspace }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace },
        }),
      { initialProps: { workspace: "first" } },
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scopes[0]))
    await act(async () => result.current.openCreate())
    rerender({ workspace: "second" })
    await waitFor(() => expect(result.current.isLoading).toBe(true))

    await act(async () => replacementCollection.reject(collectionFailure))

    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.editor).toBeNull()
    expect(result.current.selectedScope).toBeNull()
    expect(result.current.failures["account-example"]?.code).toBe(
      ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
    )
    await act(async () =>
      result.current.submitEditor(result.current.editor?.editorId ?? -1, {}),
    )
    expect(firstEditor.submit).not.toHaveBeenCalled()
  })

  it("closes the preserved editor when replacement editor creation fails after collection preparation", async () => {
    const replacementEditor = deferred<any>()
    const editorFailure = new AccountKeyResourceError({
      code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
    })
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const firstEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn(),
    }
    const openCreateEditor = vi
      .fn()
      .mockResolvedValueOnce(firstEditor)
      .mockImplementationOnce(() => replacementEditor.promise)
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor,
      }),
    )
    const { result, rerender } = renderHook(
      ({ workspace }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace },
        }),
      { initialProps: { workspace: "first" } },
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scopes[0]))
    await act(async () => result.current.openCreate())
    rerender({ workspace: "second" })
    await waitFor(() => expect(openCreateEditor).toHaveBeenCalledTimes(2))

    await act(async () => replacementEditor.reject(editorFailure))

    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.editor).toBeNull()
    expect(result.current.selectedScope).toBeNull()
    expect(result.current.failures["account-example"]?.code).toBe(
      ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
    )
    await act(async () =>
      result.current.submitEditor(result.current.editor?.editorId ?? -1, {}),
    )
    expect(firstEditor.submit).not.toHaveBeenCalled()
    expect(openCreateEditor).toHaveBeenCalledTimes(2)
  })

  it("rejects a submit command captured from an obsolete editor generation", async () => {
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const firstEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-second-id",
      submit: vi.fn().mockResolvedValue({}),
    }
    const secondEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn().mockResolvedValue({}),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi
          .fn()
          .mockResolvedValueOnce(firstEditor)
          .mockResolvedValueOnce(secondEditor),
      }),
    )
    const { result, rerender } = renderHook(
      ({ workspace }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace },
        }),
      { initialProps: { workspace: "first" } },
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scopes[0]))
    await act(async () => result.current.openCreate())
    const firstEditorId = result.current.editor!.editorId
    const obsoleteSubmit = (values: object) => {
      return (result.current.submitEditor as any)(firstEditorId, values)
    }

    rerender({ workspace: "second" })
    await waitFor(() => expect(result.current.selectedScope).toEqual(scopes[1]))
    await waitFor(() =>
      expect(result.current.editor?.mode).toBe(editorModes.Create),
    )
    await act(async () => obsoleteSubmit({}))

    expect(firstEditor.submit).not.toHaveBeenCalled()
    expect(secondEditor.submit).not.toHaveBeenCalled()
  })

  it.each([
    {
      fieldId: "group",
      type: "select" as const,
      nullable: true,
      initialValue: "vip",
      changedValue: "team",
      options: [{ value: "vip" }, { value: "team" }],
      clearedValue: null,
    },
    {
      fieldId: "models",
      type: "multi-select" as const,
      nullable: false,
      initialValue: ["gpt-4"],
      changedValue: ["gpt-4", "gpt-4o"],
      options: [{ value: "gpt-4" }, { value: "gpt-4o" }],
      clearedValue: [],
    },
  ])(
    "preserves native $fieldId selections until returned options invalidate them",
    async ({
      fieldId,
      type,
      nullable,
      initialValue,
      changedValue,
      options,
      clearedValue,
    }) => {
      const initialOptions = deferred<readonly ResourceFieldOption[]>()
      const refreshedOptions = deferred<readonly ResourceFieldOption[]>()
      const loadOptions = vi
        .fn()
        .mockReturnValueOnce(initialOptions.promise)
        .mockReturnValueOnce(refreshedOptions.promise)
      const scope = {
        scopeKey: "workspace-default-id",
        routeKey: "team",
        displayName: "Team",
        isDefault: true,
      }
      mockNativeResourceSession(
        vi.fn().mockResolvedValue({
          resolveDefaultScope: vi.fn().mockResolvedValue(scope),
          listScopes: vi.fn().mockResolvedValue([scope]),
          openCollection: vi.fn().mockResolvedValue({
            list: vi.fn().mockResolvedValue({ items: [] }),
          }),
          openCreateEditor: vi.fn().mockResolvedValue({
            fields: [
              {
                fieldId,
                type,
                nullable,
                options: [],
                optionLoader: { dependsOn: [] },
              },
            ],
            initialValues: { [fieldId]: initialValue },
            validate: vi.fn().mockReturnValue({ valid: true }),
            loadOptions,
            submit: vi.fn(),
          }),
        }),
      )
      const { result } = renderHook(() =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace: "team" },
        }),
      )
      await waitFor(() => expect(result.current.selectedScope).toEqual(scope))
      await act(async () => result.current.openCreate())

      act(() => {
        void result.current.loadEditorOptions(
          result.current.editor!.editorId,
          fieldId,
        )
      })
      expect(result.current.editor?.values[fieldId]).toEqual(initialValue)
      await act(async () => initialOptions.resolve(options))
      expect(result.current.editor?.values[fieldId]).toEqual(initialValue)

      act(() =>
        result.current.setEditorValues(result.current.editor!.editorId, {
          [fieldId]: changedValue,
        }),
      )
      act(() => {
        void result.current.loadEditorOptions(
          result.current.editor!.editorId,
          fieldId,
        )
      })
      expect(result.current.editor?.values[fieldId]).toEqual(changedValue)
      await act(async () => refreshedOptions.resolve([{ value: "other" }]))
      expect(result.current.editor?.values[fieldId]).toEqual(clearedValue)
    },
  )

  it.each(["select", "multi-select"] as const)(
    "ignores late %s options after a dependency changes",
    async (type) => {
      const firstOptions = deferred<any>()
      const secondOptions = deferred<any>()
      const loadOptions = vi
        .fn()
        .mockImplementationOnce(() => firstOptions.promise)
        .mockImplementationOnce(() => secondOptions.promise)
      const scope = {
        scopeKey: "workspace-default-id",
        routeKey: "team",
        displayName: "Team",
        isDefault: true,
      }
      const session = {
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi.fn().mockResolvedValue({
          fields: [
            {
              fieldId: "creator",
              type,
              options: [],
              optionLoader: {
                dependsOn: ["scope"],
                selectAllOnDependencyChange: type === "multi-select",
              },
            },
          ],
          initialValues: {},
          validate: vi.fn().mockReturnValue({ valid: true }),
          loadOptions,
          submit: vi.fn(),
        }),
      }
      mockNativeResourceSession(vi.fn().mockResolvedValue(session))
      const { result } = renderHook(() =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace: "team" },
        }),
      )

      await waitFor(() => expect(result.current.selectedScope).toEqual(scope))
      await act(async () => {
        await result.current.openCreate()
      })
      act(() => {
        void result.current.loadEditorOptions(
          result.current.editor!.editorId,
          "creator",
          { scope: "first" },
        )
      })
      await waitFor(() => expect(loadOptions).toHaveBeenCalledTimes(1))
      const firstSignal = (
        loadOptions.mock.calls[0]?.[2] as {
          signal?: AbortSignal
        }
      )?.signal
      act(() => {
        void result.current.loadEditorOptions(
          result.current.editor!.editorId,
          "creator",
          { scope: "second" },
        )
      })
      await waitFor(() => expect(loadOptions).toHaveBeenCalledTimes(2))
      expect(firstSignal?.aborted).toBe(true)

      await act(async () => {
        firstOptions.resolve([{ value: "late" }])
        secondOptions.resolve([{ value: "current" }, { value: "second" }])
      })

      await waitFor(() =>
        expect(result.current.editor?.optionsByField.creator).toEqual([
          { value: "current" },
          { value: "second" },
        ]),
      )
      expect(result.current.editor?.values.creator).toEqual(
        type === "multi-select" ? ["current", "second"] : undefined,
      )
    },
  )

  it("does not apply late options from an editor replaced by a new session", async () => {
    const staleOptions = deferred<any>()
    const scope = {
      scopeKey: "workspace-default-id",
      routeKey: "team",
      displayName: "Team",
      isDefault: true,
    }
    const firstEditor = {
      fields: [{ fieldId: "creator", type: "select" as const, options: [] }],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      loadOptions: vi.fn(() => staleOptions.promise),
      submit: vi.fn(),
    }
    const secondEditor = {
      fields: [{ fieldId: "creator", type: "select" as const, options: [] }],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      loadOptions: vi.fn(),
      submit: vi.fn(),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi
          .fn()
          .mockResolvedValueOnce(firstEditor)
          .mockResolvedValueOnce(secondEditor),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scope))
    await act(async () => result.current.openCreate())
    act(() => {
      void result.current.loadEditorOptions(
        result.current.editor!.editorId,
        "creator",
        {},
      )
    })
    await waitFor(() => expect(firstEditor.loadOptions).toHaveBeenCalledOnce())
    const staleSignal = (
      firstEditor.loadOptions.mock.calls[0] as unknown as
        [unknown, unknown, { signal?: AbortSignal }] | undefined
    )?.[2]?.signal

    await act(async () => result.current.openCreate())
    expect(staleSignal?.aborted).toBe(true)
    await act(async () => staleOptions.resolve([{ value: "stale-member" }]))

    expect(result.current.editor?.fields).toEqual(secondEditor.fields)
    expect(result.current.editor?.optionsByField.creator).toBeUndefined()
  })

  it("clears stale dependent options and exposes only the current load failure", async () => {
    const field = OPENROUTER_KEY_FIELD_IDS
    const lateFirstFailure = deferred<never>()
    const retry = deferred<any>()
    const loadOptions = vi
      .fn()
      .mockResolvedValueOnce([{ value: "member-first" }])
      .mockImplementationOnce(() => lateFirstFailure.promise)
      .mockRejectedValueOnce(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
          message: "unsafe upstream detail",
        }),
      )
      .mockImplementationOnce(() => retry.promise)
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const editor = {
      fields: [
        {
          fieldId: field.Workspace,
          type: "select" as const,
          options: scopes.map((scope) => ({ value: scope.scopeKey })),
        },
        {
          fieldId: field.Creator,
          type: "select" as const,
          nullable: true,
          options: [],
          optionLoader: { dependsOn: [field.Workspace] },
        },
        { fieldId: field.Name, type: "text" as const },
      ],
      initialValues: {
        [field.Workspace]: "workspace-first-id",
        [field.Creator]: null,
        [field.Name]: "",
      },
      validate: vi.fn().mockReturnValue({ valid: true }),
      loadOptions,
      submit: vi.fn().mockResolvedValue({
        facts: createFacts("workspace-second-id", "key-second"),
      }),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "first" },
      }),
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scopes[0]))
    await act(async () => result.current.openCreate())
    await act(async () =>
      result.current.loadEditorOptions(
        result.current.editor!.editorId,
        field.Creator,
      ),
    )
    act(() =>
      result.current.setEditorValues(result.current.editor!.editorId, {
        [field.Workspace]: "workspace-first-id",
        [field.Creator]: "member-first",
        [field.Name]: "kept name",
      }),
    )

    act(() => {
      void result.current.loadEditorOptions(
        result.current.editor!.editorId,
        field.Creator,
        {
          [field.Workspace]: "workspace-first-id",
          [field.Creator]: "member-first",
          [field.Name]: "kept name",
        },
      )
    })
    await waitFor(() => expect(loadOptions).toHaveBeenCalledTimes(2))
    act(() => {
      void result.current.loadEditorOptions(
        result.current.editor!.editorId,
        field.Creator,
        {
          [field.Workspace]: "workspace-second-id",
          [field.Creator]: "member-first",
          [field.Name]: "kept name",
        },
      )
    })
    await waitFor(() => expect(loadOptions).toHaveBeenCalledTimes(3))
    expect(loadOptions).toHaveBeenLastCalledWith(
      field.Creator,
      {
        [field.Workspace]: "workspace-second-id",
        [field.Creator]: null,
        [field.Name]: "kept name",
      },
      { signal: expect.any(AbortSignal) },
    )
    await waitFor(() =>
      expect(
        result.current.editor?.optionFailuresByField[field.Creator],
      ).toMatchObject({
        code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
        message: "unsafe upstream detail",
      }),
    )
    expect(result.current.editor?.optionsByField[field.Creator]).toEqual([])
    expect(result.current.editor?.values).toEqual({
      [field.Workspace]: "workspace-first-id",
      [field.Creator]: null,
      [field.Name]: "kept name",
    })

    act(() => {
      void result.current.loadEditorOptions(
        result.current.editor!.editorId,
        field.Creator,
        {
          ...result.current.editor!.values,
          [field.Workspace]: "workspace-second-id",
        },
      )
    })
    await waitFor(() => expect(loadOptions).toHaveBeenCalledTimes(4))
    expect(
      result.current.editor?.optionFailuresByField[field.Creator],
    ).toBeUndefined()
    retry.resolve([{ value: "member-second" }])
    await waitFor(() =>
      expect(result.current.editor?.optionsByField[field.Creator]).toEqual([
        { value: "member-second" },
      ]),
    )

    await act(async () => lateFirstFailure.reject(new Error("late first")))
    expect(
      result.current.editor?.optionFailuresByField[field.Creator],
    ).toBeUndefined()
    expect(result.current.editor?.optionsByField[field.Creator]).toEqual([
      { value: "member-second" },
    ])
    await act(async () =>
      result.current.submitEditor(
        result.current.editor!.editorId,
        result.current.editor!.values,
      ),
    )
    expect(editor.submit.mock.calls[0]?.[0]).not.toMatchObject({
      [field.Creator]: "member-first",
    })
  })

  it("aborts editor option loads when the editor closes", async () => {
    const options = deferred<any>()
    const loadOptions = vi.fn(
      (
        _fieldId: string,
        _values: unknown,
        _options: { signal?: AbortSignal },
      ) => options.promise,
    )
    const scope = {
      scopeKey: "workspace-default-id",
      routeKey: "team",
      displayName: "Team",
      isDefault: true,
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi.fn().mockResolvedValue({
          fields: [{ fieldId: "creator", type: "select", options: [] }],
          initialValues: {},
          validate: vi.fn().mockReturnValue({ valid: true }),
          loadOptions,
          submit: vi.fn(),
        }),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scope))
    await act(async () => {
      await result.current.openCreate()
    })
    act(() => {
      void result.current.loadEditorOptions(
        result.current.editor!.editorId,
        "creator",
        {},
      )
    })
    await waitFor(() => expect(loadOptions).toHaveBeenCalledTimes(1))
    const signal = (
      (
        loadOptions.mock.calls[0] as unknown as
          [unknown, unknown, { signal?: AbortSignal }] | undefined
      )?.[2] as { signal?: AbortSignal } | undefined
    )?.signal

    act(() => result.current.closeEditor(result.current.editor!.editorId))

    expect(signal?.aborted).toBe(true)
  })

  it("loads only default scopes with bounded all-account concurrency", async () => {
    const openedScopes: string[] = []
    let active = 0
    let maximumActive = 0
    const accounts = Array.from({ length: 33 }, (_, index) => ({
      ...createAccount(`account-${index + 1}`),
      baseUrl: `https://site-${index}.example.invalid`,
    }))
    // A second account on the first origin must wait behind every queued site.
    accounts.splice(1, 0, {
      ...createAccount("repeat"),
      baseUrl: "https://site-0.example.invalid/path",
    })
    const openNativeResources = vi.fn((input: any) =>
      Promise.resolve({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: `scope-${input.account.id}`,
          routeKey: "default",
          displayName: "Default",
          isDefault: true,
        }),
        listScopes: vi.fn(),
        openCollection: vi.fn((scopeKey: string) => {
          openedScopes.push(scopeKey)
          return Promise.resolve({
            list: vi.fn(async () => {
              active += 1
              maximumActive = Math.max(maximumActive, active)
              await Promise.resolve()
              active -= 1
              return { items: [] }
            }),
          })
        }),
        openCreateEditor: vi.fn(),
      }),
    )
    mockNativeResourceSession(openNativeResources)

    renderHook(() =>
      useAccountKeyResourceController({
        accounts,
        selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      }),
    )

    await waitFor(() => expect(openedScopes).toHaveLength(accounts.length))
    expect(openedScopes).toEqual([
      ...accounts
        .filter((account) => account.id !== "repeat")
        .map((account) => `scope-${account.id}`),
      "scope-repeat",
    ])
    expect(maximumActive).toBe(32)
  })

  function setupInventoryPages(ids: string[], deleteKey?: () => Promise<void>) {
    const accounts = ids.map(createAccount)
    const pages = ids.map(() =>
      deferred<{ items: ReturnType<typeof createFacts>[] }>(),
    )
    mockNativeResourceSession(
      vi.fn(async ({ account }: { account: { id: string } }) => ({
        resolveDefaultScope: async () => ({
          scopeKey: "default",
          routeKey: "default",
          displayName: "Default",
          isDefault: true,
        }),
        openCollection: async () => ({
          list: () => atIndex(pages, ids.indexOf(account.id)).promise,
          delete: deleteKey,
        }),
      })),
    )
    const settle = async (index: number) => {
      const facts = createFacts("default", "key")
      facts.ref.accountId = atIndex(ids, index)
      await act(async () => {
        atIndex(pages, index).resolve({ items: [facts] })
      })
    }
    return { accounts, pages, settle }
  }

  it("keeps a settled removal when another refresh interrupts the batch and fails", async () => {
    const ids = ["first", "target", "last"]
    const original = setupInventoryPages(ids)
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: original.accounts,
        selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      }),
    )
    for (const i of [0, 1, 2]) await original.settle(i)
    const removed = atIndex(result.current.rows, 1).ref
    vi.useFakeTimers()
    try {
      const refresh = setupInventoryPages(ids)
      await act(async () => {
        void result.current.refresh()
      })
      await refresh.settle(0)
      await act(async () => atIndex(refresh.pages, 1).resolve({ items: [] }))
      // Consumers such as a pending batch import must see the removal now.
      expect(result.current.rows.map((row) => row.ref)).not.toContainEqual(
        removed,
      )
      const next = setupInventoryPages(ids)
      await act(async () => {
        void result.current.refresh()
      })
      await next.settle(0)
      await act(async () =>
        atIndex(next.pages, 1).reject(new Error("Unavailable")),
      )
      await next.settle(2)
      expect(result.current.isLoading).toBe(false)
      expect(result.current.progress.error).toBe(1)
      expect(result.current.rows.map((row) => row.ref)).not.toContainEqual(
        removed,
      )
      expect(result.current.openDelete(removed)).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it("keeps a newer uncertain delete locked when an earlier inventory batch publishes", async () => {
    const deletion = deferred<void>()
    const deleteKey = vi.fn(() => deletion.promise)
    const original = setupInventoryPages(["target"], deleteKey)
    const { result, rerender } = renderHook(
      (accounts) =>
        useAccountKeyResourceController({
          accounts,
          selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
        }),
      { initialProps: original.accounts },
    )
    await original.settle(0)
    const ref = atIndex(result.current.rows, 0).ref
    act(() => {
      expect(result.current.openDelete(ref)).toBe(true)
    })
    let pending!: Promise<unknown>
    await act(async () => {
      pending = result.current.confirmDelete()
    })
    expect(deleteKey).toHaveBeenCalledOnce()

    const replacement = setupInventoryPages(["first", "target", "last"])
    vi.useFakeTimers()
    try {
      rerender(replacement.accounts)
      await replacement.settle(0)
      await replacement.settle(1)
      expect(result.current.settledAccountIds).toEqual(["first"])
      await act(async () => {
        deletion.reject(
          new AccountKeyResourceError({
            code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
          }),
        )
        await pending
      })
      await replacement.settle(2)
      expect(result.current.isLoading).toBe(false)
      expect(result.current.rows.map((row) => row.ref)).toContainEqual(ref)
      act(() => {
        expect(result.current.openDelete(ref)).toBe(false)
      })
      await act(async () => result.current.refresh())
      act(() => {
        expect(result.current.openDelete(ref)).toBe(true)
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("skips an aborted account without reporting a failed key read", async () => {
    const { accounts, pages, settle } = setupInventoryPages([
      "cancelled",
      "healthy",
    ])
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts,
        selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      }),
    )
    await act(async () =>
      atIndex(pages, 0).reject(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Aborted,
        }),
      ),
    )
    await settle(1)
    expect(result.current.settledAccountIds).toEqual(["healthy"])
    expect(result.current.progress.error).toBe(0)
    expect(result.current.isLoading).toBe(false)
  })

  it("batches early empty and failed retries but shows the first recovered key immediately", async () => {
    const ids = ["healthy", "empty", "failed", "recovered", "last"]
    const { accounts, pages, settle } = setupInventoryPages(ids)
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts,
        selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      }),
    )
    await settle(0)
    for (const page of pages.slice(1)) {
      await act(async () => page.reject(new Error("Unavailable")))
    }
    expect(result.current.progress.error).toBe(4)
    const retry = setupInventoryPages(ids.slice(1))
    vi.useFakeTimers()
    try {
      await act(async () => {
        void result.current.retryFailed()
      })
      await act(async () => atIndex(retry.pages, 0).resolve({ items: [] }))
      await act(async () => {
        await vi.advanceTimersByTimeAsync(99)
      })
      await act(async () =>
        atIndex(retry.pages, 1).reject(new Error("Unavailable")),
      )
      expect(result.current.settledAccountIds).toEqual(["healthy"])
      expect(result.current.progress.error).toBe(0)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
      expect(result.current.settledAccountIds).toEqual(ids.slice(0, 3))
      expect(result.current.progress.error).toBe(1)
      await retry.settle(2)
      expect(result.current.rows.map((row) => row.ref.accountId)).toEqual([
        "healthy",
        "recovered",
      ])
      await retry.settle(3)
      expect(result.current.isLoading).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([{ cancel: false }, { cancel: true }])(
    "shows the first key promptly and coalesces burst results (cancel=$cancel)",
    async ({ cancel }) => {
      const { accounts, settle } = setupInventoryPages([
        "one",
        "two",
        "three",
        "four",
        "five",
      ])
      vi.useFakeTimers()
      try {
        const { result, rerender } = renderHook(
          (selectedAccount: string) =>
            useAccountKeyResourceController({
              accounts,
              selectedAccount,
            }),
          { initialProps: String(KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE) },
        )
        await settle(0)
        expect(result.current.rows).toHaveLength(1)
        // A slow first paint can occupy more than an entire update interval.
        await act(async () => {
          await vi.advanceTimersByTimeAsync(200)
        })
        await settle(1)
        await settle(2)
        expect(result.current.rows).toHaveLength(1)
        expect(result.current.progress.loaded).toBe(1)
        await act(async () => {
          await vi.advanceTimersByTimeAsync(250)
        })
        expect(result.current.rows).toHaveLength(3)
        expect(result.current.settledAccountIds).toEqual([
          "one",
          "two",
          "three",
        ])
        expect(result.current.progress.loading).toBe(2)
        await settle(3)
        if (cancel) {
          rerender("")
          await settle(4)
          await act(async () => {
            await vi.advanceTimersByTimeAsync(250)
          })
          expect(result.current.rows).toEqual([])
          expect(result.current.settledAccountIds).toEqual([])
          expect(result.current.progress.total).toBe(0)
          return
        }
        await settle(4)
        expect(result.current.rows).toHaveLength(5)
        expect(result.current.isLoading).toBe(false)
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("isolates all-account failures and reports completion progress", async () => {
    const finalList = deferred<any>()
    const accounts = [
      {
        ...createAccount("account-pending"),
        baseUrl: "https://three.example.invalid",
      },
      {
        ...createAccount("account-one"),
        baseUrl: "https://one.example.invalid",
      },
      {
        ...createAccount("account-failed"),
        baseUrl: "https://two.example.invalid",
      },
    ]
    mockNativeResourceSession(
      vi.fn((input: { account: { id: string } }) => {
        if (input.account.id === "account-failed") {
          return Promise.resolve({
            resolveDefaultScope: vi.fn().mockRejectedValue(new Error("failed")),
          })
        }
        return Promise.resolve({
          resolveDefaultScope: vi.fn().mockResolvedValue({
            scopeKey: `scope-${input.account.id}`,
            routeKey: "default",
            displayName: "Default",
            isDefault: true,
          }),
          openCollection: vi.fn().mockResolvedValue({
            list:
              input.account.id === "account-pending"
                ? vi.fn(() => finalList.promise)
                : vi.fn().mockResolvedValue({
                    items: [
                      {
                        ...createFacts("scope-account-one", "key-one"),
                        ref: {
                          ...createFacts("scope-account-one", "key-one").ref,
                          accountId: "account-one",
                        },
                      },
                    ],
                  }),
          }),
        })
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts,
        selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      }),
    )

    await waitFor(() =>
      expect(result.current.progress).toEqual({
        total: 3,
        loaded: 1,
        loading: 1,
        error: 1,
      }),
    )
    expect(result.current.failures).toHaveProperty("account-failed")
    expect(result.current.rows.map((row) => row.ref.accountId)).toEqual([
      "account-one",
    ])
    expect(result.current.settledAccountIds).toEqual([
      "account-one",
      "account-failed",
    ])
    finalList.resolve({
      items: [
        {
          ...createFacts("scope-account-pending", "key-pending"),
          ref: {
            ...createFacts("scope-account-pending", "key-pending").ref,
            accountId: "account-pending",
          },
        },
      ],
    })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.failures).toHaveProperty("account-failed")
    expect(result.current.rows.map((row) => row.ref.accountId)).toEqual([
      "account-pending",
      "account-one",
    ])
    expect(result.current.progress).toEqual({
      total: 3,
      loaded: 2,
      loading: 0,
      error: 1,
    })
    expect(result.current.settledAccountIds).toEqual([
      "account-pending",
      "account-one",
      "account-failed",
    ])
  })

  it("does not cancel a pending native edit when retrying another account's inventory", async () => {
    const submitted = deferred<any>()
    const facts = createFacts("scope", "key")
    const updatedFacts = { ...facts, displayName: "Updated key" }
    const editor = {
      fields: [],
      initialValues: {},
      validate: () => ({ valid: true }),
      submit: vi.fn(() => submitted.promise),
    }
    const open = vi.fn(async (input: { account: { id: string } }) => {
      if (input.account.id === "failed") throw new Error("Unavailable account")
      return {
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "scope",
          routeKey: "default",
          displayName: "Default",
          isDefault: true,
        }),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [facts] }),
          openEditEditor: vi.fn().mockResolvedValue(editor),
        }),
      }
    })
    mockNativeResourceSession(open)
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example"), createAccount("failed")],
        selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      }),
    )
    await waitFor(() => expect(result.current.progress.error).toBe(1))
    await act(async () => result.current.openEdit(facts.ref))
    let pending!: Promise<unknown>
    act(() => {
      pending = result.current.submitEditor(result.current.editor!.editorId, {})
    })
    const callsWhilePending = open.mock.calls.length
    await act(async () => {
      expect(await result.current.retryFailed()).toBe(false)
    })
    expect(open).toHaveBeenCalledTimes(callsWhilePending)
    expect(result.current.editor).not.toBeNull()
    await act(async () => {
      submitted.resolve({ facts: updatedFacts })
      await pending
    })
    expect(result.current.rows).toEqual([updatedFacts])
    await act(async () => result.current.retryFailed())
    expect(open).toHaveBeenCalledTimes(callsWhilePending + 1)
    expect(result.current.rows).toEqual([updatedFacts])
    expect(editor.submit).toHaveBeenCalledOnce()
  })

  it("retries only failed accounts while retaining healthy rows and progress", async () => {
    const retryResult = deferred<any>()
    const accounts = [createAccount("healthy"), createAccount("failed")]
    const open = vi.fn(async (input: { account: { id: string } }) => {
      const id = input.account.id
      if (
        id === "failed" &&
        open.mock.calls.filter(([call]) => call.account.id === "failed")
          .length === 1
      )
        throw new Error("failed")
      return {
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "scope",
          routeKey: "default",
          displayName: "Default",
          isDefault: true,
        }),
        openCollection: vi.fn().mockResolvedValue({
          list:
            id === "failed"
              ? () => retryResult.promise
              : vi.fn().mockResolvedValue({
                  items: [
                    {
                      ...createFacts("scope", "key"),
                      ref: {
                        ...createFacts("scope", "key").ref,
                        accountId: id,
                      },
                    },
                  ],
                }),
        }),
      }
    })
    mockNativeResourceSession(open)
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts,
        selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      }),
    )
    await waitFor(() =>
      expect(result.current.progress).toEqual({
        total: 2,
        loaded: 1,
        loading: 0,
        error: 1,
      }),
    )
    let retry!: Promise<boolean>
    act(() => {
      retry = result.current.retryFailed()
    })
    await waitFor(() =>
      expect(result.current.progress).toEqual({
        total: 2,
        loaded: 1,
        loading: 1,
        error: 0,
      }),
    )
    expect(result.current.allRows.map((row) => row.ref.accountId)).toEqual([
      "healthy",
    ])
    expect(result.current.settledAccountIds).toEqual(["healthy"])
    await act(async () => {
      await result.current.retryFailed()
    })
    expect(open).toHaveBeenCalledTimes(3)
    await act(async () => {
      retryResult.resolve({ items: [] })
      await retry
    })
    expect(result.current.progress).toEqual({
      total: 2,
      loaded: 2,
      loading: 0,
      error: 0,
    })
    expect(open.mock.calls.map(([call]) => call.account.id)).toEqual([
      "healthy",
      "failed",
      "failed",
    ])
    await act(async () => {
      await result.current.retryFailed()
    })
    expect(open).toHaveBeenCalledTimes(3)
  })

  it("keeps identical scope IDs isolated by account in combined inventory", async () => {
    const accounts = [createAccount("account-a"), createAccount("account-b")]
    createDisplayAccountApiContextMock.mockImplementation((account: any) => ({
      accountKeyResources: {
        open: vi.fn().mockResolvedValue({
          resolveDefaultScope: vi.fn().mockResolvedValue({
            scopeKey: "shared-scope-id",
            routeKey: "default",
            displayName: `${account.id} scope`,
            isDefault: true,
          }),
          openCollection: vi.fn().mockResolvedValue({
            list: vi.fn().mockResolvedValue({
              items: [
                {
                  ...createFacts("shared-scope-id", "same-resource-id"),
                  ref: {
                    ...createFacts("shared-scope-id", "same-resource-id").ref,
                    accountId: account.id,
                  },
                },
              ],
            }),
          }),
        }),
      },
      request: {},
    }))
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts,
        selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      }),
    )
    await waitFor(() => expect(result.current.allRows).toHaveLength(2))
    for (const row of result.current.allRows) {
      expect(result.current.getResourceScope(row.ref)?.displayName).toBe(
        `${row.ref.accountId} scope`,
      )
      expect(
        result.current.getResourceScope({ ...row.ref, siteType: "new-api" }),
      ).toBeUndefined()
    }
  })

  it("merges only native default scopes in all-account mode", async () => {
    const nativeRow = {
      ...createFacts("scope-native", "key-native"),
      ref: {
        ...createFacts("scope-native", "key-native").ref,
        accountId: "account-native",
      },
    }
    const openedAccountIds: string[] = []
    const openNativeResources = vi.fn((input: { account: { id: string } }) => {
      openedAccountIds.push(input.account.id)
      if (input.account.id === "account-failed") {
        return Promise.resolve({
          resolveDefaultScope: vi.fn().mockRejectedValue(new Error("failed")),
        })
      }
      return Promise.resolve({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "scope-native",
          routeKey: "default",
          displayName: "Default",
          isDefault: true,
        }),
        listScopes: vi.fn(),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [nativeRow] }),
        }),
        openCreateEditor: vi.fn(),
      })
    })
    const accounts = [
      {
        ...createAccount("account-native"),
        baseUrl: "https://native.example.invalid",
      },
      {
        ...createAccount("account-singleton"),
        siteType: SITE_TYPES.SHAREDCHAT,
        baseUrl: "https://singleton.example.invalid",
      },
      {
        ...createAccount("account-failed"),
        baseUrl: "https://failed.example.invalid",
      },
    ]
    createDisplayAccountApiContextMock.mockImplementation((account: any) => ({
      ...(account.siteType === "openrouter"
        ? { accountKeyResources: { open: openNativeResources } }
        : {}),
      request: {},
    }))
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts,
        selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      }),
    )

    await waitFor(() => expect(result.current.isLoading).toBe(false))

    expect(openedAccountIds).toEqual(["account-native", "account-failed"])
    expect(result.current.mode).toBe(controllerModes.All)
    expect(result.current.scopes).toEqual([])
    expect(result.current.selectedScope).toBeNull()
    expect(result.current.rows).toEqual([nativeRow])
    expect(result.current.failures).toHaveProperty("account-failed")
    expect(result.current.failures).not.toHaveProperty("account-singleton")
    expect(result.current.progress).toEqual({
      total: 2,
      loaded: 1,
      loading: 0,
      error: 1,
    })
  })

  it("keeps an updated native key visible without refreshing all accounts", async () => {
    const facts = {
      ...createFacts("scope-native", "key-native"),
      ref: {
        ...createFacts("scope-native", "key-native").ref,
        accountId: "account-native",
      },
    }
    const updatedFacts = { ...facts, displayName: "Renamed key" }
    const refreshedList = deferred<{ items: (typeof updatedFacts)[] }>()
    const editor = {
      fields: [],
      initialValues: { name: "Example key" },
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn().mockResolvedValue({ facts: updatedFacts }),
    }
    const collection = {
      list: vi
        .fn()
        .mockResolvedValueOnce({ items: [facts] })
        .mockImplementationOnce(() => refreshedList.promise),
      openEditEditor: vi.fn().mockResolvedValue(editor),
      delete: vi.fn(),
    }
    const openCollection = vi.fn().mockResolvedValue(collection)
    const openNativeResources = vi.fn().mockResolvedValue({
      resolveDefaultScope: vi.fn().mockResolvedValue({
        scopeKey: "scope-native",
        routeKey: "default",
        displayName: "Default",
        isDefault: true,
      }),
      openCollection,
    })
    mockNativeResourceSession(openNativeResources)
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-native")],
        selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      }),
    )

    await waitFor(() => expect(result.current.rows).toEqual([facts]))
    const unacceptedRef = { ...facts.ref, resourceId: "unaccepted-key" }
    await act(async () => result.current.openEdit(unacceptedRef))
    expect(result.current.editor).toBeNull()
    expect(result.current.openDelete(unacceptedRef)).toBe(false)
    expect(openNativeResources).toHaveBeenCalledTimes(1)

    await act(async () => result.current.openEdit(facts.ref))
    expect(result.current.editor?.mode).toBe(editorModes.Edit)

    let submitPromise: Promise<unknown> | undefined
    act(() => {
      submitPromise = result.current.submitEditor(
        result.current.editor!.editorId,
        {
          name: "Renamed key",
        },
      )
    })
    await waitFor(() => expect(result.current.editor).toBeNull())
    expect(result.current.rows).toEqual([updatedFacts])

    await act(async () => {
      refreshedList.resolve({ items: [updatedFacts] })
      await submitPromise
    })
    expect(result.current.rows).toEqual([updatedFacts])

    expect(editor.submit).toHaveBeenCalledTimes(1)
    expect(openCollection).toHaveBeenCalledWith(
      "scope-native",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
    expect(collection.list).toHaveBeenCalledOnce()
    expect(result.current.mode).toBe(controllerModes.All)
    expect(trackCompleteMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({
        insights: expect.objectContaining({
          mode: PRODUCT_ANALYTICS_MODE_IDS.All,
          selectedCount: 1,
        }),
      }),
    )
  })

  it.each([false, true, "unavailable", "missing-runtime"] as const)(
    "deletes a native key from all-account mode (linked cleanup: %s)",
    async (cleanupLinkedChannels) => {
      cleanupMocks.prepare.mockReset().mockResolvedValue({ id: "pending" })
      cleanupMocks.finish.mockReset().mockResolvedValue(undefined)
      const facts = {
        ...createFacts("scope-native", "key-native"),
        runtimeKey: {
          baseUrl: "https://runtime.example.invalid/v1",
        },
        ref: {
          ...createFacts("scope-native", "key-native").ref,
          accountId: "account-native",
          siteType: SITE_TYPES.NEW_API,
        },
      }
      const collection = {
        list: vi.fn().mockResolvedValue({ items: [facts] }),
        openEditEditor: vi.fn(),
        delete: vi.fn().mockResolvedValue(undefined),
      }
      const openCollection = vi.fn().mockResolvedValue(collection)
      const openNativeResources = vi.fn().mockResolvedValue({
        runtimeKey:
          cleanupLinkedChannels === "missing-runtime"
            ? undefined
            : {
                resolve: vi
                  .fn()
                  .mockResolvedValue(
                    cleanupLinkedChannels === "unavailable"
                      ? { kind: "unavailable" }
                      : { kind: "resolved", secret: "source-key" },
                  ),
              },
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "scope-native",
          routeKey: "default",
          displayName: "Default",
          isDefault: true,
        }),
        openCollection,
      })
      mockNativeResourceSession(openNativeResources)
      const { result } = renderHook(() =>
        useAccountKeyResourceController({
          accounts: [
            {
              ...createAccount("account-native"),
              siteType: SITE_TYPES.NEW_API,
            },
          ],
          selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
        }),
      )

      await waitFor(() => expect(result.current.rows).toEqual([facts]))
      let opened = false
      act(() => {
        opened = result.current.openDelete(facts.ref)
      })
      expect(opened).toBe(true)
      await waitFor(() => expect(result.current.deleteState.isOpen).toBe(true))
      await act(async () =>
        result.current.confirmDelete(Boolean(cleanupLinkedChannels)),
      )

      if (
        cleanupLinkedChannels === "unavailable" ||
        cleanupLinkedChannels === "missing-runtime"
      ) {
        expect(collection.delete).not.toHaveBeenCalled()
        expect(cleanupMocks.prepare).not.toHaveBeenCalled()
        expect(result.current.deleteState.failure?.code).toBe("unavailable")
        return
      }
      expect(cleanupMocks.prepare).toHaveBeenCalledTimes(
        cleanupLinkedChannels ? 1 : 0,
      )
      if (cleanupLinkedChannels) {
        expect(cleanupMocks.prepare).toHaveBeenCalledWith({
          source: {
            accountId: "account-native",
            accountBaseUrl: "https://example.invalid",
            ref: facts.ref,
          },
          baseUrl: "https://runtime.example.invalid",
          key: "source-key",
        })
        const session = await atIndex(openNativeResources.mock.results, 0).value
        expect(session.runtimeKey.resolve).toHaveBeenCalledWith(facts.ref, {
          signal: expect.any(AbortSignal),
        })
        expect(cleanupMocks.prepare.mock.invocationCallOrder[0]).toBeLessThan(
          atIndex(collection.delete.mock.invocationCallOrder, 0),
        )
        expect(cleanupMocks.finish.mock.invocationCallOrder[0]).toBeGreaterThan(
          atIndex(collection.delete.mock.invocationCallOrder, 0),
        )
      }
      expect(collection.delete).toHaveBeenCalledWith(
        facts.ref,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      )
      expect(collection.list).toHaveBeenCalledTimes(1)
      expect(result.current.rows).toEqual([])
      expect(result.current.mode).toBe(controllerModes.All)
      expect(trackCompleteMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Success,
        expect.objectContaining({
          insights: expect.objectContaining({
            mode: PRODUCT_ANALYTICS_MODE_IDS.All,
            selectedCount: 1,
          }),
        }),
      )
    },
  )

  it("drains cursors and filters the accepted inventory without reloading", async () => {
    const first = createFacts("workspace-default-id", "key-first")
    const second = {
      ...createFacts("workspace-default-id", "key-second"),
      runtimeSecret: "sk-second-private-key-1234",
      status: "disabled" as const,
    }
    const list = vi
      .fn()
      .mockResolvedValueOnce({ items: [first], nextCursor: "next" })
      .mockResolvedValueOnce({ items: [second] })
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([
          {
            scopeKey: "workspace-default-id",
            routeKey: "team",
            displayName: "Team",
            isDefault: true,
          },
        ]),
        openCollection: vi.fn().mockResolvedValue({
          list,
          get: vi.fn().mockResolvedValue(first),
          openEditEditor: vi.fn(),
          delete: vi.fn(),
        }),
        openCreateEditor: vi.fn(),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.rows).toHaveLength(2))
    expect(list.mock.calls.map((call) => call[0])).toEqual([
      {},
      { cursor: "next" },
    ])
    act(() => result.current.setStatusFilter("disabled"))
    expect(result.current.rows.map((row) => row.ref.resourceId)).toEqual([
      "key-second",
    ])
    act(() => result.current.setSearch("second-private-key"))
    expect(result.current.rows).toEqual([second])
    act(() => result.current.setSearch("••••"))
    expect(list).toHaveBeenCalledTimes(2)
    expect(result.current.rows).toEqual([])
  })

  it("resets a hidden single-account status filter when switching to all accounts", async () => {
    const enabled = createFacts("workspace-default-id", "key-enabled")
    const disabled = {
      ...createFacts("workspace-default-id", "key-disabled"),
      status: "disabled" as const,
    }
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [enabled, disabled] }),
      get: vi.fn(),
      openEditEditor: vi.fn(),
      delete: vi.fn(),
    }
    const session = {
      resolveDefaultScope: vi.fn().mockResolvedValue({
        scopeKey: "workspace-default-id",
        routeKey: "team",
        displayName: "Team",
        isDefault: true,
      }),
      listScopes: vi.fn().mockResolvedValue([]),
      openCollection: vi.fn().mockResolvedValue(collection),
      openCreateEditor: vi.fn(),
    }
    mockNativeResourceSession(vi.fn().mockResolvedValue(session))
    const account = createAccount("account-example")
    const { result, rerender } = renderHook(
      ({ selectedAccount }) =>
        useAccountKeyResourceController({
          accounts: [account],
          selectedAccount,
          routeParams: {
            accountId: selectedAccount,
            ...(selectedAccount === account.id ? { workspace: "team" } : {}),
          },
        }),
      { initialProps: { selectedAccount: account.id } },
    )

    await waitFor(() => expect(result.current.rows).toHaveLength(2))
    act(() => result.current.setStatusFilter("disabled"))
    expect(result.current.rows).toEqual([disabled])

    rerender({ selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE })

    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.statusFilter).toBe("all")
    expect(result.current.rows).toEqual([enabled, disabled])
  })

  it.each([
    [
      "mismatched ID",
      { id: "other" },
      2,
      "account-example",
      "openrouter",
      "account-example",
      "second",
    ],
    [
      "mismatched account",
      { id: "transition" },
      2,
      "account-other",
      "openrouter",
      "account-other",
      "second",
    ],
    [
      "mismatched site",
      { id: "transition" },
      2,
      "account-example",
      "new-api",
      "account-example",
      "second",
    ],
    [
      "mismatched scope route",
      { id: "transition" },
      2,
      "account-example",
      "openrouter",
      "account-example",
      "first",
    ],
    [
      "mismatched generation",
      { id: "transition" },
      3,
      "account-example",
      "openrouter",
      "account-example",
      "second",
    ],
    [
      "replayed transition",
      undefined,
      2,
      "account-example",
      "openrouter",
      "account-example",
      "second",
    ],
  ])(
    "does not preserve a secret for a %s route acknowledgement",
    (
      _caseName,
      transition,
      generation,
      selectedAccount,
      siteType,
      routeAccountId,
      routeKey,
    ) => {
      expect(
        isAccountKeyResourceRouteTransitionAcknowledged({
          expected: {
            id: "transition",
            generation: 2,
            selectedAccount: "account-example",
            accountId: "account-example",
            siteType: "openrouter",
            scopeKey: "workspace-second-id",
            routeKey: "second",
          },
          generation,
          mode: controllerModes.Single,
          transitionId: transition?.id,
          selectedAccount,
          selectedRouteSiteType: siteType,
          routeAccountId,
          routeWorkspace: routeKey,
        }),
      ).toBe(false)
    },
  )

  it("accepts exactly the owned acknowledgement tuple", () => {
    expect(
      isAccountKeyResourceRouteTransitionAcknowledged({
        expected: {
          id: "transition",
          generation: 2,
          selectedAccount: "account-example",
          accountId: "account-example",
          siteType: "openrouter",
          scopeKey: "workspace-second-id",
          routeKey: "second",
        },
        generation: 2,
        mode: controllerModes.Single,
        transitionId: "transition",
        selectedAccount: "account-example",
        selectedRouteSiteType: "openrouter",
        routeAccountId: "account-example",
        routeWorkspace: "second",
      }),
    ).toBe(true)
  })

  it("rejects duplicate resource refs across collection cursors", async () => {
    const duplicate = createFacts("workspace-default-id", "key-example")
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi
            .fn()
            .mockResolvedValueOnce({ items: [duplicate], nextCursor: "next" })
            .mockResolvedValueOnce({ items: [duplicate] }),
        }),
        openCreateEditor: vi.fn(),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.allRows).toEqual([])
    expect(result.current.failures).toHaveProperty("account-example")
  })

  it("rejects a repeated cursor token even when each page has unique refs", async () => {
    const first = createFacts("workspace-default-id", "key-first")
    const second = createFacts("workspace-default-id", "key-second")
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi
            .fn()
            .mockResolvedValueOnce({ items: [first], nextCursor: "next" })
            .mockResolvedValueOnce({ items: [second], nextCursor: "next" }),
        }),
        openCreateEditor: vi.fn(),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.allRows).toEqual([])
    expect(result.current.failures).toHaveProperty("account-example")
  })

  it("refreshes the returned destination and keeps a created secret tied to it", async () => {
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const createdFacts = createFacts("workspace-second-id", "key-created")
    const createdSecret = {
      correlation: {
        kind: correlationKinds.AccountKeyResource,
        ref: createdFacts.ref,
      },
      displayName: "Created key",
      secret: "secret-created",
      secretAvailability: "create-response-only" as const,
      credential: {},
    }
    const resolveDestinationScopeKey = vi.fn(() => "workspace-second-id")
    const editor = {
      fields: [
        {
          fieldId: "destination",
          type: "select" as const,
          options: scopes.map((scope) => ({ value: scope.scopeKey })),
        },
      ],
      initialValues: { destination: "workspace-first-id" },
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey,
      submit: vi.fn().mockResolvedValue({
        facts: createdFacts,
        createdSecret,
      }),
    }
    const firstCollection = {
      list: vi.fn().mockResolvedValue({ items: [] }),
    }
    const secondCollection = {
      list: vi.fn().mockResolvedValue({ items: [createdFacts] }),
    }
    const openCollection = vi.fn((scopeKey: string) =>
      Promise.resolve(
        scopeKey === "workspace-first-id" ? firstCollection : secondCollection,
      ),
    )
    const replaceRoute = vi.fn()
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection,
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "first" },
        replaceRoute,
      }),
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scopes[0]))
    await act(async () => result.current.openCreate())
    await act(async () =>
      result.current.submitEditor(result.current.editor!.editorId, {
        destination: "workspace-second-id",
      }),
    )

    expect(resolveDestinationScopeKey).toHaveBeenCalledWith({
      destination: "workspace-second-id",
    })
    expect(openCollection.mock.calls.map(([scopeKey]) => scopeKey)).toEqual([
      "workspace-first-id",
      "workspace-second-id",
    ])
    expect(firstCollection.list).toHaveBeenCalledTimes(1)
    expect(secondCollection.list).toHaveBeenCalledTimes(1)
    expect(result.current.selectedScope).toEqual(scopes[1])
    expect(result.current.rows).toEqual([createdFacts])
    expect(result.current.createdSecret).toBe(createdSecret)
    expect(result.current.editor).toBeNull()
    expect(result.current.createdSecret?.correlation).toEqual({
      kind: "account-key-resource",
      ref: createdFacts.ref,
    })
    expect(replaceRoute).toHaveBeenCalledWith(
      {
        accountId: "account-example",
        workspace: "second",
      },
      { id: expect.stringMatching(/^account-key-resource-transition-\d+-1$/) },
    )
  })

  it("keeps a created secret through its owned route transition without reviving the terminal editor", async () => {
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const createdFacts = createFacts("workspace-second-id", "key-created")
    const createdSecret = {
      correlation: {
        kind: correlationKinds.AccountKeyResource,
        ref: createdFacts.ref,
      },
      displayName: "Created key",
      secret: "secret-created",
      secretAvailability: "create-response-only" as const,
      credential: {},
    }
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-second-id",
      submit: vi.fn().mockResolvedValue({ facts: createdFacts, createdSecret }),
    }
    const openCreateEditor = vi.fn().mockResolvedValue(editor)
    const openCollection = vi.fn().mockResolvedValue({
      list: vi.fn().mockResolvedValue({ items: [createdFacts] }),
    })
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection,
        openCreateEditor,
      }),
    )
    const { result } = renderHook(() => {
      const [routeParams, setRouteParams] = useState({
        accountId: "account-example",
        workspace: "first",
      })
      const [routeTransition, setRouteTransition] = useState<
        { id: string } | undefined
      >()
      const controller = useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams,
        routeTransition,
        replaceRoute: (nextRoute, transition) => {
          queueMicrotask(() =>
            setRouteParams({
              accountId: atIndex(nextRoute, "accountId"),
              workspace: atIndex(nextRoute, "workspace"),
            }),
          )
          queueMicrotask(() => setRouteTransition(transition))
        },
      })
      return { controller, routeParams, routeTransition, setRouteParams }
    })

    await waitFor(() =>
      expect(result.current.controller.selectedScope).toEqual(scopes[0]),
    )
    await act(async () => result.current.controller.openCreate())
    await act(async () =>
      result.current.controller.submitEditor(
        result.current.controller.editor!.editorId,
        {},
      ),
    )

    await waitFor(() =>
      expect(result.current.routeParams.workspace).toBe("second"),
    )
    await waitFor(() => expect(result.current.routeTransition?.id).toBeTruthy())
    await waitFor(() => expect(result.current.controller.isLoading).toBe(false))
    expect(result.current.controller.createdSecret).toBe(createdSecret)
    expect(result.current.controller.editor).toBeNull()
    expect(openCreateEditor).toHaveBeenCalledTimes(1)

    act(() =>
      result.current.setRouteParams({
        accountId: "account-example",
        workspace: "first",
      }),
    )
    await waitFor(() => expect(result.current.controller.isLoading).toBe(false))
    expect(result.current.controller.createdSecret).toBeNull()

    act(() =>
      result.current.setRouteParams({
        accountId: "account-example",
        workspace: "second",
      }),
    )
    await waitFor(() => expect(result.current.controller.isLoading).toBe(false))
    expect(result.current.controller.createdSecret).toBeNull()
    expect(openCreateEditor).toHaveBeenCalledTimes(1)
  })

  it("uses collision-free transition IDs when controllers remount", async () => {
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const facts = createFacts("workspace-second-id", "key-created")
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-second-id",
      submit: vi.fn().mockResolvedValue({
        facts,
        createdSecret: {
          correlation: {
            kind: correlationKinds.AccountKeyResource,
            ref: facts.ref,
          },
          displayName: "Created key",
          secret: "secret-created",
          secretAvailability: "create-response-only" as const,
          credential: {},
        },
      }),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [facts] }),
        }),
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    const firstReplaceRoute = vi.fn()
    const first = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "first" },
        replaceRoute: firstReplaceRoute,
      }),
    )
    await waitFor(() =>
      expect(first.result.current.selectedScope).toEqual(scopes[0]),
    )
    await act(async () => first.result.current.openCreate())
    await act(async () =>
      first.result.current.submitEditor(
        first.result.current.editor!.editorId,
        {},
      ),
    )

    first.unmount()
    const secondReplaceRoute = vi.fn()
    const second = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "first" },
        replaceRoute: secondReplaceRoute,
      }),
    )
    await waitFor(() =>
      expect(second.result.current.selectedScope).toEqual(scopes[0]),
    )
    await act(async () => second.result.current.openCreate())
    await act(async () =>
      second.result.current.submitEditor(
        second.result.current.editor!.editorId,
        {},
      ),
    )

    const firstTransition = firstReplaceRoute.mock.calls[0]?.[1] as {
      id: string
    }
    const secondTransition = secondReplaceRoute.mock.calls[0]?.[1] as {
      id: string
    }
    expect(firstTransition.id).toMatch(
      /^account-key-resource-transition-\d+-1$/,
    )
    expect(secondTransition.id).toMatch(
      /^account-key-resource-transition-\d+-1$/,
    )
    expect(secondTransition.id).not.toBe(firstTransition.id)
  })

  it("clears a created secret when a same-value route update has no owned acknowledgement", async () => {
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const facts = createFacts("workspace-second-id", "key-created")
    const createdSecret = {
      correlation: {
        kind: correlationKinds.AccountKeyResource,
        ref: facts.ref,
      },
      displayName: "Created key",
      secret: "secret-created",
      secretAvailability: "create-response-only" as const,
      credential: {},
    }
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-second-id",
      submit: vi.fn().mockResolvedValue({ facts, createdSecret }),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [facts] }),
        }),
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    const { result } = renderHook(() => {
      const [routeParams, setRouteParams] = useState({
        accountId: "account-example",
        workspace: "first",
      })
      const controller = useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams,
        replaceRoute: (nextRoute) =>
          queueMicrotask(() =>
            setRouteParams({
              accountId: atIndex(nextRoute, "accountId"),
              workspace: atIndex(nextRoute, "workspace"),
            }),
          ),
      })
      return { controller, routeParams }
    })

    await waitFor(() =>
      expect(result.current.controller.selectedScope).toEqual(scopes[0]),
    )
    await act(async () => result.current.controller.openCreate())
    await act(async () =>
      result.current.controller.submitEditor(
        result.current.controller.editor!.editorId,
        {},
      ),
    )

    await waitFor(() =>
      expect(result.current.routeParams.workspace).toBe("second"),
    )
    await waitFor(() => expect(result.current.controller.isLoading).toBe(false))
    expect(result.current.controller.createdSecret).toBeNull()
  })

  it.each([true, false])(
    "keeps a settled one-time secret when the follow-up refresh rejects (attributed=%s)",
    async (attributed) => {
      const scope = {
        scopeKey: "workspace-default-id",
        routeKey: "team",
        displayName: "Team",
        isDefault: true,
      }
      const facts = createFacts(scope.scopeKey, "key-created")
      const createdSecret = {
        correlation: attributed
          ? { kind: correlationKinds.AccountKeyResource, ref: facts.ref }
          : {
              kind: correlationKinds.AccountCreate,
              accountId: "account-example",
            },
        displayName: "Created key",
        secret: "one-time-secret-example",
        secretAvailability: "create-response-only" as const,
        credential: {},
      }
      const refreshFailure = new AccountKeyResourceError({
        code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
      })
      const editor = {
        fields: [],
        initialValues: {},
        validate: vi.fn().mockReturnValue({ valid: true }),
        resolveDestinationScopeKey: () => scope.scopeKey,
        submit: vi.fn().mockResolvedValue({
          facts: null,
          createdSecret,
        }),
      }
      const resolveDefaultScope = vi
        .fn()
        .mockResolvedValueOnce(scope)
        .mockRejectedValueOnce(refreshFailure)
      const session = {
        resolveDefaultScope,
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }
      mockNativeResourceSession(vi.fn().mockResolvedValue(session))
      const { result } = renderHook(() =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace: "team" },
        }),
      )

      await waitFor(() => expect(result.current.selectedScope).toEqual(scope))
      await act(async () => result.current.openCreate())
      const focusWorkflowId = result.current.focusWorkflowId
      expect(focusWorkflowId).toMatch(/^account-key-resource-editor-/)
      await act(async () =>
        result.current.submitEditor(result.current.editor!.editorId, {}),
      )

      expect(editor.submit).toHaveBeenCalledTimes(1)
      expect(result.current.createdSecret).toBe(createdSecret)
      expect(result.current.createdSecret?.secret).toBe(
        "one-time-secret-example",
      )
      expect(result.current.failures["account-example"]?.code).toBe(
        ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
      )
      expect(result.current.focusWorkflowId).toBe(focusWorkflowId)
      act(() => result.current.closeCreatedSecret())
      expect(result.current.focusWorkflowId).toBeNull()
    },
  )

  it("clears a terminal edit workflow after the editor settles without a secret successor", async () => {
    const scope = {
      scopeKey: "workspace-default-id",
      routeKey: "team",
      displayName: "Team",
      isDefault: true,
    }
    const facts = createFacts(scope.scopeKey, "key-existing")
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn().mockResolvedValue({ facts }),
    }
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [facts] }),
      openEditEditor: vi.fn().mockResolvedValue(editor),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue(collection),
        openCreateEditor: vi.fn(),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.rows).toEqual([facts]))
    await act(async () => result.current.openEdit(facts.ref))
    const editorId = result.current.editor!.editorId
    await act(async () => result.current.submitEditor(editorId, {}))

    expect(result.current.editor).toBeNull()
    expect(result.current.createdSecret).toBeNull()
    expect(result.current.focusWorkflowId).toBeNull()
  })

  it.each(["Example key", ""])(
    "surfaces edit success with returned name '%s' without a created secret",
    async (displayName) => {
      const scope = {
        scopeKey: "workspace-default-id",
        routeKey: "team",
        displayName: "Team",
        isDefault: true,
      }
      const facts = createFacts(scope.scopeKey, "key-existing")
      const editor = {
        fields: [],
        initialValues: {},
        validate: vi.fn().mockReturnValue({ valid: true }),
        submit: vi.fn().mockResolvedValue({ facts: { ...facts, displayName } }),
      }
      const collection = {
        list: vi.fn().mockResolvedValue({ items: [facts] }),
        openEditEditor: vi.fn().mockResolvedValue(editor),
      }
      mockNativeResourceSession(
        vi.fn().mockResolvedValue({
          resolveDefaultScope: vi.fn().mockResolvedValue(scope),
          listScopes: vi.fn().mockResolvedValue([scope]),
          openCollection: vi.fn().mockResolvedValue(collection),
          openCreateEditor: vi.fn(),
        }),
      )
      const { result } = renderHook(() =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace: "team" },
        }),
      )

      await waitFor(() => expect(result.current.rows).toEqual([facts]))
      await act(async () => result.current.openEdit(facts.ref))
      await act(async () =>
        result.current.submitEditor(result.current.editor!.editorId, {}),
      )

      expect(result.current.createdSecret).toBeNull()
      expect(toastSuccessMock).toHaveBeenCalledWith(
        displayName
          ? "keyManagement:messages.keyUpdated"
          : "keyManagement:messages.keyUpdatedSimple",
      )
    },
  )

  it("leaves the create mutation without a toast so the one-time secret stays the only feedback", async () => {
    const scope = {
      scopeKey: "workspace-default-id",
      routeKey: "team",
      displayName: "Team",
      isDefault: true,
    }
    const facts = createFacts(scope.scopeKey, "key-created")
    const createdSecret = {
      correlation: {
        kind: correlationKinds.AccountKeyResource,
        ref: facts.ref,
      },
      displayName: "Created key",
      secret: "one-time-secret-example",
      secretAvailability: "create-response-only" as const,
      credential: {},
    }
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => scope.scopeKey,
      submit: vi.fn().mockResolvedValue({ facts, createdSecret }),
    }
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [] }),
      openEditEditor: vi.fn(),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue(collection),
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.isLoading).toBe(false))
    await act(async () => result.current.openCreate())
    await act(async () =>
      result.current.submitEditor(result.current.editor!.editorId, {}),
    )

    expect(result.current.createdSecret).toBe(createdSecret)
    expect(toastSuccessMock).not.toHaveBeenCalled()
  })

  it("retains a view-owned terminal close shell until the dialog acknowledges it", async () => {
    const scope = {
      scopeKey: "workspace-default-id",
      routeKey: "team",
      displayName: "Team",
      isDefault: true,
    }
    const facts = createFacts(scope.scopeKey, "key-existing")
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn().mockResolvedValue({ facts }),
    }
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [facts] }),
      openEditEditor: vi.fn().mockResolvedValue(editor),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue(collection),
        openCreateEditor: vi.fn(),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.rows).toEqual([facts]))
    await act(async () => result.current.openEdit(facts.ref))
    await act(async () =>
      result.current.submitEditor(result.current.editor!.editorId, {}),
    )

    expect(result.current.editor).toBeNull()
    expect(result.current.terminalCloseEditor).toMatchObject({
      terminalClose: true,
    })
    act(() =>
      result.current.settleTerminalClose(
        result.current.terminalCloseEditor!.editorId,
      ),
    )
    expect(result.current.terminalCloseEditor).toBeNull()
  })

  it("blocks background resource commands while a one-time secret remains unresolved", async () => {
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const facts = createFacts(atIndex(scopes, 0).scopeKey, "key-created")
    const createdSecret = {
      correlation: {
        kind: correlationKinds.AccountKeyResource,
        ref: facts.ref,
      },
      displayName: "Created key",
      secret: "secret-created",
      secretAvailability: "create-response-only" as const,
      credential: {},
    }
    const createdEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => atIndex(scopes, 0).scopeKey,
      submit: vi.fn().mockResolvedValue({ facts, createdSecret }),
    }
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [facts] }),
      get: vi.fn(),
      openEditEditor: vi.fn(),
      delete: vi.fn(),
    }
    const session = {
      resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
      listScopes: vi.fn().mockResolvedValue(scopes),
      listScopeInventory: vi.fn().mockResolvedValue({
        scopes,
        partialFailure: {
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
        },
      }),
      refreshScopeInventory: vi.fn().mockResolvedValue({ scopes }),
      openCollection: vi.fn().mockResolvedValue(collection),
      openCreateEditor: vi.fn().mockResolvedValue(createdEditor),
    }
    mockNativeResourceSession(vi.fn().mockResolvedValue(session))
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "first" },
      }),
    )

    await waitFor(() => expect(result.current.rows).toEqual([facts]))
    await act(async () => result.current.openCreate())
    await act(async () =>
      result.current.submitEditor(result.current.editor!.editorId, {}),
    )

    expect(collection.list).toHaveBeenCalledTimes(1)
    expect(result.current.createdSecret).toBe(createdSecret)
    expect(result.current.selectScope(atIndex(scopes, 1).scopeKey)).toBe(false)
    await act(async () => result.current.openCreate())
    await act(async () => result.current.openDetail(facts.ref))
    expect(result.current.openDelete(facts.ref)).toBe(false)
    expect(session.openCreateEditor).toHaveBeenCalledTimes(1)
    expect(collection.get).not.toHaveBeenCalled()
    expect(collection.delete).not.toHaveBeenCalled()
    expect(result.current.createdSecret).toBe(createdSecret)

    const keyListCallsBeforeScopeRetry = collection.list.mock.calls.length
    await act(async () => result.current.retryScopeInventory())
    expect(session.refreshScopeInventory).toHaveBeenCalledOnce()
    expect(result.current.scopeInventoryFailure).toBeNull()
    expect(result.current.createdSecret).toBe(createdSecret)
    expect(collection.list).toHaveBeenCalledTimes(keyListCallsBeforeScopeRetry)
  })

  it("fresh-reads the derived create destination after an uncertain result", async () => {
    const refreshedDestination = deferred<any>()
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const resolveDestinationScopeKey = vi.fn(() => "workspace-second-id")
    const editor = {
      fields: [
        {
          fieldId: "destination",
          type: "select" as const,
          options: scopes.map((scope) => ({ value: scope.scopeKey })),
        },
      ],
      initialValues: { destination: "workspace-first-id" },
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey,
      submit: vi.fn().mockRejectedValue(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
        }),
      ),
    }
    const firstCollection = {
      list: vi.fn().mockResolvedValue({ items: [] }),
    }
    const secondCollection = {
      list: vi.fn(() => refreshedDestination.promise),
    }
    const openCollection = vi.fn((scopeKey: string) =>
      Promise.resolve(
        scopeKey === "workspace-first-id" ? firstCollection : secondCollection,
      ),
    )
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection,
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    const { result, rerender } = renderHook(
      ({ workspace }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace },
        }),
      { initialProps: { workspace: "first" } },
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scopes[0]))
    await act(async () => result.current.openCreate())
    act(() => {
      void result.current.submitEditor(result.current.editor!.editorId, {
        destination: "workspace-second-id",
      })
    })
    await waitFor(() => expect(result.current.freshReadRequired).toBe(true))
    expect(resolveDestinationScopeKey).toHaveBeenCalledWith({
      destination: "workspace-second-id",
    })
    expect(openCollection.mock.calls.map(([scopeKey]) => scopeKey)).toEqual([
      "workspace-first-id",
      "workspace-second-id",
    ])
    expect(firstCollection.list).toHaveBeenCalledTimes(1)
    expect(editor.submit).toHaveBeenCalledTimes(1)

    await act(async () => result.current.refresh())
    expect(result.current.selectedScope).toEqual(scopes[0])
    expect(result.current.freshReadRequired).toBe(false)

    rerender({ workspace: "second" })
    await act(async () => refreshedDestination.resolve({ items: [] }))
    await waitFor(() => expect(result.current.freshReadRequired).toBe(false))
    expect(result.current.selectedScope).toEqual(scopes[1])
    expect(editor.submit).toHaveBeenCalledTimes(1)
  })

  it("locks mutations after an uncertain result until a fresh inventory read completes", async () => {
    const refreshedList = deferred<any>()
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-default-id",
      submit: vi.fn().mockRejectedValue(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
          message: "connection lost",
        }),
      ),
    }
    const list = vi.fn(() => refreshedList.promise)
    list.mockResolvedValueOnce({ items: [] })
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue({ list }),
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.selectedScope).not.toBeNull())
    await act(async () => result.current.openCreate())
    const editorId = result.current.editor!.editorId
    act(() => {
      void result.current.submitEditor(editorId, {})
    })
    await waitFor(() => expect(result.current.freshReadRequired).toBe(true))
    expect(toastWarningMock).toHaveBeenCalledWith(
      expect.stringContaining("connection lost"),
      expect.objectContaining({
        duration: Infinity,
      }),
    )
    act(() => {
      void result.current.submitEditor(editorId, {})
    })
    expect(editor.submit).toHaveBeenCalledTimes(1)
    refreshedList.resolve({ items: [] })
    await waitFor(() => expect(result.current.freshReadRequired).toBe(false))
    expect(toastWarningMock).toHaveBeenCalledTimes(1)
    expect(toastSuccessMock).not.toHaveBeenCalled()
  })

  it("keeps uncertain fresh-read locks scoped to their account and workspace", async () => {
    const accountARefresh = deferred<any>()
    const accountAList = vi
      .fn()
      .mockResolvedValueOnce({ items: [] })
      .mockImplementationOnce(() => accountARefresh.promise)
      .mockResolvedValue({ items: [] })
    const accountBList = vi.fn().mockResolvedValue({ items: [] })
    const accountAEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-a-id",
      submit: vi.fn().mockRejectedValue(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
        }),
      ),
    }
    const accountBFacts = {
      ...createFacts("workspace-b-id", "key-b"),
      ref: {
        ...createFacts("workspace-b-id", "key-b").ref,
        accountId: "account-b",
      },
    }
    const accountBEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-b-id",
      submit: vi.fn().mockResolvedValue({ facts: accountBFacts }),
    }
    const createSession = (accountId: string) => {
      const isAccountA = accountId === "account-a"
      const scope = {
        scopeKey: isAccountA ? "workspace-a-id" : "workspace-b-id",
        routeKey: "team",
        displayName: isAccountA ? "Workspace A" : "Workspace B",
        isDefault: true,
      }
      return {
        resolveDefaultScope: vi.fn().mockResolvedValue(scope),
        listScopes: vi.fn().mockResolvedValue([scope]),
        openCollection: vi.fn().mockResolvedValue({
          list: isAccountA ? accountAList : accountBList,
        }),
        openCreateEditor: vi
          .fn()
          .mockResolvedValue(isAccountA ? accountAEditor : accountBEditor),
      }
    }
    createDisplayAccountApiContextMock.mockImplementation((account: any) => ({
      accountKeyResources: {
        open: vi.fn().mockResolvedValue(createSession(account.id)),
      },
      request: {},
    }))
    const accounts = [
      { ...createAccount("account-a"), baseUrl: "https://a.example.invalid" },
      { ...createAccount("account-b"), baseUrl: "https://b.example.invalid" },
    ]
    const { result, rerender } = renderHook(
      ({ selectedAccount }) =>
        useAccountKeyResourceController({
          accounts,
          selectedAccount,
          routeParams: { accountId: selectedAccount, workspace: "team" },
        }),
      { initialProps: { selectedAccount: "account-a" } },
    )

    await waitFor(() =>
      expect(result.current.selectedScope?.scopeKey).toBe("workspace-a-id"),
    )
    await act(async () => result.current.openCreate())
    act(() => {
      void result.current.submitEditor(result.current.editor!.editorId, {})
    })
    await waitFor(() => expect(result.current.freshReadRequired).toBe(true))

    rerender({ selectedAccount: "account-b" })
    await waitFor(() =>
      expect(result.current.selectedScope?.scopeKey).toBe("workspace-b-id"),
    )
    expect(result.current.freshReadRequired).toBe(false)
    await act(async () => accountARefresh.reject(new Error("late A read")))
    expect(result.current.freshReadRequired).toBe(false)

    await act(async () => result.current.openCreate())
    await act(async () =>
      result.current.submitEditor(result.current.editor!.editorId, {}),
    )
    expect(accountBEditor.submit).toHaveBeenCalledTimes(1)

    rerender({ selectedAccount: "account-a" })
    await waitFor(() =>
      expect(result.current.selectedScope?.scopeKey).toBe("workspace-a-id"),
    )
    expect(result.current.freshReadRequired).toBe(false)
  })

  it("keys uncertain locks to canonical native collection identity", async () => {
    const lateWorkspaceBRead = deferred<any>()
    const lateWorkspaceCRead = deferred<any>()
    const workspaceB = {
      scopeKey: "workspace-b-id",
      routeKey: "workspace-b",
      displayName: "Workspace B",
      isDefault: true,
    }
    const canonicalWorkspaceB = {
      ...workspaceB,
      routeKey: "workspace-b-canonical",
    }
    const workspaceC = {
      scopeKey: "workspace-c-id",
      routeKey: "workspace-c",
      displayName: "Workspace C",
      isDefault: false,
    }
    const workspaceCFacts = createFacts(workspaceC.scopeKey, "key-c")
    const workspaceBFacts = createFacts(workspaceB.scopeKey, "key-b")
    const workspaceBList = vi
      .fn()
      .mockResolvedValueOnce({ items: [] })
      .mockImplementationOnce(() => lateWorkspaceBRead.promise)
      .mockResolvedValueOnce({ items: [workspaceBFacts] })
    const workspaceCList = vi
      .fn()
      .mockResolvedValueOnce({ items: [workspaceCFacts] })
      .mockImplementationOnce(() => lateWorkspaceCRead.promise)
      .mockImplementationOnce(() => lateWorkspaceCRead.promise)
    const workspaceBEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => workspaceB.scopeKey,
      submit: vi.fn().mockRejectedValue(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
        }),
      ),
    }
    const workspaceCEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => workspaceC.scopeKey,
      submit: vi.fn().mockRejectedValue(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
        }),
      ),
    }
    const listScopes = vi
      .fn()
      .mockResolvedValueOnce([workspaceB, workspaceC])
      .mockResolvedValue([canonicalWorkspaceB, workspaceC])
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(workspaceB),
        listScopes,
        openCollection: vi.fn((scopeKey: string) =>
          Promise.resolve({
            list:
              scopeKey === workspaceB.scopeKey
                ? workspaceBList
                : workspaceCList,
          }),
        ),
        openCreateEditor: vi.fn((scopeKey: string) =>
          Promise.resolve(
            scopeKey === workspaceB.scopeKey
              ? workspaceBEditor
              : workspaceCEditor,
          ),
        ),
      }),
    )
    const { result, rerender } = renderHook(
      ({ workspace }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace },
        }),
      { initialProps: { workspace: workspaceB.routeKey } },
    )

    await waitFor(() =>
      expect(result.current.selectedScope?.scopeKey).toBe(workspaceB.scopeKey),
    )
    await act(async () => result.current.openCreate())
    act(() => {
      void result.current.submitEditor(result.current.editor!.editorId, {})
    })
    await waitFor(() => expect(workspaceBList).toHaveBeenCalledTimes(2))

    rerender({ workspace: workspaceC.routeKey })
    await waitFor(() =>
      expect(result.current.selectedScope?.scopeKey).toBe(workspaceC.scopeKey),
    )
    await act(async () => result.current.openCreate())
    expect(result.current.editor?.mode).toBe(editorModes.Create)
    act(() => {
      void result.current.submitEditor(result.current.editor!.editorId, {})
    })
    await waitFor(() => expect(workspaceCList).toHaveBeenCalledTimes(2))
    expect(workspaceCEditor.submit).toHaveBeenCalledTimes(1)

    await act(async () => lateWorkspaceBRead.resolve({ items: [] }))
    expect(result.current.freshReadRequired).toBe(true)

    rerender({ workspace: "workspace-b-alias" })
    await waitFor(() =>
      expect(result.current.selectedScope?.routeKey).toBe(
        canonicalWorkspaceB.routeKey,
      ),
    )
    await act(async () => result.current.openCreate())
    expect(result.current.editor?.mode).toBe(editorModes.Create)

    rerender({ workspace: workspaceC.routeKey })
    await waitFor(() => expect(workspaceCList).toHaveBeenCalledTimes(3))
    expect(result.current.freshReadRequired).toBe(true)
    await act(async () =>
      lateWorkspaceCRead.resolve({ items: [workspaceCFacts] }),
    )
    await waitFor(() => expect(result.current.freshReadRequired).toBe(false))
  })

  it("keeps a stale uncertain create dirty without blocking another workspace", async () => {
    const pendingWorkspaceBCreate = deferred<any>()
    const workspaceB = {
      scopeKey: "workspace-b-id",
      routeKey: "workspace-b",
      displayName: "Workspace B",
      isDefault: true,
    }
    const workspaceC = {
      scopeKey: "workspace-c-id",
      routeKey: "workspace-c",
      displayName: "Workspace C",
      isDefault: false,
    }
    const workspaceCFacts = createFacts(workspaceC.scopeKey, "key-c")
    const pendingWorkspaceCSubmit = deferred<any>()
    const firstWorkspaceBEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => workspaceB.scopeKey,
      submit: vi.fn(() => pendingWorkspaceBCreate.promise),
    }
    const returnedWorkspaceBEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => workspaceB.scopeKey,
      submit: vi.fn(),
    }
    const workspaceCEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => workspaceC.scopeKey,
      submit: vi.fn(() => pendingWorkspaceCSubmit.promise),
    }
    const openCreateEditor = vi.fn((scopeKey: string) =>
      Promise.resolve(
        scopeKey === workspaceC.scopeKey
          ? workspaceCEditor
          : openCreateEditor.mock.calls.filter(
                ([candidate]) => candidate === workspaceB.scopeKey,
              ).length === 1
            ? firstWorkspaceBEditor
            : returnedWorkspaceBEditor,
      ),
    )
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(workspaceB),
        listScopes: vi.fn().mockResolvedValue([workspaceB, workspaceC]),
        openCollection: vi.fn((scopeKey: string) =>
          Promise.resolve({
            list: vi.fn().mockResolvedValue({
              items: scopeKey === workspaceC.scopeKey ? [workspaceCFacts] : [],
            }),
          }),
        ),
        openCreateEditor,
      }),
    )
    const { result, rerender } = renderHook(
      ({ workspace }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace },
        }),
      { initialProps: { workspace: workspaceB.routeKey } },
    )

    await waitFor(() =>
      expect(result.current.selectedScope?.scopeKey).toBe(workspaceB.scopeKey),
    )
    await act(async () => result.current.openCreate())
    let workspaceBSubmit!: Promise<unknown>
    act(() => {
      workspaceBSubmit = result.current.submitEditor(
        result.current.editor!.editorId,
        {},
      )
    })
    await waitFor(() =>
      expect(firstWorkspaceBEditor.submit).toHaveBeenCalledTimes(1),
    )

    rerender({ workspace: workspaceC.routeKey })
    await waitFor(() =>
      expect(result.current.selectedScope?.scopeKey).toBe(workspaceC.scopeKey),
    )
    await act(async () => result.current.openCreate())
    let workspaceCSubmit!: Promise<unknown>
    act(() => {
      workspaceCSubmit = result.current.submitEditor(
        result.current.editor!.editorId,
        {},
      )
    })
    await waitFor(() =>
      expect(workspaceCEditor.submit).toHaveBeenCalledTimes(1),
    )
    await act(async () => {
      pendingWorkspaceCSubmit.resolve({ facts: workspaceCFacts })
      await workspaceCSubmit
    })

    rerender({ workspace: workspaceB.routeKey })
    await waitFor(() =>
      expect(result.current.selectedScope?.scopeKey).toBe(workspaceB.scopeKey),
    )
    await act(async () => result.current.openCreate())
    act(() => {
      void result.current.submitEditor(result.current.editor!.editorId, {})
    })
    expect(returnedWorkspaceBEditor.submit).not.toHaveBeenCalled()

    await act(async () => {
      pendingWorkspaceBCreate.reject(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
        }),
      )
      await workspaceBSubmit
    })
    await waitFor(() => expect(result.current.freshReadRequired).toBe(true))
    expect(result.current.editor?.feedback).toBeNull()
  })

  it("keeps a stale uncertain delete dirty without blocking another workspace", async () => {
    const pendingWorkspaceBDelete = deferred<void>()
    const workspaceB = {
      scopeKey: "workspace-b-id",
      routeKey: "workspace-b",
      displayName: "Workspace B",
      isDefault: true,
    }
    const workspaceC = {
      scopeKey: "workspace-c-id",
      routeKey: "workspace-c",
      displayName: "Workspace C",
      isDefault: false,
    }
    const workspaceBFacts = createFacts(workspaceB.scopeKey, "key-b")
    const workspaceCFacts = createFacts(workspaceC.scopeKey, "key-c")
    const pendingWorkspaceCSubmit = deferred<any>()
    const workspaceCEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => workspaceC.scopeKey,
      submit: vi.fn(() => pendingWorkspaceCSubmit.promise),
    }
    const workspaceBCollection = {
      list: vi.fn().mockResolvedValue({ items: [workspaceBFacts] }),
      delete: vi.fn(() => pendingWorkspaceBDelete.promise),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(workspaceB),
        listScopes: vi.fn().mockResolvedValue([workspaceB, workspaceC]),
        openCollection: vi.fn((scopeKey: string) =>
          Promise.resolve(
            scopeKey === workspaceB.scopeKey
              ? workspaceBCollection
              : {
                  list: vi.fn().mockResolvedValue({ items: [workspaceCFacts] }),
                },
          ),
        ),
        openCreateEditor: vi.fn((scopeKey: string) =>
          Promise.resolve(
            scopeKey === workspaceC.scopeKey ? workspaceCEditor : undefined,
          ),
        ),
      }),
    )
    const { result, rerender } = renderHook(
      ({ workspace }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace },
        }),
      { initialProps: { workspace: workspaceB.routeKey } },
    )

    await waitFor(() => expect(result.current.rows).toEqual([workspaceBFacts]))
    act(() => {
      expect(result.current.openDelete(workspaceBFacts.ref)).toBe(true)
    })
    await waitFor(() =>
      expect(result.current.deleteState.ref).toEqual(workspaceBFacts.ref),
    )
    let workspaceBDelete!: Promise<unknown>
    act(() => {
      workspaceBDelete = result.current.confirmDelete()
    })
    await waitFor(() =>
      expect(workspaceBCollection.delete).toHaveBeenCalledTimes(1),
    )

    rerender({ workspace: workspaceC.routeKey })
    await waitFor(() =>
      expect(result.current.selectedScope?.scopeKey).toBe(workspaceC.scopeKey),
    )
    await act(async () => result.current.openCreate())
    let workspaceCSubmit!: Promise<unknown>
    act(() => {
      workspaceCSubmit = result.current.submitEditor(
        result.current.editor!.editorId,
        {},
      )
    })
    await waitFor(() =>
      expect(workspaceCEditor.submit).toHaveBeenCalledTimes(1),
    )
    await act(async () => {
      pendingWorkspaceCSubmit.resolve({ facts: workspaceCFacts })
      await workspaceCSubmit
    })

    rerender({ workspace: workspaceB.routeKey })
    await waitFor(() => expect(result.current.rows).toEqual([workspaceBFacts]))
    await act(async () => {
      pendingWorkspaceBDelete.reject(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
        }),
      )
      await workspaceBDelete
    })
    await waitFor(() => expect(result.current.freshReadRequired).toBe(true))
    expect(result.current.deleteState.failure).toBeNull()
  })

  it("ignores an aborted detail request after a replacement detail succeeds", async () => {
    const firstFacts = createFacts("workspace-default-id", "key-first")
    const secondFacts = createFacts("workspace-default-id", "key-second")
    const firstDetail = deferred<any>()
    const secondDetail = deferred<any>()
    let firstSignal: AbortSignal | undefined
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [firstFacts, secondFacts] }),
      get: vi.fn((ref: any, options: { signal?: AbortSignal }) => {
        if (ref.resourceId === firstFacts.ref.resourceId) {
          firstSignal = options.signal
          return firstDetail.promise
        }
        return secondDetail.promise
      }),
      openEditEditor: vi.fn(),
      delete: vi.fn(),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue(collection),
        openCreateEditor: vi.fn(),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.rows).toHaveLength(2))
    let firstRequest!: Promise<void>
    act(() => {
      firstRequest = result.current.openDetail(firstFacts.ref)
    })
    await waitFor(() => expect(collection.get).toHaveBeenCalledTimes(1))

    let secondRequest!: Promise<void>
    act(() => {
      secondRequest = result.current.openDetail(secondFacts.ref)
    })
    await waitFor(() => expect(firstSignal?.aborted).toBe(true))

    const expandedSecondFacts = {
      ...secondFacts,
      displayName: "Second key details",
    }
    await act(async () => {
      secondDetail.resolve(expandedSecondFacts)
      await Promise.all([firstRequest, secondRequest])
    })

    expect(result.current.detail).toBe(expandedSecondFacts)
    expect(result.current.detailFailure).toBeNull()
    expect(result.current.isDetailLoading).toBe(false)
  })

  it("loads details and serializes delete commands with redacted analytics", async () => {
    startProductAnalyticsActionMock.mockReturnValue({
      complete: trackCompleteMock,
    })
    const facts = createFacts("workspace-default-id", "key-example")
    const remove = deferred<void>()
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [facts] }),
      get: vi.fn().mockResolvedValue({
        ...facts,
        fields: [{ fieldId: "hash", label: "Hash", value: "hash-example" }],
      }),
      openEditEditor: vi.fn().mockResolvedValue({
        fields: [],
        initialValues: {},
        validate: vi.fn().mockReturnValue({ valid: true }),
        submit: vi.fn(),
      }),
      delete: vi.fn(() => remove.promise),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue(collection),
        openCreateEditor: vi.fn(),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(async () => result.current.openDetail(facts.ref))
    expect(result.current.detail?.fields).toEqual([
      { fieldId: "hash", label: "Hash", value: "hash-example" },
    ])
    await act(async () => result.current.openEdit(facts.ref))
    expect(result.current.editor?.mode).toBe(editorModes.Edit)
    act(() => result.current.closeEditor(result.current.editor!.editorId))
    let opened = false
    act(() => {
      opened = result.current.openDelete(facts.ref)
    })
    expect(opened).toBe(true)
    await waitFor(() => expect(result.current.deleteState.isOpen).toBe(true))
    act(() => {
      void result.current.confirmDelete()
    })
    await waitFor(() => expect(collection.delete).toHaveBeenCalledTimes(1))
    act(() => {
      void result.current.confirmDelete()
    })
    expect(collection.delete).toHaveBeenCalledTimes(1)
    await act(async () => remove.resolve())
    await waitFor(() => expect(result.current.deleteState.isOpen).toBe(false))
    expect(collection.list).toHaveBeenCalledTimes(1)
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.DeleteAccountToken,
      }),
    )
    const calls = JSON.stringify([
      startProductAnalyticsActionMock.mock.calls,
      trackCompleteMock.mock.calls,
    ])
    for (const value of ["account-example", "key-example", "hash-example"]) {
      expect(calls).not.toContain(value)
    }
  })

  it("revokes an accepted key while retaining its disabled record", async () => {
    const facts = {
      ...createFacts("workspace-example", "key-to-revoke"),
      actions: { canUpdate: true, canDelete: true, canRevoke: true },
    }
    const revoked = {
      ...facts,
      status: "disabled" as const,
      actions: { canUpdate: false, canDelete: true, canRevoke: false },
    }
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [facts] }),
      get: vi.fn(),
      delete: vi.fn(),
      revoke: vi.fn().mockResolvedValue(revoked),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-example",
          routeKey: "workspace-example",
          displayName: "Workspace",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue(collection),
        openCreateEditor: vi.fn(),
      }),
    )
    const account = createAccount("account-example")
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [account],
        selectedAccount: account.id,
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    const key = buildAccountKeyResourceRuntimeKey(account, {
      ref: facts.ref,
      label: facts.displayName,
      secret: "",
    })
    await accountRuntimeKeySecretCache.resolve(
      account,
      key,
      async () => "before-revoke",
    )
    act(() => {
      expect(result.current.openRevoke(facts.ref)).toBe(true)
    })
    await act(async () => {
      expect(await result.current.confirmDelete()).toBe(true)
    })
    expect(collection.revoke).toHaveBeenCalledTimes(1)
    expect(accountRuntimeKeySecretCache.peek(account, key)).toBeUndefined()
    expect(collection.delete).not.toHaveBeenCalled()
    expect(result.current.rows[0]!.status).toBe("disabled")
    expect(result.current.rows).toHaveLength(1)
    act(() => {
      expect(result.current.openRevoke(facts.ref)).toBe(false)
    })
  })

  it("retains the key when revocation becomes unavailable", async () => {
    const facts = {
      ...createFacts("workspace-example", "key-to-revoke"),
      actions: { canUpdate: true, canDelete: true, canRevoke: true },
    }
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [facts] }),
      get: vi.fn(),
      delete: vi.fn(),
      revoke: undefined,
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-example",
          routeKey: "workspace-example",
          displayName: "Workspace",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue(collection),
        openCreateEditor: vi.fn(),
      }),
    )
    const account = createAccount("account-example")
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [account],
        selectedAccount: account.id,
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    act(() => {
      expect(result.current.openRevoke(facts.ref)).toBe(true)
    })
    await act(async () => {
      expect(await result.current.confirmDelete()).toBe(false)
    })
    expect(collection.delete).not.toHaveBeenCalled()
    expect(result.current.rows).toHaveLength(1)
    expect(result.current.deleteState.failure?.code).toBe("unavailable")
  })

  it("removes only the acknowledged key without reloading inventory or scopes", async () => {
    const remove = deferred<void>()
    const facts = createFacts("workspace-example", "key-to-delete")
    const siblingFacts = createFacts("workspace-example", "key-to-keep")
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [facts, siblingFacts] }),
      get: vi.fn(),
      delete: vi.fn().mockImplementation(() => remove.promise),
      create: vi.fn(),
      update: vi.fn(),
    }
    const session = {
      resolveDefaultScope: vi.fn().mockResolvedValue({
        scopeKey: "workspace-example",
        routeKey: "workspace-example",
        displayName: "Workspace",
        isDefault: true,
      }),
      listScopes: vi.fn().mockResolvedValue([]),
      openCollection: vi.fn().mockResolvedValue(collection),
      openCreateEditor: vi.fn(),
    }
    mockNativeResourceSession(vi.fn().mockResolvedValue(session))

    const account = createAccount("account-example")
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [account],
        selectedAccount: account.id,
      }),
    )

    await waitFor(() =>
      expect(result.current.rows).toEqual([facts, siblingFacts]),
    )

    act(() => {
      result.current.openDelete(facts.ref)
    })
    await waitFor(() => expect(result.current.deleteState.isOpen).toBe(true))

    let deletePromise!: Promise<boolean>
    const onDeleted = vi.fn()
    act(() => {
      deletePromise = result.current.confirmDelete()
      void deletePromise.then(onDeleted)
    })

    await waitFor(() => expect(collection.delete).toHaveBeenCalledTimes(1))
    expect(result.current.rows).toEqual([facts, siblingFacts])

    await act(async () => remove.resolve())

    await waitFor(() => expect(result.current.rows).toEqual([siblingFacts]))
    expect(result.current.deleteState.isOpen).toBe(false)

    expect(onDeleted).toHaveBeenCalledWith(true)
    expect(await deletePromise).toBe(true)
    expect(collection.list).toHaveBeenCalledTimes(1)
    expect(session.listScopes).toHaveBeenCalledTimes(1)
    expect(session.resolveDefaultScope).toHaveBeenCalledTimes(1)
    expect(result.current.freshReadRequired).toBe(false)
    act(() => expect(result.current.openDelete(siblingFacts.ref)).toBe(true))
    collection.list.mockResolvedValue({ items: [siblingFacts] })
    await act(async () => result.current.refresh())
    expect(collection.list).toHaveBeenCalledTimes(2)
    expect(result.current.rows).toEqual([siblingFacts])
  })

  it("rejects foreign account, site, and scope refs for every resource command", async () => {
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [] }),
      get: vi.fn(),
      openEditEditor: vi.fn(),
      delete: vi.fn(),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-current-id",
          routeKey: "current",
          displayName: "Current",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue(collection),
        openCreateEditor: vi.fn(),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: {
          accountId: "account-example",
          workspace: "current",
        },
      }),
    )
    await waitFor(() => expect(result.current.selectedScope).not.toBeNull())
    const invalidRefs = [
      {
        ...createFacts("workspace-current-id", "foreign-account").ref,
        accountId: "account-foreign",
      },
      {
        ...createFacts("workspace-current-id", "foreign-site").ref,
        siteType: "new-api" as const,
      },
      createFacts("workspace-stale-id", "stale-scope").ref,
    ]

    for (const ref of invalidRefs) {
      await act(async () => result.current.openDetail(ref as any))
      await act(async () => result.current.openEdit(ref as any))
      let opened = true
      act(() => {
        opened = result.current.openDelete(ref as any)
      })
      expect(opened).toBe(false)
      expect(await result.current.confirmDelete()).toBe(false)
    }

    expect(collection.get).not.toHaveBeenCalled()
    expect(collection.openEditEditor).not.toHaveBeenCalled()
    expect(collection.delete).not.toHaveBeenCalled()
  })

  it("tracks an applied edit as an update without leaking submitted values", async () => {
    const facts = createFacts("workspace-default-id", "key-example")
    const editor = {
      fields: [],
      initialValues: { member: "member-raw" },
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn().mockResolvedValue({ facts }),
    }
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [facts] }),
      openEditEditor: vi.fn().mockResolvedValue(editor),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue(collection),
        openCreateEditor: vi.fn(),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(async () => result.current.openEdit(facts.ref))
    await act(async () => {
      await result.current.submitEditor(result.current.editor!.editorId, {
        member: "member-raw",
        limit: "limit-example",
        hash: "hash-example",
        secret: "secret-example",
        callbackUrl: "https://example.invalid/path",
      })
    })
    expect(editor.submit).toHaveBeenCalledTimes(1)
    expect(collection.list).toHaveBeenCalledTimes(1)
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.UpdateAccountToken,
      }),
    )
    expect(startProductAnalyticsActionMock).not.toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.CreateAccountToken,
      }),
    )
    expect(trackCompleteMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({ insights: expect.any(Object) }),
    )
    const calls = JSON.stringify([
      startProductAnalyticsActionMock.mock.calls,
      trackCompleteMock.mock.calls,
    ])
    for (const value of [
      "account-example",
      "key-example",
      "Example key",
      "member-raw",
      "limit-example",
      "hash-example",
      "secret-example",
      "https://example.invalid/path",
    ]) {
      expect(calls).not.toContain(value)
    }
  })

  it("tracks a deterministic edit failure without refresh, lock, or replay", async () => {
    const facts = createFacts("workspace-raw-id", "key-raw-id")
    const upstreamError = new AccountKeyResourceError({
      code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unexpected,
      message: "upstream message",
    })
    const editor = {
      fields: [],
      initialValues: { member: "member-raw" },
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn().mockRejectedValue(upstreamError),
    }
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [facts] }),
      openEditEditor: vi.fn().mockResolvedValue(editor),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-raw-id",
          routeKey: "team",
          displayName: "Workspace Raw Name",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue(collection),
        openCreateEditor: vi.fn(),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [
          {
            ...createAccount("account-raw-id"),
            name: "Account Raw Name",
            baseUrl: "https://example.invalid/raw-path",
          },
        ],
        selectedAccount: "account-raw-id",
        routeParams: { accountId: "account-raw-id", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    const ref = {
      ...facts.ref,
      accountId: "account-raw-id",
    }
    await act(async () => result.current.openEdit(ref))
    await act(async () => {
      await result.current.submitEditor(result.current.editor!.editorId, {
        member: "member-raw",
        limit: "limit-example",
        hash: "hash-example",
        secret: "secret-example",
        callbackUrl: "https://example.invalid/raw-path",
      })
    })
    expect(editor.submit).toHaveBeenCalledTimes(1)
    expect(collection.list).toHaveBeenCalledTimes(1)
    expect(result.current.freshReadRequired).toBe(false)
    expect(result.current.editor?.feedback?.code).toBe(
      ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unexpected,
    )
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.UpdateAccountToken,
      }),
    )
    expect(startProductAnalyticsActionMock).not.toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.CreateAccountToken,
      }),
    )
    expect(trackCompleteMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      expect.objectContaining({
        errorCategory: "unknown",
        insights: expect.any(Object),
      }),
    )
    const calls = JSON.stringify([
      startProductAnalyticsActionMock.mock.calls,
      trackCompleteMock.mock.calls,
    ])
    for (const value of [
      "account-raw-id",
      "Account Raw Name",
      "workspace-raw-id",
      "Workspace Raw Name",
      "key-raw-id",
      "member-raw",
      "limit-example",
      "hash-example",
      "upstream message",
      "secret-example",
      "https://example.invalid/raw-path",
    ]) {
      expect(calls).not.toContain(value)
    }
  })

  it("ignores a late edit result after the workspace and editor generation change", async () => {
    const editResult = deferred<any>()
    const scopes = [
      {
        scopeKey: "workspace-first-id",
        routeKey: "first",
        displayName: "First",
        isDefault: true,
      },
      {
        scopeKey: "workspace-second-id",
        routeKey: "second",
        displayName: "Second",
        isDefault: false,
      },
    ]
    const firstFacts = createFacts("workspace-first-id", "key-first")
    const secondFacts = createFacts("workspace-second-id", "key-second")
    const editEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      submit: vi.fn(() => editResult.promise),
    }
    const firstCollection = {
      list: vi.fn().mockResolvedValue({ items: [firstFacts] }),
      openEditEditor: vi.fn().mockResolvedValue(editEditor),
    }
    const secondCollection = {
      list: vi.fn().mockResolvedValue({ items: [secondFacts] }),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue(scopes[0]),
        listScopes: vi.fn().mockResolvedValue(scopes),
        openCollection: vi.fn((scopeKey: string) =>
          Promise.resolve(
            scopeKey === "workspace-first-id"
              ? firstCollection
              : secondCollection,
          ),
        ),
        openCreateEditor: vi.fn(),
      }),
    )
    const { result, rerender } = renderHook(
      ({ workspace }) =>
        useAccountKeyResourceController({
          accounts: [createAccount("account-example")],
          selectedAccount: "account-example",
          routeParams: { accountId: "account-example", workspace },
        }),
      { initialProps: { workspace: "first" } },
    )

    await waitFor(() => expect(result.current.rows).toEqual([firstFacts]))
    await act(async () => result.current.openEdit(firstFacts.ref))
    act(() => {
      void result.current.submitEditor(result.current.editor!.editorId, {})
    })
    await waitFor(() => expect(editEditor.submit).toHaveBeenCalledTimes(1))

    rerender({ workspace: "second" })
    await waitFor(() => expect(result.current.rows).toEqual([secondFacts]))
    await act(async () =>
      editResult.resolve({
        facts: firstFacts,
        createdSecret: {
          correlation: {
            kind: correlationKinds.AccountKeyResource,
            ref: firstFacts.ref,
          },
          displayName: "Late secret",
          secret: "secret-late-example",
          secretAvailability: "create-response-only",
          credential: {},
        },
      }),
    )

    expect(result.current.rows).toEqual([secondFacts])
    expect(result.current.editor).toBeNull()
    expect(result.current.createdSecret).toBeNull()
    expect(firstCollection.list).toHaveBeenCalledTimes(1)
    expect(secondCollection.list).toHaveBeenCalledTimes(1)
    expect(trackCompleteMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({
        insights: expect.objectContaining({
          mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
          selectedCount: 1,
        }),
      }),
    )
  })

  it("clears a created secret on account switch and ignores a late create result", async () => {
    const submitted = deferred<any>()
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-default-id",
      submit: vi.fn(() => submitted.promise),
    }
    const facts = createFacts("workspace-default-id", "key-example")
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    const accounts = [
      createAccount("account-one"),
      createAccount("account-two"),
    ]
    const { result, rerender } = renderHook(
      ({ selectedAccount }) =>
        useAccountKeyResourceController({
          accounts,
          selectedAccount,
          routeParams: { accountId: selectedAccount, workspace: "team" },
        }),
      { initialProps: { selectedAccount: "account-one" } },
    )

    await waitFor(() => expect(result.current.selectedScope).not.toBeNull())
    await act(async () => result.current.openCreate())
    act(() => {
      void result.current.submitEditor(result.current.editor!.editorId, {})
    })
    await waitFor(() => expect(editor.submit).toHaveBeenCalledTimes(1))
    rerender({ selectedAccount: "account-two" })
    await waitFor(() => expect(result.current.createdSecret).toBeNull())
    expect(canLeaveOptionsWorkflow()).toBe(true)
    await act(async () => {
      submitted.resolve({
        facts,
        createdSecret: {
          correlation: {
            kind: correlationKinds.AccountKeyResource,
            ref: facts.ref,
          },
          displayName: "Example key",
          secret: "secret-example",
          secretAvailability: "create-response-only",
          credential: {},
        },
      })
    })
    expect(result.current.createdSecret).toBeNull()
  })

  it("does not resurrect a terminal editor when the account changes during its refresh", async () => {
    const refreshScope = deferred<any>()
    const scopeOne = {
      scopeKey: "workspace-one-id",
      routeKey: "one",
      displayName: "One",
      isDefault: true,
    }
    const scopeTwo = {
      scopeKey: "workspace-two-id",
      routeKey: "two",
      displayName: "Two",
      isDefault: true,
    }
    const facts = {
      ...createFacts(scopeOne.scopeKey, "key-created"),
      ref: {
        ...createFacts(scopeOne.scopeKey, "key-created").ref,
        accountId: "account-one",
      },
    }
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => scopeOne.scopeKey,
      submit: vi.fn().mockResolvedValue({
        facts: null,
        createdSecret: {
          correlation: {
            kind: correlationKinds.AccountKeyResource,
            ref: facts.ref,
          },
          displayName: "Created key",
          secret: "one-time-secret-example",
          secretAvailability: "create-response-only" as const,
          credential: {},
        },
      }),
    }
    const firstResolveDefaultScope = vi
      .fn()
      .mockResolvedValueOnce(scopeOne)
      .mockImplementation(() => refreshScope.promise)
    const sessionOne = {
      resolveDefaultScope: firstResolveDefaultScope,
      listScopes: vi.fn().mockResolvedValue([scopeOne]),
      openCollection: vi.fn().mockResolvedValue({
        list: vi.fn().mockResolvedValue({ items: [] }),
      }),
      openCreateEditor: vi.fn().mockResolvedValue(editor),
    }
    const sessionTwo = {
      resolveDefaultScope: vi.fn().mockResolvedValue(scopeTwo),
      listScopes: vi.fn().mockResolvedValue([scopeTwo]),
      openCollection: vi.fn().mockResolvedValue({
        list: vi.fn().mockResolvedValue({ items: [] }),
      }),
      openCreateEditor: vi.fn(),
    }
    mockNativeResourceSession(
      vi.fn((input: { account: { id: string } }) =>
        Promise.resolve(
          input.account.id === "account-one" ? sessionOne : sessionTwo,
        ),
      ),
    )
    const accounts = [
      createAccount("account-one"),
      createAccount("account-two"),
    ]
    const { result, rerender } = renderHook(
      ({ selectedAccount, workspace }) =>
        useAccountKeyResourceController({
          accounts,
          selectedAccount,
          routeParams: { accountId: selectedAccount, workspace },
        }),
      { initialProps: { selectedAccount: "account-one", workspace: "one" } },
    )

    await waitFor(() => expect(result.current.selectedScope).toEqual(scopeOne))
    await act(async () => result.current.openCreate())
    void result.current.submitEditor(result.current.editor!.editorId, {})
    await waitFor(() =>
      expect(firstResolveDefaultScope).toHaveBeenCalledTimes(2),
    )

    rerender({ selectedAccount: "account-two", workspace: "two" })
    await waitFor(() => expect(result.current.selectedScope).toEqual(scopeTwo))
    await act(async () => refreshScope.resolve(scopeOne))

    expect(result.current.selectedScope).toEqual(scopeTwo)
    expect(result.current.editor).toBeNull()
    expect(result.current.createdSecret).toBeNull()
  })

  it("ignores a late delete result after the selected account changes", async () => {
    const remove = deferred<void>()
    const facts = createFacts("workspace-default-id", "key-example")
    const collection = {
      list: vi.fn().mockResolvedValue({ items: [facts] }),
      delete: vi.fn(() => remove.promise),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue(collection),
        openCreateEditor: vi.fn(),
      }),
    )
    const accounts = [
      createAccount("account-example"),
      createAccount("account-two"),
    ]
    const { result, rerender } = renderHook(
      ({ selectedAccount }) =>
        useAccountKeyResourceController({
          accounts,
          selectedAccount,
          routeParams: { accountId: selectedAccount, workspace: "team" },
        }),
      { initialProps: { selectedAccount: "account-example" } },
    )

    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    act(() => {
      result.current.openDelete(facts.ref)
    })
    await waitFor(() => expect(result.current.deleteState.isOpen).toBe(true))
    act(() => {
      void result.current.confirmDelete()
    })
    await waitFor(() => expect(collection.delete).toHaveBeenCalledTimes(1))
    rerender({ selectedAccount: "account-two" })
    await act(async () => remove.resolve())
    await waitFor(() => expect(result.current.deleteState.isOpen).toBe(false))
    expect(result.current.freshReadRequired).toBe(false)
  })

  it("aborts an in-flight create when the controller unmounts", async () => {
    const submitted = deferred<any>()
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-default-id",
      submit: vi.fn(() => submitted.promise),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    const { result, unmount } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.selectedScope).not.toBeNull())
    await act(async () => result.current.openCreate())
    act(() => {
      void result.current.submitEditor(result.current.editor!.editorId, {})
    })
    await waitFor(() => expect(editor.submit).toHaveBeenCalledTimes(1))
    const signal = (
      editor.submit.mock.calls[0] as unknown as
        [unknown, { signal?: AbortSignal }] | undefined
    )?.[1]?.signal
    expect(canLeaveOptionsWorkflow()).toBe(false)
    unmount()
    expect(canLeaveOptionsWorkflow()).toBe(true)
    expect(signal?.aborted).toBe(true)
    await act(async () => submitted.resolve({}))
  })

  it("keeps settled secrets local to their mounted controller instance", async () => {
    const facts = createFacts("workspace-default-id", "key-example")
    const createdSecret = {
      correlation: {
        kind: correlationKinds.AccountKeyResource,
        ref: facts.ref,
      },
      displayName: "Example key",
      secret: "secret-example",
      secretAvailability: "create-response-only" as const,
      credential: {},
    }
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-default-id",
      submit: vi.fn().mockResolvedValue({ facts, createdSecret }),
    }
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    const controllerOptions = {
      accounts: [createAccount("account-example")],
      selectedAccount: "account-example",
      routeParams: { accountId: "account-example", workspace: "team" },
    }
    const first = renderHook(() =>
      useAccountKeyResourceController(controllerOptions),
    )

    await waitFor(() =>
      expect(first.result.current.selectedScope).not.toBeNull(),
    )
    await act(async () => first.result.current.openCreate())
    await act(async () =>
      first.result.current.submitEditor(
        first.result.current.editor!.editorId,
        {},
      ),
    )
    await waitFor(() =>
      expect(first.result.current.createdSecret?.secret).toBe("secret-example"),
    )
    const second = renderHook(() =>
      useAccountKeyResourceController(controllerOptions),
    )
    await waitFor(() => expect(second.result.current.isLoading).toBe(false))
    expect(second.result.current.createdSecret).toBeNull()

    expect(canLeaveOptionsWorkflow()).toBe(false)
    first.unmount()
    expect(canLeaveOptionsWorkflow()).toBe(true)

    expect(second.result.current.createdSecret).toBeNull()
  })

  it("keeps a created secret through same-turn search and public refresh commands", async () => {
    const facts = createFacts("workspace-default-id", "key-example")
    const createdSecret = {
      correlation: {
        kind: correlationKinds.AccountKeyResource,
        ref: facts.ref,
      },
      displayName: "Example key",
      secret: "secret-example",
      secretAvailability: "create-response-only" as const,
      credential: {},
    }
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-default-id",
      submit: vi.fn().mockResolvedValue({ facts, createdSecret }),
    }
    const list = vi.fn().mockResolvedValue({ items: [facts] })
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue({ list }),
        openCreateEditor: vi.fn().mockResolvedValue(editor),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.rows).toEqual([facts]))
    await act(async () => result.current.openCreate())
    await act(async () =>
      result.current.submitEditor(result.current.editor!.editorId, {}),
    )
    await waitFor(() =>
      expect(result.current.createdSecret).toBe(createdSecret),
    )
    const callsWhileSecretIsOpen = list.mock.calls.length

    await act(async () => {
      result.current.setSearch("different")
      await result.current.refresh()
    })
    expect(result.current.search).toBe("")
    expect(result.current.createdSecret).toBe(createdSecret)
    expect(list).toHaveBeenCalledTimes(callsWhileSecretIsOpen)

    act(() => result.current.recordCreatedSecretCopyResult("success"))
    act(() => result.current.recordCreatedSecretSaveResult("failure"))
    expect(result.current.createdSecret).toBe(createdSecret)

    act(() => result.current.closeCreatedSecret())
    act(() => result.current.setSearch("different"))
    await waitFor(() => expect(result.current.search).toBe("different"))
    expect(list).toHaveBeenCalledTimes(callsWhileSecretIsOpen)
    const callsAfterClose = list.mock.calls.length
    await act(async () => result.current.refresh())
    expect(list.mock.calls.length).toBeGreaterThan(callsAfterClose)
  })

  it("serializes mutations and clears one-time creation secrets when the dialog closes", async () => {
    startProductAnalyticsActionMock.mockClear()
    trackCompleteMock.mockClear()
    startProductAnalyticsActionMock.mockReturnValue({
      complete: trackCompleteMock,
    })
    const submit = deferred<any>()
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-default-id",
      submit: vi.fn(() => submit.promise),
    }
    const facts = createFacts("workspace-default-id", "key-example")
    const session = {
      resolveDefaultScope: vi.fn().mockResolvedValue({
        scopeKey: "workspace-default-id",
        routeKey: "team",
        displayName: "Team",
        isDefault: true,
      }),
      listScopes: vi.fn().mockResolvedValue([
        {
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        },
      ]),
      openCollection: vi.fn().mockResolvedValue({
        list: vi.fn().mockResolvedValue({ items: [facts] }),
        get: vi.fn(),
        openEditEditor: vi.fn(),
        delete: vi.fn(),
      }),
      openCreateEditor: vi.fn().mockResolvedValue(editor),
    }
    mockNativeResourceSession(vi.fn().mockResolvedValue(session))
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    await act(async () => result.current.openCreate())
    expect(result.current.editor?.mode).toBe(editorModes.Create)
    void result.current.submitEditor(result.current.editor!.editorId, {})
    void result.current.submitEditor(result.current.editor!.editorId, {})
    expect(editor.submit).toHaveBeenCalledTimes(1)

    await act(async () => {
      submit.resolve({
        facts,
        createdSecret: {
          correlation: {
            kind: correlationKinds.AccountKeyResource,
            ref: facts.ref,
          },
          displayName: "Example key",
          secret: "secret-example",
          secretAvailability: "create-response-only",
          credential: {},
        },
      })
    })
    await waitFor(() =>
      expect(result.current.createdSecret?.secret).toBe("secret-example"),
    )
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.CreateAccountToken,
      }),
    )
    expect(trackCompleteMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({ insights: expect.any(Object) }),
    )
    startProductAnalyticsActionMock.mockClear()
    trackCompleteMock.mockClear()
    act(() => result.current.recordCreatedSecretCopyResult("success"))
    act(() => result.current.recordCreatedSecretSaveResult("failure"))
    expect(startProductAnalyticsActionMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.CopyAccountTokenKey,
      }),
    )
    expect(startProductAnalyticsActionMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        actionId:
          PRODUCT_ANALYTICS_ACTION_IDS.SaveAccountTokenToApiCredentialProfile,
      }),
    )
    expect(trackCompleteMock).toHaveBeenNthCalledWith(
      1,
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({ insights: expect.any(Object) }),
    )
    expect(trackCompleteMock).toHaveBeenNthCalledWith(
      2,
      PRODUCT_ANALYTICS_RESULTS.Failure,
      expect.objectContaining({
        errorCategory: "unknown",
        insights: expect.any(Object),
      }),
    )
    const observerCalls = JSON.stringify([
      startProductAnalyticsActionMock.mock.calls,
      trackCompleteMock.mock.calls,
    ])
    for (const value of [
      "account-example",
      "workspace-default-id",
      "key-example",
      "Example key",
      "secret-example",
    ]) {
      expect(observerCalls).not.toContain(value)
    }
    act(() => result.current.closeCreatedSecret())
    expect(result.current.createdSecret).toBeNull()
  })

  it("exposes one failed editor-opening attempt and retries its bound request", async () => {
    const opening = deferred<any>()
    const retryOpening = deferred<any>()
    const editor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-default-id",
      submit: vi.fn(),
    }
    const openCreateEditor = vi
      .fn()
      .mockImplementationOnce(() => opening.promise)
      .mockImplementationOnce(() => retryOpening.promise)
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor,
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.selectedScope).not.toBeNull())
    act(() => {
      void result.current.openCreate()
      void result.current.openCreate()
    })
    await waitFor(() => expect(openCreateEditor).toHaveBeenCalledOnce())
    expect(result.current.editorOpening.status).toBe("loading")

    await act(async () =>
      opening.reject(
        new AccountKeyResourceError({
          code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
          message: "private provider message",
        }),
      ),
    )
    await waitFor(() =>
      expect(result.current.editorOpening.status).toBe("failure"),
    )
    expect(result.current.editorOpening).toEqual({
      attemptId: expect.any(Number),
      status: "failure",
      mode: editorModes.Create,
      failure: {
        code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
        message: "private provider message",
      },
    })

    act(() =>
      result.current.retryEditorOpening(result.current.editorOpening.attemptId),
    )
    expect(result.current.editorOpening).toEqual({
      attemptId: expect.any(Number),
      status: "loading",
      mode: editorModes.Create,
      reveal: NATIVE_RESOURCE_EDITOR_LOADING_REVEALS.Immediate,
    })
    await act(async () => retryOpening.resolve(editor))
    await waitFor(() => expect(result.current.editor).not.toBeNull())
    expect(openCreateEditor).toHaveBeenCalledTimes(2)
    expect(result.current.editorOpening.status).toBe("idle")
  })

  it("invalidates only the bound editor-opening attempt", async () => {
    const firstOpening = deferred<any>()
    const secondOpening = deferred<any>()
    const firstEditor = {
      fields: [],
      initialValues: {},
      validate: vi.fn().mockReturnValue({ valid: true }),
      resolveDestinationScopeKey: () => "workspace-default-id",
      submit: vi.fn(),
    }
    const secondEditor = { ...firstEditor }
    const openCreateEditor = vi
      .fn()
      .mockImplementationOnce(() => firstOpening.promise)
      .mockImplementationOnce(() => secondOpening.promise)
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: vi.fn().mockResolvedValue({
          scopeKey: "workspace-default-id",
          routeKey: "team",
          displayName: "Team",
          isDefault: true,
        }),
        listScopes: vi.fn().mockResolvedValue([]),
        openCollection: vi.fn().mockResolvedValue({
          list: vi.fn().mockResolvedValue({ items: [] }),
        }),
        openCreateEditor,
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [createAccount("account-example")],
        selectedAccount: "account-example",
        routeParams: { accountId: "account-example", workspace: "team" },
      }),
    )

    await waitFor(() => expect(result.current.selectedScope).not.toBeNull())
    act(() => void result.current.openCreate())
    const firstAttemptId = result.current.editorOpening.attemptId
    act(() => result.current.cancelEditorOpening(firstAttemptId))
    expect(result.current.editorOpening.status).toBe("idle")

    await act(async () => firstOpening.resolve(firstEditor))
    expect(result.current.editor).toBeNull()

    act(() => void result.current.openCreate())
    const secondAttemptId = result.current.editorOpening.attemptId
    act(() => result.current.cancelEditorOpening(firstAttemptId))
    expect(result.current.editorOpening).toEqual({
      attemptId: secondAttemptId,
      status: "loading",
      mode: editorModes.Create,
      reveal: NATIVE_RESOURCE_EDITOR_LOADING_REVEALS.Delayed,
    })

    await act(async () => secondOpening.resolve(secondEditor))
    await waitFor(() => expect(result.current.editor).not.toBeNull())
  })

  it("records source_key_unavailable when source plaintext cannot be resolved for cleanup", async () => {
    toastSuccessMock.mockClear()
    toastWarningMock.mockClear()
    const account = createAccount("account-example")
    const facts = createFacts("default", "key-secret-unavailable")
    const scope = {
      scopeKey: "default",
      routeKey: "default",
      displayName: "Default",
      isDefault: true,
    }
    const deleteFn = vi.fn()
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: async () => scope,
        listScopes: async () => [scope],
        openCollection: async () => ({
          list: async () => ({ items: [facts] }),
          delete: deleteFn,
        }),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [account],
        selectedAccount: account.id,
        routeParams: { accountId: account.id },
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    act(() => result.current.openDelete(facts.ref))
    await act(async () => {
      expect(await result.current.confirmDelete(true)).toBe(false)
    })
    expect(deleteFn).not.toHaveBeenCalled()
    expect(result.current.deleteState.failureContext).toEqual({
      stage: "linked_cleanup_prepare",
      reason: "source_key_unavailable",
    })
    expect(toastSuccessMock).not.toHaveBeenCalled()
    expect(toastWarningMock).not.toHaveBeenCalled()
  })

  it("normalizes unexpected source plaintext failures before deleting", async () => {
    const account = {
      ...createAccount("account-example"),
      siteType: SITE_TYPES.NEW_API,
    }
    const facts = {
      ...createFacts("default", "key-secret-unexpected-failure"),
      ref: {
        ...createFacts("default", "key-secret-unexpected-failure").ref,
        siteType: SITE_TYPES.NEW_API,
      },
      runtimeKey: { secretAvailable: true },
    }
    const scope = {
      scopeKey: "default",
      routeKey: "default",
      displayName: "Default",
      isDefault: true,
    }
    const deleteFn = vi.fn()
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: async () => scope,
        listScopes: async () => [scope],
        runtimeKey: {
          resolve: async () => {
            throw new Error("provider secret unavailable")
          },
        },
        openCollection: async () => ({
          list: async () => ({ items: [facts] }),
          delete: deleteFn,
        }),
      }),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [account],
        selectedAccount: account.id,
        routeParams: { accountId: account.id },
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    act(() => result.current.openDelete(facts.ref))
    await act(async () => {
      expect(await result.current.confirmDelete(true)).toBe(false)
    })

    expect(deleteFn).not.toHaveBeenCalled()
    expect(result.current.deleteState.failureContext).toEqual({
      stage: "linked_cleanup_prepare",
      reason: "source_key_unavailable",
    })
  })

  it("records linked cleanup prepare failure context without deleting the source key", async () => {
    toastSuccessMock.mockClear()
    toastWarningMock.mockClear()
    const {
      LinkedChannelCleanupPrepareError,
      LINKED_CHANNEL_CLEANUP_PREPARE_REASONS,
    } = await import("~/services/managedSites/linkedChannelCleanup")
    const account = {
      ...createAccount("account-example"),
      siteType: SITE_TYPES.NEW_API,
    }
    const facts = {
      ...createFacts("default", "key-prep-fail"),
      ref: {
        ...createFacts("default", "key-prep-fail").ref,
        siteType: SITE_TYPES.NEW_API,
      },
    }
    const scope = {
      scopeKey: "default",
      routeKey: "default",
      displayName: "Default",
      isDefault: true,
    }
    const deleteFn = vi.fn()
    mockNativeResourceSession(
      vi.fn().mockResolvedValue({
        resolveDefaultScope: async () => scope,
        listScopes: async () => [scope],
        runtimeKey: {
          resolve: async () => ({ kind: "resolved", secret: "sk-plaintext" }),
        },
        openCollection: async () => ({
          list: async () => ({ items: [facts] }),
          delete: deleteFn,
        }),
      }),
    )
    cleanupMocks.prepare.mockRejectedValueOnce(
      new LinkedChannelCleanupPrepareError(
        LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.PermissionDenied,
        { code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.PermissionDenied },
      ),
    )
    const { result } = renderHook(() =>
      useAccountKeyResourceController({
        accounts: [account],
        selectedAccount: account.id,
        routeParams: { accountId: account.id },
      }),
    )
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    act(() => result.current.openDelete(facts.ref))
    await act(async () => {
      expect(await result.current.confirmDelete(true)).toBe(false)
    })
    expect(deleteFn).not.toHaveBeenCalled()
    expect(result.current.deleteState.failureContext).toEqual({
      stage: "linked_cleanup_prepare",
      reason: "permission_denied",
    })
    expect(toastSuccessMock).not.toHaveBeenCalled()
    expect(toastWarningMock).not.toHaveBeenCalled()
  })

  it.each([
    {
      pendingTargetsCount: 1,
      pendingTaskId: "task-b",
      siteType: SITE_TYPES.NEW_API,
    },
    {
      pendingTargetsCount: 1,
      pendingTaskId: "task-dahl",
      siteType: SITE_TYPES.DAHL,
    },
    {
      pendingTargetsCount: 1,
      pendingTaskId: "task-dahl-anonymous",
      siteType: SITE_TYPES.DAHL,
      hideName: true,
    },
    { pendingTargetsCount: 1, siteType: SITE_TYPES.NEW_API },
    {
      pendingTargetsCount: 1,
      siteType: SITE_TYPES.NEW_API,
      hideName: true,
    },
    {
      pendingTargetsCount: 1,
      siteType: SITE_TYPES.NEW_API,
      noToastId: true,
    },
    { pendingTargetsCount: 0, cleanupStatus: "unconfirmed" },
  ])(
    "closes the source delete with a recovery path for $pendingTargetsCount reported targets",
    async (cleanupOutcome) => {
      toastSuccessMock.mockClear()
      toastWarningMock.mockClear()
      if (cleanupOutcome.pendingTaskId)
        toastWarningMock.mockImplementationOnce(
          (_message, options) => options.id,
        )
      else if (!("noToastId" in cleanupOutcome && cleanupOutcome.noToastId))
        toastWarningMock.mockImplementationOnce(
          (_message, options) => options.id ?? "standalone-notice",
        )
      const siteType = cleanupOutcome.siteType ?? SITE_TYPES.NEW_API
      const account = {
        ...createAccount("account-example"),
        siteType,
      }
      const facts = {
        ...createFacts("default", "key-post-pending"),
        ref: {
          ...createFacts("default", "key-post-pending").ref,
          siteType,
        },
      }
      if ("hideName" in cleanupOutcome && cleanupOutcome.hideName)
        facts.displayName = undefined as unknown as string
      const scope = {
        scopeKey: "default",
        routeKey: "default",
        displayName: "Default",
        isDefault: true,
      }
      const deleteFn = vi.fn().mockResolvedValue(undefined)
      mockNativeResourceSession(
        vi.fn().mockResolvedValue({
          resolveDefaultScope: async () => scope,
          listScopes: async () => [scope],
          runtimeKey: {
            resolve: async () => ({ kind: "resolved", secret: "sk-plaintext" }),
          },
          openCollection: async () => ({
            list: async () => ({ items: [facts] }),
            delete: deleteFn,
          }),
        }),
      )
      cleanupMocks.prepare.mockResolvedValueOnce({ id: "task-1" })
      cleanupMocks.finish.mockResolvedValueOnce(cleanupOutcome)
      const { result, unmount } = renderHook(() =>
        useAccountKeyResourceController({
          accounts: [account],
          selectedAccount: account.id,
          routeParams: { accountId: account.id },
        }),
      )
      await waitFor(() => expect(result.current.rows).toHaveLength(1))
      act(() => result.current.openDelete(facts.ref))
      await act(async () => {
        expect(await result.current.confirmDelete(true)).toBe(true)
      })
      expect(deleteFn).toHaveBeenCalledOnce()
      expect(result.current.rows).toHaveLength(0)
      expect(result.current.deleteState.isOpen).toBe(false)
      expect(toastSuccessMock).not.toHaveBeenCalled()
      if (cleanupOutcome.cleanupStatus) {
        const acknowledge = result.current.unconfirmedCleanup?.acknowledge
        expect(acknowledge).toBeTypeOf("function")
        act(() => acknowledge?.())
        expect(result.current.unconfirmedCleanup).toBeNull()
        act(() => acknowledge?.())
        expect(result.current.unconfirmedCleanup).toBeNull()
      } else {
        const messageKey =
          siteType === SITE_TYPES.DAHL
            ? "revokedWithPending"
            : "hideName" in cleanupOutcome && cleanupOutcome.hideName
              ? "deletedWithPendingSimple"
              : "deletedWithPending"
        expect(toastWarningMock).toHaveBeenCalledWith(
          `keyManagement:linkedCleanup.${messageKey}`,
          expect.objectContaining({
            id: cleanupOutcome.pendingTaskId
              ? `linked-channel-cleanup-pending:${cleanupOutcome.pendingTaskId}`
              : undefined,
            duration: Infinity,
            removeDelay: 500,
          }),
        )
        if (cleanupOutcome.pendingTaskId) {
          unmount()
          expect(toastDismissMock).toHaveBeenCalledWith(
            `linked-channel-cleanup-pending:${cleanupOutcome.pendingTaskId}`,
          )
        } else if (
          siteType !== SITE_TYPES.DAHL &&
          !("noToastId" in cleanupOutcome && cleanupOutcome.noToastId)
        ) {
          unmount()
          expect(toastDismissMock).toHaveBeenCalledWith("standalone-notice")
        } else {
          unmount()
          expect(toastDismissMock).not.toHaveBeenCalled()
        }
      }
    },
  )
})
