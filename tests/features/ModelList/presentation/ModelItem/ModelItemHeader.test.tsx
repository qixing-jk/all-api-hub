import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import React from "react"
import { describe, expect, it, vi } from "vitest"

import { useProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import { ModelItemHeader } from "~/features/ModelList/presentation/ModelItem/ModelItemHeader"
import { resolveProductAnalyticsActionContext } from "~/services/productAnalytics/actionConfig"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { render as appRender } from "~~/tests/test-utils/render"

// These presentational components receive their state through props.
const render = (ui: Parameters<typeof appRender>[0]) =>
  appRender(ui, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>()

  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string) => key,
    }),
  }
})

vi.mock("~/features/Verification/api/VerificationHistorySummary", () => ({
  VerificationHistorySummary: () => (
    <div data-testid="verification-history-summary" />
  ),
}))

vi.mock("@lobehub/icons/es/Anthropic/components/Mono", () => ({
  default: ({
    size,
    ...props
  }: React.SVGProps<SVGSVGElement> & { size?: string | number }) => (
    <svg
      role="img"
      data-publisher-icon="Anthropic-mono"
      data-size={size}
      {...props}
    />
  ),
}))

vi.mock("~/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/components/ui")>()

  return {
    ...actual,
    IconButton: ({ analyticsAction, children, ...props }: any) => {
      const scope = useProductAnalyticsScope()
      const resolvedAction = resolveProductAnalyticsActionContext(
        analyticsAction,
        scope,
      )

      return (
        <button
          type="button"
          data-analytics-action={
            resolvedAction
              ? `${resolvedAction.featureId}:${resolvedAction.actionId}:${resolvedAction.surfaceId}:${resolvedAction.entrypoint}`
              : undefined
          }
          {...props}
        >
          {children}
        </button>
      )
    },
  }
})

describe("ModelItemHeader", () => {
  it.each([true, false])(
    "exposes and invokes the favorite toggle when saved=%s",
    async (isFavorite) => {
      const user = userEvent.setup()
      const onToggleFavorite = vi.fn()
      render(
        <ModelItemHeader
          model={{ model_name: "request-id" } as any}
          resolvedVendor={{ state: "unknown" }}
          isAvailableForUser
          handleCopyModelName={vi.fn()}
          isFavorite={isFavorite}
          onToggleFavorite={onToggleFavorite}
        />,
      )
      const toggle = screen.getByRole("button", {
        name: isFavorite
          ? "favorites.removeFromWorkbench"
          : "favorites.addToWorkbench",
      })
      expect(toggle).toHaveAttribute("aria-pressed", String(isFavorite))
      await user.click(toggle)
      expect(onToggleFavorite).toHaveBeenCalledOnce()
    },
  )

  it.each([
    {
      usageMode: "metered",
      comparison: { meter: "videoSeconds" },
      label: "scenario.videoOutput · scenario.second",
      quotaType: 0,
    },
    {
      usageMode: "metered",
      comparison: { meter: "pages" },
      label: "scenario.pages · scenario.page",
      quotaType: 0,
    },
    { usageMode: "request", label: "Per-call billing", quotaType: 0 },
    { usageMode: "tokens", label: "Token-based billing", quotaType: 1 },
    {
      usageMode: "video",
      label: "scenario.videoOutput · scenario.perMillionTokens",
      quotaType: 0,
    },
    { usageMode: "image", label: "scenario.outputImages", quotaType: 0 },
    {
      usageMode: "custom",
      label: "scenario.sitePricingDescription",
      quotaType: 0,
    },
    {
      usageMode: "metered",
      label: "scenario.sitePricingDescription",
      quotaType: 0,
    },
  ])(
    "leaves structured $usageMode billing labels out of the title ($label)",
    ({ usageMode, comparison, label, quotaType }) => {
      render(
        <ModelItemHeader
          resolvedVendor={{ state: "unknown" }}
          model={
            {
              model_name: "structured-model",
              quota_type: quotaType,
              pricingPlan: {
                rates: {},
                rules: [],
                issues: [],
                groupMultiplier: "included",
                source: { kind: "catalog" },
                usageMode,
                comparison,
              },
            } as any
          }
          isAvailableForUser
          handleCopyModelName={vi.fn()}
        />,
      )
      expect(
        screen.getByRole("heading", { name: "structured-model" }),
      ).toBeVisible()
      expect(screen.queryByText(label)).not.toBeInTheDocument()
    },
  )

  it("shows a readable display name and the exact request model id separately", () => {
    render(
      <ModelItemHeader
        resolvedVendor={{ state: "unknown" }}
        model={
          {
            model_name: "example/request-model-id",
            display_name: "Readable Model Name",
            quota_type: 0,
          } as any
        }
        isAvailableForUser={true}
        handleCopyModelName={vi.fn()}
      />,
    )

    expect(
      screen.getByRole("heading", { name: "Readable Model Name" }),
    ).toBeVisible()
    expect(screen.getByText("example/request-model-id")).toHaveAttribute(
      "title",
      "example/request-model-id",
    )
  })

  it("keeps an unavailable model's readable identity visible", () => {
    render(
      <ModelItemHeader
        resolvedVendor={{ state: "unknown" }}
        model={
          {
            model_name: "example/unavailable-model-id",
            display_name: "Unavailable Model",
            quota_type: 0,
          } as any
        }
        isAvailableForUser={false}
        handleCopyModelName={vi.fn()}
      />,
    )

    expect(
      screen.getByRole("heading", { name: "Unavailable Model" }),
    ).toBeVisible()
  })

  it("uses the supplied resolved vendor instead of reclassifying the model name", () => {
    const resolvedVendor = {
      state: "resolved",
      kind: "known",
      key: "known:anthropic",
      knownId: "anthropic",
      label: "Anthropic",
      source: "publisher-evidence",
    } as const

    render(
      <ModelItemHeader
        resolvedVendor={resolvedVendor}
        model={{ model_name: "gpt-4o-mini", quota_type: 0 } as any}
        isAvailableForUser={true}
        handleCopyModelName={vi.fn()}
      />,
    )

    const heading = screen.getByRole("heading", { name: "gpt-4o-mini" })
    expect(heading).toBeVisible()
    const decorativeIcon = screen.getByRole("img", { hidden: true })
    expect(decorativeIcon).toHaveAttribute(
      "data-publisher-icon",
      "Anthropic-mono",
    )
    expect(decorativeIcon).toHaveAttribute("data-size", "16")
    expect(decorativeIcon).toHaveAttribute("aria-hidden", "true")
    const badgeSurface = decorativeIcon.closest(
      '[data-slot="model-vendor-badge"]',
    )
    expect(badgeSurface).toHaveClass("rounded-full")
    expect(badgeSurface).toBeVisible()
    expect(screen.queryAllByRole("img")).toHaveLength(0)
  })

  it("declares controlled analytics metadata for row action buttons", () => {
    render(
      <ModelItemHeader
        resolvedVendor={{ state: "unknown" }}
        model={
          {
            model_name: "gpt-private-model",
            quota_type: 0,
          } as any
        }
        isAvailableForUser={true}
        handleCopyModelName={vi.fn()}
        onOpenKeyDialog={vi.fn()}
        onVerifyApi={vi.fn()}
        onVerifyCliSupport={vi.fn()}
      />,
    )

    const modelListAction = (actionId: string) =>
      `${PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}:${actionId}:${PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListRowActions}:${PRODUCT_ANALYTICS_ENTRYPOINTS.Options}`

    expect(
      screen.getByRole("button", {
        name: "modelList:actions.copyModelName",
      }),
    ).toHaveAttribute(
      "data-analytics-action",
      modelListAction(PRODUCT_ANALYTICS_ACTION_IDS.CopyModelName),
    )
    expect(
      screen.getByRole("button", {
        name: "modelList:actions.keyForModel",
      }),
    ).toHaveAttribute(
      "data-analytics-action",
      modelListAction(PRODUCT_ANALYTICS_ACTION_IDS.OpenModelKeyDialog),
    )
    expect(
      screen.getByRole("button", {
        name: "modelList:actions.verifyApi",
      }),
    ).toHaveAttribute(
      "data-analytics-action",
      modelListAction(PRODUCT_ANALYTICS_ACTION_IDS.VerifyModelApi),
    )
    expect(
      screen.getByRole("button", {
        name: "modelList:actions.verifyCliSupport",
      }),
    ).toHaveAttribute(
      "data-analytics-action",
      modelListAction(PRODUCT_ANALYTICS_ACTION_IDS.VerifyModelCliSupport),
    )
  })

  it("renders available groups as neutral metadata instead of availability status", () => {
    render(
      <ModelItemHeader
        resolvedVendor={{ state: "unknown" }}
        model={
          {
            model_name: "gpt-private-model",
            quota_type: 0,
          } as any
        }
        isAvailableForUser={true}
        handleCopyModelName={vi.fn()}
        groupSummary={{
          label: "default (1x)",
          overflowCount: 1,
          title: "modelList:availableGroups: default (1x), vip (2x)",
        }}
      />,
    )

    const groupSummary = screen.getByTitle(
      "modelList:availableGroups: default (1x), vip (2x)",
    )
    expect(groupSummary).toHaveTextContent("default (1x)")
    expect(groupSummary).toHaveTextContent("+1")
    expect(screen.queryByText("modelList:available")).not.toBeInTheDocument()
  })

  it.each([false, undefined])(
    "shows the single-group summary when the selector is %s",
    (groupControl) => {
      render(
        <ModelItemHeader
          resolvedVendor={{ state: "unknown" }}
          model={
            {
              model_name: "gpt-private-model",
              quota_type: 0,
            } as any
          }
          isAvailableForUser={true}
          handleCopyModelName={vi.fn()}
          groupControl={groupControl}
          groupSummary={{
            label: "default (1x)",
            title: "modelList:availableGroups: default (1x)",
          }}
        />,
      )

      expect(screen.getByText("default (1x)")).toBeInTheDocument()
      expect(screen.queryByText(/^\+\d+$/)).not.toBeInTheDocument()
    },
  )
})
