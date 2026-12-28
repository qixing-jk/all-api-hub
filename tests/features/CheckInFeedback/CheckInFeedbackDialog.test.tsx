import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { AccountCheckInSection } from "~/features/AccountManagement/components/AccountDialog/checkin/AccountCheckInSection"
import AccountSnapshotTableRow from "~/features/AutoCheckin/readiness/AccountSnapshotTableRow"
import ResultsTableRow from "~/features/AutoCheckin/results/ResultsTableRow"
import ResultsTableRowActions from "~/features/AutoCheckin/results/ResultsTableRowActions"
import CheckInFeedbackDialog from "~/features/CheckInFeedback/CheckInFeedbackDialog"
import accountDialogLocale from "~/locales/en/accountDialog.json"
import autoCheckinLocale from "~/locales/en/autoCheckin.json"
import commonLocale from "~/locales/en/common.json"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { collectCheckInEvidenceInBrowser } from "~/services/checkin/discovery/evidence/scanClient"
import { FEEDBACK_SCAN_STATUSES } from "~/services/checkin/discovery/evidence/scanTypes"
import { FEEDBACK_EXECUTION_RECORDS } from "~/services/checkin/feedback/executionTypes"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  type CheckinAccountResult,
} from "~/types/autoCheckin"
import type { CheckInConfig } from "~/types/checkIn"
import { sendRuntimeActionMessage } from "~/utils/browser/runtimeMessages"
import { createTab } from "~/utils/browser/tabs"
import { openAccountManagerWithSearch } from "~/utils/navigation"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

vi.mock("~/utils/browser/runtimeMessages", async (original) => ({
  ...(await original<typeof import("~/utils/browser/runtimeMessages")>()),
  sendRuntimeActionMessage: vi.fn(),
}))
vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAccountById: vi.fn() },
}))
vi.mock("~/utils/navigation", () => ({ openAccountManagerWithSearch: vi.fn() }))
vi.mock("~/services/checkin/autoCheckin/storage", () => ({
  autoCheckinStorage: { getStatus: vi.fn() },
}))
vi.mock(
  "~/services/checkin/discovery/evidence/scanClient",
  async (original) => ({
    ...(await original<
      typeof import("~/services/checkin/discovery/evidence/scanClient")
    >()),
    collectCheckInEvidenceInBrowser: vi.fn(),
  }),
)
vi.mock("~/utils/browser/tabs", async (original) => ({
  ...(await original<typeof import("~/utils/browser/tabs")>()),
  createTab: vi.fn(),
}))

const checkIn: CheckInConfig = {
  automaticExecutionEnabled: false,
  selection: { mode: "automatic" },
  methodKnowledge: { methods: {} },
}
const snapshot = {
  baseUrl: "https://user:secret@example.com/private?token=private",
  siteType: SITE_TYPES.NEW_API,
  checkIn,
}
const wrap = (ui: React.ReactNode) => (
  <I18nextProvider i18n={testI18n}>{ui}</I18nextProvider>
)

beforeAll(() => {
  testI18n.addResourceBundle("en", "accountDialog", accountDialogLocale)
  testI18n.addResourceBundle("en", "autoCheckin", autoCheckinLocale)
  testI18n.addResourceBundle("en", "common", commonLocale)
})
afterAll(() => {
  testI18n.removeResourceBundle("en", "accountDialog")
  testI18n.removeResourceBundle("en", "autoCheckin")
  testI18n.removeResourceBundle("en", "common")
})
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(autoCheckinStorage.getStatus).mockReset().mockResolvedValue(null)
  vi.mocked(collectCheckInEvidenceInBrowser).mockRejectedValue(
    new Error("unavailable"),
  )
  vi.mocked(createTab).mockResolvedValue(undefined)
  vi.mocked(sendRuntimeActionMessage).mockResolvedValue({ success: true })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("check-in feedback workflow", () => {
  it("distinguishes a skipped daily reward read from completed token queries", async () => {
    vi.mocked(collectCheckInEvidenceInBrowser).mockResolvedValueOnce({
      status: FEEDBACK_SCAN_STATUSES.Partial,
      routes: [],
      statusQueries: [
        { path: "/api/user/checkin", keys: ["data"], status: 200 },
      ],
      authenticatedQueriesUnavailable: false,
      sessionQuerySkipped: true,
    })
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    expect(
      await screen.findByText(
        /daily reward status requires a website session/i,
      ),
    ).toBeVisible()
    expect(
      screen.queryByText(accountDialogLocale.checkInFeedback.authUnavailable),
    ).not.toBeInTheDocument()
  })

  it("discloses unavailable authenticated queries while retaining public scan results", async () => {
    vi.mocked(collectCheckInEvidenceInBrowser).mockResolvedValueOnce({
      status: FEEDBACK_SCAN_STATUSES.Partial,
      routes: [],
      statusQueries: [],
      authenticatedQueriesUnavailable: true,
    })
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    expect(
      await screen.findByText(
        accountDialogLocale.checkInFeedback.authUnavailable,
      ),
    ).toBeVisible()
    expect(
      screen.getByText(accountDialogLocale.checkInFeedback.scanPartial),
    ).toBeVisible()
  })

  it.each(["provided", "saved"] as const)(
    "distinguishes the success label for %s execution evidence",
    async (source) => {
      const execution = {
        status: "success" as const,
        timestamp: 1,
        messageKey: "autoCheckin:providerFallback.checkinSuccessful",
      }
      vi.mocked(accountQueries.getAccountById).mockResolvedValue(
        buildSiteAccount(),
      )
      vi.mocked(autoCheckinStorage.getStatus).mockResolvedValue({
        perAccount: {
          account: {
            ...execution,
            accountId: "account",
            accountName: "Saved account",
          },
        },
      })
      render(
        wrap(
          <CheckInFeedbackDialog
            source={
              source === "provided"
                ? { snapshot: { ...snapshot, execution } }
                : { accountId: "account" }
            }
            onClose={vi.fn()}
          />,
        ),
      )
      const label =
        source === "saved"
          ? autoCheckinLocale.providerFallback.checkinSuccessful
          : autoCheckinLocale.execution.status.success
      expect(await screen.findByText(label, { selector: "span" })).toBeVisible()
      expect(autoCheckinStorage.getStatus).toHaveBeenCalledTimes(
        source === "saved" ? 1 : 0,
      )
    },
  )

  it.each([
    ["provided", AUTO_CHECKIN_SKIP_REASON.TIMEOUT, "Timed out"],
    ["saved", AUTO_CHECKIN_SKIP_REASON.TIMEOUT, "Timed out"],
    [
      "provided",
      AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
      "Sign-in required",
    ],
    [
      "provided",
      AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      "Human verification required",
    ],
    [
      "provided",
      AUTO_CHECKIN_SKIP_REASON.METHOD_NOT_MATCHED,
      "Check-in method no longer matches",
    ],
    ["provided", AUTO_CHECKIN_SKIP_REASON.NETWORK_ERROR, "Network error"],
    [
      "provided",
      AUTO_CHECKIN_SKIP_REASON.NO_AVAILABLE_METHOD,
      "No available check-in method detected",
    ],
  ] as const)(
    "describes a %s %s result as the last check-in when there are no notes",
    async (source, reasonCode, reasonLabel) => {
      const user = userEvent.setup()
      const execution = {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode,
        timestamp: 1,
        rawMessage: "Technical error that should only be in diagnostics",
      }
      vi.mocked(accountQueries.getAccountById).mockResolvedValueOnce(
        buildSiteAccount({ id: "account", site_url: "https://example.com" }),
      )
      if (source === "saved")
        vi.mocked(autoCheckinStorage.getStatus).mockResolvedValueOnce({
          perAccount: {
            account: {
              ...execution,
              accountId: "account",
              accountName: "Site",
            },
          },
        })
      render(
        wrap(
          <CheckInFeedbackDialog
            source={{
              accountId: "account",
              execution: source === "provided" ? execution : undefined,
            }}
            onClose={vi.fn()}
          />,
        ),
      )
      const expectedTitle = `[Check-in] example.com · Last check-in (${reasonLabel})`
      await user.click(await screen.findByText("Review and edit submission"))
      expect(screen.getByText(expectedTitle, { exact: true })).toBeVisible()
      await user.click(
        await screen.findByRole("button", {
          name: accountDialogLocale.checkInFeedback.open,
        }),
      )

      const url = new URL(atIndex(vi.mocked(createTab).mock.calls, 0)[0])
      expect(url.searchParams.get("title")).toBe(expectedTitle)
      expect(url.searchParams.has("summary")).toBe(false)
    },
  )

  it("unlinks a draft on retry when its saved identity could not be read", async () => {
    const user = userEvent.setup()
    vi.mocked(accountQueries.getAccountById).mockResolvedValueOnce(null)
    vi.mocked(autoCheckinStorage.getStatus).mockRejectedValueOnce(
      new Error("history unavailable"),
    )
    render(
      wrap(
        <CheckInFeedbackDialog
          source={{ snapshot, accountId: "account" }}
          onClose={vi.fn()}
        />,
      ),
    )
    await user.click(
      await screen.findByRole("button", {
        name: accountDialogLocale.checkInFeedback.retryExecution,
      }),
    )
    await user.click(screen.getByText("Review and edit submission"))
    expect(
      (
        screen.getByLabelText(
          "Full submission (select to copy)",
        ) as HTMLTextAreaElement
      ).value,
    ).toContain("executionRecord: not_linked")
    expect(autoCheckinStorage.getStatus).toHaveBeenCalledTimes(1)
  })

  it("automatically adds the browser version to the report and GitHub form", async () => {
    const user = userEvent.setup()
    vi.stubGlobal("browser", {
      ...browser,
      runtime: {
        ...browser.runtime,
        getBrowserInfo: vi
          .fn()
          .mockResolvedValue({ name: "Firefox", version: "132.0.2" }),
      },
    })
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    await screen.findByLabelText("What happened? (optional)")
    await user.click(screen.getByText("Review and edit submission"))
    const report = screen.getByLabelText(
      "Full submission (select to copy)",
    ) as HTMLTextAreaElement
    await waitFor(() =>
      expect(report.value).toContain("browser: Firefox 132.0.2"),
    )
    await user.click(
      screen.getByRole("button", {
        name: accountDialogLocale.checkInFeedback.open,
      }),
    )
    expect(
      new URL(vi.mocked(createTab).mock.calls.at(-1)![0]!).searchParams.get(
        "browser-info",
      ),
    ).toBe("Firefox 132.0.2")
  })
  it.each(["pending", "unavailable"] as const)(
    "keeps report editing and GitHub navigation available when browser information is %s",
    async (state) => {
      const user = userEvent.setup()
      vi.stubGlobal("browser", {
        ...browser,
        runtime: {
          ...browser.runtime,
          getBrowserInfo:
            state === "pending"
              ? vi.fn(() => new Promise(() => {}))
              : vi.fn().mockRejectedValue(new Error("unavailable")),
        },
      })
      vi.stubGlobal("navigator", { userAgent: "UnknownBrowser/1.0" })
      render(
        wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
      )
      const notes = await screen.findByLabelText("What happened? (optional)")
      await user.type(notes, "Website check-in did not complete")
      await user.click(screen.getByText("Review and edit submission"))
      const report = screen.getByLabelText(
        "Full submission (select to copy)",
      ) as HTMLTextAreaElement
      expect(report.value).toContain("browser: unavailable")
      const open = screen.getByRole("button", {
        name: accountDialogLocale.checkInFeedback.open,
      })
      expect(open).toBeEnabled()
      await user.click(open)
      const url = new URL(vi.mocked(createTab).mock.calls.at(-1)![0]!)
      expect(url.searchParams.has("browser-info")).toBe(false)
      expect(url.searchParams.get("summary")).toBe(
        "Website check-in did not complete",
      )
    },
  )
  it("explains that collection updates the report while leaving description and navigation optional", async () => {
    const user = userEvent.setup()
    let finishScan!: (
      value: Awaited<ReturnType<typeof collectCheckInEvidenceInBrowser>>,
    ) => void
    vi.mocked(collectCheckInEvidenceInBrowser).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishScan = resolve
        }),
    )
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    const notes = await screen.findByLabelText("What happened? (optional)")
    expect(notes).not.toBeRequired()
    expect(notes).toHaveAccessibleDescription(/steps.*browser version/i)
    expect(
      screen.getByText(
        "Collecting supporting information. The report will update when collection finishes.",
      ),
    ).toBeVisible()
    const open = screen.getByRole("button", { name: "Review report on GitHub" })
    expect(open).toBeEnabled()
    await act(async () =>
      finishScan({
        status: FEEDBACK_SCAN_STATUSES.Completed,
        routes: [],
        statusQueries: [],
        authenticatedQueriesUnavailable: false,
      }),
    )
    await user.click(open)
    expect(
      new URL(vi.mocked(createTab).mock.calls.at(-1)![0]!).searchParams.has(
        "summary",
      ),
    ).toBe(false)
  })

  it("prefills the user's description once while keeping the copied report complete", async () => {
    const user = userEvent.setup()
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    await user.type(
      await screen.findByLabelText("What happened? (optional)"),
      "Website works",
    )
    await screen.findByText(accountDialogLocale.checkInFeedback.scanEmpty)
    await user.click(
      screen.getByRole("button", {
        name: accountDialogLocale.checkInFeedback.open,
      }),
    )
    const url = new URL(vi.mocked(createTab).mock.calls.at(-1)![0]!)
    expect(url.searchParams.get("title")).toBe(
      "[Check-in] example.com · Website works",
    )
    expect(url.searchParams.get("summary")).toBe("Website works")
    expect(url.searchParams.get("feedback")).not.toContain("Website works")
    expect(url.searchParams.get("feedback")).not.toContain("## Site")
    await user.click(screen.getByText("Review and edit submission"))
    expect(screen.getByText("GitHub title", { exact: true })).toBeVisible()
    expect(
      screen.getByText("[Check-in] example.com · Website works", {
        exact: true,
      }),
    ).toBeVisible()
    const fullReport = screen.getByLabelText(
      "Full submission (select to copy)",
    ) as HTMLTextAreaElement
    expect(fullReport.value).toContain("## What happened\n\nWebsite works")
    expect(fullReport.value).toContain("## Site\n\nhttps://example.com")
  })

  it.each(["saved", "draft"] as const)(
    "keeps absent %s history in the report without an empty-state notice or reload action",
    async (sourceKind) => {
      const user = userEvent.setup()
      vi.mocked(accountQueries.getAccountById).mockResolvedValue(
        buildSiteAccount(),
      )
      render(
        wrap(
          <CheckInFeedbackDialog
            source={
              sourceKind === "saved" ? { accountId: "account" } : { snapshot }
            }
            onClose={vi.fn()}
          />,
        ),
      )
      await screen.findByLabelText("What happened? (optional)")
      expect(
        screen.queryByText(
          /No saved execution record|This draft is not linked/,
        ),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole("button", {
          name: accountDialogLocale.checkInFeedback.retryExecution,
        }),
      ).not.toBeInTheDocument()
      await user.click(screen.getByText("Review and edit submission"))
      const report = screen.getByLabelText(
        "Full submission (select to copy)",
      ) as HTMLTextAreaElement
      expect(report.value).toContain(
        `executionRecord: ${sourceKind === "saved" ? "no_history" : "not_linked"}`,
      )
    },
  )

  it("keeps technical details stable while the user edits notes after time has passed", async () => {
    const user = userEvent.setup()
    vi.mocked(accountQueries.getAccountById).mockResolvedValue(
      buildSiteAccount(),
    )
    render(
      wrap(
        <CheckInFeedbackDialog
          source={{ accountId: "account" }}
          onClose={vi.fn()}
        />,
      ),
    )
    await screen.findByLabelText("What happened? (optional)")
    await user.click(screen.getByText("Review and edit submission"))
    const details = screen.getByLabelText(
      accountDialogLocale.checkInFeedback.details,
    ) as HTMLTextAreaElement
    const initial = details.value
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60000)
    await user.type(
      screen.getByLabelText("What happened? (optional)"),
      "My description",
    )
    expect(details).toHaveValue(initial)
  })
  it("distinguishes missing execution history from a failed history read", async () => {
    const user = userEvent.setup()
    vi.mocked(accountQueries.getAccountById).mockResolvedValue(
      buildSiteAccount(),
    )
    const view = render(
      wrap(
        <CheckInFeedbackDialog
          source={{ accountId: "account" }}
          onClose={vi.fn()}
        />,
      ),
    )
    await screen.findByLabelText("What happened? (optional)")
    await user.click(screen.getByText("Review and edit submission"))
    expect(
      (
        screen.getByLabelText(
          "Full submission (select to copy)",
        ) as HTMLTextAreaElement
      ).value,
    ).toContain("executionRecord: no_history")
    view.unmount()

    vi.mocked(autoCheckinStorage.getStatus).mockRejectedValueOnce(
      new Error("storage unavailable"),
    )
    render(
      wrap(
        <CheckInFeedbackDialog
          source={{ accountId: "account" }}
          onClose={vi.fn()}
        />,
      ),
    )
    await screen.findByLabelText("What happened? (optional)")
    await user.click(screen.getByText("Review and edit submission"))
    expect(
      (
        screen.getByLabelText(
          "Full submission (select to copy)",
        ) as HTMLTextAreaElement
      ).value,
    ).toContain("executionRecord: read_failed")
  })

  it.each([
    FEEDBACK_EXECUTION_RECORDS.ReadFailed,
    FEEDBACK_EXECUTION_RECORDS.Invalid,
  ] as const)(
    "presents %s as a distinct recoverable status with its own retry action",
    async (state) => {
      vi.mocked(accountQueries.getAccountById).mockResolvedValue(
        buildSiteAccount(),
      )
      if (state === FEEDBACK_EXECUTION_RECORDS.ReadFailed) {
        vi.mocked(autoCheckinStorage.getStatus).mockRejectedValueOnce(
          new Error("read error"),
        )
      } else {
        vi.mocked(autoCheckinStorage.getStatus).mockResolvedValueOnce({
          perAccount: {
            account: {
              accountId: "account",
              accountName: "Account",
              status: "unknown-status",
              timestamp: 1,
            },
          },
        } as never)
      }
      render(
        wrap(
          <CheckInFeedbackDialog
            source={{ accountId: "account" }}
            onClose={vi.fn()}
          />,
        ),
      )
      const message =
        state === FEEDBACK_EXECUTION_RECORDS.ReadFailed
          ? accountDialogLocale.checkInFeedback.executionReadFailed
          : accountDialogLocale.checkInFeedback.executionInvalid
      const notice = await screen.findByRole("status", { name: message })
      const retry = within(notice).getByRole("button", {
        name: accountDialogLocale.checkInFeedback.retryExecution,
      })
      expect(retry).toHaveAccessibleDescription(message)
      expect(retry).toBeEnabled()
      expect(
        screen.getByRole("button", {
          name: accountDialogLocale.checkInFeedback.open,
        }),
      ).toBeEnabled()
    },
  )

  it("retries execution history without discarding the user's problem description", async () => {
    const user = userEvent.setup()
    vi.mocked(accountQueries.getAccountById).mockResolvedValue(
      buildSiteAccount(),
    )
    vi.mocked(autoCheckinStorage.getStatus).mockRejectedValueOnce(
      new Error("read error"),
    )
    render(
      wrap(
        <CheckInFeedbackDialog
          source={{ accountId: "account" }}
          onClose={vi.fn()}
        />,
      ),
    )
    await user.type(
      await screen.findByLabelText("What happened? (optional)"),
      "Keep my description",
    )
    vi.mocked(autoCheckinStorage.getStatus).mockResolvedValueOnce({
      perAccount: {
        account: {
          accountId: "account",
          accountName: "Account",
          status: "failed",
          timestamp: 1,
        },
      },
    })
    await user.click(
      screen.getByRole("button", {
        name: accountDialogLocale.checkInFeedback.retryExecution,
      }),
    )
    await user.click(screen.getByText("Review and edit submission"))
    const report = screen.getByLabelText(
      "Full submission (select to copy)",
    ) as HTMLTextAreaElement
    expect(report.value).toContain("execution: failed")
    expect(report.value).toContain("Keep my description")
    expect(report.value).not.toContain("read_failed")
    expect(
      screen.queryByRole("status", {
        name: accountDialogLocale.checkInFeedback.executionReadFailed,
      }),
    ).not.toBeInTheDocument()
  })

  it.each(["site", "user", "type"] as const)(
    "does not merge saved history into a draft with a changed %s identity",
    async (change) => {
      const user = userEvent.setup()
      const account = buildSiteAccount({
        site_url: snapshot.baseUrl,
        site_type: snapshot.siteType,
      })
      vi.mocked(accountQueries.getAccountById).mockResolvedValue(account)
      vi.mocked(autoCheckinStorage.getStatus).mockResolvedValue({
        perAccount: {
          account: {
            accountId: "account",
            accountName: "Saved identity",
            status: "success",
            timestamp: 1,
          },
        },
      })
      render(
        wrap(
          <CheckInFeedbackDialog
            source={{
              accountId: "account",
              snapshot: {
                ...snapshot,
                ...(change === "site"
                  ? { baseUrl: "https://different.example.com" }
                  : {}),
                ...(change === "type" ? { siteType: SITE_TYPES.ONE_API } : {}),
              },
              auth: {
                authType: AuthTypeEnum.AccessToken,
                userId:
                  change === "user" ? "different" : account.account_info.id,
              },
            }}
            onClose={vi.fn()}
          />,
        ),
      )
      await screen.findByLabelText("What happened? (optional)")
      await user.click(screen.getByText("Review and edit submission"))
      const report = screen.getByLabelText(
        "Full submission (select to copy)",
      ) as HTMLTextAreaElement
      expect(report.value).toContain("executionRecord: not_linked")
      expect(report.value).toContain("executionSource: unlinked_draft")
      expect(report.value).not.toContain("execution: success")
      expect(autoCheckinStorage.getStatus).not.toHaveBeenCalled()
    },
  )

  it.each(["site", "user", "type", "removed"] as const)(
    "does not load another identity's history when the saved account changes: %s",
    async (change) => {
      const user = userEvent.setup()
      const account = buildSiteAccount()
      vi.mocked(autoCheckinStorage.getStatus).mockRejectedValueOnce(
        new Error("read failed"),
      )
      vi.mocked(accountQueries.getAccountById).mockResolvedValueOnce(account)
      render(
        wrap(
          <CheckInFeedbackDialog
            source={{ accountId: "account" }}
            onClose={vi.fn()}
          />,
        ),
      )
      await user.type(
        await screen.findByLabelText("What happened? (optional)"),
        "Original account",
      )
      const changed =
        change === "removed"
          ? null
          : {
              ...account,
              ...(change === "site"
                ? { site_url: "https://different.example.com" }
                : {}),
              ...(change === "user"
                ? { account_info: { ...account.account_info, id: "different" } }
                : {}),
              ...(change === "type" ? { site_type: SITE_TYPES.ONE_API } : {}),
            }
      vi.mocked(accountQueries.getAccountById).mockResolvedValueOnce(changed)
      vi.mocked(autoCheckinStorage.getStatus).mockResolvedValue({
        perAccount: {
          account: {
            accountId: "account",
            accountName: "Other identity",
            status: "success",
            timestamp: 1,
          },
        },
      })
      await user.click(
        screen.getByRole("button", {
          name: accountDialogLocale.checkInFeedback.retryExecution,
        }),
      )
      await user.click(screen.getByText("Review and edit submission"))
      const report = screen.getByLabelText(
        "Full submission (select to copy)",
      ) as HTMLTextAreaElement
      expect(report.value).toContain("executionRecord: not_linked")
      expect(report.value).not.toContain("execution: success")
      expect(report.value).toContain("Original account")
      expect(autoCheckinStorage.getStatus).toHaveBeenCalledTimes(1)
    },
  )

  it("keeps reload available after another read failure and coalesces pending reloads", async () => {
    const user = userEvent.setup()
    vi.mocked(accountQueries.getAccountById).mockResolvedValue(
      buildSiteAccount(),
    )
    vi.mocked(autoCheckinStorage.getStatus).mockRejectedValueOnce(
      new Error("first read failed"),
    )
    render(
      wrap(
        <CheckInFeedbackDialog
          source={{ accountId: "account" }}
          onClose={vi.fn()}
        />,
      ),
    )
    await user.type(
      await screen.findByLabelText("What happened? (optional)"),
      "Keep this",
    )
    let rejectRead!: (error: Error) => void
    vi.mocked(autoCheckinStorage.getStatus).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectRead = reject
        }),
    )
    const button = screen.getByRole("button", {
      name: accountDialogLocale.checkInFeedback.retryExecution,
    })
    await user.click(button)
    expect(button).toBeDisabled()
    await user.click(button)
    expect(autoCheckinStorage.getStatus).toHaveBeenCalledTimes(2)
    await act(async () => rejectRead(new Error("second read failed")))
    expect(button).toBeEnabled()
    expect(
      screen.getByText(accountDialogLocale.checkInFeedback.executionReadFailed),
    ).toBeVisible()
    expect(screen.getByLabelText("What happened? (optional)")).toHaveValue(
      "Keep this",
    )
  })

  it("keeps retry available when the saved account lookup fails during reload", async () => {
    const user = userEvent.setup()
    vi.mocked(accountQueries.getAccountById).mockResolvedValueOnce(
      buildSiteAccount(),
    )
    vi.mocked(autoCheckinStorage.getStatus).mockRejectedValueOnce(
      new Error("history unavailable"),
    )
    render(
      wrap(
        <CheckInFeedbackDialog
          source={{ accountId: "account" }}
          onClose={vi.fn()}
        />,
      ),
    )
    const retry = await screen.findByRole("button", {
      name: accountDialogLocale.checkInFeedback.retryExecution,
    })
    vi.mocked(accountQueries.getAccountById).mockRejectedValueOnce(
      new Error("account unavailable"),
    )
    await user.click(retry)
    await waitFor(() => expect(retry).toBeEnabled())
    expect(
      screen.getByRole("status", {
        name: accountDialogLocale.checkInFeedback.executionReadFailed,
      }),
    ).toBeVisible()
    expect(autoCheckinStorage.getStatus).toHaveBeenCalledTimes(1)
  })

  it("opens a snapshot with execution without waiting for execution storage", async () => {
    vi.mocked(accountQueries.getAccountById).mockResolvedValue(
      buildSiteAccount(),
    )
    vi.mocked(autoCheckinStorage.getStatus).mockImplementation(
      () => new Promise(() => {}),
    )
    render(
      wrap(
        <CheckInFeedbackDialog
          source={{
            accountId: "account",
            snapshot: {
              ...snapshot,
              execution: {
                timestamp: 1,
                status: "failed",
              },
            },
          }}
          onClose={vi.fn()}
        />,
      ),
    )
    expect(
      await screen.findByLabelText("What happened? (optional)"),
    ).toBeVisible()
  })

  it("retains draft feedback when the saved account read fails", async () => {
    vi.mocked(accountQueries.getAccountById).mockRejectedValueOnce(
      new Error("unavailable"),
    )
    render(
      wrap(
        <CheckInFeedbackDialog
          source={{ accountId: "account", snapshot }}
          onClose={vi.fn()}
        />,
      ),
    )
    expect(
      await screen.findByLabelText("What happened? (optional)"),
    ).toBeVisible()
  })

  it.each(["rawMessage", "message"] as const)(
    "omits saved %s when account credentials cannot be loaded",
    async (field) => {
      const user = userEvent.setup()
      vi.mocked(accountQueries.getAccountById).mockResolvedValueOnce(null)
      render(
        wrap(
          <CheckInFeedbackDialog
            source={{
              accountId: "account",
              snapshot: {
                ...snapshot,
                execution: {
                  status: "failed",
                  [field]: "unknown-saved-secret",
                },
              },
            }}
            onClose={vi.fn()}
          />,
        ),
      )
      await screen.findByLabelText("What happened? (optional)")
      await user.click(screen.getByText("Review and edit submission"))
      expect(
        (
          screen.getByLabelText(
            "Full submission (select to copy)",
          ) as HTMLTextAreaElement
        ).value,
      ).not.toContain("unknown-saved-secret")
    },
  )
  it("ignores a saved account lookup completed after closing", async () => {
    let resolve!: (account: ReturnType<typeof buildSiteAccount>) => void
    vi.mocked(accountQueries.getAccountById).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done
        }),
    )
    const view = render(
      wrap(
        <CheckInFeedbackDialog
          source={{ accountId: "account", snapshot }}
          onClose={vi.fn()}
        />,
      ),
    )
    view.unmount()
    await act(async () => {
      resolve(buildSiteAccount())
    })
    expect(
      screen.queryByLabelText("What happened? (optional)"),
    ).not.toBeInTheDocument()
  })
  it.each(
    ["editor", "saved"].flatMap((kind) =>
      ["rawMessage", "message"].map((field) => ({ kind, field })),
    ),
  )(
    "includes saved refresh diagnostics in $kind feedback with $field while preserving drafts",
    async ({ kind, field }) => {
      const user = userEvent.setup()
      vi.mocked(accountQueries.getAccountById).mockResolvedValue(
        buildSiteAccount({
          site_url: snapshot.baseUrl,
          site_type: snapshot.siteType,
          health: {
            status: SiteHealthStatus.Error,
            reason:
              "Failed saved-access-secret session=saved-access-secret; private_field=hidden-cookie-value saved-refresh-secret kimi-secret aiml-secret",
          },
          account_info: {
            ...buildSiteAccount().account_info,
            access_token: "saved-access-secret",
          },
          cookieAuth: {
            sessionCookie:
              "session=saved-access-secret; private_field=hidden-cookie-value",
          },
          sub2apiAuth: { refreshToken: "saved-refresh-secret" },
          kimiOpenPlatformAuth: {
            refreshToken: "kimi-secret",
            organizationId: "org",
          },
          aimlApiAuth: { apiKey: "aiml-secret" },
          last_sync_time: 1000,
        }),
      )
      vi.mocked(autoCheckinStorage.getStatus).mockResolvedValue({
        perAccount: {
          account: {
            accountId: "account",
            accountName: "Account",
            status: "failed",
            timestamp: 1,
            [field]:
              "Failed session=saved-access-secret; private_field=hidden-cookie-value saved-refresh-secret kimi-secret aiml-secret",
          },
        },
      } as Awaited<ReturnType<typeof autoCheckinStorage.getStatus>>)
      render(
        wrap(
          <CheckInFeedbackDialog
            source={
              kind === "editor"
                ? {
                    accountId: "account",
                    snapshot,
                    auth: {
                      authType: AuthTypeEnum.AccessToken,
                      accessToken: "private-access-token",
                    },
                  }
                : { accountId: "account" }
            }
            onClose={vi.fn()}
          />,
        ),
      )
      await screen.findByLabelText("What happened? (optional)")
      await user.click(screen.getByText("Review and edit submission"))
      await user.click(
        screen.getByText(accountDialogLocale.checkInFeedback.editReport),
      )
      const details = screen.getByLabelText(
        accountDialogLocale.checkInFeedback.details,
      )
      const diagnosticText = (details as HTMLTextAreaElement).value
      expect(diagnosticText).toContain("accountRefreshHealth: error")
      expect(diagnosticText).toContain(
        "accountRefreshRecordedAt: 1970-01-01T00:00:01.000Z",
      )
      expect(diagnosticText).toContain("[REDACTED]")
      expect(diagnosticText).not.toContain("saved-access-secret")
      expect(diagnosticText).not.toContain("hidden-cookie-value")
      expect(diagnosticText).not.toContain("saved-refresh-secret")
      expect(diagnosticText).not.toContain("kimi-secret")
      expect(diagnosticText).not.toContain("aiml-secret")
      expect((details as HTMLTextAreaElement).value).not.toContain(
        "private-access-token",
      )
      expect((details as HTMLTextAreaElement).value).not.toContain("/private")
    },
  )

  it("opens adaptation feedback as the primary action for an unsupported result", async () => {
    const user = userEvent.setup()
    vi.mocked(accountQueries.getAccountById).mockResolvedValue(
      buildSiteAccount(),
    )
    render(
      wrap(
        <ResultsTableRowActions
          result={{
            accountId: "unsupported",
            accountName: "Account",
            timestamp: 1,
            status: "skipped",
            reasonCode: "no_provider",
          }}
        />,
      ),
    )
    await user.click(
      screen.getByRole("button", {
        name: accountDialogLocale.checkInFeedback.request,
      }),
    )
    expect(
      await screen.findByLabelText("What happened? (optional)"),
    ).toBeVisible()
    expect(accountQueries.getAccountById).toHaveBeenCalledWith("unsupported")
  })

  it("retries the selected result from its overflow menu", async () => {
    const user = userEvent.setup()
    const retry = vi.fn()
    render(
      wrap(
        <ResultsTableRowActions
          result={{
            accountId: "retry-target",
            accountName: "Account",
            timestamp: 1,
            status: "failed",
          }}
          onRetryAccount={retry}
        />,
      ),
    )
    await user.click(screen.getByRole("button", { name: "More" }))
    await user.click(
      screen.getByRole("menuitem", {
        name: autoCheckinLocale.execution.actions.retryAccount,
      }),
    )
    expect(retry).toHaveBeenCalledWith("retry-target")
  })

  it.each(["editor", "saved"])(
    "keeps %s feedback available if execution history cannot be read",
    async (sourceKind) => {
      vi.mocked(autoCheckinStorage.getStatus).mockRejectedValueOnce(
        new Error("storage unavailable"),
      )
      vi.mocked(accountQueries.getAccountById).mockResolvedValue(
        buildSiteAccount(),
      )
      render(
        wrap(
          <CheckInFeedbackDialog
            source={
              sourceKind === "editor"
                ? { accountId: "account", snapshot }
                : { accountId: "account" }
            }
            onClose={vi.fn()}
          />,
        ),
      )
      expect(
        await screen.findByLabelText("What happened? (optional)"),
      ).toBeVisible()
      expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    },
  )

  it("returns to the requested account after an account read failure", async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    vi.mocked(accountQueries.getAccountById).mockRejectedValueOnce(
      new Error("storage unavailable"),
    )
    render(
      wrap(
        <CheckInFeedbackDialog
          source={{ accountId: "unreadable" }}
          onClose={onClose}
        />,
      ),
    )
    await screen.findByRole("alert")
    await user.click(
      screen.getByRole("button", {
        name: accountDialogLocale.checkInFeedback.accounts,
      }),
    )
    expect(openAccountManagerWithSearch).toHaveBeenCalledWith("unreadable")
    expect(onClose).toHaveBeenCalledOnce()
  })

  it("lets users edit completed clues and retry a failed GitHub opening", async () => {
    const user = userEvent.setup()
    vi.mocked(collectCheckInEvidenceInBrowser).mockResolvedValue({
      status: FEEDBACK_SCAN_STATUSES.Completed,
      routes: ["/api/checkin"],
      statusQueries: [],
      authenticatedQueriesUnavailable: false,
    })
    vi.mocked(createTab).mockRejectedValueOnce(new Error("tabs unavailable"))
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    await screen.findByText(accountDialogLocale.checkInFeedback.scanCompleted)
    await user.click(screen.getByText("Review and edit submission"))
    await user.click(
      screen.getByText(accountDialogLocale.checkInFeedback.editReport),
    )
    const clues = screen.getByLabelText(
      accountDialogLocale.checkInFeedback.clues,
    )
    await user.clear(clues)
    await user.type(clues, "Manually corrected clue")
    await user.click(
      screen.getByRole("button", {
        name: accountDialogLocale.checkInFeedback.open,
      }),
    )
    expect(
      await screen.findByText(accountDialogLocale.checkInFeedback.openFailed),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", {
        name: accountDialogLocale.checkInFeedback.open,
      }),
    )
    expect(
      await screen.findByText(accountDialogLocale.checkInFeedback.opened),
    ).toBeVisible()
    expect(vi.mocked(createTab).mock.calls.at(-1)?.[0]).toContain("Manually")
  })

  it("does not collect from an invalid site address", async () => {
    render(
      wrap(
        <CheckInFeedbackDialog
          source={{ snapshot: { ...snapshot, baseUrl: "invalid" } }}
          onClose={vi.fn()}
        />,
      ),
    )
    await screen.findByLabelText("What happened? (optional)")
    expect(collectCheckInEvidenceInBrowser).not.toHaveBeenCalled()
  })

  it("presents collected information without an incomplete-query warning and retains diagnostic notes", async () => {
    const user = userEvent.setup()
    vi.mocked(collectCheckInEvidenceInBrowser).mockResolvedValue({
      status: FEEDBACK_SCAN_STATUSES.Partial,
      statusQueries: [
        { path: "/api/user/check_in_status", status: 403, keys: ["success"] },
      ],
      routes: [],
      authenticatedQueriesUnavailable: false,
      resources: { discovered: 11, scanned: 7 },
      issues: ["timeout"],
    })
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    expect(
      await screen.findByText(accountDialogLocale.checkInFeedback.scanPartial),
    ).toBeVisible()
    expect(
      screen.queryByText(/other queries did not complete/i),
    ).not.toBeInTheDocument()
    await user.click(screen.getByText("Review and edit submission"))
    const report = (
      screen.getByLabelText(
        "Full submission (select to copy)",
      ) as HTMLTextAreaElement
    ).value
    expect(report).toContain("scan_notes: timeout")
    expect(report).toContain("resources: 7/11")
  })

  it.each([
    {
      status: "failed",
      rawMessage: "Check-in failed: upstream returned HTTP 403",
    },
    {
      status: "success",
      messageKey: "autoCheckin:providerFallback.checkinSuccessful",
    },
    {
      status: "uncertain",
      reconciliation: "unknown",
      rawMessage: "ambiguous response",
    },
  ] as const)(
    "matches the execution table's $status result in the report",
    async (fields) => {
      const user = userEvent.setup()
      const result = {
        accountId: "same",
        accountName: "Account",
        timestamp: 1,
        ...fields,
      } as CheckinAccountResult
      render(
        wrap(
          <table>
            <tbody>
              <ResultsTableRow result={result} />
            </tbody>
          </table>,
        ),
      )
      const row = screen.getByRole("row")
      const cells = within(row).getAllByRole("cell")
      const message = atIndex(cells, 2).textContent!
      render(
        wrap(
          <CheckInFeedbackDialog
            source={{ snapshot: { ...snapshot, execution: result } }}
            onClose={vi.fn()}
          />,
        ),
      )
      const dialog = screen.getByRole("dialog")
      expect(
        await within(dialog).findByText(message, { selector: "p" }),
      ).toBeVisible()
      expect(
        within(dialog).getByText(atIndex(cells, 1).textContent!, {
          selector: "span",
        }),
      ).toBeVisible()
      await user.click(within(dialog).getByText("Review and edit submission"))
      expect(
        (
          within(dialog).getByLabelText(
            "Full submission (select to copy)",
          ) as HTMLTextAreaElement
        ).value,
      ).toContain(`executionMessage: ${message}`)
    },
  )

  it("carries the result row's upstream message into feedback with secrets redacted", async () => {
    const user = userEvent.setup()
    vi.mocked(accountQueries.getAccountById).mockResolvedValue(
      buildSiteAccount({
        id: "failed",
        checkIn,
        account_info: {
          ...buildSiteAccount().account_info,
          access_token: "private-token",
        },
        cookieAuth: {
          sessionCookie:
            "session=private-token; private_field=execution-cookie-value",
        },
      }),
    )
    render(
      wrap(
        <ResultsTableRowActions
          result={{
            accountId: "failed",
            accountName: "Private",
            status: "failed",
            timestamp: 1,
            rawMessage:
              "Upstream denied: session=private-token; private_field=execution-cookie-value",
          }}
        />,
      ),
    )
    await user.click(screen.getByRole("button", { name: "More" }))
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Report a check-in problem",
      }),
    )
    expect(
      await screen.findByText("Upstream denied: [REDACTED]", {
        selector: "p",
      }),
    ).toBeVisible()
    await user.click(screen.getByText("Review and edit submission"))
    const report = (
      screen.getByLabelText(
        "Full submission (select to copy)",
      ) as HTMLTextAreaElement
    ).value
    expect(report).toContain("Upstream denied")
    expect(report).not.toContain("execution-cookie-value")
    expect(report).not.toContain("private-token")
  })

  it("includes saved execution for an editor snapshot while retaining unsaved configuration", async () => {
    const user = userEvent.setup()
    vi.mocked(accountQueries.getAccountById).mockResolvedValue(
      buildSiteAccount({
        site_url: snapshot.baseUrl,
        site_type: snapshot.siteType,
      }),
    )
    vi.mocked(autoCheckinStorage.getStatus).mockResolvedValue({
      perAccount: {
        edited: {
          accountId: "edited",
          accountName: "Private name",
          status: "failed",
          reasonCode: "permission_denied",
          timestamp: 1,
        },
      },
    })
    render(
      wrap(
        <CheckInFeedbackDialog
          source={{ snapshot, accountId: "edited" }}
          onClose={vi.fn()}
        />,
      ),
    )
    await screen.findByLabelText("What happened? (optional)")
    await user.click(screen.getByText("Review and edit submission"))
    const report = (
      screen.getByLabelText(
        "Full submission (select to copy)",
      ) as HTMLTextAreaElement
    ).value
    expect(report).toContain("execution: failed")
    expect(report).toContain("executionReason: permission_denied")
    expect(report).toContain("automaticExecutionEnabled: false")
    expect(accountQueries.getAccountById).toHaveBeenCalledWith("edited")
  })
  it("opens the result row's account and includes its controlled execution reason", async () => {
    const user = userEvent.setup()
    vi.mocked(accountQueries.getAccountById).mockResolvedValue(
      buildSiteAccount({
        id: "failed-account",
        site_url: "https://failed.example",
        checkIn,
      }),
    )
    render(
      wrap(
        <ResultsTableRowActions
          result={{
            accountId: "failed-account",
            accountName: "Private name",
            status: "failed",
            reasonCode: "permission_denied",
            rawMessage: "secret raw response",
            timestamp: 1,
          }}
        />,
      ),
    )
    await user.click(screen.getByRole("button", { name: "More" }))
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Report a check-in problem",
      }),
    )
    await screen.findByLabelText("What happened? (optional)")
    await user.click(screen.getByText("Review and edit submission"))
    const report = (
      screen.getByLabelText(
        "Full submission (select to copy)",
      ) as HTMLTextAreaElement
    ).value
    expect(accountQueries.getAccountById).toHaveBeenCalledWith("failed-account")
    expect(report).toContain("## Site\n\nhttps://failed.example")
    expect(report).toContain("executionReason: permission_denied")
    expect(report).not.toMatch(/Private name|secret raw response/)
  })

  it("opens feedback from the readiness table without running check-in", async () => {
    const user = userEvent.setup()
    vi.mocked(accountQueries.getAccountById).mockResolvedValue(
      buildSiteAccount({
        id: "unconfigured",
        site_url: "https://unconfigured.example",
        checkIn,
      }),
    )
    vi.mocked(autoCheckinStorage.getStatus).mockResolvedValue({
      perAccount: {
        unconfigured: {
          accountId: "unconfigured",
          accountName: "Private account name",
          status: "failed",
          reasonCode: "permission_denied",
          rawMessage: "private backend payload",
          timestamp: 1,
        },
        other: {
          accountId: "other",
          accountName: "Other account",
          status: "success",
          timestamp: 1,
        },
      },
    })
    render(
      wrap(
        <table>
          <tbody>
            <AccountSnapshotTableRow
              snapshot={{
                accountId: "unconfigured",
                accountName: "Unconfigured",
                siteType: SITE_TYPES.NEW_API,
                detectionEnabled: false,
                autoCheckinEnabled: false,
                providerAvailable: false,
              }}
            />
          </tbody>
        </table>,
      ),
    )
    await user.click(
      screen.getByRole("button", { name: "Report a check-in problem" }),
    )
    await screen.findByLabelText("What happened? (optional)")
    expect(accountQueries.getAccountById).toHaveBeenCalledWith("unconfigured")
    expect(autoCheckinStorage.getStatus).toHaveBeenCalledOnce()
    expect(collectCheckInEvidenceInBrowser).toHaveBeenCalledOnce()
    expect(
      screen.getByRole("button", {
        name: accountDialogLocale.checkInFeedback.open,
      }),
    ).toBeEnabled()
    await user.click(screen.getByText("Review and edit submission"))
    const report = (
      screen.getByLabelText(
        "Full submission (select to copy)",
      ) as HTMLTextAreaElement
    ).value
    expect(report).toContain("execution: failed")
    expect(report).toContain("executionReason: permission_denied")
    expect(report).not.toMatch(
      /Private account name|private backend payload|Other account|execution: success/,
    )
  })

  it.each([true, false])(
    "opens from an unsupported account editor without losing edits (explicit feedback source: %s)",
    async (hasFeedbackSource) => {
      const user = userEvent.setup()
      const onChange = vi.fn()
      const redetect = vi.fn()
      render(
        wrap(
          <AccountCheckInSection
            checkIn={checkIn}
            siteType={SITE_TYPES.UNKNOWN}
            siteUrl={snapshot.baseUrl}
            onCheckInChange={onChange}
            onCheckInSelectionChange={onChange}
            onRedetectCheckInMethods={redetect}
            isRedetectingCheckInMethods={false}
            checkInRedetectionFeedback={null}
            feedbackSource={
              hasFeedbackSource
                ? { snapshot: { ...snapshot, siteName: "Draft Name" } }
                : undefined
            }
          />,
        ),
      )
      await user.click(
        screen.getByRole("button", { name: "Request check-in support" }),
      )
      await screen.findByLabelText("What happened? (optional)")
      expect(accountQueries.getAccountById).not.toHaveBeenCalled()
      expect(collectCheckInEvidenceInBrowser).toHaveBeenCalledOnce()
      expect(autoCheckinStorage.getStatus).not.toHaveBeenCalled()
      expect(redetect).not.toHaveBeenCalled()
      await user.type(
        screen.getByLabelText("What happened? (optional)"),
        "Website works",
      )
      await user.click(screen.getByText("Review and edit submission"))
      await user.click(screen.getByText("Edit diagnostic details"))
      await user.clear(screen.getByLabelText("Extension and check-in status"))
      await user.type(
        screen.getByLabelText("Extension and check-in status"),
        "My edited details",
      )
      await user.click(
        screen.getByRole("switch", { name: "Include site address" }),
      )
      const preview = screen.getByLabelText(
        "Full submission (select to copy)",
      ) as HTMLTextAreaElement
      expect(preview.value).toContain("## What happened\n\nWebsite works")
      expect(preview.value).toContain("My edited details")
      expect(preview.value).not.toContain("https://example.com")
      await user.click(screen.getByRole("button", { name: "Copy content" }))
      expect(await navigator.clipboard.readText()).toBe(preview.value)
      await user.click(
        screen.getByRole("button", {
          name: accountDialogLocale.checkInFeedback.open,
        }),
      )
      const issueParams = new URL(
        atIndex(vi.mocked(createTab).mock.calls, 0)[0],
      ).searchParams
      expect(issueParams.get("title")).toBe(
        hasFeedbackSource
          ? "[Check-in] Draft Name · Website works"
          : "[Check-in] Website works",
      )
      expect(issueParams.get("summary")).toBe("Website works")
      expect(issueParams.get("feedback")).toContain("My edited details")
      expect(issueParams.get("feedback")).not.toContain("Website works")
      expect(issueParams.has("site-url")).toBe(false)
      expect(screen.getByLabelText("What happened? (optional)")).toHaveValue(
        "Website works",
      )
      expect(onChange).not.toHaveBeenCalled()
      await user.keyboard("{Escape}")
      await user.click(
        screen.getByRole("button", { name: "Request check-in support" }),
      )
      expect(
        await screen.findByLabelText("What happened? (optional)"),
      ).toHaveValue("")
    },
  )

  it.each([
    { record: "absent", execution: undefined },
    {
      record: "successful",
      execution: {
        status: CHECKIN_RESULT_STATUS.SUCCESS,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.TIMEOUT,
      },
    },
    {
      record: "already checked",
      execution: {
        status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.TIMEOUT,
      },
    },
    {
      record: "failed with an unsupported title reason",
      execution: {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_REJECTED,
        message: "Upstream response text",
      },
    },
  ])(
    "uses only the shared site host when the latest record is $record",
    async ({ execution }) => {
      const user = userEvent.setup()
      render(
        wrap(
          <CheckInFeedbackDialog
            source={{ snapshot: { ...snapshot, execution } }}
            onClose={vi.fn()}
          />,
        ),
      )

      await user.click(
        await screen.findByRole("button", {
          name: accountDialogLocale.checkInFeedback.open,
        }),
      )

      const url = new URL(atIndex(vi.mocked(createTab).mock.calls, 0)[0])
      expect(url.searchParams.get("title")).toBe("[Check-in] example.com")
      expect(url.searchParams.get("site-url")).toBe("https://example.com")
    },
  )

  it.each([
    { reason: "excluded", baseUrl: snapshot.baseUrl },
    { reason: "missing", baseUrl: "" },
  ])(
    "uses the saved site name when the address is $reason",
    async ({ baseUrl }) => {
      const user = userEvent.setup()
      vi.mocked(accountQueries.getAccountById).mockResolvedValueOnce(
        buildSiteAccount({
          id: "saved-account",
          site_name: "  Acme\t\nAI  ",
          site_url: baseUrl,
        }),
      )
      render(
        wrap(
          <CheckInFeedbackDialog
            source={{ accountId: "saved-account" }}
            onClose={vi.fn()}
          />,
        ),
      )
      const addressSwitch = await screen.findByRole("switch", {
        name: "Include site address",
      })
      if (baseUrl) await user.click(addressSwitch)
      expect(addressSwitch).not.toBeChecked()
      expect(addressSwitch).toHaveAccessibleDescription(
        /The GitHub title will use the site name “Acme AI”\./,
      )
      await user.click(
        screen.getByRole("button", {
          name: accountDialogLocale.checkInFeedback.open,
        }),
      )

      const url = new URL(atIndex(vi.mocked(createTab).mock.calls, 0)[0])
      expect(url.searchParams.get("title")).toBe("[Check-in] Acme AI")
      expect(url.searchParams.has("site-url")).toBe(false)
    },
  )

  it.each([
    { reason: "hidden", baseUrl: snapshot.baseUrl, hideAddress: true },
    { reason: "invalid", baseUrl: "not a URL", hideAddress: false },
  ])(
    "uses a diagnostic title when the site address is $reason",
    async ({ baseUrl, hideAddress }) => {
      const user = userEvent.setup()
      render(
        wrap(
          <CheckInFeedbackDialog
            source={{ snapshot: { ...snapshot, baseUrl, siteName: " \t " } }}
            onClose={vi.fn()}
          />,
        ),
      )

      if (hideAddress) {
        await user.click(
          await screen.findByRole("switch", { name: "Include site address" }),
        )
      }
      await user.click(
        await screen.findByRole("button", {
          name: accountDialogLocale.checkInFeedback.open,
        }),
      )

      const url = new URL(atIndex(vi.mocked(createTab).mock.calls, 0)[0])
      expect(url.searchParams.get("title")).toBe("[Check-in] Diagnostic report")
      expect(url.searchParams.has("site-url")).toBe(false)
    },
  )

  it("copies the complete current report before opening GitHub in one action", async () => {
    const user = userEvent.setup()
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    const notes = await screen.findByLabelText("What happened? (optional)")
    await user.click(notes)
    await user.paste("Long description ".repeat(800))
    let finishCopy!: () => void
    const originalWrite = navigator.clipboard.writeText.bind(
      navigator.clipboard,
    )
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockImplementationOnce(async (text) => {
        await new Promise<void>((resolve) => {
          finishCopy = resolve
        })
        await originalWrite(text)
      })
    expect(
      screen.queryByRole("button", { name: "Copy content" }),
    ).not.toBeInTheDocument()
    const button = screen.getByRole("button", {
      name: "Open GitHub and fill in report",
    })
    await user.click(button)
    expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
    expect(button).toBeDisabled()
    await act(async () => finishCopy())
    expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
    expect(await navigator.clipboard.readText()).toContain(
      "Long description ".repeat(800),
    )
    const url = new URL(
      atIndex(vi.mocked(sendRuntimeActionMessage).mock.calls, 0)[0]
        .url as string,
    )
    expect(url.searchParams.get("site-url")).toBe("https://example.com")
    expect(url.searchParams.get("summary")).toHaveLength(300)
    expect(vi.mocked(sendRuntimeActionMessage).mock.calls[0]?.[0].hint).toEqual(
      {
        report: await navigator.clipboard.readText(),
        feedback: await navigator.clipboard.readText(),
      },
    )
    expect(url.searchParams.get("template")).toBe("checkin_adaptation.yml")
    expect(url.searchParams.has("feedback")).toBe(false)
    expect(
      screen.queryByRole("button", { name: "Copy content" }),
    ).not.toBeInTheDocument()
    await user.type(notes, " revised")
    await user.click(
      screen.getByRole("button", { name: "Open GitHub and fill in report" }),
    )
    expect(sendRuntimeActionMessage).toHaveBeenCalledTimes(2)
    expect(await navigator.clipboard.readText()).toContain("revised")
    write.mockRestore()
  })

  it("does not suggest reopening GitHub after the page confirms delivery", async () => {
    const user = userEvent.setup()
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    await user.click(await screen.findByLabelText("What happened? (optional)"))
    await user.paste("extra ".repeat(1200))
    vi.mocked(sendRuntimeActionMessage).mockResolvedValueOnce({
      success: true,
      presented: true,
    })
    const copy = accountDialogLocale.checkInFeedback
    await user.click(screen.getByRole("button", { name: copy.copyAndOpen }))
    expect(await screen.findByText(copy.paste)).toBeVisible()
    expect(
      screen.queryByRole("button", { name: copy.githubRetry }),
    ).not.toBeInTheDocument()
  })

  it("discards a late delivery failure after the report changes", async () => {
    const user = userEvent.setup()
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    const notes = await screen.findByLabelText("What happened? (optional)")
    await user.click(notes)
    await user.paste("extra ".repeat(1200))
    let fail!: () => void
    vi.mocked(sendRuntimeActionMessage).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          fail = () => resolve({ success: true, presented: false })
        }),
    )
    const copy = accountDialogLocale.checkInFeedback
    await user.click(screen.getByRole("button", { name: copy.copyAndOpen }))
    await user.type(notes, "new")
    expect(notes).toHaveValue("extra ".repeat(1200) + "new")
    await act(async () => fail())
    expect(screen.queryByText(copy.githubHint)).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: copy.copyAndOpen })).toBeEnabled()
  })

  it("offers another copy with conditional instructions if delivery is unconfirmed", async () => {
    const user = userEvent.setup()
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    await user.click(await screen.findByLabelText("What happened? (optional)"))
    await user.paste("extra ".repeat(1200))
    const copy = accountDialogLocale.checkInFeedback
    await user.click(screen.getByRole("button", { name: copy.copyAndOpen }))
    expect(await screen.findByText(copy.paste)).toBeVisible()
    expect(screen.queryByText(copy.githubHint)).not.toBeInTheDocument()
    await navigator.clipboard.writeText("unrelated")
    await user.click(screen.getByRole("button", { name: copy.githubRecopy }))
    expect(await navigator.clipboard.readText()).toContain(
      "extra ".repeat(1200),
    )
    expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
  })

  it("offers another copy without reopening GitHub when injection is unavailable", async () => {
    const user = userEvent.setup()
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    await user.click(await screen.findByLabelText("What happened? (optional)"))
    await user.paste("extra ".repeat(1200))
    vi.mocked(sendRuntimeActionMessage).mockResolvedValueOnce({
      success: true,
      presented: false,
    })
    await user.click(
      screen.getByRole("button", { name: "Open GitHub and fill in report" }),
    )
    expect(
      await screen.findByText(
        "Copied, but not filled in. Paste the report before submitting.",
      ),
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "Try again in a new GitHub tab" }),
    ).toBeEnabled()
    await navigator.clipboard.writeText("unrelated")
    await user.click(screen.getByRole("button", { name: "Copy report again" }))
    expect(await navigator.clipboard.readText()).toContain(
      "extra ".repeat(1200),
    )
    expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
  })
  it("keeps the report available after a failed background open and recopies on retry", async () => {
    const user = userEvent.setup()
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    const notes = await screen.findByLabelText("What happened? (optional)")
    await user.click(notes)
    await user.paste("Long report ".repeat(800))
    vi.mocked(sendRuntimeActionMessage).mockResolvedValueOnce({
      success: false,
    })
    await user.click(
      screen.getByRole("button", { name: "Open GitHub and fill in report" }),
    )
    expect(screen.getByRole("alert")).toHaveTextContent("Could not open GitHub")
    await navigator.clipboard.writeText(
      "Other content copied since the failure",
    )
    await user.click(
      screen.getByRole("button", { name: "Open GitHub and fill in report" }),
    )
    expect(await navigator.clipboard.readText()).toContain(
      "Long report ".repeat(800),
    )
    expect(sendRuntimeActionMessage).toHaveBeenCalledTimes(2)
  })

  it("allows copying the latest draft after an older clipboard write finishes", async () => {
    const user = userEvent.setup()
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    const notes = await screen.findByLabelText("What happened? (optional)")
    await user.click(notes)
    await user.paste("Long description ".repeat(800))
    let finishCopy!: () => void
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishCopy = resolve
          }),
      )
    await user.click(
      screen.getByRole("button", { name: "Open GitHub and fill in report" }),
    )
    await user.type(notes, " revised")
    await act(async () => finishCopy())
    expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
    expect(
      screen.getByRole("button", { name: "Open GitHub and fill in report" }),
    ).toBeEnabled()
    write.mockRestore()
  })

  it("lets manual copying recover a long report when clipboard access stays denied", async () => {
    const user = userEvent.setup()
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    await screen.findByLabelText("What happened? (optional)")
    await user.click(screen.getByText("Review and edit submission"))
    await user.click(screen.getByText("Edit diagnostic details"))
    const details = screen.getByLabelText("Extension and check-in status")
    await user.clear(details)
    await user.click(details)
    await user.paste("long report ".repeat(800))
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValue(new Error("denied"))
    await user.click(
      screen.getByRole("button", { name: "Open GitHub and fill in report" }),
    )
    expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
    expect(
      screen.getByText(
        "Copy failed. Retry, or expand the submission and copy it manually.",
      ),
    ).toBeVisible()
    expect(
      screen.getByLabelText("Full submission (select to copy)"),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "I copied it — open GitHub" }),
    )
    expect(write).toHaveBeenCalledTimes(1)
    const url = new URL(
      atIndex(vi.mocked(sendRuntimeActionMessage).mock.calls, 0)[0]
        .url as string,
    )
    expect(url.searchParams.get("title")).toBe("[Check-in] example.com")
    expect(url.searchParams.get("site-url")).toBe("https://example.com")
    expect(url.searchParams.has("feedback")).toBe(false)
    write.mockRestore()
  })

  it("does not navigate when a rejected clipboard write belongs to a closed report", async () => {
    const user = userEvent.setup()
    const { unmount } = render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    const notes = await screen.findByLabelText("What happened? (optional)")
    await user.click(notes)
    await user.paste("Long report ".repeat(800))
    let rejectCopy!: (error: Error) => void
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectCopy = reject
          }),
      )
    await user.click(
      screen.getByRole("button", { name: "Open GitHub and fill in report" }),
    )
    unmount()
    await act(async () => rejectCopy(new Error("denied")))
    expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
    write.mockRestore()
  })

  it.each([false, true])(
    "keeps a new draft free of an old navigation result (failure: %s)",
    async (fails) => {
      const user = userEvent.setup()
      render(
        wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
      )
      const notes = await screen.findByLabelText("What happened? (optional)")
      let finish!: () => void
      vi.mocked(createTab).mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            finish = () =>
              fails
                ? reject(new Error("navigation failed"))
                : resolve(undefined)
          }),
      )
      await user.click(
        screen.getByRole("button", {
          name: accountDialogLocale.checkInFeedback.open,
        }),
      )
      await user.type(notes, "new draft")
      await act(async () => finish())
      expect(screen.queryByRole("alert")).not.toBeInTheDocument()
      expect(
        screen.getByRole("button", {
          name: accountDialogLocale.checkInFeedback.open,
        }),
      ).toBeEnabled()
      expect(notes).toHaveValue("new draft")
    },
  )

  it("reveals selectable report text when the independent copy action fails", async () => {
    const user = userEvent.setup()
    render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    await screen.findByLabelText("What happened? (optional)")
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValue(new Error("denied"))
    await user.click(screen.getByRole("button", { name: "Copy content" }))
    expect(screen.getByRole("alert")).toHaveTextContent("Copy failed")
    expect(
      screen.getByLabelText("Full submission (select to copy)"),
    ).toBeVisible()
    write.mockRestore()
  })

  it("keeps submission available during scanning and cancels on unmount", async () => {
    const user = userEvent.setup()
    let complete!: (
      value: Awaited<ReturnType<typeof collectCheckInEvidenceInBrowser>>,
    ) => void
    vi.mocked(collectCheckInEvidenceInBrowser).mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve
        }),
    )
    const { unmount } = render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    await screen.findByLabelText("What happened? (optional)")
    expect(
      screen.getByRole("button", {
        name: accountDialogLocale.checkInFeedback.open,
      }),
    ).toBeEnabled()
    expect(
      screen.getByText(accountDialogLocale.checkInFeedback.scanning),
    ).toBeVisible()
    expect(collectCheckInEvidenceInBrowser).toHaveBeenCalledOnce()
    await user.type(
      screen.getByLabelText("What happened? (optional)"),
      "Keep my description",
    )
    await act(async () =>
      complete({
        status: FEEDBACK_SCAN_STATUSES.Partial,
        statusQueries: [],
        routes: ["/api/checkin"],
        authenticatedQueriesUnavailable: false,
      }),
    )
    expect(screen.getByLabelText("What happened? (optional)")).toHaveValue(
      "Keep my description",
    )
    await user.click(screen.getByText("Review and edit submission"))
    expect(screen.getByLabelText("Additional clues")).toHaveValue(
      "scan: partial\nroute_hint: /api/checkin",
    )
    unmount()
  })

  it("aborts an active scan when the feedback view closes", async () => {
    vi.mocked(collectCheckInEvidenceInBrowser).mockImplementation(
      () => new Promise(() => {}),
    )
    const { unmount } = render(
      wrap(<CheckInFeedbackDialog source={{ snapshot }} onClose={vi.fn()} />),
    )
    await screen.findByLabelText("What happened? (optional)")
    const signal = atIndex(
      vi.mocked(collectCheckInEvidenceInBrowser).mock.calls,
      0,
    )[1]
    unmount()
    expect(signal.aborted).toBe(true)
  })

  it("reports a deleted account without opening a report for another account", async () => {
    vi.mocked(accountQueries.getAccountById).mockResolvedValue(null)
    render(
      wrap(
        <CheckInFeedbackDialog
          source={{ accountId: "deleted" }}
          onClose={vi.fn()}
        />,
      ),
    )
    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("This account could not be found or read")
    expect(accountQueries.getAccountById).toHaveBeenCalledWith("deleted")
    expect(
      within(screen.getByRole("dialog")).queryByRole("button", {
        name: accountDialogLocale.checkInFeedback.open,
      }),
    ).not.toBeInTheDocument()
  })
})
