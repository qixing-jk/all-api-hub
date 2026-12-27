import { act, fireEvent, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, onTestFinished, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  OAUTH_VERIFICATION_MESSAGE_KEY,
} from "~/constants/checkIn"
import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import ResultsTable from "~/features/AutoCheckin/results/ResultsTable"
import accountLocale from "~/locales/en/account.json"
import autoCheckinLocale from "~/locales/en/autoCheckin.json"
import balanceHistoryLocale from "~/locales/en/balanceHistory.json"
import commonLocale from "~/locales/en/common.json"
import type { ConfirmedAward } from "~/services/amounts/awards"
import { observeAmount } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_KINDS,
  AWARD_RESTRICTIONS,
  AWARD_TARGETS,
  BALANCE_VALIDITY_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_SUBJECT_KINDS,
  OBSERVATION_STATUSES,
  SCOPE_SELECTION_KINDS,
} from "~/services/amounts/financialConstants"
import { EMRANK_TOKEN_ASSET } from "~/services/apiService/emrank/constants"
import { checkInAccountIdentity } from "~/services/checkin/autoCheckin/execution/checkInMutationAdmission"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { AuthTypeEnum } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECK_IN_RESULT_MESSAGE_KEYS,
  CHECKIN_RECONCILIATION_OUTCOME,
  CHECKIN_RESULT_STATUS,
  type CheckinAccountResult,
} from "~/types/autoCheckin"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { toggleDevUnlocked } from "~/utils/core/devMode"
import * as navigation from "~/utils/navigation"
import { openTargetedOptionsPage } from "~/utils/navigation/optionsPage"
import {
  buildCheckInConfig,
  buildDisplaySiteData,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"
import { render } from "~~/tests/test-utils/render"

vi.mock("~/utils/navigation/optionsPage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/navigation/optionsPage")>()),
  openTargetedOptionsPage: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("~/components/AccountLinkButton", () => ({
  default: ({ accountName }: { accountName: string }) => (
    <button type="button">{accountName}</button>
  ),
}))

vi.mock("~/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/components/ui")>()
  const toAnalyticsActionAttribute = (analyticsAction: unknown) => {
    if (!analyticsAction) return undefined
    if (typeof analyticsAction === "object") {
      const action = analyticsAction as {
        featureId?: string
        actionId?: string
        surfaceId?: string
        entrypoint?: string
      }
      return `${action.featureId}:${action.actionId}:${action.surfaceId}:${action.entrypoint}`
    }

    if (
      analyticsAction ===
      PRODUCT_ANALYTICS_ACTION_IDS.OpenAutoCheckinManualSignIn
    ) {
      return `${PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin}:${analyticsAction}:${PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinResultsTable}:${PRODUCT_ANALYTICS_ENTRYPOINTS.Options}`
    }

    return `${PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement}:${analyticsAction}:${PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinResultsTable}:${PRODUCT_ANALYTICS_ENTRYPOINTS.Options}`
  }

  return {
    ...actual,
    Button: ({
      analyticsAction,
      children,
      leftIcon,
      rightIcon,
      loading: _loading,
      ...props
    }: any) => (
      <button
        type="button"
        data-analytics-action={toAnalyticsActionAttribute(analyticsAction)}
        {...props}
      >
        {leftIcon}
        {children}
        {rightIcon}
      </button>
    ),
    Card: ({ children }: any) => <div>{children}</div>,
  }
})

const accountResult = {
  accountId: "account-private-id",
  accountName: "Private Account",
  timestamp: Date.UTC(2026, 4, 13, 1, 0, 0),
}
const failedResult: CheckinAccountResult = {
  ...accountResult,
  status: CHECKIN_RESULT_STATUS.FAILED,
  messageKey: "autoCheckin:providerFallback.checkinFailed",
}

const confirmedAward = (
  overrides: Partial<ConfirmedAward> = {},
): ConfirmedAward => ({
  id: "daily",
  asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
  amount: {
    status: OBSERVATION_STATUSES.Known,
    value: "2",
    observedAt: 1000,
    source: {
      adapter: "test-site",
      operation: "/claim",
      contractVersion: "1",
      kind: EVIDENCE_KINDS.Reported,
      inputs: ["grant"],
    },
  },
  scope: {
    subject: {
      kind: FINANCIAL_SUBJECT_KINDS.Account,
      accountId: failedResult.accountId,
    },
    authority: "https://award.example",
    walletId: "welfare",
    models: { kind: SCOPE_SELECTION_KINDS.Restricted, ids: ["model-a"] },
    keys: { kind: SCOPE_SELECTION_KINDS.Unknown },
    projects: { kind: SCOPE_SELECTION_KINDS.Unknown },
    groups: { kind: SCOPE_SELECTION_KINDS.Unknown },
  },
  validity: { kind: BALANCE_VALIDITY_KINDS.Unknown },
  target: AWARD_TARGETS.Wallet,
  fulfillment: AWARD_FULFILLMENT.Credited,
  ...overrides,
})

describe("AutoCheckin ResultsTable", () => {
  it.each([
    [
      CHECK_IN_RESULT_MESSAGE_KEYS.VerifyLater,
      commonLocale.siteWait.verifyAgain,
    ],
    [CHECK_IN_RESULT_MESSAGE_KEYS.RateLimited, commonLocale.siteWait.ready],
    [CHECK_IN_RESULT_MESSAGE_KEYS.RequestUnsent, commonLocale.siteWait.ready],
  ] as const)(
    "enables an explicit retry only at expiry for %s",
    async (messageKey, readyMessage) => {
      const i18n = await createResourceTestI18n({
        en: {
          autoCheckin: autoCheckinLocale,
          common: commonLocale,
          account: accountLocale,
        },
      })
      vi.useFakeTimers()
      onTestFinished(() => {
        vi.useRealTimers()
      })
      const retry = vi.fn()
      render(
        <I18nextProvider i18n={i18n}>
          <ResultsTable
            onRetryAccount={retry}
            results={[
              {
                ...failedResult,
                reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
                messageKey,
                messageParams: { siteRetryAt: Date.now() + 2000 },
              },
            ]}
          />
        </I18nextProvider>,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      const row = within(screen.getByRole("row", { name: /Private Account/ }))
      expect(
        row
          .getAllByText(commonLocale.siteWait.limited)
          .find((node) => node.classList.contains("bg-warning-soft")),
      ).toHaveClass("bg-warning-soft")
      const button = row.getByRole("button", {
        name: autoCheckinLocale.execution.actions.retryAccount,
      })
      expect(button).toBeDisabled()
      act(() => {
        vi.advanceTimersByTime(2000)
      })
      expect(button).toBeEnabled()
      expect(row.queryByText(commonLocale.siteWait.limited)).toBeNull()
      expect(row.getByText(readyMessage)).toBeVisible()
      expect(retry).not.toHaveBeenCalled()
      fireEvent.click(button)
      expect(retry).toHaveBeenCalledWith(failedResult.accountId)
    },
  )

  it.each([
    [
      CHECKIN_RESULT_STATUS.UNCERTAIN,
      CHECKIN_RECONCILIATION_OUTCOME.UNAVAILABLE,
    ],
    [CHECKIN_RESULT_STATUS.FAILED, CHECKIN_RECONCILIATION_OUTCOME.NOT_CHECKED],
  ] as const)(
    "keeps same-account recovery guidance for a %s claim",
    async (status, reconciliation) => {
      const i18n = await createResourceTestI18n({
        en: { autoCheckin: autoCheckinLocale, account: accountLocale },
      })
      render(
        <I18nextProvider i18n={i18n}>
          <ResultsTable
            results={[
              {
                ...failedResult,
                status,
                methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
                reasonCode: AUTO_CHECKIN_SKIP_REASON.MUTATION_OUTCOME_UNKNOWN,
                messageKey: CHECK_IN_RESULT_MESSAGE_KEYS.SessionUnconfirmed,
                reconciliation,
                retryable: false,
              },
            ]}
          />
        </I18nextProvider>,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      expect(
        screen.getByRole("row", { name: /Private Account/ }),
      ).toHaveTextContent(
        "Sign in to the site with this account and check the record for the attempted date before retrying.",
      )
    },
  )

  it("keeps attempted-date guidance when manual verification finds no check-in after an unknown receipt", async () => {
    const i18n = await createResourceTestI18n({
      en: { autoCheckin: autoCheckinLocale, account: accountLocale },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ResultsTable
          results={[
            {
              ...failedResult,
              methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.MUTATION_OUTCOME_UNKNOWN,
              messageKey: CHECK_IN_RESULT_MESSAGE_KEYS.MutationOutcomeUnknown,
              reconciliation: CHECKIN_RECONCILIATION_OUTCOME.NOT_CHECKED,
              retryable: false,
            },
          ]}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const row = screen.getByRole("row", { name: /Private Account/ })
    expect(row).toHaveTextContent(
      "Check the record for the attempted date before retrying.",
    )
    expect(row).not.toHaveTextContent("autoCheckin:")
  })

  it("shows Wuxiankeneng credit in native units and explains the withdrawal restriction", async () => {
    const i18n = await createResourceTestI18n({
      en: { autoCheckin: autoCheckinLocale, account: accountLocale },
    })
    const award = confirmedAward({
      asset: {
        kind: ASSET_KINDS.Quota,
        id: "wuxiankeneng:balance-credit",
        label: "Wuxiankeneng (CNY)",
        displayScale: 1,
        displayLabel: "CNY",
      },
      amount: observeAmount("0.37", confirmedAward().amount.source, 1000),
      restrictions: [AWARD_RESTRICTIONS.NonWithdrawable],
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ResultsTable
          currencyType={CURRENCIES.USD}
          exchangeRateByAccountId={{ [accountResult.accountId]: 7 }}
          results={[{ ...accountResult, status: "success", awards: [award] }]}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(await screen.findByText("+0.37 CNY credit")).toBeVisible()
    expect(screen.getByText("Cannot be withdrawn")).toBeVisible()
    await userEvent.click(screen.getByText("Award details"))
    expect(screen.getByText("0.37 Wuxiankeneng credit (CNY)")).toBeVisible()
  })

  it.each([
    { amount: "0", label: "capped", display: "$0.00" },
    { amount: "2", label: "partial", display: "+$2.00" },
  ] as const)(
    "shows the JarvisAI $label credit without claiming an extra grant",
    async ({ amount, label, display }) => {
      const i18n = await createResourceTestI18n({
        en: { autoCheckin: autoCheckinLocale, account: accountLocale },
      })
      render(
        <I18nextProvider i18n={i18n}>
          <ResultsTable
            currencyType={CURRENCIES.USD}
            exchangeRateByAccountId={{ [accountResult.accountId]: 7 }}
            results={[
              {
                ...accountResult,
                methodId: AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn,
                status: CHECKIN_RESULT_STATUS.SUCCESS,
                messageKey: `autoCheckin:providerJarvisAi.${label}`,
                awards: [
                  confirmedAward({
                    amount: observeAmount(
                      amount,
                      confirmedAward().amount.source,
                      1000,
                    ),
                  }),
                ],
              },
            ]}
          />
        </I18nextProvider>,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      expect(await screen.findByText(display)).toBeVisible()
      expect(
        screen.getByText(autoCheckinLocale.providerJarvisAi[label]),
      ).toBeVisible()
      if (amount === "0") {
        expect(screen.getByText("No credit added")).toBeVisible()
        expect(screen.queryByText("Credited")).toBeNull()
      } else expect(screen.getByText("Credited")).toBeVisible()
    },
  )

  it("keeps account restrictions distinct from site-wide pauses in results", () => {
    const disabled = {
      ...accountResult,
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
      messageKey: "autoCheckin:skipReasons.method_disabled",
    } as const
    render(
      <ResultsTable
        results={[
          {
            ...disabled,
            methodId: AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn,
          },
          {
            ...disabled,
            accountId: "other",
            methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
          },
        ]}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(
      screen.getByText("autoCheckin:providerJarvisAi.disabled"),
    ).toBeVisible()
    expect(
      screen.getByText("autoCheckin:skipReasons.method_disabled"),
    ).toBeVisible()
  })
  it.each([
    { walletId: "another-provider:promotional", described: true },
    { walletId: undefined, described: true },
    { walletId: "vc:gift", described: false },
  ])(
    "renders verified gift facts without inferring them from wallet identity ($walletId, described=$described)",
    async ({ walletId, described }) => {
      const i18n = await createResourceTestI18n({
        en: { autoCheckin: autoCheckinLocale, account: accountLocale },
      })
      const award = confirmedAward()
      award.scope.walletId = walletId
      if (described) {
        award.kind = AWARD_KINDS.GiftCredit
        award.restrictions = [
          AWARD_RESTRICTIONS.EligibleGroupsOnly,
          AWARD_RESTRICTIONS.NonWithdrawable,
          AWARD_RESTRICTIONS.NonTransferable,
        ]
      }
      render(
        <I18nextProvider i18n={i18n}>
          <ResultsTable
            results={[
              {
                ...failedResult,
                status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
                retryable: undefined,
                reconciliation: undefined,
                awards: [award],
              },
            ]}
          />
        </I18nextProvider>,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      for (const text of [
        "Gift credit",
        "Eligible groups only",
        "Cannot be withdrawn",
        "Cannot be transferred",
      ]) {
        if (described) expect(screen.getByText(text)).toBeVisible()
        else expect(screen.queryByText(text)).not.toBeInTheDocument()
      }
    },
  )
  it.each([
    { currency: undefined, expected: "+CNY 7" },
    { currency: CURRENCIES.USD, expected: "+$1.00" },
  ])(
    "shows a yuan award as $expected in the selected display mode",
    async ({ currency, expected }) => {
      const native = confirmedAward({
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY },
        amount: observeAmount("7", confirmedAward().amount.source, 1000),
      })
      render(
        <ResultsTable
          results={[{ ...failedResult, awards: [native] }]}
          currencyType={currency}
          accountInfoById={{
            [failedResult.accountId]: buildDisplaySiteData({
              id: failedResult.accountId,
              exchangeRate: 7,
            }),
          }}
        />,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      expect(await screen.findByText(expected)).toBeVisible()
    },
  )
  it("keeps gift classification and each verified restriction independent", async () => {
    const i18n = await createResourceTestI18n({
      en: { autoCheckin: autoCheckinLocale, account: accountLocale },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ResultsTable
          results={[
            {
              ...failedResult,
              accountId: "gift",
              accountName: "Gift only",
              awards: [confirmedAward({ kind: AWARD_KINDS.GiftCredit })],
            },
            {
              ...failedResult,
              accountId: "restricted",
              accountName: "Transfer restriction only",
              awards: [
                confirmedAward({
                  restrictions: [AWARD_RESTRICTIONS.NonTransferable],
                }),
              ],
            },
          ]}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const gift = screen.getByRole("row", { name: /Gift only/ })
    const restricted = screen.getByRole("row", {
      name: /Transfer restriction only/,
    })
    expect(within(gift).getByText("Gift credit")).toBeVisible()
    expect(
      within(gift).queryByText("Cannot be transferred"),
    ).not.toBeInTheDocument()
    expect(within(restricted).getByText("Cannot be transferred")).toBeVisible()
    expect(
      within(restricted).queryByText("Gift credit"),
    ).not.toBeInTheDocument()
    expect(screen.queryByText("Cannot be withdrawn")).not.toBeInTheDocument()
    expect(screen.queryByText("Eligible groups only")).not.toBeInTheDocument()
  })
  it("reveals exact native amount, source, restrictions and expiry without implying redemption", async () => {
    const user = userEvent.setup()
    const i18n = await createResourceTestI18n({
      en: {
        account: accountLocale,
        autoCheckin: autoCheckinLocale,
        balanceHistory: balanceHistoryLocale,
      },
    })
    const precise = "0.1234567890123456789012345"
    render(
      <I18nextProvider i18n={i18n}>
        <ResultsTable
          results={[
            {
              ...failedResult,
              awards: [
                confirmedAward({
                  amount: {
                    status: OBSERVATION_STATUSES.Known,
                    value: precise,
                    observedAt: 1000,
                    source: {
                      adapter: "test-site",
                      operation: "/claim",
                      contractVersion: "1",
                      kind: EVIDENCE_KINDS.Reported,
                      inputs: ["grant"],
                    },
                  },
                  validity: {
                    kind: BALANCE_VALIDITY_KINDS.Expires,
                    at: Date.UTC(2026, 10, 12),
                  },
                  fulfillment: AWARD_FULFILLMENT.PendingRedemption,
                }),
              ],
            },
          ]}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await user.click(
      await screen.findByText(i18n.t("autoCheckin:execution.awards.details")),
    )
    expect(screen.getByText(`${precise} USD`)).toBeVisible()
    expect(screen.queryByText(/test-site\/\/claim@1/)).not.toBeInTheDocument()
    expect(screen.getByText(i18n.t("account:financial.reported"))).toBeVisible()
    expect(screen.getAllByText(/model-a/)[0]).toBeVisible()
    expect(
      screen.queryByText(/https:\/\/award.example/),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText(new RegExp(i18n.t("account:financial.scopeUnknown"))),
    ).not.toBeInTheDocument()
    expect(screen.getByText(/Expires:/)).toBeVisible()
    expect(
      screen.getByText(
        i18n.t("autoCheckin:execution.awards.pendingRedemption"),
      ),
    ).toBeVisible()
  })
  it.each([false, true])(
    "keeps unknown metadata and redemption references in collapsed developer details (unlocked=%s)",
    async (unlocked) => {
      if (unlocked) {
        toggleDevUnlocked()
        onTestFinished(() => {
          toggleDevUnlocked()
        })
      }
      const user = userEvent.setup()
      const i18n = await createResourceTestI18n({
        en: {
          account: accountLocale,
          autoCheckin: autoCheckinLocale,
          balanceHistory: balanceHistoryLocale,
        },
      })
      render(
        <I18nextProvider i18n={i18n}>
          <ResultsTable
            results={[
              {
                ...failedResult,
                awards: [
                  confirmedAward({
                    exchangedFrom: { namespace: "campaign", id: "raw-event" },
                    fulfillment: AWARD_FULFILLMENT.Redeemed,
                  }),
                ],
              },
            ]}
          />
        </I18nextProvider>,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      await user.click(
        await screen.findByText(i18n.t("autoCheckin:execution.awards.details")),
      )
      expect(screen.getAllByText(/model-a/)[0]).toBeVisible()
      expect(
        screen.getByText(i18n.t("autoCheckin:execution.awards.redeemed")),
      ).toBeVisible()
      if (unlocked) {
        expect(screen.getByText(/https:\/\/award.example/)).not.toBeVisible()
        expect(screen.getByText(/campaign\/raw-event/)).not.toBeVisible()
        await user.click(
          screen.getByText(i18n.t("account:financial.technicalDetails")),
        )
        expect(screen.getByText(/https:\/\/award.example/)).toBeVisible()
        expect(screen.getByText(/campaign\/raw-event/)).toBeVisible()
        expect(
          screen.getByText(i18n.t("account:financial.validityUnknown")),
        ).toBeVisible()
        expect(
          screen.getAllByText(
            new RegExp(i18n.t("account:financial.scopeUnknown")),
          ).length,
        ).toBeGreaterThan(0)
      } else {
        expect(
          screen.queryByText(
            /https:\/\/award.example|campaign\/raw-event|Usage scope unverified/,
          ),
        ).not.toBeInTheDocument()
        expect(
          screen.queryByText(i18n.t("account:financial.validityUnknown")),
        ).not.toBeInTheDocument()
      }
    },
  )

  it("retains a reported no-expiry award without unknown scope placeholders", async () => {
    const user = userEvent.setup()
    render(
      <ResultsTable
        results={[
          {
            ...failedResult,
            awards: [
              confirmedAward({
                validity: { kind: BALANCE_VALIDITY_KINDS.NoExpiry },
              }),
            ],
          },
        ]}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await user.click(
      await screen.findByText("autoCheckin:execution.awards.details"),
    )
    expect(
      screen.getByText("autoCheckin:execution.awards.noExpiry"),
    ).toBeVisible()
    expect(
      screen.queryByText("account:financial.validityUnknown"),
    ).not.toBeInTheDocument()
  })
  it("keeps multiple original-asset grants visible after a later campaign fails", async () => {
    render(
      <ResultsTable
        results={[
          {
            ...failedResult,
            awards: [
              confirmedAward(),
              confirmedAward({
                id: "points",
                asset: {
                  kind: ASSET_KINDS.Quota,
                  id: "site:welfare",
                  label: "credits",
                  displayScale: 1,
                  displayLabel: "credits",
                },
                amount: {
                  ...confirmedAward().amount,
                  status: OBSERVATION_STATUSES.Known,
                  value: "42",
                  observedAt: 1000,
                },
                fulfillment: AWARD_FULFILLMENT.PendingRedemption,
              }),
            ],
          },
        ]}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(await screen.findByText("+USD 2")).toBeVisible()
    expect(screen.getByText("+42 credits")).toBeVisible()
    expect(
      screen.getByText("autoCheckin:execution.status.failed"),
    ).toBeVisible()
    expect(
      screen.getByText("autoCheckin:execution.awards.pendingRedemption"),
    ).toBeVisible()
  })
  it.each([undefined, AUTO_CHECKIN_METHOD_IDS.VeloeraDailyCheckIn])(
    "guides a credential-blocked account using current selection over historical %s",
    async (methodId) => {
      const account = buildDisplaySiteData({
        id: failedResult.accountId,
        siteType: SITE_TYPES.NEW_API,
        baseUrl: "https://xingya.site",
        authType: AuthTypeEnum.Cookie,
        checkIn: buildCheckInConfig({
          selection: {
            mode: "manual",
            methodId: AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn,
          },
          methodKnowledge: {
            methods: {
              [AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn]: {
                detection: {
                  outcome: "matched",
                  evidence: {
                    source: "probe",
                    observedAt: failedResult.timestamp,
                  },
                },
              },
            },
          },
        }),
      })
      render(
        <ResultsTable
          results={[
            {
              accountId: account.id,
              accountName: failedResult.accountName,
              timestamp: failedResult.timestamp,
              status: CHECKIN_RESULT_STATUS.SKIPPED,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.CREDENTIALS_MISSING,
              methodId,
            },
          ]}
          accountInfoById={{ [account.id]: account }}
        />,
      )
      await userEvent.setup().click(
        await screen.findByRole("button", {
          name: "accountDialog:login.configure",
        }),
      )
      expect(openTargetedOptionsPage).toHaveBeenCalledWith(
        expect.objectContaining({
          inPageSearchParams: expect.objectContaining({
            accountId: account.id,
            focusSection: "account-login",
          }),
        }),
      )
    },
  )

  it.each([
    [
      AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
      AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
      "autoCheckin:providerFallback.linuxDoLogin",
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
      AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
      "autoCheckin:providerFallback.linuxDoTimeout",
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
      AUTO_CHECKIN_SKIP_REASON.LOGIN_PROVIDER_REQUIRED,
      undefined,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn,
      AUTO_CHECKIN_SKIP_REASON.CREDENTIALS_MISSING,
      undefined,
    ],
    [
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
      AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
      undefined,
    ],
  ] as const)(
    "takes a blocked %s account to its login configuration even with Access Token auth (%s, %s)",
    async (methodId, reasonCode, messageKey) => {
      const account = buildDisplaySiteData({
        id: failedResult.accountId,
        siteType: SITE_TYPES.NEW_API,
        baseUrl:
          methodId === AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn
            ? "https://agentrouter.org"
            : "https://xingya.site",
        authType: AuthTypeEnum.AccessToken,
        checkIn: buildCheckInConfig({
          selection: { mode: "manual", methodId },
          methodKnowledge: {
            methods: {
              [methodId]: {
                detection: {
                  outcome: "matched",
                  evidence: {
                    source: "probe",
                    observedAt: failedResult.timestamp,
                  },
                },
              },
            },
          },
        }),
      })
      const user = userEvent.setup()
      render(
        <ResultsTable
          results={[
            {
              ...failedResult,
              methodId,
              reasonCode,
              messageKey: messageKey ?? failedResult.messageKey,
            },
          ]}
          accountInfoById={{ [account.id]: account }}
        />,
      )
      if (messageKey) {
        expect(await screen.findByText(messageKey)).toBeVisible()
        expect(
          screen.queryByText("accountDialog:login.checkInFailureDescription"),
        ).not.toBeInTheDocument()
      }
      await user.click(
        await screen.findByRole("button", {
          name: "accountDialog:login.configure",
        }),
      )
      const { openTargetedOptionsPage } =
        await import("~/utils/navigation/optionsPage")
      expect(openTargetedOptionsPage).toHaveBeenCalledWith(
        expect.objectContaining({
          inPageSearchParams: expect.objectContaining({
            accountId: account.id,
            focusSection: "account-login",
          }),
        }),
      )
    },
  )

  it.each([CHECKIN_RESULT_STATUS.FAILED, CHECKIN_RESULT_STATUS.SKIPPED])(
    "guides an authentication rejection to the current account's login settings (%s)",
    async (status) => {
      const account = buildDisplaySiteData({
        id: failedResult.accountId,
        siteType: SITE_TYPES.ANYROUTER,
        authType: AuthTypeEnum.Cookie,
      })
      const user = userEvent.setup()
      const result: CheckinAccountResult =
        status === CHECKIN_RESULT_STATUS.FAILED
          ? {
              ...failedResult,
              status: CHECKIN_RESULT_STATUS.FAILED,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
            }
          : {
              accountId: account.id,
              accountName: failedResult.accountName,
              status: CHECKIN_RESULT_STATUS.SKIPPED,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
              timestamp: failedResult.timestamp,
            }
      render(
        <ResultsTable
          results={[result]}
          accountInfoById={{ [account.id]: account }}
        />,
      )
      await screen.findByText(failedResult.accountName)
      await user.click(
        screen.getByRole("button", {
          name: "accountDialog:login.configureRecovery",
        }),
      )
      expect(openTargetedOptionsPage).toHaveBeenCalledWith(
        expect.objectContaining({
          inPageSearchParams: {
            action: "edit",
            accountId: account.id,
            focusSection: "account-login",
          },
        }),
      )
    },
  )

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.ANYROUTER])(
    "does not use a verification-required result as login recovery guidance (%s)",
    async (siteType) => {
      const account = buildDisplaySiteData({
        id: failedResult.accountId,
        siteType,
        authType: AuthTypeEnum.Cookie,
      })
      render(
        <ResultsTable
          results={[
            {
              ...failedResult,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
            },
          ]}
          accountInfoById={{ [account.id]: account }}
        />,
      )
      await screen.findByText(failedResult.accountName)
      expect(
        screen.queryByRole("button", {
          name: "accountDialog:login.configureRecovery",
        }),
      ).not.toBeInTheDocument()
    },
  )

  it("waits for account preferences before recommending the global default", async () => {
    const openSettings = vi
      .spyOn(navigation, "openSettingsTabInNewTab")
      .mockResolvedValue(undefined)
    onTestFinished(() => {
      openSettings.mockRestore()
    })
    const result = {
      ...failedResult,
      methodId: AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    }
    const account = buildDisplaySiteData({ id: result.accountId })
    const guidance = {
      name: "accountDialog:form.checkIn.verificationContinuation.openSettings",
    }
    const { rerender } = render(<ResultsTable results={[result]} />)
    await screen.findByText(result.accountName)
    expect(screen.queryByRole("button", guidance)).not.toBeInTheDocument()
    rerender(
      <ResultsTable
        results={[result]}
        accountInfoById={{ [account.id]: account }}
      />,
    )
    fireEvent.click(await screen.findByRole("button", guidance))
    expect(openSettings).toHaveBeenCalledWith(
      "checkinRedeem",
      expect.objectContaining({ highlight: true }),
    )
  })

  it.each([
    {
      messageKey: OAUTH_VERIFICATION_MESSAGE_KEY,
      messageParams: { provider: "GitHub" },
      recommendSettings: false,
    },
    {
      messageKey: CHECK_IN_RESULT_MESSAGE_KEYS.RulesConfirmation,
      messageParams: { checkInUrl: "https://gateway.example/dashboard" },
      recommendSettings: false,
    },
    {
      messageKey: "autoCheckin:providerFallback.verificationAssistanceDisabled",
      messageParams: { checkInUrl: "https://gateway.example/console" },
      recommendSettings: true,
    },
    {
      messageKey: "autoCheckin:skipReasons.manual_verification_required",
      recommendSettings: true,
    },
  ])(
    "limits the default New API web assist recommendation to site verification ($messageKey)",
    async ({ messageKey, messageParams, recommendSettings }) => {
      const account = buildDisplaySiteData({
        id: failedResult.accountId,
        siteType: SITE_TYPES.NEW_API,
        baseUrl: "https://gateway.example",
      })
      const onOpenManualSignIn = vi.fn()
      render(
        <ResultsTable
          results={[
            {
              ...failedResult,
              methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
              messageKey,
              messageParams,
              retryable: false,
            },
          ]}
          accountInfoById={{ [account.id]: account }}
          globalWebAssistEnabled={false}
          onOpenManualSignIn={onOpenManualSignIn}
        />,
      )
      fireEvent.click(
        await screen.findByTitle(
          "autoCheckin:execution.actions.openAccountCheckInPage",
        ),
      )
      expect(onOpenManualSignIn).toHaveBeenCalledWith(account.id)
      const settings = screen.queryByRole("button", {
        name: "accountDialog:form.checkIn.verificationContinuation.openSettings",
      })
      if (recommendSettings) expect(settings).toBeVisible()
      else expect(settings).not.toBeInTheDocument()
    },
  )

  it("waits for the New API site before offering recovery and excludes Qulink", async () => {
    const result = {
      ...failedResult,
      methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    }
    const props = { results: [result], onOpenManualSignIn: vi.fn() }
    const title = "autoCheckin:execution.actions.openAccountCheckInPage"
    const { rerender } = render(<ResultsTable {...props} />)
    await screen.findByText(result.accountName)
    expect(screen.queryByTitle(title)).not.toBeInTheDocument()
    const account = buildDisplaySiteData({
      id: result.accountId,
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://qulink.cyou",
    })
    rerender(
      <ResultsTable {...props} accountInfoById={{ [account.id]: account }} />,
    )
    expect(screen.queryByTitle(title)).not.toBeInTheDocument()
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "common:actions.more" }))
    expect(
      screen.getByRole("menuitem", {
        name: "autoCheckin:execution.actions.openManual",
      }),
    ).toBeVisible()
  })

  it("labels New API recovery as account navigation even if discovery found a different page", async () => {
    const account = buildDisplaySiteData({
      id: failedResult.accountId,
      siteType: SITE_TYPES.NEW_API,
    })
    const onOpenManualSignIn = vi.fn()
    const result = {
      ...failedResult,
      methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      messageParams: { checkInUrl: "https://example.org/discovered" },
    }
    const props = {
      results: [result],
      accountInfoById: { [account.id]: account },
      onOpenManualSignIn,
    }
    const { rerender } = render(<ResultsTable {...props} />)
    fireEvent.click(
      await screen.findByTitle(
        "autoCheckin:execution.actions.openAccountCheckInPage",
      ),
    )
    expect(onOpenManualSignIn).toHaveBeenCalledWith(account.id)
    rerender(<ResultsTable {...props} openingManualAccountId={account.id} />)
    expect(screen.getByTitle("common:status.opening")).toHaveTextContent(
      "common:status.opening",
    )
  })

  it("offers verification for a newer ZDXJL claim behind an earlier receipt only to its owner", async () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn
    const account = buildDisplaySiteData({
      siteType: SITE_TYPES.SUB2API,
      baseUrl: "https://zdxjl.com",
      checkIn: buildCheckInConfig({
        selection: { mode: "manual", methodId },
        methodKnowledge: {
          methods: {
            [methodId]: {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt: Date.now() },
              },
            },
          },
        },
      }),
    })
    const result = {
      accountId: account.id,
      accountName: account.name,
      timestamp: Date.now() - 86400000,
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      methodId,
    }
    const pending = {
      ...result,
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
      reconciliation: "unavailable" as const,
      timestamp: Date.now(),
      siteDay: formatLocalDayKey(),
      executionReceiptId: "later",
      pendingClaimIdentity: checkInAccountIdentity(
        buildSiteAccount({
          site_type: SITE_TYPES.SUB2API,
          site_url: account.baseUrl,
        }),
      ),
    }
    const props = {
      results: [result],
      accountInfoById: { [account.id]: account },
      onVerifyAccountStatus: vi.fn(),
    }
    const title = "autoCheckin:execution.actions.verifyStatus"
    const { rerender } = render(
      <ResultsTable {...props} pendingClaims={[pending]} />,
    )
    fireEvent.click(await screen.findByTitle(title))
    expect(props.onVerifyAccountStatus).toHaveBeenCalledWith(account.id)
    for (const pendingClaims of [
      [],
      [{ ...pending, pendingClaimIdentity: "another-user" }],
      [{ ...pending, timestamp: result.timestamp - 1 }],
    ]) {
      rerender(<ResultsTable {...props} pendingClaims={pendingClaims} />)
      expect(screen.queryByTitle(title)).not.toBeInTheDocument()
    }
  })

  it("removes the website action when the saved method changes", async () => {
    const result = {
      accountId: "website",
      accountName: "Website",
      timestamp: 1700000000000,
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_CHECKIN_REQUIRED,
      methodId: AUTO_CHECKIN_METHOD_IDS.NbapiDailyCheckIn,
      messageKey: "autoCheckin:skipReasons.manual_checkin_required",
    } as const
    const account = buildDisplaySiteData({
      id: result.accountId,
      checkIn: buildCheckInConfig({
        selection: {
          mode: "manual",
          methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
        },
      }),
    })
    const props = {
      results: [result],
      onOpenManualSignIn: vi.fn(),
      onVerifyAccountStatus: vi.fn(),
    }
    const { rerender } = render(<ResultsTable {...props} />)
    const title = "autoCheckin:execution.actions.continueOnPage"
    expect(await screen.findByTitle(title)).toBeVisible()
    rerender(
      <ResultsTable {...props} accountInfoById={{ [account.id]: account }} />,
    )
    expect(
      await screen.findByText(
        "autoCheckin:messages.error.statusVerificationMethodChanged",
      ),
    ).toBeVisible()
    expect(screen.queryByTitle(title)).not.toBeInTheDocument()
    expect(
      screen.queryByTitle("autoCheckin:execution.actions.verifyStatus"),
    ).not.toBeInTheDocument()
  })

  it("offers direct web recovery for a supported verification failure", async () => {
    const account = buildDisplaySiteData({
      id: failedResult.accountId,
      siteType: SITE_TYPES.PMAPI,
      baseUrl: "https://pmapi.example",
      authType: AuthTypeEnum.AccessToken,
      checkIn: buildCheckInConfig({
        selection: {
          mode: "manual",
          methodId: AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn,
        },
      }),
    })
    const onOpenManualSignIn = vi.fn()
    render(
      <ResultsTable
        results={[
          {
            ...failedResult,
            methodId: AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
          },
        ]}
        accountInfoById={{ [account.id]: account }}
        onOpenManualSignIn={onOpenManualSignIn}
      />,
    )
    await screen.findByText(failedResult.accountName)
    const continueButton = await screen.findByTitle(
      "autoCheckin:execution.actions.continueOnPage",
    )
    fireEvent.click(continueButton)
    expect(onOpenManualSignIn).toHaveBeenCalledWith(account.id)
  })

  it("keeps manual web recovery available in More and avoids global guidance for an account override", async () => {
    const user = userEvent.setup()
    const account = buildDisplaySiteData({
      id: failedResult.accountId,
      siteType: SITE_TYPES.PMAPI,
      baseUrl: "https://pmapi.example",
      authType: AuthTypeEnum.AccessToken,
      checkIn: buildCheckInConfig({
        selection: {
          mode: "manual",
          methodId: AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn,
        },
        continueWhenVerificationRequired: false,
      }),
    })
    render(
      <ResultsTable
        results={[
          {
            ...failedResult,
            methodId: AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
          },
        ]}
        accountInfoById={{ [account.id]: account }}
        onOpenManualSignIn={vi.fn()}
        globalWebAssistEnabled={false}
      />,
    )

    await screen.findByText(failedResult.accountName)
    expect(
      screen.queryByRole("button", {
        name: "accountDialog:form.checkIn.verificationContinuation.openSettings",
      }),
    ).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("button", { name: "common:actions.more" }),
    )
    expect(
      await screen.findByRole("menuitem", {
        name: "autoCheckin:execution.actions.openManual",
      }),
    ).toBeVisible()
  })

  it("offers an independent already-checked result filter", async () => {
    const user = userEvent.setup()
    render(
      <ResultsTable
        results={[
          {
            accountId: "checked-now",
            accountName: "Checked Now",
            status: CHECKIN_RESULT_STATUS.SUCCESS,
            timestamp: 2,
          },
          {
            accountId: "already-checked",
            accountName: "Already Checked",
            status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
            timestamp: 1,
          },
        ]}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    await user.click(
      screen.getByRole("button", {
        name: /autoCheckin:execution\.filters\.statusLabel/,
      }),
    )
    await user.click(
      screen.getByRole("menuitemcheckbox", {
        name: /autoCheckin:execution\.filters\.alreadyChecked.*1/,
      }),
    )
    await user.keyboard("{Escape}")

    expect(
      screen.getByRole("button", { name: "Already Checked" }),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "Checked Now" }),
    ).not.toBeInTheDocument()
  })

  it("sorts results from the account column header", async () => {
    const user = userEvent.setup()
    render(
      <ResultsTable
        results={[
          {
            accountId: "beta",
            accountName: "Beta Account",
            status: CHECKIN_RESULT_STATUS.SUCCESS,
            timestamp: 2,
          },
          {
            accountId: "alpha",
            accountName: "Alpha Account",
            status: CHECKIN_RESULT_STATUS.SUCCESS,
            timestamp: 1,
          },
        ]}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    const table = screen.getByRole("table")
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent(
      "Beta Account",
    )

    const accountSort = screen.getByRole("button", {
      name: "autoCheckin:execution.table.accountName",
    })
    await user.click(accountSort)

    expect(within(table).getAllByRole("row")[1]).toHaveTextContent(
      "Alpha Account",
    )
    expect(accountSort.closest("th")).toHaveAttribute("aria-sort", "ascending")
  })

  it("paginates long result lists so later accounts stay reachable", () => {
    const results = Array.from({ length: 26 }, (_, index) => ({
      accountId: `account-${index + 1}`,
      accountName: `Account ${index + 1}`,
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      timestamp: 1,
    }))

    render(<ResultsTable results={results} />, {
      withReleaseUpdateStatusProvider: false,
      withThemeProvider: false,
      withUserPreferencesProvider: false,
    })

    expect(screen.getByRole("button", { name: "Account 1" })).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "Account 26" }),
    ).not.toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "autoCheckin:execution.pagination.next",
      }),
    )

    expect(screen.getByRole("button", { name: "Account 26" })).toBeVisible()
    expect(
      screen.getByText("autoCheckin:execution.pagination.summary"),
    ).toBeVisible()
  })

  it("hides pagination when every result fits on the current page", () => {
    const results = Array.from({ length: 15 }, (_, index) => ({
      accountId: `account-${index + 1}`,
      accountName: `Account ${index + 1}`,
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      timestamp: 1,
    }))

    render(<ResultsTable results={results} />, {
      withReleaseUpdateStatusProvider: false,
      withThemeProvider: false,
      withUserPreferencesProvider: false,
    })

    expect(
      screen.queryByRole("combobox", {
        name: "autoCheckin:execution.pagination.rowsPerPage",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("autoCheckin:execution.pagination.summary"),
    ).not.toBeInTheDocument()
  })

  it.each([
    CHECKIN_RESULT_STATUS.SUCCESS,
    CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
  ])("shows a native reward without a cash exchange rate on %s", (status) => {
    render(
      <ResultsTable
        results={[
          {
            accountId: "native",
            accountName: "Native award",
            status,
            timestamp: 1,
            reward: { amount: 2_000_000, asset: EMRANK_TOKEN_ASSET },
          },
        ]}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )
    expect(screen.getByText("+2 M Token")).toBeVisible()
    expect(screen.queryByText(/¥|\$/)).not.toBeInTheDocument()
  })

  it("preserves a legacy quota reward without implying a current currency value", () => {
    render(
      <ResultsTable
        results={[
          {
            accountId: "legacy",
            accountName: "Legacy account",
            status: CHECKIN_RESULT_STATUS.SUCCESS,
            reward: { quota: 500_000 },
            timestamp: 1,
          },
        ]}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getByText("+500,000 quota")).toBeVisible()
    expect(screen.getByText("account:financial.olderRecord")).toBeVisible()
    expect(
      screen.getByText("autoCheckin:execution.awards.fulfillmentUnknown"),
    ).toBeVisible()
    expect(screen.queryByText(/¥|\$/)).not.toBeInTheDocument()
  })

  it("lets users inspect an older successful reward without asking them to refresh immutable history", async () => {
    const i18n = await createResourceTestI18n({
      en: {
        account: accountLocale,
        autoCheckin: autoCheckinLocale,
        balanceHistory: balanceHistoryLocale,
      },
    })
    const user = userEvent.setup()
    render(
      <I18nextProvider i18n={i18n}>
        <ResultsTable
          results={[
            {
              accountId: "old-result",
              accountName: "Older successful account",
              status: CHECKIN_RESULT_STATUS.SUCCESS,
              reward: { quota: 500_000 },
              timestamp: Date.parse("2026-11-17T03:00:00Z"),
            },
          ]}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getByText("+500,000 quota")).toBeVisible()
    expect(screen.getByText("Recorded by an older version")).toBeVisible()
    expect(
      screen.queryByText(accountLocale.financial.legacy),
    ).not.toBeInTheDocument()
    await user.click(
      screen.getByText(autoCheckinLocale.execution.awards.details),
    )
    expect(screen.getByText("500000 quota")).toBeVisible()
    expect(screen.queryByText(/refresh to confirm/i)).not.toBeInTheDocument()
  })

  it("shows a saved monetary reward at the selected account's yuan rate", () => {
    render(
      <ResultsTable
        currencyType="CNY"
        accountInfoById={{
          legacy: buildDisplaySiteData({ id: "legacy", exchangeRate: 6.5 }),
        }}
        results={[
          {
            accountId: "legacy",
            accountName: "Legacy account",
            status: CHECKIN_RESULT_STATUS.SUCCESS,
            reward: { quota: 500_000 },
            timestamp: 1,
          },
        ]}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getByText("+¥6.50")).toBeVisible()
    expect(screen.getByText("account:financial.olderRecord")).toBeVisible()
  })

  it.each([
    CHECKIN_RESULT_STATUS.FAILED,
    CHECKIN_RESULT_STATUS.SKIPPED,
    CHECKIN_RESULT_STATUS.UNCERTAIN,
    CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
  ])(
    "preserves legacy award evidence alongside a %s execution result",
    (status) => {
      const result = {
        accountId: "legacy",
        accountName: "Legacy account",
        status,
        reward: { quota: 500_000 },
        timestamp: 1,
      } as CheckinAccountResult
      render(<ResultsTable results={[result]} />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })
      expect(screen.getByText("+500,000 quota")).toBeVisible()
      expect(screen.getByText("account:financial.olderRecord")).toBeVisible()
    },
  )

  it("distinguishes a confirmed zero award from an unknown award amount", () => {
    render(
      <ResultsTable
        results={[
          {
            ...failedResult,
            awards: [
              confirmedAward({
                id: "zero",
                amount: {
                  ...confirmedAward().amount,
                  status: OBSERVATION_STATUSES.Known,
                  value: "0",
                  observedAt: 1000,
                },
              }),
              confirmedAward({
                id: "missing",
                amount: {
                  status: OBSERVATION_STATUSES.Unknown,
                  reason: "missing-field",
                  source: confirmedAward().amount.source,
                },
              }),
            ],
          },
        ]}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getByText("+USD 0")).toBeVisible()
    expect(
      screen.getByText("autoCheckin:execution.awards.amountUnknown"),
    ).toBeVisible()
  })

  it("does not resurrect a legacy reward after canonical awards explicitly replace it", () => {
    render(
      <ResultsTable
        results={[
          {
            ...failedResult,
            status: CHECKIN_RESULT_STATUS.SUCCESS,
            retryable: undefined,
            reconciliation: undefined,
            awards: [],
            reward: { quota: 500_000 },
          },
        ]}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(
      screen.queryByRole("list", {
        name: "autoCheckin:execution.awards.title",
      }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/quota/)).not.toBeInTheDocument()
  })

  it("prioritizes failed, uncertain, and not-executed results", () => {
    render(
      <ResultsTable
        results={[
          {
            accountId: "success",
            accountName: "Success Account",
            status: CHECKIN_RESULT_STATUS.SUCCESS,
            timestamp: 5,
          },
          {
            accountId: "already-checked",
            accountName: "Already Checked Account",
            status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
            timestamp: 4,
          },
          {
            accountId: "skipped",
            accountName: "Skipped Account",
            status: CHECKIN_RESULT_STATUS.SKIPPED,
            timestamp: 3,
          },
          {
            accountId: "uncertain",
            accountName: "Uncertain Account",
            status: CHECKIN_RESULT_STATUS.UNCERTAIN,
            reconciliation: "unknown",
            timestamp: 2,
          },
          {
            accountId: "failed",
            accountName: "Failed Account",
            status: CHECKIN_RESULT_STATUS.FAILED,
            timestamp: 1,
          },
        ]}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    const rows = within(screen.getByRole("table")).getAllByRole("row")
    expect(rows.slice(1).map((row) => row.textContent)).toEqual([
      expect.stringContaining("Failed Account"),
      expect.stringContaining("Uncertain Account"),
      expect.stringContaining("Skipped Account"),
      expect.stringContaining("Success Account"),
      expect.stringContaining("Already Checked Account"),
    ])
  })

  it("changes page size and clamps the current page when results shrink", () => {
    const createResults = (length: number) =>
      Array.from({ length }, (_, index) => ({
        accountId: `account-${index + 1}`,
        accountName: `Account ${index + 1}`,
        status: CHECKIN_RESULT_STATUS.SUCCESS,
        timestamp: 1,
      }))
    const view = render(<ResultsTable results={createResults(26)} />, {
      withReleaseUpdateStatusProvider: false,
      withThemeProvider: false,
      withUserPreferencesProvider: false,
    })

    fireEvent.click(
      screen.getByRole("combobox", {
        name: "autoCheckin:execution.pagination.rowsPerPage",
      }),
    )
    const pageSizeOptions = screen
      .getAllByRole("option")
      .map((option) => option.textContent)
    expect(pageSizeOptions).toEqual(expect.arrayContaining(["10", "25"]))
    fireEvent.click(screen.getByRole("option", { name: "10" }))

    expect(screen.getByRole("button", { name: "Account 10" })).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "Account 11" }),
    ).not.toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "autoCheckin:execution.pagination.next",
      }),
    )
    expect(screen.getByRole("button", { name: "Account 11" })).toBeVisible()

    view.rerender(<ResultsTable results={createResults(5)} />)

    expect(screen.getByRole("button", { name: "Account 1" })).toBeVisible()
    expect(
      screen.queryByText("autoCheckin:execution.pagination.summary"),
    ).not.toBeInTheDocument()
  })

  it("shows a localized structured reason when a skipped row has no message key", async () => {
    render(
      <ResultsTable
        results={[
          {
            accountId: "skipped-account",
            accountName: "Skipped Account",
            status: CHECKIN_RESULT_STATUS.SKIPPED,
            reasonCode: "status_unavailable",
            timestamp: 1,
          },
        ]}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    expect(
      await screen.findByText("autoCheckin:skipReasons.status_unavailable"),
    ).toBeVisible()
  })

  it("shows an explicit uncertain outcome and pending-confirmation guidance", async () => {
    render(
      <ResultsTable
        results={[
          {
            accountId: "uncertain-account",
            accountName: "Uncertain Account",
            methodId: "new-api:daily-checkin",
            status: CHECKIN_RESULT_STATUS.UNCERTAIN,
            reconciliation: "unknown",
            timestamp: 1,
          },
        ]}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    expect(
      await screen.findByText("autoCheckin:execution.status.uncertain"),
    ).toBeVisible()
    expect(
      screen.getByText("autoCheckin:execution.uncertainUnknown"),
    ).toBeVisible()
  })

  it.each([
    [
      AuthTypeEnum.Cookie,
      "account-auth",
      "autoCheckin:providerFallback.dailyLoginCookie",
    ],
    [
      AuthTypeEnum.AccessToken,
      "account-login",
      "autoCheckin:providerFallback.dailyLoginToken",
    ],
  ] as const)(
    "offers same-day login recovery and an explicit manual retry for %s",
    async (authType, focusSection, remedy) => {
      const account = buildDisplaySiteData({
        id: failedResult.accountId,
        siteType: SITE_TYPES.NEW_API,
        authType,
      })
      const onRetryAccount = vi.fn()
      const onOpenAccountSite = vi.fn()
      const user = userEvent.setup()
      render(
        <ResultsTable
          dailyLoginAccounts={{ [account.id]: account }}
          onRetryAccount={onRetryAccount}
          onOpenAccountSite={onOpenAccountSite}
          results={[
            {
              ...failedResult,
              methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
              messageKey: CHECK_IN_RESULT_MESSAGE_KEYS.DailyLoginRequired,
              retryable: false,
            },
          ]}
        />,
      )
      expect(await screen.findByText(remedy)).toBeVisible()
      expect(
        screen.queryByText("accountDialog:login.checkInFailureDescription"),
      ).not.toBeInTheDocument()
      await user.click(
        await screen.findByRole("button", {
          name: "autoCheckin:execution.actions.openSite",
        }),
      )
      expect(onOpenAccountSite).toHaveBeenCalledExactlyOnceWith(account.id)
      await user.click(
        screen.getByRole("button", { name: "accountDialog:title.edit" }),
      )
      expect(openTargetedOptionsPage).toHaveBeenCalledWith(
        expect.objectContaining({
          inPageSearchParams: expect.objectContaining({
            accountId: account.id,
            focusSection,
          }),
        }),
      )
      expect(onRetryAccount).not.toHaveBeenCalled()
      await user.click(
        screen.getByRole("button", {
          name: "autoCheckin:execution.actions.retryAccount",
        }),
      )
      expect(onRetryAccount).toHaveBeenCalledExactlyOnceWith(account.id)
    },
  )

  it("offers a retry when status discovery was temporarily unavailable", async () => {
    const user = userEvent.setup()
    const onRetryAccount = vi.fn()
    const onOpenManualSignIn = vi.fn()
    render(
      <ResultsTable
        results={[
          {
            accountId: "status-unavailable",
            accountName: "Status Unavailable",
            status: CHECKIN_RESULT_STATUS.SKIPPED,
            reasonCode: "status_unavailable",
            timestamp: 1,
          },
        ]}
        onRetryAccount={onRetryAccount}
        onOpenManualSignIn={onOpenManualSignIn}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    expect(
      await screen.findByRole("button", {
        name: "autoCheckin:execution.actions.retryAccount",
      }),
    ).toBeVisible()

    await user.click(
      screen.getByRole("button", { name: "common:actions.more" }),
    )

    await user.click(
      screen.getByRole("menuitem", {
        name: "autoCheckin:execution.actions.retryAccount",
      }),
    )
    expect(onRetryAccount).toHaveBeenCalledExactlyOnceWith("status-unavailable")
    expect(onOpenManualSignIn).not.toHaveBeenCalled()
  })

  it("keeps one site action in More when a direct endpoint recovery action is shown", async () => {
    const user = userEvent.setup()
    render(
      <ResultsTable
        results={[
          {
            accountId: "endpoint-account",
            accountName: "Endpoint Account",
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.ENDPOINT_UNAVAILABLE,
            retryable: false,
            timestamp: 1,
          },
        ]}
        onOpenAccountSite={vi.fn()}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    await user.click(
      screen.getByRole("button", { name: "common:actions.more" }),
    )
    expect(
      screen.getAllByRole("menuitem", {
        name: "autoCheckin:execution.actions.openSite",
      }),
    ).toHaveLength(1)
  })

  it("opens the account site from a failed result action", async () => {
    const user = userEvent.setup()
    const onOpenAccountSite = vi.fn()
    render(
      <ResultsTable
        results={[
          {
            accountId: "failed-account",
            accountName: "Failed Account",
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.ENDPOINT_UNAVAILABLE,
            retryable: false,
            timestamp: 1,
          },
        ]}
        onOpenAccountSite={onOpenAccountSite}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    await user.click(
      await screen.findByRole("button", {
        name: "autoCheckin:execution.actions.openSite",
      }),
    )

    expect(onOpenAccountSite).toHaveBeenCalledWith("failed-account")
  })

  it.each([
    {
      name: "a retryable cause the provider refused to flag",
      result: {
        accountId: "session-busy",
        accountName: "Session Busy",
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: "session_busy",
        retryable: false,
        timestamp: 1,
      },
      offersRetry: true,
    },
    {
      name: "a dead-end cause",
      result: {
        accountId: "auth-required",
        accountName: "Auth Required",
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: "authentication_required",
        retryable: true,
        timestamp: 1,
      },
      offersRetry: false,
    },
  ] satisfies Array<{
    name: string
    result: CheckinAccountResult
    offersRetry: boolean
  }>)(
    "matches the automatic retry decision for $name",
    async ({ result, offersRetry }) => {
      render(<ResultsTable results={[result]} onRetryAccount={vi.fn()} />, {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      })

      await screen.findByRole("button", { name: "common:actions.more" })
      const retryButton = screen.queryByRole("button", {
        name: "autoCheckin:execution.actions.retryAccount",
      })

      if (offersRetry) {
        expect(retryButton).toBeVisible()
      } else {
        expect(retryButton).not.toBeInTheDocument()
      }
    },
  )

  it.each([
    ["unknown", "verifyStatus"],
    ["unavailable", "checkOnSite"],
  ] as const)(
    "keeps confirmation primary and offers page-only recovery for %s verification outcomes",
    async (reconciliation, primary) => {
      const user = userEvent.setup()
      const onOpenManualSignIn = vi.fn()
      const onRetryAccount = vi.fn()
      const onVerifyAccountStatus = vi.fn()
      const account = buildDisplaySiteData({ siteType: SITE_TYPES.NEW_API })
      const result = {
        accountId: account.id,
        accountName: "Uncertain Account",
        methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
        status: CHECKIN_RESULT_STATUS.UNCERTAIN,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
        reconciliation,
        timestamp: 1,
      }
      render(
        <ResultsTable
          results={[result]}
          accountInfoById={{ [account.id]: account }}
          onRetryAccount={onRetryAccount}
          onVerifyAccountStatus={onVerifyAccountStatus}
          onOpenAccountSite={vi.fn()}
          onOpenManualSignIn={onOpenManualSignIn}
        />,
      )
      expect(
        await screen.findByTitle(`autoCheckin:execution.actions.${primary}`),
      ).toBeInTheDocument()
      await user.click(
        screen.getByRole("button", { name: "common:actions.more" }),
      )
      expect(
        screen.queryByRole("menuitem", {
          name: "autoCheckin:execution.actions.retryAccount",
        }),
      ).not.toBeInTheDocument()
      await user.click(
        screen.getByRole("menuitem", {
          name: "autoCheckin:execution.actions.openAccountCheckInPage",
        }),
      )
      expect(onOpenManualSignIn).toHaveBeenCalledExactlyOnceWith(account.id)
      expect(onRetryAccount).not.toHaveBeenCalled()
      expect(onVerifyAccountStatus).not.toHaveBeenCalled()
      expect(
        screen.getByText("autoCheckin:execution.status.uncertain"),
      ).toBeVisible()
    },
  )

  it("offers status verification for uncertain results that can read status", async () => {
    const user = userEvent.setup()
    const onVerifyAccountStatus = vi.fn()
    render(
      <ResultsTable
        results={[
          {
            accountId: "uncertain-account",
            accountName: "Uncertain Account",
            methodId: "new-api:daily-checkin",
            status: CHECKIN_RESULT_STATUS.UNCERTAIN,
            reconciliation: "unknown",
            timestamp: 1,
          },
        ]}
        onRetryAccount={vi.fn()}
        onVerifyAccountStatus={onVerifyAccountStatus}
        onOpenManualSignIn={vi.fn()}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )
    expect(
      screen.queryByRole("menuitem", {
        name: "autoCheckin:execution.actions.openAccountCheckInPage",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("menuitem", {
        name: "autoCheckin:execution.actions.retryAccount",
      }),
    ).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("menuitem", {
        name: "autoCheckin:execution.actions.verifyStatus",
      }),
    )
    expect(onVerifyAccountStatus).toHaveBeenCalledWith("uncertain-account")
  })

  it("offers on-site confirmation when an uncertain result cannot be read back", async () => {
    const user = userEvent.setup()
    const onOpenAccountSite = vi.fn()
    render(
      <ResultsTable
        results={[
          {
            accountId: "uncertain-account",
            accountName: "Uncertain Account",
            methodId: AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn,
            status: CHECKIN_RESULT_STATUS.UNCERTAIN,
            reconciliation: "unavailable",
            timestamp: 1,
          },
        ]}
        onRetryAccount={vi.fn()}
        onOpenAccountSite={onOpenAccountSite}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    const checkOnSite = await screen.findByRole("button", {
      name: "autoCheckin:execution.actions.checkOnSite",
    })
    expect(checkOnSite).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: "autoCheckin:execution.actions.retryAccount",
      }),
    ).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: "common:actions.more" }),
    )
    await user.click(
      screen.getByRole("menuitem", {
        name: "autoCheckin:execution.actions.checkOnSite",
      }),
    )
    expect(onOpenAccountSite).toHaveBeenCalledWith("uncertain-account")
  })

  it("does not offer read-only redetection for compatibility-only methods", async () => {
    const user = userEvent.setup()
    render(
      <ResultsTable
        results={[
          {
            accountId: "anyrouter-account",
            accountName: "AnyRouter Account",
            methodId: AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn,
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.ENDPOINT_UNAVAILABLE,
            timestamp: 1,
          },
        ]}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )
    expect(
      screen.queryByRole("menuitem", {
        name: "accountDialog:form.checkIn.method.redetect",
      }),
    ).not.toBeInTheDocument()
  })

  it("exposes verification in the row menu and shows its pending state", async () => {
    const user = userEvent.setup()
    const onVerifyAccountStatus = vi.fn()
    render(
      <ResultsTable
        results={[
          {
            accountId: "uncertain-account",
            accountName: "Uncertain Account",
            methodId: "new-api:daily-checkin",
            status: CHECKIN_RESULT_STATUS.UNCERTAIN,
            reconciliation: "unknown",
            timestamp: 1,
          },
        ]}
        onVerifyAccountStatus={onVerifyAccountStatus}
        verifyingAccountId="uncertain-account"
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    expect(
      await screen.findByRole("button", {
        name: "common:status.refreshing",
      }),
    ).toBeVisible()

    await user.click(
      screen.getByRole("button", { name: "common:actions.more" }),
    )
    expect(
      screen.getByRole("menuitem", {
        name: "common:status.refreshing",
      }),
    ).toHaveAttribute("aria-disabled", "true")
  })

  it("labels a pending external check-in action", async () => {
    render(
      <ResultsTable
        results={[
          {
            accountId: "external-account",
            accountName: "External Account",
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
            timestamp: 1,
          },
        ]}
        externalCheckInAccountIds={new Set(["external-account"])}
        openingExternalCheckInAccountId="external-account"
        onOpenExternalCheckIn={vi.fn()}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    expect(
      await screen.findByRole("button", { name: "common:status.opening" }),
    ).toHaveAttribute("title", "common:status.opening")
  })

  it("keeps another account's external check-in action idle", async () => {
    render(
      <ResultsTable
        results={[
          {
            accountId: "external-account",
            accountName: "External Account",
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
            timestamp: 1,
          },
        ]}
        externalCheckInAccountIds={new Set(["external-account"])}
        openingExternalCheckInAccountId="different-account"
        onOpenExternalCheckIn={vi.fn()}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    const action = await screen.findByRole("button", {
      name: "autoCheckin:execution.actions.openExternal",
    })

    expect(action).toBeEnabled()
    expect(action).toHaveAttribute(
      "title",
      "autoCheckin:execution.actions.openExternal",
    )
  })

  it("shows the pending state for opening a failed endpoint on site", async () => {
    render(
      <ResultsTable
        results={[
          {
            accountId: "endpoint-account",
            accountName: "Endpoint Account",
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.ENDPOINT_UNAVAILABLE,
            retryable: false,
            timestamp: 1,
          },
        ]}
        pendingOpeningSiteAccountIds={new Set(["endpoint-account"])}
        onOpenAccountSite={vi.fn()}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    expect(
      await screen.findByRole("button", { name: "common:status.opening" }),
    ).toHaveAttribute("title", "common:status.opening")
  })

  it("invokes verification from the row menu", async () => {
    const user = userEvent.setup()
    const onVerifyAccountStatus = vi.fn()
    render(
      <ResultsTable
        results={[
          {
            accountId: "uncertain-account",
            accountName: "Uncertain Account",
            methodId: "new-api:daily-checkin",
            status: CHECKIN_RESULT_STATUS.UNCERTAIN,
            reconciliation: "unknown",
            timestamp: 1,
          },
        ]}
        onVerifyAccountStatus={onVerifyAccountStatus}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )
    await user.click(
      screen.getByRole("menuitem", {
        name: "autoCheckin:execution.actions.verifyStatus",
      }),
    )
    expect(onVerifyAccountStatus).toHaveBeenCalledWith("uncertain-account")
  })

  it("does not attach automatic analytics metadata to explicit-tracked row actions", async () => {
    const user = userEvent.setup()
    render(
      <ResultsTable
        results={[failedResult]}
        onRetryAccount={vi.fn()}
        onOpenManualSignIn={vi.fn()}
        onDisableAccount={vi.fn()}
        onDeleteAccount={vi.fn()}
        onOpenAccountSite={vi.fn()}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    expect(
      screen.getByRole("button", {
        name: "autoCheckin:execution.actions.retryAccount",
      }),
    ).not.toHaveAttribute("data-analytics-action")
    await user.click(
      screen.getByRole("button", { name: "common:actions.more" }),
    )

    expect(
      screen.getByRole("menuitem", {
        name: "autoCheckin:execution.actions.openManual",
      }),
    ).not.toHaveAttribute("data-analytics-action")
    expect(
      screen.getByRole("menuitem", {
        name: "account:actions.disableAccount",
      }),
    ).not.toHaveAttribute("data-analytics-action")
    expect(
      screen.getByRole("menuitem", {
        name: "common:actions.delete",
      }),
    ).not.toHaveAttribute("data-analytics-action")
    expect(
      screen.getByRole("menuitem", {
        name: "autoCheckin:execution.actions.openSite",
      }),
    ).not.toHaveAttribute("data-analytics-action")
  })
})
