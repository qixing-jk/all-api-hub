import "./copyKeyDialogMocks"

import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"

import CopyKeyDialog from "~/features/AccountManagement/components/CopyKeyDialog"
import { useCopyKeyDialog } from "~/features/AccountManagement/components/CopyKeyDialog/hooks/useCopyKeyDialog"
import type { AccountKeyCreationResult } from "~/services/accounts/keys/accountKeyCreation"
import * as keyInventory from "~/services/accounts/keys/accountKeyResourceInventory"
import { createUnattributedAccountCreatedRuntimeSecret } from "~/services/accounts/keys/createdRuntimeSecret"
import { AccountKeyResourceError } from "~/services/apiAdapters/contracts/accountKeyResource"
import { buildNewApiKeyCreationResult } from "~~/tests/test-utils/accountKeyFixtures"
import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from "~~/tests/test-utils/render"

import {
  fetchAccountTokensMock,
  resolveApiTokenKeyMock,
  toastErrorMock,
  toastSuccessMock,
} from "./copyKeyDialogMocks"
import {
  ACCOUNT,
  AIHUBMIX_ACCOUNT,
  createDeferred,
  prepareAccountKeyCreationSpy,
  setupCopyKeyDialogTestDefaults,
  TOKEN,
} from "./copyKeyDialogTestSupport"

const { manualResult, manualProps } = vi.hoisted(() => ({
  manualResult: { current: null as AccountKeyCreationResult | null },
  manualProps: vi.fn(),
}))
vi.mock("~/features/TokenProvisioning/creation/AddTokenDialog", () => ({
  default: (props: any) => {
    manualProps(props)
    return props.isOpen ? (
      <button onClick={() => props.onSuccess(manualResult.current)}>
        Submit native editor
      </button>
    ) : null
  },
}))
const creation = buildNewApiKeyCreationResult(ACCOUNT, TOKEN)
const start = async () => {
  const user = userEvent.setup()
  const writeText = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockResolvedValue(undefined)
  render(<CopyKeyDialog isOpen onClose={() => {}} account={ACCOUNT} />)
  await user.click(
    await screen.findByRole("button", {
      name: "keyManagement:copyKeyDialog.createKey",
    }),
  )
  return { user, writeText }
}
const plan = (result: AccountKeyCreationResult = creation) => {
  const create = vi.fn().mockResolvedValue(result)
  prepareAccountKeyCreationSpy.mockResolvedValue({ kind: "ready", create })
  return create
}

describe("CopyKeyDialog native creation handoff", () => {
  beforeEach(() => {
    setupCopyKeyDialogTestDefaults()
    manualProps.mockReset()
    manualResult.current = creation
  })

  it("copies the returned resource even when refreshed inventory contains several keys", async () => {
    fetchAccountTokensMock
      .mockResolvedValueOnce([])
      .mockResolvedValue([{ ...TOKEN, id: 2, name: "Other" }, TOKEN])
    const create = plan()
    const { writeText } = await start()
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("sk-test"))
    expect(create).toHaveBeenCalledTimes(1)
    expect(fetchAccountTokensMock).toHaveBeenCalledTimes(2)
  })

  it.each(["creation", "refresh"])(
    "skips automatic copy when Qulink marks the created key unreadable on %s",
    async (stage) => {
      const account = {
        ...ACCOUNT,
        siteType: "qulink",
        baseUrl: "https://qulink.cyou",
      }
      const ref = {
        accountId: account.id,
        siteType: account.siteType,
        scopeKey: "account",
        resourceId: "free:1",
      }
      const facts = {
        ref,
        displayName: "Studio",
        maskedLabel: "sk-••••",
        status: "enabled" as const,
        fields: [],
        actions: { canUpdate: true, canDelete: true },
        runtimeKey: {
          modelAccess: {
            groups: null,
            allowedModelIds: ["gpt-5.6"],
            suggestedModelIds: [],
          },
        },
      }
      const hidden = {
        ...facts,
        runtimeKey: { ...facts.runtimeKey, secretAvailable: false },
      }
      const scope = {
        scopeKey: "account",
        routeKey: "account",
        displayName: "Account",
        isDefault: true,
      }
      const inventory = vi
        .spyOn(keyInventory, "fetchDisplayAccountKeyResourceInventory")
        .mockResolvedValueOnce({ scope, items: [] })
        .mockResolvedValue({
          scope,
          items: [stage === "refresh" ? hidden : facts],
        })
      onTestFinished(() => inventory.mockRestore())
      const { result } = renderHook(() => useCopyKeyDialog(true, account))
      await waitFor(() => expect(result.current.isLoading).toBe(false))
      await act(() =>
        result.current.refreshRuntimeKeysAfterCreate({
          ref,
          facts: stage === "creation" ? hidden : facts,
        }),
      )
      expect(result.current.nativeKeyRows).toHaveLength(1)
      expect(resolveApiTokenKeyMock).not.toHaveBeenCalled()
      expect(toastErrorMock).not.toHaveBeenCalled()
      expect(toastSuccessMock).toHaveBeenCalledWith(
        "keyManagement:copyKeyDialog.createSuccess",
      )
    },
  )

  it("recovers only the returned reference and never guesses from a single unrelated key", async () => {
    fetchAccountTokensMock
      .mockResolvedValueOnce([])
      .mockResolvedValue([{ ...TOKEN, id: 2 }])
    plan({ ref: creation.ref, facts: null })
    const { writeText } = await start()
    expect(
      await screen.findByText(
        "keyManagement:copyKeyDialog.noKeyFoundAfterCreate",
      ),
    ).toBeVisible()
    expect(writeText).not.toHaveBeenCalled()
  })

  it("uses observed creation facts even if the independent inventory refresh fails", async () => {
    fetchAccountTokensMock
      .mockResolvedValueOnce([])
      .mockRejectedValue(new Error("offline"))
    resolveApiTokenKeyMock.mockResolvedValue("sk-test")
    plan()
    const { writeText } = await start()
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("sk-test"))
  })

  it("keeps an unattributed one-time secret through refresh failure", async () => {
    const createdSecret = createUnattributedAccountCreatedRuntimeSecret({
      accountId: AIHUBMIX_ACCOUNT.id,
      displayName: "One-time",
      secret: "sk-one-time-example",
      credential: {
        accountName: AIHUBMIX_ACCOUNT.name,
        baseUrl: AIHUBMIX_ACCOUNT.baseUrl,
        apiType: "openai-compatible",
        tagIds: [],
      },
    })
    fetchAccountTokensMock
      .mockResolvedValueOnce([])
      .mockRejectedValue(new Error("offline"))
    plan({ ref: null, facts: null, createdSecret })
    const user = userEvent.setup()
    render(
      <CopyKeyDialog isOpen onClose={() => {}} account={AIHUBMIX_ACCOUNT} />,
    )
    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.createKey",
      }),
    )
    expect(await screen.findByDisplayValue("sk-one-time-example")).toBeVisible()
    await waitFor(() => expect(fetchAccountTokensMock).toHaveBeenCalledTimes(2))
    expect(screen.getByDisplayValue("sk-one-time-example")).toBeVisible()
  })

  it("confirms an AIHubMix key creation without copying when the response omits plaintext", async () => {
    const ref = {
      accountId: AIHUBMIX_ACCOUNT.id,
      siteType: AIHUBMIX_ACCOUNT.siteType,
      scopeKey: "account",
      resourceId: "14",
    }
    plan({
      ref,
      facts: {
        ref,
        displayName: "Created key",
        maskedLabel: "",
        status: "enabled",
        runtimeKey: {
          legacyTokenId: 14,
          modelAccess: {
            groups: null,
            allowedModelIds: null,
            suggestedModelIds: [],
          },
        },
        fields: [],
        actions: { canUpdate: true, canDelete: true },
      },
    })
    fetchAccountTokensMock
      .mockResolvedValueOnce([])
      .mockResolvedValue([{ ...TOKEN, id: 14, key: "", name: "Created key" }])
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, "writeText")
    render(
      <CopyKeyDialog isOpen onClose={() => {}} account={AIHUBMIX_ACCOUNT} />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.createKey",
      }),
    )

    await waitFor(() =>
      expect(toastSuccessMock).toHaveBeenCalledWith(
        "keyManagement:copyKeyDialog.createSuccess",
      ),
    )
    expect(screen.getByText("Created key")).toBeVisible()
    expect(writeText).not.toHaveBeenCalled()
    writeText.mockRestore()
  })

  it("keeps a definitive failure retryable but never repeats an uncertain write", async () => {
    fetchAccountTokensMock.mockResolvedValue([])
    const create = plan()
    create
      .mockRejectedValueOnce(new Error("denied"))
      .mockRejectedValueOnce(
        new AccountKeyResourceError({ code: "mutation_state_uncertain" }),
      )
    const { user } = await start()
    expect(
      await screen.findByText(/keyManagement:copyKeyDialog.createFailed/),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:copyKeyDialog.createKey",
      }),
    )
    expect(
      await screen.findByText("keyManagement:native.editor.feedback.uncertain"),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:copyKeyDialog.createKey",
      }),
    )
    expect(create).toHaveBeenCalledTimes(2)
  })

  it.each(["sub2api", "modelflare"])(
    "confirms opaque %s group requirements without rebuilding a write payload",
    async (siteType) => {
      fetchAccountTokensMock.mockResolvedValue([])
      const create = vi.fn().mockResolvedValue({ ref: null, facts: null })
      prepareAccountKeyCreationSpy.mockResolvedValue({
        kind: "selection-required",
        requirements: [
          {
            requirementKey: "opaque-9",
            displayName: "default",
            provisioning: { kind: "automatic" },
          },
          {
            requirementKey: "opaque-10",
            displayName: "vip",
            provisioning: { kind: "automatic" },
          },
        ],
        create,
      })
      const user = userEvent.setup()
      render(
        <CopyKeyDialog
          isOpen
          onClose={() => {}}
          account={{ ...ACCOUNT, siteType }}
        />,
      )
      await user.click(
        await screen.findByRole("button", {
          name: "keyManagement:copyKeyDialog.createKey",
        }),
      )
      await user.click(
        await screen.findByRole("combobox", {
          name: /^keyManagement:dialog.groupLabel/,
        }),
      )
      await user.click(await screen.findByRole("option", { name: "vip" }))
      await user.click(
        screen.getByRole("button", {
          name: "keyManagement:dialog.createToken",
        }),
      )
      await waitFor(() =>
        expect(create).toHaveBeenCalledExactlyOnceWith("opaque-10"),
      )
      expect(prepareAccountKeyCreationSpy).toHaveBeenCalledTimes(1)
    },
  )

  it("opens the native editor for missing required input and transfers its creation result", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([]).mockResolvedValue([TOKEN])
    prepareAccountKeyCreationSpy.mockResolvedValue({ kind: "input-required" })
    const { user, writeText } = await start()
    await user.click(
      await screen.findByRole("button", { name: "Submit native editor" }),
    )
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("sk-test"))
    expect(manualProps).toHaveBeenCalledWith(
      expect.objectContaining({ showOneTimeKeyDialog: false }),
    )
  })

  it("keeps editor-opening feedback on the action without reporting required input as a failure", async () => {
    fetchAccountTokensMock.mockResolvedValue([])
    prepareAccountKeyCreationSpy.mockResolvedValue({ kind: "input-required" })
    await start()

    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    const createButton = await screen.findByRole("button", {
      name: "keyManagement:native.editor.opening.loading",
    })
    expect(createButton).toBeDisabled()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:copyKeyDialog.createCustomKey",
      }),
    ).toBeDisabled()
    expect(createButton).toHaveAttribute("aria-busy", "true")

    await act(async () => {
      manualProps.mock.lastCall?.[0].onEditorReady()
    })
    expect(
      screen.queryByRole("button", {
        name: "keyManagement:native.editor.opening.loading",
      }),
    ).toBeNull()
  })

  it("shows opening progress on the custom action when that action was chosen", async () => {
    fetchAccountTokensMock.mockResolvedValue([])
    const user = userEvent.setup()
    render(<CopyKeyDialog isOpen onClose={() => {}} account={ACCOUNT} />)
    const custom = await screen.findByRole("button", {
      name: "keyManagement:copyKeyDialog.createCustomKey",
    })
    await user.click(custom)
    expect(custom).toHaveAccessibleName(
      "keyManagement:native.editor.opening.loading",
    )
    expect(custom).toHaveAttribute("aria-busy", "true")
    expect(custom).toBeDisabled()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:copyKeyDialog.createKey",
      }),
    ).toBeDisabled()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    act(() => manualProps.mock.lastCall?.[0].onClose())
    expect(
      screen.queryByRole("button", { name: "Submit native editor" }),
    ).toBeNull()
    expect(custom).toHaveAccessibleName(
      "keyManagement:copyKeyDialog.createCustomKey",
    )
    expect(custom).not.toBeDisabled()
  })

  it("drops a late creation handoff when credentials change", async () => {
    fetchAccountTokensMock.mockResolvedValue([])
    const pending = createDeferred<AccountKeyCreationResult>()
    const create = vi.fn().mockReturnValue(pending.promise)
    prepareAccountKeyCreationSpy.mockResolvedValue({ kind: "ready", create })
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, "writeText")
    const { rerender } = render(
      <CopyKeyDialog isOpen onClose={() => {}} account={ACCOUNT} />,
    )
    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.createKey",
      }),
    )
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    rerender(
      <CopyKeyDialog
        isOpen
        onClose={() => {}}
        account={{ ...ACCOUNT, token: "other-login" }}
      />,
    )
    await act(async () => {
      pending.resolve(creation)
      await pending.promise
    })
    expect(writeText).not.toHaveBeenCalled()
    expect(toastSuccessMock).not.toHaveBeenCalled()
  })

  it("does not open a creation plan without manageable credentials", async () => {
    const account = { ...ACCOUNT, token: "", userId: "" }
    const { result } = renderHook(() => useCopyKeyDialog(true, account))
    expect(result.current.canCreateDefaultKey).toBe(false)
    expect(fetchAccountTokensMock).not.toHaveBeenCalled()
    expect(prepareAccountKeyCreationSpy).not.toHaveBeenCalled()
  })
})
