import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ComponentProps } from "react"
import { Toaster } from "react-hot-toast"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { Storage } from "@plasmohq/storage"

import {
  AccountProvisioningNotice,
  ProvisioningNotices,
} from "~/features/AccountManagement/components/AccountList/ProvisioningNotices"
import type { AccountKeyResourceEditorDialogProps } from "~/features/KeyManagement/resources/AccountKeyResourceEditorDialog"
import { AccountKeyProvisioningDialog } from "~/features/TokenProvisioning/creation/AccountKeyProvisioningDialog"
import type { OneTimeSecretDialog } from "~/features/TokenProvisioning/secretDelivery/OneTimeSecretDialog"
import notify from "~/lib/notify"
import * as jobActions from "~/services/accounts/accountKeyAutoProvisioning/addJobs"
import { readAddJobs } from "~/services/accounts/accountKeyAutoProvisioning/addJobs"
import * as identityService from "~/services/accounts/identity/accountIdentity"
import { accountRequestIdentityFingerprint } from "~/services/accounts/identity/accountIdentity"
import { AccountKeyResourceError } from "~/services/apiAdapters/contracts/accountKeyResource"
import { ACCOUNT_KEY_AUTO_PROVISIONING_STORAGE_KEYS as keys } from "~/services/core/storageKeys"
import {
  ACCOUNT_KEY_AUTO_PROVISION_MODES as Modes,
  ADD_JOB_STATUSES as Status,
} from "~/types/accountKeyAutoProvisioning"
import { openApiCredentialProfilesPage, openKeysPage } from "~/utils/navigation"
import { buildAccountKeyAddJob } from "~~/tests/test-utils/accountKeyAddJob"
import { createDeferred } from "~~/tests/test-utils/deferred"
import {
  buildDisplaySiteData,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"
import { render as renderWithProviders } from "~~/tests/test-utils/render"

vi.mock("~/utils/navigation", () => ({
  openKeysPage: vi.fn(),
  openApiCredentialProfilesPage: vi.fn(),
}))

const { prepare } = vi.hoisted(() => ({
  prepare: vi.fn(),
}))
vi.spyOn(notify, "success")
vi.spyOn(notify, "info")
vi.spyOn(notify, "error")
vi.spyOn(notify, "loading")
vi.spyOn(notify, "dismiss")
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      key === "keyManagement:provisioning.progress"
        ? `${options?.created} / ${options?.total}; ${options?.covered}`
        : key,
  }),
}))
vi.mock("~/services/accounts/keys/accountKeyProvisioning", () => ({
  prepareAccountKeyProvisioning: prepare,
}))
vi.mock(
  "~/features/TokenProvisioning/secretDelivery/apiCredentialProfileSaveAction",
  () => ({ buildOneTimeApiKeyProfileSaveAction: vi.fn() }),
)
vi.mock(
  "~/features/KeyManagement/resources/AccountKeyResourceEditorDialog",
  () => ({
    AccountKeyResourceEditorDialog: ({
      editor,
      onSubmit,
      onClose,
      notice,
      onLoadOptions,
      onValuesChange,
    }: AccountKeyResourceEditorDialogProps) =>
      editor ? (
        <div role="dialog" aria-label="Input">
          <p>{typeof notice === "string" ? notice : notice?.description}</p>
          <p>{JSON.stringify(editor.feedback)}</p>
          <p>{JSON.stringify(editor.optionsByField)}</p>
          <p>{JSON.stringify(editor.optionFailuresByField)}</p>
          <button
            onClick={() =>
              onLoadOptions?.(editor.editorId, "models", editor.values)
            }
          >
            Load options
          </button>
          <button onClick={() => onValuesChange(editor.editorId, { quota: 7 })}>
            Edit values
          </button>
          <button onClick={() => onSubmit(editor.editorId, { quota: 5 })}>
            Accept input
          </button>
          <button onClick={() => onClose(editor.editorId)}>Cancel input</button>
        </div>
      ) : null,
  }),
)
vi.mock(
  "~/features/TokenProvisioning/secretDelivery/OneTimeSecretDialog",
  () => ({
    OneTimeSecretDialog: ({
      result,
      onClose,
    }: ComponentProps<typeof OneTimeSecretDialog>) =>
      result ? (
        <div role="dialog" aria-label="Secret">
          <p>{result.secret}</p>
          <button onClick={onClose}>Secret handled</button>
        </div>
      ) : null,
  }),
)
const account = buildDisplaySiteData({ siteType: "voapi-v2" })
const entry = (key: string, input = false) => ({
  key,
  label: key,
  create: vi.fn().mockResolvedValue({ ref: null, facts: null }),
  ...(input
    ? {
        editor: {
          fields: [],
          initialValues: { quota: 0 },
          validate: () => ({ valid: true }),
          loadOptions: vi.fn(),
        },
      }
    : {}),
})
const setup = () => {
  const onClose = vi.fn()
  return {
    onClose,
    ...render(
      <>
        <Toaster />
        <AccountKeyProvisioningDialog
          account={account}
          mode="all-groups"
          onClose={onClose}
        />
      </>,
    ),
  }
}

describe("account list key provisioning notices", () => {
  beforeEach(() => {
    vi.mocked(notify.info).mockClear()
    vi.mocked(notify.error).mockClear()
    vi.mocked(openKeysPage).mockClear()
    vi.mocked(openApiCredentialProfilesPage).mockClear()
  })

  const identity = () =>
    accountRequestIdentityFingerprint(
      buildSiteAccount({ site_type: account.siteType }),
    )
  async function showNotice(
    status: jobActions.AddJob["status"],
    overrides: Partial<jobActions.AddJob> = {},
  ) {
    const job = { ...buildAccountKeyAddJob(account.id, status), ...overrides }
    const storage = new Storage({ area: "local" })
    await storage.set(keys.ADD_JOBS, [job])
    renderWithProviders(
      <ProvisioningNotices accounts={[account]} visibleIds={[account.id]}>
        <AccountProvisioningNotice account={account} />
      </ProvisioningNotices>,
    )
    return userEvent.setup()
  }

  it.each([
    [Status.Verified, "backgroundKeys.verified"],
    [Status.Lost, "backgroundKeys.lost"],
    [Status.Changed, "backgroundKeys.changed"],
    [Status.Saved, "keyManagement:provisioning.completed"],
  ] as const)(
    "opens key management and dismisses a %s result",
    async (status, label) => {
      const user = await showNotice(status)
      expect(await screen.findByText(label)).toBeVisible()
      await user.click(
        screen.getByRole("button", { name: "account:actions.keyManagement" }),
      )
      expect(openKeysPage).toHaveBeenCalledWith(account.id)
      await user.click(
        screen.getByRole("button", { name: "common:actions.close" }),
      )
      await waitFor(async () => expect(await readAddJobs()).toEqual([]))
    },
  )

  it.each([false, true])(
    "opens the saved credential destination (unlinked %s)",
    async (unlinked) => {
      const user = await showNotice(Status.Saved, {
        profileIds: unlinked ? ["a", "b"] : ["a"],
        unlinked,
      })
      expect(
        await screen.findByText(
          unlinked ? "backgroundKeys.unlinked" : "backgroundKeys.stored",
        ),
      ).toBeVisible()
      await user.click(
        screen.getByRole("button", {
          name: "keyManagement:actions.openApiProfiles",
        }),
      )
      expect(openApiCredentialProfilesPage).toHaveBeenCalledWith({
        profileId: unlinked ? undefined : "a",
      })
      expect(
        screen.queryByRole("button", { name: "account:actions.keyManagement" }),
      ).toBeNull()
    },
  )

  it.each([Status.Queued, Status.Writing])(
    "requests a stop while %s",
    async (status) => {
      const user = await showNotice(status)
      await user.click(
        await screen.findByRole("button", { name: "backgroundKeys.stop" }),
      )
      await waitFor(async () =>
        expect((await readAddJobs())[0]).toMatchObject(
          status === Status.Writing
            ? { stopRequested: true }
            : { status: Status.Stopped },
        ),
      )
    },
  )

  it("hides another stop while finishing the current request", async () => {
    await showNotice(Status.Writing, { stopRequested: true })
    expect(await screen.findByText("backgroundKeys.stopping")).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "backgroundKeys.stop" }),
    ).toBeNull()
  })

  it.each([true, false])(
    "reports a rejected action (busy %s)",
    async (busy) => {
      const action = vi
        .spyOn(jobActions, "actOnAddJob")
        .mockRejectedValueOnce(
          busy
            ? new AccountKeyResourceError({ code: "unavailable" })
            : new Error("storage"),
        )
      try {
        const user = await showNotice(Status.Queued)
        await user.click(
          await screen.findByRole("button", { name: "backgroundKeys.stop" }),
        )
        if (busy)
          expect(notify.info).toHaveBeenCalledWith("backgroundKeys.busy", {
            position: "top-center",
          })
        else
          expect(notify.error).toHaveBeenCalledWith(
            "keyManagement:native.editor.feedback.error",
          )
        expect((await readAddJobs())[0]?.status).toBe(Status.Queued)
      } finally {
        action.mockRestore()
      }
    },
  )

  it("keeps recovery blocked on an unreadable identity", async () => {
    const lookup = vi
      .spyOn(identityService, "accountRequestIdentityFingerprint")
      .mockRejectedValueOnce(new Error("identity"))
    try {
      await showNotice(Status.Uncertain)
      expect(
        await screen.findByText("backgroundKeys.restoreIdentity"),
      ).toBeVisible()
      expect(
        screen.getByRole("button", { name: "backgroundKeys.check" }),
      ).toBeDisabled()
    } finally {
      lookup.mockRestore()
    }
  })

  it.each([
    [Status.Input, "keyManagement:provisioning.continue", { userId: "202" }],
    [
      Status.Uncertain,
      "backgroundKeys.check",
      { baseUrl: "https://another.example" },
    ],
    [Status.Temporary, "backgroundKeys.retry", { siteType: "sub2api" }],
  ] as const)(
    "requires the original identity for %s, accepts a renewed login",
    async (status, label, change) => {
      const storage = new Storage({ area: "local" })
      const job = {
        ...buildAccountKeyAddJob(account.id, status),
        identityFingerprint: await identity(),
      }
      await storage.set(keys.ADD_JOBS, [job])
      const notice = (value: typeof account) => (
        <ProvisioningNotices accounts={[value]} visibleIds={[]}>
          {null}
        </ProvisioningNotices>
      )
      const user = userEvent.setup()
      try {
        const { rerender } = renderWithProviders(
          notice({ ...account, ...change }),
        )
        const button = await screen.findByRole("button", { name: label })
        await user.click(button)
        expect(button).toBeDisabled()
        expect(
          await screen.findByText("backgroundKeys.restoreIdentity"),
        ).toBeVisible()
        expect(await readAddJobs()).toEqual([job])
        rerender(notice({ ...account, token: "renewed" }))
        await waitFor(() => expect(button).toBeEnabled())
        expect(screen.queryByText("backgroundKeys.restoreIdentity")).toBeNull()
        rerender(notice({ ...account, ...change }))
        expect(button).toBeDisabled()
      } finally {
        await storage.remove(keys.ADD_JOBS)
      }
    },
  )
  it.each([
    [Status.Uncertain, "backgroundKeys.check", true, "row"],
    [Status.Temporary, "backgroundKeys.retry", true, "row"],
    [Status.Input, "keyManagement:provisioning.continue", true, "row"],
    [Status.Input, "keyManagement:provisioning.continue", false, "row"],
    [Status.Stopped, "keyManagement:provisioning.continue", true, "row"],
    [Status.Stopped, "keyManagement:provisioning.continue", false, "filtered"],
    [Status.Failed, "common:actions.retry", true, "filtered"],
    [Status.Failed, "common:actions.retry", false, "row"],
  ] as const)(
    "explains blocked %s actions until account access is restored (%s, disabled %s, %s)",
    async (status, label, disabled, location) => {
      const user = userEvent.setup()
      const filtered = location === "filtered"
      const storage = new Storage({ area: "local" })
      const job = buildAccountKeyAddJob(account.id, status)
      job.identityFingerprint = await identity()
      await storage.set(keys.ADD_JOBS, [job])
      const notice = (value: typeof account) => (
        <ProvisioningNotices
          accounts={[value]}
          visibleIds={filtered ? [] : [value.id]}
        >
          {!filtered && <AccountProvisioningNotice account={value} />}
        </ProvisioningNotices>
      )
      try {
        const { rerender, unmount } = renderWithProviders(
          notice({ ...account, disabled, token: "" }),
        )
        const button = await screen.findByRole("button", { name: label })
        expect(button).toBeDisabled()
        const hint = disabled
          ? "backgroundKeys.enableAccount"
          : "backgroundKeys.checkAccess"
        const message = screen.getByRole("status")
        expect(message).toHaveTextContent(hint)
        if (filtered) expect(message).toHaveTextContent(account.name)
        await user.click(button)
        expect(await readAddJobs()).toEqual([job])
        rerender(notice(account))
        await waitFor(() => expect(button).toBeEnabled())
        expect(message).not.toHaveTextContent(hint)
        expect(await readAddJobs()).toEqual([job])

        if (status === Status.Stopped || status === Status.Failed) {
          expect(message).toHaveTextContent(
            status === Status.Stopped
              ? "keyManagement:provisioning.cancelled"
              : "backgroundKeys.failed",
          )
        }
        if (status !== Status.Input) {
          await user.click(button)
          const nextStatus =
            status === Status.Uncertain
              ? Status.Checking
              : status === Status.Temporary
                ? Status.Retry
                : Status.Queued
          await waitFor(async () => {
            expect(await readAddJobs()).toMatchObject([
              { accountId: account.id, status: nextStatus, attempt: 1 },
            ])
          })
        }
        unmount()
      } finally {
        await storage.remove(keys.ADD_JOBS)
      }
    },
  )
  it("keeps preparation alive when the account is filtered out", async () => {
    const pending = createDeferred<any>()
    prepare.mockReturnValue(pending.promise)
    const job = buildAccountKeyAddJob(account.id, Status.Input)
    job.identityFingerprint = await identity()
    const storage = new Storage({ area: "local" })
    await storage.set(keys.ADD_JOBS, [job])
    try {
      const list = (visible: boolean) => (
        <ProvisioningNotices
          accounts={[account]}
          visibleIds={visible ? [account.id] : []}
        >
          {visible && <AccountProvisioningNotice account={account} />}
        </ProvisioningNotices>
      )
      const { rerender } = renderWithProviders(list(true))
      const button = await screen.findByRole("button", {
        name: "keyManagement:provisioning.continue",
      })
      await waitFor(() => expect(button).toBeEnabled())
      await userEvent.setup().click(button)
      await waitFor(() => expect(prepare).toHaveBeenCalled())
      const signal = prepare.mock.lastCall![2].signal
      expect(signal.aborted).toBe(false)
      rerender(list(false))
      expect(signal.aborted).toBe(false)
      await act(async () =>
        pending.resolve({ coveredCount: 0, entries: [entry("first", true)] }),
      )
      expect(await screen.findByText("Accept input")).toBeVisible()
    } finally {
      await storage.remove(keys.ADD_JOBS)
    }
  })

  it.each(["success", "cancelled", "failed", "covered"] as const)(
    "settles the input notice for %s manual provisioning",
    async (outcome) => {
      const user = userEvent.setup()
      const manual = entry("first", true)
      if (outcome === "failed")
        manual.create.mockRejectedValueOnce(new Error("rejected"))
      prepare.mockResolvedValue({
        coveredCount: outcome === "covered" ? 1 : 0,
        entries: outcome === "covered" ? [] : [manual],
      })
      const job = buildAccountKeyAddJob(
        account.id,
        Status.Input,
        Modes.AllGroups,
      )
      job.identityFingerprint = await identity()
      const storage = new Storage({ area: "local" })
      await storage.set(keys.ADD_JOBS, [job])
      try {
        renderWithProviders(
          <ProvisioningNotices accounts={[account]} visibleIds={[account.id]}>
            <AccountProvisioningNotice account={account} />
          </ProvisioningNotices>,
        )
        const resume = await screen.findByRole("button", {
          name: "keyManagement:provisioning.continue",
        })
        await waitFor(() => expect(resume).toBeEnabled())
        await user.click(resume)
        await waitFor(() =>
          expect(prepare).toHaveBeenCalledWith(
            account,
            job.mode,
            expect.objectContaining({ inputJob: job }),
          ),
        )
        if (outcome !== "covered")
          await user.click(
            await screen.findByText(
              outcome === "cancelled" ? "Cancel input" : "Accept input",
            ),
          )
        if (outcome === "cancelled" || outcome === "failed") {
          await waitFor(() =>
            expect(
              outcome === "failed" ? notify.error : notify.info,
            ).toHaveBeenCalled(),
          )
          expect(await readAddJobs()).toEqual([job])
        } else {
          await waitFor(async () => expect(await readAddJobs()).toEqual([]))
        }
      } finally {
        await storage.remove(keys.ADD_JOBS)
      }
    },
  )
})

describe("foreground account key provisioning", () => {
  it("shows cancellable progress during slow preparation and ignores a late plan", async () => {
    const user = userEvent.setup()
    const pending = createDeferred<any>()
    const first = entry("first")
    prepare.mockReturnValue(pending.promise)
    const { onClose } = setup()
    await screen.findByText("keyManagement:provisioning.preparing")
    await user.click(
      screen.getByRole("button", { name: "common:actions.cancel" }),
    )
    expect(prepare.mock.calls[0]![2].signal.aborted).toBe(true)
    expect(onClose).toHaveBeenCalledOnce()
    await act(async () =>
      pending.resolve({ coveredCount: 0, entries: [first] }),
    )
    expect(first.create).not.toHaveBeenCalled()
    expect(notify.success).not.toHaveBeenCalled()
  })

  it("updates the visible progress toast without dismissing it between keys", async () => {
    const first = entry("first")
    const second = entry("second")
    const firstResult = createDeferred<any>()
    const secondResult = createDeferred<any>()
    first.create.mockReturnValue(firstResult.promise)
    second.create.mockReturnValue(secondResult.promise)
    prepare.mockResolvedValue({ coveredCount: 0, entries: [first, second] })
    setup()
    await screen.findByRole("button", { name: "common:actions.cancel" })
    const options = vi.mocked(notify.loading).mock.calls.at(-1)![1]!
    vi.mocked(notify.dismiss).mockClear()
    const previousUpdates = vi.mocked(notify.loading).mock.calls.length
    await act(async () => firstResult.resolve({ ref: null, facts: null }))
    await waitFor(() => expect(second.create).toHaveBeenCalledOnce())
    expect(notify.loading).toHaveBeenCalledTimes(previousUpdates + 1)
    expect(vi.mocked(notify.loading).mock.calls.at(-1)![1]?.id).toBe(options.id)
    expect(notify.dismiss).not.toHaveBeenCalledWith(options.id)
    await act(async () => secondResult.resolve({ ref: null, facts: null }))
    await waitFor(() => expect(notify.dismiss).toHaveBeenCalledWith(options.id))
  })

  it.each([false, true])(
    "ignores a stale option load after a newer successful request (reject=%s)",
    async (reject) => {
      const user = userEvent.setup()
      const manual = entry("manual", true)
      const pending =
        createDeferred<readonly { value: string; displayLabel: string }[]>()
      manual
        .editor!.loadOptions.mockReturnValueOnce(pending.promise)
        .mockResolvedValueOnce([
          { value: "new", displayLabel: "Newest choice" },
        ])
      prepare.mockResolvedValue({ coveredCount: 0, entries: [manual] })
      setup()
      await user.click(
        await screen.findByRole("button", { name: "Load options" }),
      )
      await user.click(screen.getByRole("button", { name: "Load options" }))
      await screen.findByText(/Newest choice/)
      await act(async () => {
        if (reject) pending.reject(new Error("Stale failure"))
        else pending.resolve([{ value: "old", displayLabel: "Stale choice" }])
      })
      expect(screen.getByText(/Newest choice/)).toBeVisible()
      expect(
        screen.queryByText(/Stale choice|unexpected/),
      ).not.toBeInTheDocument()
      expect(manual.create).not.toHaveBeenCalled()
    },
  )
  beforeEach(() => {
    notify.remove()
    prepare.mockReset()
    vi.clearAllMocks()
  })

  it.each([1, 5])(
    "shows non-blocking progress for %s automatic keys",
    async (count) => {
      const pending = createDeferred<any>()
      const entries = Array.from({ length: count }, (_, index) =>
        entry(String(index)),
      )
      entries[0]!.create.mockReturnValue(pending.promise)
      prepare.mockResolvedValue({ coveredCount: 0, entries })
      const { onClose } = setup()
      await screen.findByRole("button", { name: "common:actions.cancel" })
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      await act(async () => pending.resolve({ ref: null, facts: null }))
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
      expect(notify.success).toHaveBeenCalled()
    },
  )

  it("finishes with a toast after the required input instead of another dialog", async () => {
    const user = userEvent.setup()
    prepare.mockResolvedValue({
      coveredCount: 0,
      entries: [entry("manual", true)],
    })
    const { onClose } = setup()
    await user.click(
      await screen.findByRole("button", { name: "Accept input" }),
    )
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(notify.success).toHaveBeenCalled()
  })

  it("finishes an automatic plan without requiring a result-dialog click", async () => {
    const automatic = entry("automatic")
    prepare.mockResolvedValue({ coveredCount: 0, entries: [automatic] })
    const { onClose } = setup()
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(automatic.create).toHaveBeenCalledOnce()
  })

  it("collects every input before creating any key", async () => {
    const user = userEvent.setup()
    const first = entry("first", true),
      second = entry("second", true)
    prepare.mockResolvedValue({ coveredCount: 0, entries: [first, second] })
    setup()
    await user.click(
      await screen.findByRole("button", { name: "Accept input" }),
    )
    expect(first.create).not.toHaveBeenCalled()
    expect(second.create).not.toHaveBeenCalled()
    await user.click(
      await screen.findByRole("button", { name: "Accept input" }),
    )
    await waitFor(() =>
      expect(second.create).toHaveBeenCalledWith({ quota: 5 }),
    )
    expect(first.create).toHaveBeenCalledWith({ quota: 5 })
  })

  it("cancels an input batch without writing the automatic requirements", async () => {
    const user = userEvent.setup()
    const automatic = entry("automatic"),
      manual = entry("manual", true)
    prepare.mockResolvedValue({ coveredCount: 0, entries: [automatic, manual] })
    const { onClose } = setup()
    await user.click(
      await screen.findByRole("button", { name: "Cancel input" }),
    )
    expect(automatic.create).not.toHaveBeenCalled()
    expect(manual.create).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it("waits for a response-only secret to be handled before the next creation", async () => {
    const user = userEvent.setup()
    const first = entry("first"),
      second = entry("second")
    first.create.mockResolvedValue({
      ref: null,
      facts: null,
      createdSecret: { secret: "one-time" },
    } as never)
    prepare.mockResolvedValue({ coveredCount: 0, entries: [first, second] })
    setup()
    await screen.findByRole("dialog", { name: "Secret" })
    expect(second.create).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "Secret handled" }))
    await waitFor(() => expect(second.create).toHaveBeenCalledOnce())
  })

  it.each(["mutation_state_uncertain", "validation_failed"] as const)(
    "retains partial completion after %s until acknowledgement",
    async (code) => {
      const first = entry("first"),
        second = entry("second"),
        third = entry("third")
      second.create.mockRejectedValue(new AccountKeyResourceError({ code }))
      prepare.mockResolvedValue({
        coveredCount: 0,
        entries: [first, second, third],
      })
      const { onClose } = setup()
      const result = await screen.findByRole("dialog", {
        name:
          code === "mutation_state_uncertain"
            ? "keyManagement:provisioning.result.uncertain"
            : "keyManagement:provisioning.result.failed",
      })
      expect(result).toHaveTextContent(
        code === "mutation_state_uncertain"
          ? "keyManagement:native.editor.feedback.uncertain"
          : "keyManagement:native.editor.feedback.error",
      )
      expect(result).toHaveTextContent(
        "keyManagement:provisioning.result.created",
      )
      expect(onClose).not.toHaveBeenCalled()
      expect(notify.error).not.toHaveBeenCalled()
      expect(second.create).toHaveBeenCalledOnce()
      expect(third.create).not.toHaveBeenCalled()
      expect(
        screen.queryByRole("button", { name: /retry/i }),
      ).not.toBeInTheDocument()
    },
  )

  it("keeps an uncertain first write visible even without confirmed creations", async () => {
    const first = entry("first")
    first.create.mockRejectedValue(
      new AccountKeyResourceError({ code: "mutation_state_uncertain" }),
    )
    prepare.mockResolvedValue({ coveredCount: 2, entries: [first] })
    const { onClose } = setup()
    const result = await screen.findByRole("dialog", {
      name: "keyManagement:provisioning.result.uncertain",
    })
    expect(result).toHaveTextContent(
      "keyManagement:provisioning.result.remaining",
    )
    expect(onClose).not.toHaveBeenCalled()
    expect(notify.error).not.toHaveBeenCalled()
  })

  it.each(["cancel"])(
    "lets the in-flight write settle after %s and preserves its one-time secret",
    async (action) => {
      const user = userEvent.setup()
      const pending = createDeferred<any>()
      const first = entry("first"),
        second = entry("second")
      first.create.mockReturnValue(pending.promise)
      prepare.mockResolvedValue({ coveredCount: 0, entries: [first, second] })
      const { onClose } = setup()
      await waitFor(() => expect(first.create).toHaveBeenCalledOnce())
      await user.click(
        await screen.findByRole("button", { name: `common:actions.${action}` }),
      )
      expect(onClose).not.toHaveBeenCalled()
      await act(async () =>
        pending.resolve({
          ref: null,
          facts: null,
          createdSecret: { secret: "retained" },
        }),
      )
      await screen.findByRole("dialog", { name: "Secret" })
      await user.click(screen.getByRole("button", { name: "Secret handled" }))
      await screen.findByRole("dialog", {
        name: "keyManagement:provisioning.result.cancelled",
      })
      expect(notify.info).not.toHaveBeenCalled()
      expect(onClose).not.toHaveBeenCalled()
      await user.click(
        screen.getAllByRole("button", { name: "common:actions.close" }).at(-1)!,
      )
      expect(onClose).toHaveBeenCalledOnce()
      expect(second.create).not.toHaveBeenCalled()
    },
  )

  it("ignores an old source plan after the account changes", async () => {
    const pending = createDeferred<any>()
    const stale = entry("stale")
    prepare
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ coveredCount: 1, entries: [] })
    const { rerender } = setup()
    rerender(
      <AccountKeyProvisioningDialog
        account={{ ...account, token: "replacement" }}
        mode="all-groups"
        onClose={vi.fn()}
      />,
    )
    await act(async () =>
      pending.resolve({ coveredCount: 0, entries: [stale] }),
    )
    expect(stale.create).not.toHaveBeenCalled()
  })

  it("hands off a settled one-time secret after the owner unmounts without aborting the write", async () => {
    const user = userEvent.setup()
    const pending = createDeferred<any>()
    const first = entry("first"),
      second = entry("second")
    first.create.mockReturnValue(pending.promise)
    prepare.mockResolvedValue({ coveredCount: 0, entries: [first, second] })
    const { unmount } = setup()
    await waitFor(() => expect(first.create).toHaveBeenCalledOnce())
    const signal = prepare.mock.calls[0]![2].signal as AbortSignal
    unmount()
    expect(signal.aborted).toBe(false)
    await act(async () =>
      pending.resolve({
        ref: null,
        facts: null,
        createdSecret: { secret: "detached-secret" },
      }),
    )
    expect(await screen.findByText("detached-secret")).toBeVisible()
    expect(second.create).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "Secret handled" }))
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Secret" }),
      ).not.toBeInTheDocument(),
    )
  })

  it("keeps an already displayed secret available when its parent closes", async () => {
    const user = userEvent.setup()
    const first = entry("first")
    first.create.mockResolvedValue({
      ref: null,
      facts: null,
      createdSecret: { secret: "visible-secret" },
    } as never)
    prepare.mockResolvedValue({ coveredCount: 0, entries: [first] })
    const { unmount } = setup()
    await screen.findByText("visible-secret")
    unmount()
    expect(await screen.findByText("visible-secret")).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Secret handled" }))
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Secret" }),
      ).not.toBeInTheDocument(),
    )
  })

  it.each(["confirmed", "uncertain", "rejected"] as const)(
    "reports a detached %s mutation and stops subsequent writes",
    async (outcome) => {
      const pending = createDeferred<any>()
      const first = entry("first"),
        second = entry("second")
      first.create.mockReturnValue(pending.promise)
      prepare.mockResolvedValue({ coveredCount: 0, entries: [first, second] })
      const { unmount } = setup()
      await waitFor(() => expect(first.create).toHaveBeenCalledOnce())
      unmount()
      await act(async () => {
        if (outcome === "confirmed") pending.resolve({ ref: null, facts: null })
        else if (outcome === "uncertain")
          pending.reject(
            new AccountKeyResourceError({ code: "mutation_state_uncertain" }),
          )
        else
          pending.reject(
            new AccountKeyResourceError({ code: "validation_failed" }),
          )
      })
      expect(second.create).not.toHaveBeenCalled()
      if (outcome === "confirmed")
        expect(notify.info).toHaveBeenCalledWith("1 / 2; 0")
      else
        expect(notify.error).toHaveBeenCalledWith(
          outcome === "uncertain"
            ? "keyManagement:native.editor.feedback.uncertain"
            : "keyManagement:native.editor.feedback.error",
        )
    },
  )

  it("closes an already covered plan without writes", async () => {
    prepare.mockResolvedValue({ coveredCount: 1, entries: [] })
    const { onClose } = setup()
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(notify.success).toHaveBeenCalledWith(
      "keyManagement:provisioning.completed",
    )
  })

  it("reports preparation failures with a toast and closes automatically", async () => {
    prepare.mockRejectedValue(new Error("inventory failed"))
    const { onClose } = setup()
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(notify.error).toHaveBeenCalled()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("keeps invalid input editable and loads native options from updated values", async () => {
    const user = userEvent.setup()
    const manual = entry("manual", true)
    manual.editor!.validate = vi
      .fn()
      .mockReturnValueOnce({
        valid: false,
        issues: [{ fieldId: "quota", code: "out_of_range" }],
      })
      .mockReturnValue({ valid: true })
    manual.editor!.loadOptions.mockResolvedValue([
      { value: "new-model", displayLabel: "New model" },
    ])
    prepare.mockResolvedValue({ coveredCount: 0, entries: [manual] })
    setup()
    await user.click(
      await screen.findByRole("button", { name: "Accept input" }),
    )
    expect(manual.create).not.toHaveBeenCalled()
    expect(screen.getByText(/validation_failed/)).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Edit values" }))
    await user.click(screen.getByRole("button", { name: "Load options" }))
    expect(manual.editor!.loadOptions).toHaveBeenCalledWith(
      "models",
      { quota: 7 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
    expect(await screen.findByText(/new-model/)).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Accept input" }))
    await waitFor(() => expect(manual.create).toHaveBeenCalledOnce())
  })

  it.each([true, false])(
    "shows option failure and recovers through reloading (native error: %s)",
    async (nativeError) => {
      const user = userEvent.setup()
      const manual = entry("manual", true)
      manual
        .editor!.loadOptions.mockRejectedValueOnce(
          nativeError
            ? new AccountKeyResourceError({ code: "unavailable" })
            : new Error("options failed"),
        )
        .mockResolvedValue([{ value: "recovered", displayLabel: "Recovered" }])
      prepare.mockResolvedValue({ coveredCount: 0, entries: [manual] })
      setup()
      await user.click(
        await screen.findByRole("button", { name: "Load options" }),
      )
      expect(
        await screen.findByText(
          new RegExp(nativeError ? "unavailable" : "unexpected"),
        ),
      ).toBeVisible()
      await user.click(screen.getByRole("button", { name: "Load options" }))
      expect(await screen.findByText(/recovered/)).toBeVisible()
      expect(manual.create).not.toHaveBeenCalled()
    },
  )
})
