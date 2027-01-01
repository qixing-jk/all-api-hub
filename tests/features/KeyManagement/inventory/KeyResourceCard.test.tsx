import userEvent from "@testing-library/user-event"
import { useState, type ReactElement } from "react"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import Tooltip from "~/components/Tooltip"
import { SITE_TYPES } from "~/constants/siteType"
import {
  KEY_RESOURCE_CONTENT_LAYOUTS,
  KeyResourceActionGroup,
  KeyResourceActionToolbar,
  KeyResourceCard,
  KeyResourceCardHeader,
  KeyResourceFactList,
  KeyResourceSecretDisplay,
} from "~/features/KeyManagement/inventory/KeyResourceCard"
import { getAccountKeyResourceCardAdapter } from "~/features/KeyManagement/presentation/accountKeyResourcePresentation"
import {
  KEY_RESOURCE_CARD_STATUSES,
  KEY_RESOURCE_DETAIL_STATUSES,
  KEY_RESOURCE_FACT_LAYOUTS,
} from "~/features/KeyManagement/presentation/keyResourceCard"
import type { KeyResourceCardPresentation } from "~/features/KeyManagement/presentation/keyResourceCard"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import enCommon from "~/locales/en/common.json"
import enKeyManagement from "~/locales/en/keyManagement.json"
import {
  ASSET_KINDS,
  BUDGET_LIMIT_STATES,
  BUDGET_PERIODS,
  BUDGET_WINDOW_KINDS,
} from "~/services/amounts/financialConstants"
import { keyBudgetFact } from "~/services/apiAdapters/accountKeyResources/budgetFacts"
import { NOFXONE_POINTS_ASSET } from "~/services/apiService/nofxone/constants"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"
import { testI18n } from "~~/tests/test-utils/i18n"
import { act, render, screen, within } from "~~/tests/test-utils/render"

const presentation: KeyResourceCardPresentation = {
  id: "key-example",
  title: "Example key",
  accountLabel: "Account example",
  status: KEY_RESOURCE_CARD_STATUSES.Active,
  statusLabel: "Active",
  secretAvailability: "recoverable",
  secretAvailabilityMessage:
    "This site provides only a masked value after creation, so the full key cannot be viewed again.",
  maskedLabel: "sk-example...",
  summaryFacts: [
    { id: "remaining-quota", label: "Remaining quota", value: "100" },
  ],
  detailFacts: [{ id: "ip-limits", label: "IP limits", value: "192.0.2.10" }],
  actions: {
    copySecret: true,
    revealSecret: true,
    verifySecret: true,
    exportSecret: true,
    edit: true,
    delete: true,
    batchSelect: true,
  },
}

function renderKeyResourceCard(ui: ReactElement) {
  return render(ui, {
    withThemeProvider: false,
    withUserPreferencesProvider: false,
  })
}

describe("KeyResourceCard", () => {
  it("keeps long model scopes scrollable without constraining the routing label", () => {
    const models = Array.from(
      { length: 90 },
      (_, index) => "model-" + index,
    ).join(", ")
    renderKeyResourceCard(
      <KeyResourceFactList
        facts={[
          {
            id: "route",
            label: "Route",
            value: "Automatic",
            layout: KEY_RESOURCE_FACT_LAYOUTS.Stacked,
          },
          {
            id: "models",
            label: "Models",
            value: models,
            layout: KEY_RESOURCE_FACT_LAYOUTS.Scrollable,
          },
        ]}
      />,
    )
    expect(screen.getByText(models)).toHaveClass("overflow-y-auto")
    expect(screen.getByText(models).parentElement).toHaveClass("col-span-full")
    expect(screen.getByText("Automatic")).not.toHaveClass("overflow-y-auto")
  })

  it("renders timestamp facts by purpose while keeping exact deadlines", () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 10, 28, 14, 30))
    try {
      const now = Date.now()
      renderKeyResourceCard(
        <KeyResourceFactList
          facts={[
            {
              id: "created",
              label: "Created",
              value: "fallback",
              timestamp: {
                value: now - 14 * 86_400_000,
                mode: TIME_DISPLAY_MODES.Auto,
              },
            },
            {
              id: "used",
              label: "Last used",
              value: "fallback",
              timestamp: {
                value: now - 14 * 86_400_000,
                mode: TIME_DISPLAY_MODES.Relative,
              },
            },
            {
              id: "expiry",
              label: "Expires",
              value: "fallback",
              timestamp: {
                value: new Date(2026, 11, 1, 12, 45, 30).getTime(),
                mode: TIME_DISPLAY_MODES.Absolute,
              },
            },
          ]}
        />,
      )
      expect(screen.getByText("11/14 14:30")).toBeVisible()
      expect(screen.getByText("14 days ago")).toBeVisible()
      expect(screen.getByText("2026/12/01 12:45:30")).toBeVisible()
    } finally {
      vi.useRealTimers()
    }
  })
  it("shows compact budget metrics and reveals their exact values through key details", async () => {
    const user = userEvent.setup()
    const ref = {
      accountId: "account",
      siteType: SITE_TYPES.NEW_API,
      scopeKey: "account",
      resourceId: "key",
    }
    const budget = keyBudgetFact(
      ref,
      { authority: "https://fixture.invalid", observedAt: 1 },
      {
        fieldId: "spending",
        operation: "fixture",
        asset: { kind: ASSET_KINDS.Currency, code: "USD" },
        limitState: BUDGET_LIMIT_STATES.Finite,
        limit: "2.469776",
        remaining: "2.469134",
        used: "0.000642",
        window: { kind: BUDGET_WINDOW_KINDS.Lifetime },
      },
    )
    const card = getAccountKeyResourceCardAdapter(
      SITE_TYPES.NEW_API,
    ).buildPresentation(
      {
        kind: "account-key-resource",
        rowKey: "key",
        accountId: "account",
        accountName: "Example",
        scopeName: "Account",
        facts: {
          ref,
          displayName: "Example key",
          maskedLabel: "masked",
          status: "enabled",
          fields: [],
          actions: { canUpdate: true, canDelete: true },
          detailAvailability: "complete",
          displayFacts: [budget],
        },
      },
      testI18n.t,
      { hasAssociatedSecret: false },
    )
    function BudgetCard() {
      const [expanded, setExpanded] = useState(false)
      return (
        <KeyResourceCard
          presentation={card}
          secret="masked"
          isDetailsExpanded={expanded}
          onDetailsExpandedChange={setExpanded}
        />
      )
    }
    renderKeyResourceCard(<BudgetCard />)
    const summary = screen.getByTestId(
      KEY_MANAGEMENT_TEST_IDS.keyResourceSummaryFacts,
    )
    const metrics = within(summary).getByRole("group", {
      name: "Spending budget",
    })
    expect(metrics).toHaveTextContent("USD 2.469776")
    expect(metrics).toHaveTextContent("USD 2.469134")
    expect(metrics).toHaveTextContent("USD 0.000642")
    expect(metrics).not.toHaveTextContent("N/A")
    await user.click(
      screen.getByRole("button", { name: "View details for Example key" }),
    )
    const details = screen.getByRole("region", {
      name: "View details for Example key",
    })
    expect(details).toHaveTextContent("USD 2.469134")
    expect(details).toHaveTextContent("USD 0.000642")
    expect(details).toHaveTextContent("N/A")
    expect(
      within(details).getByRole("progressbar", { name: "Used" }),
    ).toHaveAttribute("aria-valuenow", "0.000642")
  })

  it.each([
    ["10", "10", "40%"],
    ["25", "25", "100%"],
    ["30", "25", "100%"],
  ])("reports %s used against a 25 point cap", (used, bounded, percent) => {
    const budget = keyBudgetFact(
      {
        accountId: "account",
        siteType: SITE_TYPES.NOFXONE,
        scopeKey: "account",
        resourceId: "key",
      },
      { authority: "https://fixture.invalid", observedAt: 1 },
      {
        fieldId: "window",
        operation: "fixture",
        asset: NOFXONE_POINTS_ASSET,
        limitState: BUDGET_LIMIT_STATES.Finite,
        limit: "25",
        used,
        window: {
          kind: BUDGET_WINDOW_KINDS.Unknown,
          period: BUDGET_PERIODS.Day,
        },
      },
    )
    renderKeyResourceCard(
      <KeyResourceFactList
        facts={[
          { id: "window", label: "Daily", value: "", budget: budget.budget },
        ]}
      />,
    )
    const progress = screen.getByRole("progressbar", { name: "Used" })
    expect(progress).toHaveAttribute("aria-valuemax", "25")
    expect(progress).toHaveAttribute("aria-valuenow", bounded)
    expect(progress).toHaveAttribute("aria-valuetext", percent)
  })

  it("shows a proportional progress meter and exact amounts in the compact summary", () => {
    const budget = keyBudgetFact(
      {
        accountId: "account",
        siteType: SITE_TYPES.RELAYFOR,
        scopeKey: "account",
        resourceId: "key",
      },
      { authority: "https://fixture.invalid", observedAt: 1 },
      {
        fieldId: "daily",
        operation: "fixture",
        asset: { kind: ASSET_KINDS.Currency, code: "USD" },
        limitState: BUDGET_LIMIT_STATES.Finite,
        limit: "0.50",
        used: "0.20",
        remaining: "0.25",
        window: {
          kind: BUDGET_WINDOW_KINDS.Periodic,
          period: BUDGET_PERIODS.Day,
        },
      },
    )
    renderKeyResourceCard(
      <KeyResourceFactList
        compact
        facts={[
          {
            id: "daily",
            label: "Spending budget",
            value: "",
            budget: budget.budget,
            preserveExactBudgetSummary: true,
          },
        ]}
      />,
    )
    const summary = screen.getByRole("group", { name: "Spending budget" })
    const progress = within(summary).getByRole("progressbar", { name: "Used" })
    expect(progress).toHaveAttribute("aria-valuenow", "0.2")
    expect(progress).toHaveAttribute("aria-valuemax", "0.5")
    expect(progress).toHaveAttribute("aria-valuetext", "40%")
    expect(summary).toHaveTextContent("USD 0.2")
    expect(summary).toHaveTextContent("USD 0.5")
    expect(summary).toHaveTextContent("USD 0.25")
  })

  it("shows unlimited allowance once in the compact summary", () => {
    const budget = keyBudgetFact(
      {
        accountId: "account",
        siteType: SITE_TYPES.NEW_API,
        scopeKey: "account",
        resourceId: "key",
      },
      { authority: "https://fixture.invalid", observedAt: 1 },
      {
        fieldId: "budget",
        operation: "fixture",
        asset: { kind: ASSET_KINDS.Currency, code: "USD" },
        limitState: BUDGET_LIMIT_STATES.Unlimited,
        used: "0",
        window: { kind: BUDGET_WINDOW_KINDS.Lifetime },
      },
    )
    renderKeyResourceCard(
      <KeyResourceFactList
        compact
        facts={[
          { id: "budget", label: "Budget", value: "", budget: budget.budget },
        ]}
      />,
    )
    expect(screen.getAllByText("Unlimited Quota")).toHaveLength(1)
    expect(screen.getByText("USD 0.00")).toBeVisible()
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
  })

  it("does not draw a progress meter for a limit without usage", () => {
    const budget = keyBudgetFact(
      {
        accountId: "account",
        siteType: SITE_TYPES.NANOGPT,
        scopeKey: "account",
        resourceId: "key",
      },
      { authority: "https://fixture.invalid", observedAt: 1 },
      {
        fieldId: "monthly",
        operation: "fixture",
        asset: { kind: ASSET_KINDS.Currency, code: "USD" },
        limitState: BUDGET_LIMIT_STATES.Finite,
        limit: "25",
        window: {
          kind: BUDGET_WINDOW_KINDS.Unknown,
          period: BUDGET_PERIODS.Month,
        },
      },
    )
    renderKeyResourceCard(
      <KeyResourceFactList
        compact
        facts={[
          {
            id: "monthly",
            label: "Monthly cap",
            value: "",
            budget: budget.budget,
          },
        ]}
      />,
    )
    expect(screen.getByText(/USD\s*25\.00/)).toBeVisible()
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
  })

  it("keeps explicit unknown budget metrics without inventing progress", () => {
    const budget = keyBudgetFact(
      {
        accountId: "account",
        siteType: SITE_TYPES.NANOGPT,
        scopeKey: "account",
        resourceId: "key",
      },
      { authority: "https://fixture.invalid", observedAt: 1 },
      {
        fieldId: "unknown",
        operation: "fixture",
        asset: { kind: ASSET_KINDS.Currency, code: "USD" },
        limitState: BUDGET_LIMIT_STATES.Unknown,
        window: { kind: BUDGET_WINDOW_KINDS.Lifetime },
      },
    )
    renderKeyResourceCard(
      <KeyResourceFactList
        facts={[
          { id: "unknown", label: "Budget", value: "", budget: budget.budget },
        ]}
      />,
    )

    const budgetDetails = screen.getByRole("group", { name: "Budget" })
    expect(budgetDetails).toBeVisible()
    expect(budgetDetails).toHaveTextContent("Limit")
    expect(budgetDetails).toHaveTextContent("N/A")
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
  })

  it("keeps yearly cap-only budgets as exact amount facts", () => {
    const budget = keyBudgetFact(
      {
        accountId: "account",
        siteType: SITE_TYPES.NANOGPT,
        scopeKey: "account",
        resourceId: "key",
      },
      { authority: "https://fixture.invalid", observedAt: 1 },
      {
        fieldId: "yearly",
        operation: "fixture",
        asset: { kind: ASSET_KINDS.Currency, code: "USD" },
        limitState: BUDGET_LIMIT_STATES.Finite,
        limit: "25",
        window: {
          kind: BUDGET_WINDOW_KINDS.Periodic,
          period: BUDGET_PERIODS.Year,
        },
      },
    )
    renderKeyResourceCard(
      <KeyResourceFactList
        compact
        facts={[
          { id: "yearly", label: "Budget", value: "", budget: budget.budget },
        ]}
      />,
    )

    const summary = screen.getByRole("group", { name: "Budget" })
    expect(summary).toHaveTextContent("Yearly")
    expect(summary).toHaveTextContent("USD 25.00")
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
  })

  it("labels a five-hour cap without adding a progress estimate", () => {
    const budget = keyBudgetFact(
      {
        accountId: "account",
        siteType: SITE_TYPES.NANOGPT,
        scopeKey: "account",
        resourceId: "key",
      },
      { authority: "https://fixture.invalid", observedAt: 1 },
      {
        fieldId: "five-hours",
        operation: "fixture",
        asset: { kind: ASSET_KINDS.Currency, code: "USD" },
        limitState: BUDGET_LIMIT_STATES.Finite,
        limit: "25",
        window: {
          kind: BUDGET_WINDOW_KINDS.Periodic,
          period: BUDGET_PERIODS.FiveHours,
        },
      },
    )
    renderKeyResourceCard(
      <KeyResourceFactList
        compact
        facts={[
          {
            id: "five-hours",
            label: "Budget",
            value: "",
            budget: budget.budget,
          },
        ]}
      />,
    )

    const summary = screen.getByRole("group", { name: "Budget" })
    expect(summary).toHaveTextContent("5 hours")
    expect(summary).toHaveTextContent("USD 25.00")
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
  })

  it("labels a weekly cap without inferring usage", () => {
    const budget = keyBudgetFact(
      {
        accountId: "account",
        siteType: SITE_TYPES.NANOGPT,
        scopeKey: "account",
        resourceId: "key",
      },
      { authority: "https://fixture.invalid", observedAt: 1 },
      {
        fieldId: "weekly",
        operation: "fixture",
        asset: { kind: ASSET_KINDS.Currency, code: "USD" },
        limitState: BUDGET_LIMIT_STATES.Finite,
        limit: "25",
        window: {
          kind: BUDGET_WINDOW_KINDS.Periodic,
          period: BUDGET_PERIODS.Week,
        },
      },
    )
    renderKeyResourceCard(
      <KeyResourceFactList
        compact
        facts={[
          { id: "weekly", label: "Budget", value: "", budget: budget.budget },
        ]}
      />,
    )

    const summary = screen.getByRole("group", { name: "Budget" })
    expect(summary).toHaveTextContent("Weekly")
    expect(summary).toHaveTextContent("USD 25.00")
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
  })
  beforeAll(() => {
    testI18n.addResourceBundle(
      "en",
      "keyManagement",
      enKeyManagement,
      true,
      true,
    )
    testI18n.addResourceBundle("en", "common", enCommon, true, true)
  })

  afterAll(() => {
    testI18n.removeResourceBundle("en", "keyManagement")
    testI18n.removeResourceBundle("en", "common")
  })

  it.each(["header", "toolbar"])(
    "updates %s separators when actions wrap and recover after resizing",
    (layout) => {
      let wrapped = false
      let resize!: () => void
      const observe = vi.fn()
      const disconnect = vi.fn()
      const bounds = vi
        .spyOn(HTMLElement.prototype, "getBoundingClientRect")
        .mockImplementation(function (this: HTMLElement) {
          const isManagement = this.textContent === "Edit"
          const isHidden = this.textContent === "Hidden"
          return {
            width: isHidden ? 0 : 40,
            height: isManagement ? 40 : 24,
            // Unequal tops still share center 20; hidden content is on another row.
            top: isHidden ? 100 : isManagement ? (wrapped ? 40 : 0) : 8,
          } as DOMRect
        })
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(callback: () => void) {
            resize = callback
          }
          observe = observe
          disconnect = disconnect
        },
      )
      const actions = (
        <>
          <KeyResourceActionGroup label="Hidden">
            <span>Hidden</span>
          </KeyResourceActionGroup>
          <KeyResourceActionGroup label="Management" separated>
            <button>Edit</button>
          </KeyResourceActionGroup>
        </>
      )
      try {
        const { unmount } = renderKeyResourceCard(
          layout === "header" ? (
            <KeyResourceCardHeader
              presentation={presentation}
              detailsTrigger={<button>Details</button>}
              actions={actions}
            />
          ) : (
            <KeyResourceActionToolbar label="Actions">
              <KeyResourceActionGroup label="Details">
                <button>Details</button>
              </KeyResourceActionGroup>
              {actions}
            </KeyResourceActionToolbar>
          ),
        )
        const management = screen.getByRole("group", {
          name: "Management",
        }).parentElement!
        expect(observe).toHaveBeenCalledWith(management.parentElement)
        for (const group of Array.from(management.parentElement!.children)) {
          expect(observe).toHaveBeenCalledWith(group)
        }
        expect(management).toHaveAttribute("data-row-start", "false")
        wrapped = true
        act(() => resize())
        expect(management).toHaveAttribute("data-row-start", "true")
        wrapped = false
        act(() => resize())
        expect(management).toHaveAttribute("data-row-start", "false")
        unmount()
        expect(disconnect).toHaveBeenCalledOnce()
      } finally {
        bounds.mockRestore()
        vi.unstubAllGlobals()
      }
    },
  )

  it("measures the initial action row when resize observation is unavailable", () => {
    vi.stubGlobal("ResizeObserver", undefined)
    const bounds = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({ width: 40, height: 24, top: 0 } as DOMRect)
    try {
      renderKeyResourceCard(
        <KeyResourceActionToolbar label="Actions">
          <KeyResourceActionGroup label="Management" separated>
            <button>Edit</button>
          </KeyResourceActionGroup>
        </KeyResourceActionToolbar>,
      )
      expect(
        screen.getByRole("group", { name: "Management" }).parentElement,
      ).toHaveAttribute("data-row-start", "true")
    } finally {
      bounds.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it("keeps tooltip descriptions accessible without treating them as action rows", () => {
    vi.stubGlobal("ResizeObserver", undefined)
    const bounds = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        return this.classList.contains("sr-only")
          ? ({ width: 1, height: 1, top: 100 } as DOMRect)
          : ({ width: 40, height: 24, top: 0 } as DOMRect)
      })
    try {
      renderKeyResourceCard(
        <>
          <style>{".sr-only { position: absolute; }"}</style>
          <KeyResourceCardHeader
            presentation={presentation}
            detailsTrigger={
              <Tooltip content="More detail" anchorAsChild>
                <button>Details</button>
              </Tooltip>
            }
            actions={
              <KeyResourceActionGroup label="Management" separated>
                <button>Edit</button>
              </KeyResourceActionGroup>
            }
          />
        </>,
      )
      expect(
        screen.getByRole("button", { name: "Details" }),
      ).toHaveAccessibleDescription("More detail")
      expect(
        screen.getByRole("group", { name: "Management" }).parentElement,
      ).toHaveAttribute("data-row-start", "false")
    } finally {
      bounds.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it("renders the common hierarchy and expands safe details", async () => {
    const user = userEvent.setup()
    function Harness() {
      const [isExpanded, setIsExpanded] = useState(false)
      return (
        <KeyResourceCard
          presentation={presentation}
          secret={<code>sk-example</code>}
          actions={<button type="button">Edit</button>}
          details={{
            status: KEY_RESOURCE_DETAIL_STATUSES.Ready,
            facts: presentation.detailFacts,
          }}
          isDetailsExpanded={isExpanded}
          onDetailsExpandedChange={setIsExpanded}
        />
      )
    }
    renderKeyResourceCard(<Harness />)

    expect(screen.getByRole("heading", { name: "Example key" })).toBeVisible()
    expect(screen.getByText("Account example")).toBeVisible()
    expect(screen.getByText("Remaining quota")).toBeVisible()
    expect(screen.getByText("Key:")).toBeVisible()
    expect(screen.getByText("sk-example")).toBeVisible()
    expect(screen.getByRole("note")).toHaveTextContent(
      "This site provides only a masked value after creation, so the full key cannot be viewed again.",
    )
    expect(
      within(
        screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.keyResourceSecretDisplay),
      ).getByText("sk-example"),
    ).toBeVisible()
    expect(screen.queryByText("IP limits")).toBeNull()
    expect(
      screen
        .getByTestId(KEY_MANAGEMENT_TEST_IDS.keyResourceSecretDisplay)
        .compareDocumentPosition(
          screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.keyResourceSummaryFacts),
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    await user.click(
      screen.getByRole("button", { name: "View details for Example key" }),
    )

    expect(screen.getByText("IP limits")).toBeVisible()
    expect(screen.getByText("192.0.2.10")).toBeVisible()
    expect(
      screen
        .getByText("Remaining quota")
        .compareDocumentPosition(screen.getByText("IP limits")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(screen.getAllByRole("note")).toHaveLength(1)
  })

  it("exposes a focusable stable target for deep-link navigation", () => {
    renderKeyResourceCard(
      <KeyResourceCard
        presentation={presentation}
        targetId="credential-association-example"
        isNavigationTarget
        isDetailsExpanded={false}
        onDetailsExpandedChange={vi.fn()}
      />,
    )

    const target = document.getElementById("credential-association-example")
    expect(target).toHaveAttribute("tabindex", "-1")
    expect(target).toHaveAttribute("data-navigation-target", "true")
  })

  it("renders a linked credential as one icon-only identity control", async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    const onAssociate = vi.fn()
    const onUnlink = vi.fn()

    renderKeyResourceCard(
      <KeyResourceCard
        presentation={presentation}
        association={{
          status: "linked",
          label: "Saved in credential library",
          actionLabel: "View linked credential",
          associateLabel: "Link another API credential",
          onAssociate,
          onOpen,
          onUnlink,
          unlinkLabel: "Remove linked credential",
        }}
        isDetailsExpanded={false}
        onDetailsExpandedChange={vi.fn()}
      />,
    )

    expect(
      screen.queryByText("Saved in credential library"),
    ).not.toBeInTheDocument()
    expect(
      within(
        screen.getByRole("group", {
          name: "API credential",
        }),
      ).getByTestId(KEY_MANAGEMENT_TEST_IDS.apiCredentialAssociationButton),
    ).toBeVisible()
    const openButton = screen.getByTestId(
      KEY_MANAGEMENT_TEST_IDS.apiCredentialAssociationButton,
    )
    expect(openButton).not.toHaveTextContent("Saved in credential library")
    expect(openButton).not.toHaveAttribute("title")
    expect(openButton.querySelector(".lucide-link-2")).not.toBeNull()

    await user.hover(openButton)
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "API credential",
    )

    await user.click(openButton)
    expect(
      within(screen.getByRole("menu"))
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "View linked credential",
      "Link another API credential",
      "Remove linked credential",
    ])
    await user.click(
      screen.getByRole("menuitem", { name: "View linked credential" }),
    )
    expect(onOpen).toHaveBeenCalledOnce()
    await user.click(openButton)
    await user.click(
      screen.getByRole("menuitem", { name: "Remove linked credential" }),
    )
    expect(onUnlink).toHaveBeenCalledOnce()
  })

  it("offers one explicit review action for an unresolved association", async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    const onAssociate = vi.fn()

    renderKeyResourceCard(
      <KeyResourceCard
        presentation={presentation}
        association={{
          status: "needs-confirmation",
          label: "Association needs confirmation",
          actionLabel: "Review credential association",
          onOpen,
          associateLabel: "Associate a saved API credential with this key",
          onAssociate,
        }}
        isDetailsExpanded={false}
        onDetailsExpandedChange={vi.fn()}
      />,
    )

    expect(
      screen.queryByText("Association needs confirmation"),
    ).not.toBeInTheDocument()
    const reviewButton = screen.getByTestId(
      KEY_MANAGEMENT_TEST_IDS.apiCredentialAssociationButton,
    )
    expect(reviewButton.querySelector(".lucide-circle-alert")).not.toBeNull()
    await user.click(reviewButton)
    await user.click(
      screen.getByRole("menuitem", { name: "Review credential association" }),
    )
    expect(onOpen).toHaveBeenCalledOnce()

    await user.click(reviewButton)
    await user.click(
      screen.getByRole("menuitem", {
        name: "Associate a saved API credential with this key",
      }),
    )
    expect(onAssociate).toHaveBeenCalledOnce()
  })

  it("offers the existing-credential action for an unlinked resource", async () => {
    const user = userEvent.setup()
    const onAssociate = vi.fn()

    renderKeyResourceCard(
      <KeyResourceCard
        presentation={presentation}
        association={{
          status: "unlinked",
          label: "No API credential linked",
          actionLabel: "Associate a saved API credential with this key",
          associateLabel: "Associate a saved API credential with this key",
          onAssociate,
        }}
        isDetailsExpanded={false}
        onDetailsExpandedChange={vi.fn()}
      />,
    )

    const linkButton = screen.getByTestId(
      KEY_MANAGEMENT_TEST_IDS.apiCredentialAssociationButton,
    )
    expect(linkButton.querySelector(".lucide-link-2-off")).not.toBeNull()

    await user.click(linkButton)
    expect(onAssociate).toHaveBeenCalledOnce()
    expect(screen.queryByRole("menu")).not.toBeInTheDocument()
  })

  it("lets callers use the shared header without a detail trigger", () => {
    renderKeyResourceCard(
      <KeyResourceCardHeader
        presentation={presentation}
        actions={<button type="button">Edit header</button>}
      />,
    )

    expect(screen.getByRole("heading", { name: "Example key" })).toBeVisible()
    expect(screen.getByText("Account example")).toBeVisible()
    expect(screen.getByText("Active")).toBeVisible()
    expect(screen.getAllByRole("button", { name: "Edit header" })).toHaveLength(
      1,
    )
  })

  it("renders inactive and unknown provider statuses", () => {
    renderKeyResourceCard(
      <>
        <KeyResourceCardHeader
          presentation={{
            ...presentation,
            id: "inactive-key",
            title: "Inactive key",
            status: KEY_RESOURCE_CARD_STATUSES.Inactive,
            statusLabel: "Inactive",
          }}
        />
        <KeyResourceCardHeader
          presentation={{
            ...presentation,
            id: "unknown-key",
            title: "Unknown key",
            status: KEY_RESOURCE_CARD_STATUSES.Unknown,
            statusLabel: "Unknown",
          }}
        />
      </>,
    )

    expect(screen.getByText("Inactive")).toBeVisible()
    expect(screen.getByText("Unknown")).toBeVisible()
  })

  it("lets callers compose one authoritative header with generated controls", () => {
    renderKeyResourceCard(
      <KeyResourceCard
        presentation={presentation}
        actions={<button type="button">Edit composed key</button>}
        details={{
          status: KEY_RESOURCE_DETAIL_STATUSES.Ready,
          facts: presentation.detailFacts,
        }}
        isDetailsExpanded={false}
        onDetailsExpandedChange={vi.fn()}
        renderHeader={(headerProps) => (
          <KeyResourceCardHeader
            {...headerProps}
            providerBadges={<span>Provider badge</span>}
          />
        )}
      />,
    )

    expect(
      screen.getAllByRole("heading", { name: "Example key" }),
    ).toHaveLength(1)
    expect(screen.getAllByText("Account example")).toHaveLength(1)
    expect(screen.getAllByText("Active")).toHaveLength(1)
    expect(screen.getAllByText("Provider badge")).toHaveLength(1)
    expect(
      screen.getAllByRole("button", { name: "View details for Example key" }),
    ).toHaveLength(1)
    expect(
      screen.getAllByRole("button", { name: "Edit composed key" }),
    ).toHaveLength(1)
  })

  it("renders caller-owned secret controls once while collapsed", () => {
    renderKeyResourceCard(
      <KeyResourceCard
        presentation={presentation}
        secret={<span>sk-summary-example</span>}
        secretControls={<button type="button">Copy summary secret</button>}
        isDetailsExpanded={false}
        onDetailsExpandedChange={vi.fn()}
      />,
    )

    expect(screen.getAllByText("sk-summary-example")).toHaveLength(1)
    expect(
      screen.getAllByRole("button", { name: "Copy summary secret" }),
    ).toHaveLength(1)
  })

  it("supports the adaptive content layout used by quick key cards", () => {
    renderKeyResourceCard(
      <>
        <KeyResourceSecretDisplay
          label="Key"
          secret={<code>sk-example</code>}
          controls={<button type="button">Copy key</button>}
          layout={KEY_RESOURCE_CONTENT_LAYOUTS.Adaptive}
        />
        <KeyResourceFactList
          facts={presentation.summaryFacts}
          layout={KEY_RESOURCE_CONTENT_LAYOUTS.Adaptive}
          testId="adaptive-facts"
        />
      </>,
    )

    expect(
      screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.keyResourceSecretDisplay),
    ).toHaveClass("grid", "sm:grid-cols-[minmax(0,1fr)_auto]")
    expect(screen.getByTestId("adaptive-facts")).toHaveClass(
      "grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]",
    )
  })

  it("forwards a stable selector to an action group", () => {
    renderKeyResourceCard(
      <KeyResourceActionGroup label="Profile actions" testId="profile-actions">
        <button type="button">Edit profile</button>
      </KeyResourceActionGroup>,
    )

    expect(screen.getByTestId("profile-actions")).toHaveAttribute(
      "aria-label",
      "Profile actions",
    )
  })

  it("renders passive adaptive availability guidance with an optional action", async () => {
    renderKeyResourceCard(
      <KeyResourceSecretDisplay
        message="The saved secret cannot be retrieved."
        messageAction={<button type="button">Open key page</button>}
        layout={KEY_RESOURCE_CONTENT_LAYOUTS.Adaptive}
      />,
    )

    expect(screen.getByRole("note")).toHaveTextContent(
      "The saved secret cannot be retrieved.",
    )
    expect(screen.getByRole("button", { name: "Open key page" })).toBeVisible()
    expect(screen.getByRole("note").parentElement?.parentElement).toHaveClass(
      "flex-col",
      "items-start",
    )
    expect(
      screen.queryByRole("button", {
        name: "The saved secret cannot be retrieved.",
      }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText("Key")).not.toBeInTheDocument()
  })

  it("announces loading and supports detail retry", async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    const { rerender } = renderKeyResourceCard(
      <KeyResourceCard
        presentation={presentation}
        details={{ status: KEY_RESOURCE_DETAIL_STATUSES.Loading }}
        isDetailsExpanded={true}
        onDetailsExpandedChange={vi.fn()}
      />,
    )
    expect(screen.getByRole("status")).toHaveTextContent("Loading details")
    rerender(
      <KeyResourceCard
        presentation={presentation}
        details={{
          status: KEY_RESOURCE_DETAIL_STATUSES.Error,
          message: "Details unavailable",
          onRetry,
        }}
        isDetailsExpanded={true}
        onDetailsExpandedChange={vi.fn()}
      />,
    )
    expect(screen.getByRole("alert")).toHaveTextContent("Details unavailable")
    await user.click(screen.getByRole("button", { name: "Retry" }))
    expect(onRetry).toHaveBeenCalledOnce()

    rerender(
      <KeyResourceCard
        presentation={presentation}
        details={{ status: KEY_RESOURCE_DETAIL_STATUSES.Error, message: "" }}
        isDetailsExpanded={true}
        onDetailsExpandedChange={vi.fn()}
      />,
    )
    expect(screen.getByRole("alert")).toHaveTextContent("Details unavailable")
  })

  it("omits the selection control when no selection callback is supplied", () => {
    renderKeyResourceCard(
      <KeyResourceCard
        presentation={presentation}
        isDetailsExpanded={false}
        onDetailsExpandedChange={vi.fn()}
      />,
    )
    expect(screen.queryByRole("checkbox")).toBeNull()
  })

  it("keeps an unavailable batch selection visible with a focusable explanation", async () => {
    const user = userEvent.setup()
    renderKeyResourceCard(
      <KeyResourceCard
        presentation={presentation}
        isDetailsExpanded={false}
        onDetailsExpandedChange={vi.fn()}
        selectionLabel="Select Example key"
        selectionDisabledReason="The full key cannot be retrieved."
      />,
    )

    const selection = screen.getByRole("checkbox", {
      name: "Select Example key",
    })
    expect(selection).toHaveAttribute("aria-disabled", "true")

    await user.tab()
    expect(selection).toHaveFocus()
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "The full key cannot be retrieved.",
    )
  })

  it("renders an explicit empty detail state", () => {
    renderKeyResourceCard(
      <KeyResourceCard
        presentation={{ ...presentation, secretAvailabilityMessage: undefined }}
        details={{ status: KEY_RESOURCE_DETAIL_STATUSES.Ready, facts: [] }}
        isDetailsExpanded={true}
        onDetailsExpandedChange={vi.fn()}
      />,
    )
    expect(screen.getByText("No additional details")).toBeVisible()
  })

  it("binds the controlled trigger to its detail panel", async () => {
    const user = userEvent.setup()
    const onDetailsExpandedChange = vi.fn()
    const { rerender } = renderKeyResourceCard(
      <KeyResourceCard
        presentation={presentation}
        details={{
          status: KEY_RESOURCE_DETAIL_STATUSES.Ready,
          facts: presentation.detailFacts,
        }}
        isDetailsExpanded={false}
        onDetailsExpandedChange={onDetailsExpandedChange}
      />,
    )

    const trigger = screen.getByRole("button", {
      name: "View details for Example key",
    })
    const panelId = trigger.getAttribute("aria-controls")

    expect(trigger).toHaveAttribute("aria-expanded", "false")
    expect(panelId).toBeTruthy()

    await user.click(trigger)

    expect(onDetailsExpandedChange).toHaveBeenCalledWith(true)
    rerender(
      <KeyResourceCard
        presentation={presentation}
        details={{
          status: KEY_RESOURCE_DETAIL_STATUSES.Ready,
          facts: presentation.detailFacts,
        }}
        isDetailsExpanded={true}
        onDetailsExpandedChange={onDetailsExpandedChange}
      />,
    )
    expect(trigger).toHaveAttribute("aria-expanded", "true")
    expect(document.getElementById(panelId!)).toBeVisible()
  })

  it("gives every card a unique detail trigger and panel binding", () => {
    const firstPresentation = {
      ...presentation,
      id: "key-first",
      title: "First key",
    }
    const secondPresentation = {
      ...presentation,
      id: "key-second",
      title: "Second key",
    }
    renderKeyResourceCard(
      <>
        <KeyResourceCard
          presentation={firstPresentation}
          isDetailsExpanded={true}
          onDetailsExpandedChange={vi.fn()}
        />
        <KeyResourceCard
          presentation={secondPresentation}
          isDetailsExpanded={true}
          onDetailsExpandedChange={vi.fn()}
        />
      </>,
    )

    const firstTrigger = screen.getByRole("button", {
      name: "View details for First key",
    })
    const secondTrigger = screen.getByRole("button", {
      name: "View details for Second key",
    })
    const firstPanelId = firstTrigger.getAttribute("aria-controls")
    const secondPanelId = secondTrigger.getAttribute("aria-controls")

    expect(firstPanelId).toBeTruthy()
    expect(secondPanelId).toBeTruthy()
    expect(firstPanelId).not.toBe(secondPanelId)
    expect(document.getElementById(firstPanelId!)).toBeVisible()
    expect(document.getElementById(secondPanelId!)).toBeVisible()
  })
})

describe("KeyResourceCard highlights", () => {
  beforeAll(() => {
    testI18n.addResourceBundle(
      "en",
      "keyManagement",
      enKeyManagement,
      true,
      true,
    )
    testI18n.addResourceBundle("en", "common", enCommon, true, true)
  })

  afterAll(() => {
    testI18n.removeResourceBundle("en", "keyManagement")
    testI18n.removeResourceBundle("en", "common")
  })

  it("renders provider badges beside the status", () => {
    renderKeyResourceCard(
      <KeyResourceCard
        presentation={{
          ...presentation,
          badges: [
            {
              id: "manage-permission",
              label: "Manage key",
              variant: "warning",
              title: "Can manage other keys",
            },
            { id: "account-credential", label: "Account credential" },
          ],
        }}
        showDetails={false}
        isDetailsExpanded={false}
        onDetailsExpandedChange={() => {}}
      />,
    )
    const badges = screen.getAllByTestId(
      KEY_MANAGEMENT_TEST_IDS.keyResourceBadge,
    )
    expect(badges.map((badge) => badge.getAttribute("data-badge"))).toEqual([
      "manage-permission",
      "account-credential",
    ])
    expect(screen.getByText("Manage key")).toBeVisible()
  })
})
