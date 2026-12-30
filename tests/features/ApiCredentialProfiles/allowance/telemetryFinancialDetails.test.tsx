import { within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, onTestFinished, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { ApiCredentialProfileQuotaMeters } from "~/features/ApiCredentialProfiles/allowance/ApiCredentialProfileQuotaMeters"
import { ApiCredentialProfileTelemetryDetails } from "~/features/ApiCredentialProfiles/allowance/ApiCredentialProfileTelemetryDetails"
import en from "~/locales/en/apiCredentialProfiles.json"
import {
  ASSET_KINDS,
  BALANCE_FUNDING,
  EVIDENCE_KINDS,
  FINANCIAL_OBSERVATION_REASONS,
  MEASUREMENT_UNIT_KINDS,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import { acceptTelemetrySnapshot } from "~/services/apiCredentialProfiles/telemetry/acceptance"
import { normalizeTelemetryPatchToFacts } from "~/services/apiCredentialProfiles/telemetry/facts"
import {
  mapCustomJson,
  parseDeepSeekBalance,
} from "~/services/apiCredentialProfiles/telemetry/parsers"
import { coerceTelemetrySnapshot } from "~/services/apiCredentialProfiles/telemetry/snapshotCodec"
import { SiteHealthStatus } from "~/types"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"
import { render, screen } from "~~/tests/test-utils/render"

describe("credential financial details", () => {
  it("labels a refresh error separately from the retained observation", async () => {
    render(
      <ApiCredentialProfileTelemetryDetails
        snapshot={{
          schemaVersion: 2,
          health: { status: SiteHealthStatus.Warning },
          lastSyncTime: 2000,
          lastError: "The sandbox was not found",
          attempts: [],
          facts: {},
        }}
        missingTelemetryValue="Not reported"
      />,
    )

    const error = await screen.findByRole("alert")
    expect(error).toHaveTextContent(
      "apiCredentialProfiles:telemetry.messages.refreshFailed",
    )
    expect(error).toHaveTextContent("The sandbox was not found")
  })

  it.each([
    { hour: 17, text: "Resets in 2h 30m", exact: "11/28/2026, 5:00:00 PM" },
    { hour: 14, text: "Waiting for reset", exact: "11/28/2026, 2:00:00 PM" },
  ])(
    "discloses the exact boundary of '$text' by keyboard and click",
    async ({ hour, text, exact }) => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 10, 28, 14, 30))
      onTestFinished(() => {
        vi.useRealTimers()
      })
      const user = userEvent.setup()
      const i18n = await createResourceTestI18n({
        en: { apiCredentialProfiles: en },
      })
      render(
        <I18nextProvider i18n={i18n}>
          <ApiCredentialProfileQuotaMeters
            windows={[
              {
                type: "weekly",
                unit: { kind: "percent" },
                remainingPercent: 50,
                resetTime: new Date(2026, 10, 28, hour).getTime(),
              },
            ]}
          />
        </I18nextProvider>,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      const countdown = screen.getByText(text)
      await user.tab()
      expect(countdown).toHaveFocus()
      expect(await screen.findByRole("tooltip")).toHaveTextContent(exact)
      await user.keyboard("{Escape}")
      await user.click(countdown)
      expect(await screen.findByRole("tooltip")).toHaveTextContent(exact)
      expect(countdown).toHaveTextContent(text)
    },
  )
  it("keeps retained quota operands distinct from fresh capacity and their own clocks", async () => {
    const i18n = await createResourceTestI18n({
      en: { apiCredentialProfiles: en },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ApiCredentialProfileQuotaMeters
          windows={[
            {
              type: "weekly",
              limit: 100,
              unit: { kind: "quota", code: "requests", label: "Requests" },
              retainedAmounts: {
                limit: { value: 90, status: "stale", observedAt: 4000 },
                used: { value: 70, status: "stale", observedAt: 1000 },
                remaining: { value: 30, status: "stale", observedAt: 2000 },
                remainingPercent: {
                  value: 0,
                  status: "stale",
                  observedAt: 3000,
                },
              },
            },
          ]}
        />
      </I18nextProvider>,
    )
    for (const [label, seconds] of [
      ["Last known limit: 90", 4],
      ["Last known usage: 70", 1],
      ["Last known remaining: 30", 2],
      ["Last known remaining: 0%", 3],
    ] as const) {
      const amountLabel = await screen.findByText(label)
      expect(amountLabel).toBeVisible()
      expect(
        within(amountLabel.parentElement!).getByRole("time"),
      ).toHaveAttribute("datetime", `1970-01-01T00:00:0${seconds}.000Z`)
    }
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
    expect(screen.queryByText("30 Requests left")).not.toBeInTheDocument()
  })
  it("preserves custom quota spending scale through persistence and display", async () => {
    const i18n = await createResourceTestI18n({
      en: { apiCredentialProfiles: en },
    })
    const facts = normalizeTelemetryPatchToFacts(
      mapCustomJson(
        { cost: "250" },
        { todayCostUsd: "cost" },
        {
          asset: {
            kind: "quota",
            id: "credits",
            label: "Raw credits",
            displayScale: 100,
            displayLabel: "Credits",
          },
          role: "available",
          scope: "credential",
        },
      ),
      "customReadOnlyEndpoint",
      {
        profileId: "fixture",
        baseUrl: "https://fixture.example",
        observedAt: 1000,
      },
    )
    const snapshot = coerceTelemetrySnapshot({
      schemaVersion: 2,
      lastSyncTime: 1000,
      attempts: [],
      facts,
    })!
    render(
      <I18nextProvider i18n={i18n}>
        <ApiCredentialProfileTelemetryDetails
          snapshot={snapshot}
          missingTelemetryValue="-"
        />
      </I18nextProvider>,
    )
    expect(await screen.findByText("2.5 Credits")).toBeVisible()
  })
  it("marks retained spending with its original observation time", async () => {
    const i18n = await createResourceTestI18n({
      en: { apiCredentialProfiles: en },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ApiCredentialProfileTelemetryDetails
          snapshot={{
            lastSyncTime: 2000,
            health: { status: SiteHealthStatus.Warning },
            attempts: [],
            facts: {
              usage: {
                todayCost: {
                  value: "3",
                  unit: { kind: "money", currency: "CNY", decimalPlaces: 2 },
                  status: "stale",
                  observedAt: 1000,
                },
              },
            },
          }}
          missingTelemetryValue="-"
        />
      </I18nextProvider>,
    )
    const retainedNotice = await screen.findByRole("group", {
      name: "Last known",
    })
    expect(within(retainedNotice).getByRole("time")).toHaveAttribute(
      "datetime",
      "1970-01-01T00:00:01.000Z",
    )
    expect(
      within(screen.getByText("Last refresh")).getByRole("time"),
    ).toHaveAttribute("datetime", "1970-01-01T00:00:02.000Z")
  })
  it("visibly marks retained balance and spending even without an observation time", async () => {
    const i18n = await createResourceTestI18n({
      en: { apiCredentialProfiles: en },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ApiCredentialProfileTelemetryDetails
          snapshot={{
            lastSyncTime: 2000,
            health: { status: SiteHealthStatus.Warning },
            attempts: [],
            facts: {
              balances: [
                {
                  amount: 3,
                  unit: { kind: "money", currency: "CNY", decimalPlaces: 2 },
                  semantics: "cash",
                  status: OBSERVATION_STATUSES.Stale,
                },
              ],
              usage: {
                todayCost: {
                  value: "3",
                  unit: { kind: "money", currency: "CNY", decimalPlaces: 2 },
                  status: OBSERVATION_STATUSES.Stale,
                },
              },
            },
          }}
          missingTelemetryValue="-"
        />
      </I18nextProvider>,
    )
    const notices = await screen.findAllByRole("group", { name: "Last known" })
    expect(notices).toHaveLength(2)
    for (const notice of notices) {
      expect(within(notice).getByText("Last known")).toBeVisible()
      expect(within(notice).queryByRole("time")).not.toBeInTheDocument()
    }
  })
  it("formats spending from its original decimal string", async () => {
    const i18n = await createResourceTestI18n({
      en: { apiCredentialProfiles: en },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ApiCredentialProfileTelemetryDetails
          snapshot={{
            lastSyncTime: 2000,
            health: { status: SiteHealthStatus.Healthy },
            attempts: [],
            facts: {
              usage: {
                todayCost: {
                  value: "9007199254740993.00000001",
                  unit: { kind: "money", currency: "USD", decimalPlaces: 2 },
                },
              },
            },
          }}
          missingTelemetryValue="-"
        />
      </I18nextProvider>,
    )
    expect(
      await screen.findByText(/9,007,199,254,740,993\.00000001/),
    ).toBeVisible()
  })
  it("shows omitted quota limits separately with their original observation time", async () => {
    const i18n = await createResourceTestI18n({
      en: { apiCredentialProfiles: en },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ApiCredentialProfileQuotaMeters
          windows={[
            {
              type: "weekly",
              remaining: 20,
              unit: { kind: "quota", code: "requests", label: "Requests" },
              retainedAmounts: {
                limit: { value: 100, status: "stale", observedAt: 1000 },
              },
            },
          ]}
        />
      </I18nextProvider>,
    )
    expect(await screen.findByText("20 Requests left")).toBeVisible()
    expect(screen.getByText("Last known limit: 100")).toBeVisible()
    expect(
      document.querySelector('time[datetime="1970-01-01T00:00:01.000Z"]'),
    ).toBeVisible()
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
  })
  it("localizes the generic provider quota label for ordinary details", async () => {
    const i18n = await createResourceTestI18n({
      en: { apiCredentialProfiles: en },
    })
    const facts = normalizeTelemetryPatchToFacts(
      { quota: { windows: [{ type: "weekly", remaining: 20 }] } },
      "kimiQuota",
      {
        profileId: "ordinary",
        baseUrl: "https://quota.example",
        observedAt: 1000,
      },
    )
    render(
      <I18nextProvider i18n={i18n}>
        <ApiCredentialProfileQuotaMeters windows={facts.quota!.windows} />
      </I18nextProvider>,
    )
    expect(await screen.findByText("20 Quota left")).toBeVisible()
    expect(screen.queryByText(/Provider quota/)).not.toBeInTheDocument()
  })

  it("keeps the last reported percentage and observation time after a quota refresh fails", async () => {
    const i18n = await createResourceTestI18n({
      en: { apiCredentialProfiles: en },
    })
    const facts = normalizeTelemetryPatchToFacts(
      {
        quota: {
          windows: [
            { type: "fiveHour", percentRemaining: 62, unit: "percent" },
          ],
        },
      },
      "glmQuota",
      {
        profileId: "percent-only",
        baseUrl: "https://quota.example",
        observedAt: 1000,
      },
    )
    const accepted = acceptTelemetrySnapshot(
      {
        schemaVersion: 2,
        facts,
        health: { status: SiteHealthStatus.Healthy },
        lastSyncTime: 1000,
        attempts: [],
      },
      {
        schemaVersion: 2,
        health: { status: SiteHealthStatus.Error },
        lastSyncTime: 2000,
        attempts: [],
      },
    )
    render(
      <I18nextProvider i18n={i18n}>
        <ApiCredentialProfileQuotaMeters
          windows={accepted.facts!.quota!.windows}
        />
      </I18nextProvider>,
    )
    expect(await screen.findByText("62% left")).toBeVisible()
    expect(screen.getByText(/Last known/)).toBeVisible()
    expect(
      document.querySelector('time[datetime="1970-01-01T00:00:01.000Z"]'),
    ).toHaveAttribute("datetime", "1970-01-01T00:00:01.000Z")
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
  })

  it.each([0, 20])(
    "shows remaining-only capacity %s as the main quota value",
    async (remaining) => {
      const i18n = await createResourceTestI18n({
        en: { apiCredentialProfiles: en },
      })
      render(
        <I18nextProvider i18n={i18n}>
          <ApiCredentialProfileQuotaMeters
            windows={[
              {
                type: "weekly",
                remaining,
                status: OBSERVATION_STATUSES.Known,
                unit: {
                  kind: MEASUREMENT_UNIT_KINDS.Quota,
                  code: "provider-quota",
                  label: "Requests",
                },
              },
            ]}
          />
        </I18nextProvider>,
      )
      expect(
        await screen.findByText(`${remaining} Requests left`),
      ).toBeVisible()
      expect(screen.queryByText("Not provided")).not.toBeInTheDocument()
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
    },
  )

  it("shows a failed refresh's unlimited state with the original confirmation time", async () => {
    const facts = normalizeTelemetryPatchToFacts(
      {
        budget: {
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          unlimited: true,
        },
      },
      "newApiTokenUsage",
      {
        profileId: "credential",
        baseUrl: "https://gateway.example",
        observedAt: 1000,
      },
    )
    facts.budgets![0]!.stateObservation = {
      status: OBSERVATION_STATUSES.Stale,
      source: {
        adapter: "newApiTokenUsage",
        operation: "newApiTokenUsage",
        contractVersion: "2",
        kind: EVIDENCE_KINDS.Reported,
      },
      observedAt: 1000,
      reason: FINANCIAL_OBSERVATION_REASONS.RefreshFailed,
    }
    render(
      <ApiCredentialProfileTelemetryDetails
        snapshot={{
          schemaVersion: 2,
          health: { status: SiteHealthStatus.Error },
          lastSyncTime: 2000,
          attempts: [],
          facts,
        }}
        missingTelemetryValue="Not reported"
      />,
    )
    expect(
      await screen.findByRole("group", {
        name: "apiCredentialProfiles:telemetry.balanceSemantics.stale",
      }),
    ).toBeVisible()
    expect(
      document.querySelector('time[datetime="1970-01-01T00:00:01.000Z"]'),
    ).toBeVisible()
  })
  it("labels a retained stale component with its original observation time beside the fresh total", async () => {
    const facts = normalizeTelemetryPatchToFacts(
      {
        balance: {
          amount: "110",
          currency: CURRENCIES.CNY,
          grantedAmount: "10",
          toppedUpAmount: "100",
        },
      },
      "deepSeekBalance",
      {
        profileId: "wallet",
        baseUrl: "https://wallet.example",
        observedAt: 1000,
      },
    )
    const granted = facts.balanceSnapshot!.positions.find(
      (position) => position.funding === BALANCE_FUNDING.Granted,
    )!
    if (granted.amount.status === OBSERVATION_STATUSES.Known)
      granted.amount = {
        ...granted.amount,
        status: OBSERVATION_STATUSES.Stale,
        reason: "missing-field",
      }
    render(
      <ApiCredentialProfileTelemetryDetails
        snapshot={{
          schemaVersion: 2,
          health: { status: SiteHealthStatus.Warning },
          lastSyncTime: 2000,
          attempts: [],
          facts,
        }}
        missingTelemetryValue="Not reported"
      />,
    )
    expect(
      await screen.findByRole("group", {
        name: "apiCredentialProfiles:telemetry.balanceSemantics.stale",
      }),
    ).toBeVisible()
    expect(
      document.querySelector('time[datetime="1970-01-01T00:00:01.000Z"]'),
    ).toBeVisible()
  })
  it("keeps a wallet visible alongside an unlimited key budget", async () => {
    const facts = normalizeTelemetryPatchToFacts(
      {
        balance: { amount: "42", currency: CURRENCIES.USD },
        budget: {
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          unlimited: true,
        },
        unlimitedQuota: true,
      },
      "openaiBilling",
      {
        profileId: "fixture",
        baseUrl: "https://fixture.example",
        observedAt: 1000,
      },
    )
    render(
      <ApiCredentialProfileTelemetryDetails
        snapshot={{
          schemaVersion: 2,
          health: { status: SiteHealthStatus.Healthy },
          lastSyncTime: 1000,
          attempts: [],
          facts,
        }}
        missingTelemetryValue="Not reported"
      />,
    )
    expect(await screen.findByText(/USD\s+42$/)).toBeVisible()
  })
  it("shows the native available total and the gift and purchased components", async () => {
    const facts = normalizeTelemetryPatchToFacts(
      parseDeepSeekBalance({
        balance_infos: [
          {
            currency: CURRENCIES.CNY,
            total_balance: "110",
            granted_balance: "10",
            topped_up_balance: "100",
          },
        ],
      }),
      "deepSeekBalance",
      {
        profileId: "fixture",
        baseUrl: "https://fixture.example",
        observedAt: 1000,
      },
    )
    render(
      <ApiCredentialProfileTelemetryDetails
        snapshot={{
          schemaVersion: 2,
          health: { status: SiteHealthStatus.Healthy },
          lastSyncTime: 1000,
          attempts: [],
          facts,
        }}
        missingTelemetryValue="Not reported"
      />,
    )
    expect(await screen.findByText(/CNY\s+110(?:\.00)?$/)).toBeVisible()
    expect(screen.getByText(/CNY\s+10(?:\.00)?$/)).toBeVisible()
    expect(screen.getByText(/CNY\s+100(?:\.00)?$/)).toBeVisible()
  })
})
