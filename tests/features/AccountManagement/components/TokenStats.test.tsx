import { render, screen } from "@testing-library/react"
import { I18nextProvider } from "react-i18next"
import { beforeEach, expect, it, vi } from "vitest"

import { TokenStats } from "~/features/AccountManagement/components/TokenStats"
import enAccount from "~/locales/en/account.json"
import { ACCOUNT_TODAY_METRIC_STATUSES } from "~/types/accountTodayStats"
import { buildAccountStats } from "~~/tests/test-utils/accountTodayStats"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"

const accountContext = vi.hoisted(() => ({ value: undefined as unknown }))

vi.mock("~/features/AccountManagement/data/AccountDataContext", () => ({
  useAccountDataContext: () => accountContext.value,
}))

beforeEach(() => {
  accountContext.value = {
    stats: buildAccountStats({
      today_total_prompt_tokens: 0,
      today_total_completion_tokens: 0,
      todayStatsCoverage: {
        consumption: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
          completeCount: 0,
          partialCount: 0,
          eligibleCount: 4,
          legacyUnclassifiedCount: 4,
        },
        requests: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
          completeCount: 0,
          partialCount: 0,
          eligibleCount: 4,
          legacyUnclassifiedCount: 4,
        },
        tokens: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
          completeCount: 1,
          partialCount: 0,
          eligibleCount: 4,
          legacyUnclassifiedCount: 3,
        },
        income: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
          completeCount: 0,
          partialCount: 0,
          eligibleCount: 4,
          legacyUnclassifiedCount: 4,
        },
      },
    }),
  }
})

it("marks a zero token subtotal as partial when other accounts are unknown", async () => {
  const i18n = await createResourceTestI18n({ en: { account: enAccount } })
  render(
    <I18nextProvider i18n={i18n}>
      <TokenStats />
    </I18nextProvider>,
  )

  expect(screen.getByText("0")).toBeVisible()
  expect(screen.getByText("Includes pending refresh")).toBeVisible()
})

it("uses the partial qualifier when token coverage has no pending refresh", async () => {
  accountContext.value = {
    stats: buildAccountStats({
      today_total_prompt_tokens: 100,
      today_total_completion_tokens: 0,
      todayStatsCoverage: {
        consumption: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
          completeCount: 1,
          partialCount: 0,
          eligibleCount: 1,
          legacyUnclassifiedCount: 0,
        },
        requests: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
          completeCount: 1,
          partialCount: 0,
          eligibleCount: 1,
          legacyUnclassifiedCount: 0,
        },
        tokens: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Partial,
          completeCount: 1,
          partialCount: 1,
          eligibleCount: 1,
          legacyUnclassifiedCount: 0,
        },
        income: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
          completeCount: 1,
          partialCount: 0,
          eligibleCount: 1,
          legacyUnclassifiedCount: 0,
        },
      },
    }),
  }
  const i18n = await createResourceTestI18n({ en: { account: enAccount } })
  render(
    <I18nextProvider i18n={i18n}>
      <TokenStats />
    </I18nextProvider>,
  )

  expect(screen.getByText("Partial daily statistic")).toBeVisible()
  expect(screen.queryByText("Includes pending refresh")).not.toBeInTheDocument()
})

it("shows unknown when no account has a usable today token statistic", async () => {
  accountContext.value = {
    stats: buildAccountStats({
      today_total_prompt_tokens: 0,
      today_total_completion_tokens: 0,
      todayStatsCoverage: {
        consumption: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
          completeCount: 0,
          partialCount: 0,
          eligibleCount: 4,
          legacyUnclassifiedCount: 4,
        },
        requests: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
          completeCount: 0,
          partialCount: 0,
          eligibleCount: 4,
          legacyUnclassifiedCount: 4,
        },
        tokens: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
          completeCount: 0,
          partialCount: 0,
          eligibleCount: 4,
          legacyUnclassifiedCount: 4,
        },
        income: {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
          completeCount: 0,
          partialCount: 0,
          eligibleCount: 4,
          legacyUnclassifiedCount: 4,
        },
      },
    }),
  }
  const i18n = await createResourceTestI18n({ en: { account: enAccount } })
  render(
    <I18nextProvider i18n={i18n}>
      <TokenStats />
    </I18nextProvider>,
  )

  expect(screen.getByText("Refresh pending")).toBeVisible()
  expect(screen.queryByText("0")).not.toBeInTheDocument()
})
