import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  AGENT_ROUTER_AUTHORIZATION_MESSAGES,
  AUTO_CHECKIN_METHOD_IDS,
  OAUTH_VERIFICATION_MESSAGE_KEY,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import ResultsTable from "~/features/AutoCheckin/results/ResultsTable"
import enAutoCheckinMessages from "~/locales/en/autoCheckin.json"
import zhAutoCheckin from "~/locales/zh-CN/autoCheckin.json"
import zhShieldBypass from "~/locales/zh-CN/shieldBypass.json"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { openProtectionBypassHistory } from "~/utils/navigation"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"
import { render, screen } from "~~/tests/test-utils/render"

vi.mock("~/utils/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/navigation")>()
  return {
    ...actual,
    openProtectionBypassHistory: vi.fn().mockResolvedValue(undefined),
  }
})

describe("AutoCheckin ResultsTable troubleshooting hints", () => {
  beforeEach(() => vi.clearAllMocks())

  it("keeps unclassified AgentRouter verification generic with history and no direct retry", async () => {
    render(
      <ResultsTable
        results={[
          {
            accountId: "old",
            accountName: "AgentRouter",
            status: CHECKIN_RESULT_STATUS.FAILED,
            methodId: AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
            messageKey: "autoCheckin:skipReasons.manual_verification_required",
            timestamp: 0,
            retryable: false,
          },
        ]}
        onRetryAccount={vi.fn()}
      />,
    )
    expect(
      await screen.findByText(
        "autoCheckin:execution.hints.manualVerificationRequired",
      ),
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "shieldBypass:history.open" }),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: "autoCheckin:execution.actions.retryAccount",
      }),
    ).not.toBeInTheDocument()
  })

  it("identifies the OAuth window without offering AgentRouter retry on a native check-in", async () => {
    const i18n = await createResourceTestI18n(
      { en: { autoCheckin: enAutoCheckinMessages } },
      "en",
    )
    render(
      <I18nextProvider i18n={i18n}>
        <ResultsTable
          results={[
            {
              accountId: "ar",
              accountName: "Gateway",
              timestamp: 0,
              status: CHECKIN_RESULT_STATUS.FAILED,
              methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
              messageKey: OAUTH_VERIFICATION_MESSAGE_KEY,
              messageParams: { provider: "GitHub" },
              retryable: false,
            },
          ]}
          onRetryAccount={vi.fn()}
        />
      </I18nextProvider>,
    )
    expect(
      await screen.findByText(
        "Sign-in was blocked by human verification in the GitHub window.",
      ),
    ).toBeVisible()
    expect(
      screen.getByText(
        /^Next time you check in, complete verification in the GitHub window\./,
      ),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "Retry" }),
    ).not.toBeInTheDocument()
  })
  it("names GitHub in both the persisted verification failure and retry hint", async () => {
    const i18n = await createResourceTestI18n(
      { en: { autoCheckin: enAutoCheckinMessages } },
      "en",
    )
    render(
      <I18nextProvider i18n={i18n}>
        <ResultsTable
          results={[
            {
              accountId: "ar",
              accountName: "AgentRouter",
              timestamp: 0,
              status: CHECKIN_RESULT_STATUS.FAILED,
              methodId: AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
              messageKey: AGENT_ROUTER_AUTHORIZATION_MESSAGES.Verification,
              messageParams: { provider: "GitHub" },
              retryable: false,
            },
          ]}
          onRetryAccount={vi.fn()}
        />
      </I18nextProvider>,
    )
    expect(
      await screen.findByText(
        "GitHub verification blocked sign-in to AgentRouter.",
      ),
    ).toBeVisible()
    expect(
      screen.getByText(
        /^Select Retry, then complete verification in the GitHub window to continue check-in\./,
      ),
    ).toBeVisible()
    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible()
  })
  it("offers direct retry and protection history for Linux DO verification", async () => {
    const user = userEvent.setup()
    const retry = vi.fn()
    render(
      <ResultsTable
        results={[
          {
            accountId: "ar",
            accountName: "AgentRouter",
            status: CHECKIN_RESULT_STATUS.FAILED,
            methodId: AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
            messageKey: "autoCheckin:providerFallback.linuxDoVerification",
            timestamp: 0,
            retryable: false,
          },
        ]}
        onRetryAccount={retry}
      />,
    )
    expect(
      await screen.findByText(
        "autoCheckin:execution.hints.authorizationVerification",
      ),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "shieldBypass:history.open" }),
    )
    expect(openProtectionBypassHistory).toHaveBeenCalledOnce()
    await user.click(
      screen.getByRole("button", {
        name: "autoCheckin:execution.actions.retryAccount",
      }),
    )
    expect(retry).toHaveBeenCalledWith("ar")
  })

  it.each([
    { reasonCode: AUTO_CHECKIN_SKIP_REASON.ORIGIN_REJECTED },
    { messageKey: "autoCheckin:skipReasons.origin_rejected" },
  ])(
    "keeps a Chinese origin refusal separate from manual verification (%j)",
    async (reason) => {
      const i18n = await createResourceTestI18n(
        {
          "zh-CN": { autoCheckin: zhAutoCheckin, shieldBypass: zhShieldBypass },
        },
        "zh-CN",
      )
      render(
        <I18nextProvider i18n={i18n}>
          <ResultsTable
            results={[
              {
                accountId: "origin",
                accountName: "JarvisAI",
                status: CHECKIN_RESULT_STATUS.FAILED,
                ...reason,
                timestamp: 0,
              },
            ]}
          />
        </I18nextProvider>,
      )
      expect(
        await screen.findByText(zhAutoCheckin.skipReasons.origin_rejected),
      ).toBeVisible()
      expect(
        screen.queryByText(
          zhAutoCheckin.execution.hints.manualVerificationRequired,
        ),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole("button", { name: zhShieldBypass.history.open }),
      ).not.toBeInTheDocument()
    },
  )

  it("shows invalidAccessToken hint when the backend reports an invalid access token", async () => {
    render(
      <ResultsTable
        results={[
          {
            accountId: "account-1",
            accountName: "Account 1",
            status: CHECKIN_RESULT_STATUS.FAILED,
            rawMessage: "无权进行此操作，access token 无效",
            timestamp: 0,
          },
        ]}
      />,
    )

    expect(
      await screen.findByText("autoCheckin:execution.hints.invalidAccessToken"),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "shieldBypass:history.open" }),
    ).not.toBeInTheDocument()
  })

  it("shows noTabWithId hint when a temporary tab is closed before the flow finishes", async () => {
    const user = userEvent.setup()
    render(
      <ResultsTable
        results={[
          {
            accountId: "account-3",
            accountName: "Account 3",
            status: CHECKIN_RESULT_STATUS.FAILED,
            rawMessage: "No tab with id: 123.",
            timestamp: 0,
          },
        ]}
      />,
    )

    expect(
      await screen.findByText("autoCheckin:execution.hints.noTabWithId"),
    ).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", { name: "shieldBypass:history.open" }),
    )
    expect(openProtectionBypassHistory).toHaveBeenCalledTimes(1)
  })

  it("shows manual verification hint when protected check-in requires opening the site first", async () => {
    const user = userEvent.setup()
    render(
      <ResultsTable
        results={[
          {
            accountId: "account-5",
            accountName: "Account 5",
            status: CHECKIN_RESULT_STATUS.FAILED,
            rawMessage: "Turnstile token not available",
            timestamp: 0,
          },
        ]}
      />,
    )

    expect(
      await screen.findByText(
        "autoCheckin:execution.hints.manualVerificationRequired",
      ),
    ).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", { name: "shieldBypass:history.open" }),
    )
    expect(openProtectionBypassHistory).toHaveBeenCalledTimes(1)
  })

  it("shows site-type troubleshooting for skipped no-provider results", async () => {
    render(
      <ResultsTable
        results={[
          {
            accountId: "account-4",
            accountName: "Account 4",
            status: CHECKIN_RESULT_STATUS.SKIPPED,
            messageKey: "autoCheckin:skipReasons.no_provider",
            timestamp: 0,
          },
        ]}
      />,
    )

    expect(
      await screen.findByText(
        "autoCheckin:execution.hints.siteTypeCheckinUnsupported",
      ),
    ).toBeInTheDocument()
  })

  it("names the site type when the check-in method is unsupported", async () => {
    const i18n = await createResourceTestI18n({
      en: { autoCheckin: enAutoCheckinMessages },
    })

    render(
      <I18nextProvider i18n={i18n}>
        <ResultsTable
          results={[
            {
              accountId: "account-6",
              accountName: "Account 6",
              status: CHECKIN_RESULT_STATUS.SKIPPED,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.METHOD_UNSUPPORTED,
              timestamp: 0,
            },
          ]}
          siteTypeMismatches={{
            "account-6": {
              storedSiteType: SITE_TYPES.NEW_API,
              suggestedSiteType: SITE_TYPES.VELOERA,
            },
          }}
        />
      </I18nextProvider>,
    )

    expect(
      await screen.findByText(
        /This site matches Veloera, which differs from the selected Site Type new-api\./,
      ),
    ).toBeInTheDocument()
  })

  it.each([true, false])(
    "names only a current site-type mismatch on status read failure (mismatch=%s)",
    async (hasCurrentMismatch) => {
      const i18n = await createResourceTestI18n({
        en: { autoCheckin: enAutoCheckinMessages },
      })

      render(
        <I18nextProvider i18n={i18n}>
          <ResultsTable
            results={[
              {
                accountId: "account-7",
                accountName: "Account 7",
                status: CHECKIN_RESULT_STATUS.SKIPPED,
                reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
                timestamp: 0,
              },
            ]}
            siteTypeMismatches={
              hasCurrentMismatch
                ? {
                    "account-7": {
                      storedSiteType: SITE_TYPES.NEW_API,
                      suggestedSiteType: SITE_TYPES.VELOERA,
                    },
                  }
                : undefined
            }
          />
        </I18nextProvider>,
      )

      expect(
        await screen.findByText(
          /Today's check-in status could not be read, so nothing ran to avoid a duplicate/,
        ),
      ).toBeInTheDocument()
      if (hasCurrentMismatch) {
        expect(
          await screen.findByText(
            /This site matches Veloera, which differs from the selected Site Type new-api\./,
          ),
        ).toBeInTheDocument()
      } else {
        expect(
          screen.queryByText(
            /This site matches Veloera, which differs from the selected Site Type new-api\./,
          ),
        ).not.toBeInTheDocument()
      }
    },
  )

  it("does not show invalidAccessToken hint for unrelated failure messages", async () => {
    render(
      <ResultsTable
        results={[
          {
            accountId: "account-2",
            accountName: "Account 2",
            status: CHECKIN_RESULT_STATUS.FAILED,
            rawMessage: "签到失败",
            timestamp: 0,
          },
        ]}
      />,
    )

    await screen.findByText("签到失败")

    expect(
      screen.queryByText("autoCheckin:execution.hints.invalidAccessToken"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "shieldBypass:history.open" }),
    ).not.toBeInTheDocument()
  })
})
