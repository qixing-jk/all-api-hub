import { act, renderHook, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"

import { IdentityPanel } from "~/features/Verification/api/IdentityPanel"
import {
  IDENTITY_PENDING,
  useIdentityCheck,
} from "~/features/Verification/api/useIdentityCheck"
import en from "~/locales/en/aiApiVerification.json"
import common from "~/locales/en/common.json"
import { PRODUCT_ANALYTICS_ERROR_CATEGORIES as ERRORS } from "~/services/productAnalytics/contracts"
import {
  IDENTITY_COMPLETION_ERRORS as COMPLETION,
  FINGERPRINT_STATUSES as FINGERPRINT,
  IDENTITY_REASONS,
  IDENTITY_SERVER_ERROR,
  IDENTITY_VERDICTS,
  IDENTITY_MODES as MODE,
} from "~/services/verification/modelQuality/identityConstants"
import type {
  IdentityReport,
  IdentityRunner,
  IdentityTarget,
} from "~/services/verification/modelQuality/modelAuthenticity"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { testI18n } from "~~/tests/test-utils/i18n"
import { render } from "~~/tests/test-utils/render"

testI18n.addResourceBundle("en", "aiApiVerification", en)
testI18n.addResourceBundle("en", "common", common)

const empty: IdentityReport = {
  verdict: IDENTITY_VERDICTS.Unknown,
  reason: IDENTITY_REASONS.Partial,
  valid: 0,
  ids: [],
  dubias: { status: FINGERPRINT.Partial, version: "2026-12-11" },
  modelTrace: { status: FINGERPRINT.Partial },
}

async function show(report?: IdentityReport, mode?: IdentityTarget["mode"]) {
  const run = vi.fn()
  const retry = vi.fn()
  const retrySample = vi.fn()
  render(
    <IdentityPanel
      controller={{
        modelId: "gpt-5.4",
        report,
        mode,
        run,
        retry,
        retrySample,
        stop: vi.fn(),
        running: false,
        overall: report?.verdict ?? IDENTITY_PENDING,
        completed: 0,
        canRun: true,
      }}
    />,
  )
  await screen.findByRole("region", { name: "Model authenticity" })
  return { run, retry, retrySample }
}

it("uses the shared introduction with the selected model and pricing before running", async () => {
  const { run } = await show()
  expect(screen.getByText("gpt-5.4")).toBeVisible()
  expect(screen.queryByText(/GitHub/)).toBeNull()
  expect(screen.getByText(/3 generation requests/)).toBeVisible()
  expect(run).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole("button", { name: "Run" }))
  expect(run).toHaveBeenCalledTimes(1)
})
it.each([
  ERRORS.Auth,
  ERRORS.RateLimit,
  IDENTITY_SERVER_ERROR,
  ERRORS.Network,
] as const)(
  "shows a failed request and no empty disclosure for %s",
  async (errorCategory) => {
    const { run } = await show({ ...empty, errorCategory })
    expect(screen.getByText("Request failed")).toBeVisible()
    expect(screen.getByRole("alert")).toBeVisible()
    expect(screen.queryByText("Inconclusive")).toBeNull()
    expect(screen.queryByText("View details")).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Check again" }))
    expect(run).toHaveBeenCalledTimes(1)
  },
)
it.each([
  [COMPLETION.Truncated, /output was cut short.*thinking budget/i],
  [COMPLETION.Empty, /no visible text.*request details/i],
  [COMPLETION.Refused, /refused or filtered.*safety/i],
] as const)(
  "explains %s replies without suggesting a connection failure",
  async (errorCategory, hint) => {
    await show({ ...empty, errorCategory })
    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent(hint)
    expect(alert).not.toHaveTextContent(
      en.verifyDialog.tools.identity.retryHint,
    )
  },
)

it("explains a missing fingerprint download only when it blocks generation", async () => {
  const { run } = await show({
    ...empty,
    reason: IDENTITY_REASONS.Unavailable,
    dubias: { status: FINGERPRINT.Unavailable },
    modelTrace: { status: FINGERPRINT.Unavailable },
  })
  const alert = screen.getByRole("alert")
  expect(alert).toHaveTextContent("GitHub")
  expect(alert).toHaveTextContent("No generation requests were sent")
  expect(
    screen.getByText(/only if the fingerprint library/i),
  ).toHaveTextContent(/3 generation requests.*each may incur a charge/i)
  expect(screen.queryByText(en.verifyDialog.tools.identity.cost)).toBeNull()
  await userEvent.click(screen.getByRole("button", { name: "Check again" }))
  expect(run).toHaveBeenCalledWith(undefined)
})
it.each([MODE.Coverage, MODE.Explore] as const)(
  "keeps retries free after both libraries disappear during %s",
  async (mode) => {
    const { run } = await show(
      {
        ...empty,
        reason: IDENTITY_REASONS.Unavailable,
        dubias: { status: FINGERPRINT.Unavailable },
        modelTrace: { status: FINGERPRINT.Unavailable },
      },
      mode,
    )
    expect(screen.getByRole("alert")).toHaveTextContent(
      "No generation requests were sent",
    )
    expect(screen.queryByText(/each may incur a charge/)).toBeNull()
    expect(
      screen.queryByRole("button", { name: /Probe similar models/ }),
    ).toBeNull()
    await userEvent.click(
      screen.getByRole("button", { name: /Recheck coverage/ }),
    )
    expect(run).toHaveBeenCalledWith(MODE.Coverage)
  },
)
it("offers the first standard check after a free recheck finds coverage", async () => {
  const { run } = await show(
    {
      ...empty,
      reason: IDENTITY_REASONS.Covered,
      dubias: { status: FINGERPRINT.Covered, version: "2026-12-11" },
      modelTrace: { status: FINGERPRINT.Unsupported, version: "2026-12-12" },
    },
    MODE.Coverage,
  )
  expect(screen.getByText("Dubias · Covered")).toBeVisible()
  expect(screen.getByText("ModelTrace · Not covered")).toBeVisible()
  expect(screen.getByText(/Fingerprint library.*2026-12-11/)).toBeVisible()
  expect(screen.getByText(/Fingerprint library.*2026-12-12/)).toBeVisible()
  expect(screen.getByText(en.verifyDialog.tools.identity.cost)).toBeVisible()
  expect(run).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole("button", { name: "Start check" }))
  expect(run).toHaveBeenCalledWith(undefined)
})
it("does not report a download failure after replies arrived", async () => {
  await show({
    ...empty,
    reason: IDENTITY_REASONS.Unavailable,
    valid: 3,
    ids: [{ count: 3, match: true, model: "gpt-5.4" }],
    dubias: { status: FINGERPRINT.Unavailable, version: "2026-12-11" },
    modelTrace: { status: FINGERPRINT.Unavailable },
  })
  expect(screen.queryByText(/3 generation requests/)).toBeNull()
  expect(screen.getByRole("alert")).not.toHaveTextContent(
    /GitHub|No generation requests were sent/,
  )
  await userEvent.click(screen.getByRole("button", { name: "View details" }))
  expect(screen.getByText("Dubias · Comparison failed")).toBeVisible()
  expect(screen.getByText("ModelTrace · Unavailable")).toBeVisible()
})
it("only offers a coverage retry if both scorers failed after the paid batch", async () => {
  const { run } = await show(
    {
      ...empty,
      valid: 3,
      reason: IDENTITY_REASONS.Unavailable,
      dubias: { status: FINGERPRINT.Unavailable, version: "2026-12-11" },
      modelTrace: { status: FINGERPRINT.Unavailable, version: "2026-12-12" },
    },
    MODE.Explore,
  )
  expect(screen.getByRole("alert")).not.toHaveTextContent(
    /No generation requests were sent/,
  )
  expect(screen.getByText("Dubias · Comparison failed")).toBeVisible()
  expect(screen.getByText("ModelTrace · Comparison failed")).toBeVisible()
  expect(
    screen.queryByRole("button", { name: /Probe similar models/ }),
  ).toBeNull()
  await userEvent.click(
    screen.getByRole("button", { name: /Recheck coverage/ }),
  )
  expect(run).toHaveBeenCalledWith(MODE.Coverage)
})

it("shows the available library and separates a free coverage recheck from paid exploration", async () => {
  const { run } = await show({
    ...empty,
    reason: IDENTITY_REASONS.Unsupported,
    dubias: { status: FINGERPRINT.Unsupported, version: "2026-12-11" },
    modelTrace: { status: FINGERPRINT.Unavailable },
  })
  expect(screen.getByText(/No generation requests were sent/)).toBeVisible()
  expect(screen.getByText(/Fingerprint library.*2026-12-11/)).toBeVisible()
  expect(screen.getByText("ModelTrace · Unavailable")).toBeVisible()
  expect(screen.getByText(/cannot be cross-checked/)).toBeVisible()
  expect(screen.queryByText("View details")).toBeNull()
  expect(run).not.toHaveBeenCalled()
  await userEvent.click(
    screen.getByRole("button", {
      name: "Recheck coverage (0 generation requests)",
    }),
  )
  expect(run).toHaveBeenCalledWith(MODE.Coverage)
  await userEvent.click(
    screen.getByRole("button", {
      name: "Probe similar models (3 requests, each may incur a charge)",
    }),
  )
  expect(run).toHaveBeenLastCalledWith(MODE.Explore)
})

it("keeps partial evidence behind a reversible disclosure with labeled reference dates", async () => {
  const { run } = await show({
    ...empty,
    valid: 1,
    ids: [{ count: 1, match: false }],
    errorCategory: ERRORS.Auth,
  })
  const user = userEvent.setup()
  const toggle = screen.getByRole("button", { name: "View details" })
  expect(toggle).toHaveAttribute("aria-expanded", "false")
  await user.click(toggle)
  expect(screen.getByText("Not returned").closest("code")).toBeNull()
  expect(screen.getByText(/Fingerprint library.*2026-12-11/)).toBeVisible()
  await user.click(screen.getByRole("button", { name: "Hide details" }))
  expect(toggle).toHaveAttribute("aria-expanded", "false")
  expect(run).not.toHaveBeenCalled()
})

it("shows each request independently and copies its own exchange without repeating the check", async () => {
  const user = userEvent.setup()
  const input = {
    method: "POST" as const,
    url: "https://example.test/v1/responses",
    body: { model: "test" },
  }
  const output = {
    status: 500,
    body: { error: { message: "No upstream" }, trace: "trace-1" },
  }
  const { run } = await show({
    ...empty,
    errorCategory: IDENTITY_SERVER_ERROR,
    requests: [
      {
        sample: 1,
        failed: true,
        valid: false,
        latencyMs: 182,
        input,
        output,
        message: "No upstream",
      },
      {
        sample: 2,
        failed: true,
        valid: false,
        latencyMs: 204,
        input,
        output,
        message: "No upstream",
      },
      {
        sample: 3,
        failed: true,
        valid: false,
        latencyMs: 95,
        input: { ...input, body: { model: "third" } },
        output: { error: "Failed to fetch" },
        message: "Failed to fetch",
      },
    ],
  })
  const first = screen.getByRole("region", { name: "Request 1" })
  const second = screen.getByRole("region", { name: "Request 2" })
  const third = screen.getByRole("region", { name: "Request 3" })
  for (const item of [first, second]) {
    expect(item).toHaveTextContent("HTTP 500")
    expect(item).toHaveTextContent("No upstream")
  }
  expect(first).toHaveTextContent("182ms")
  expect(third).toHaveTextContent("Failed to fetch")
  expect(third).not.toHaveTextContent("HTTP")
  // Unusual replies open by default so their reason and retry are reachable.
  expect(screen.getAllByText(/trace-1/).length).toBeGreaterThan(0)
  expect(within(first).getByText(/trace-1/)).toBeVisible()
  expect(within(first).getByRole("button", { expanded: true })).toBeVisible()
  await user.click(within(first).getByRole("button", { name: "Copy input" }))
  expect(JSON.parse(await navigator.clipboard.readText())).toEqual(input)
  await user.click(within(first).getByRole("button", { name: "Copy output" }))
  expect(JSON.parse(await navigator.clipboard.readText())).toEqual(output)
  await user.click(within(third).getByRole("button", { name: "Copy output" }))
  expect(JSON.parse(await navigator.clipboard.readText())).toEqual({
    error: "Failed to fetch",
  })
  // Collapsing keeps the row independently reversible.
  await user.click(within(second).getByRole("button", { expanded: true }))
  expect(within(second).getByRole("button", { expanded: false })).toBeVisible()
  expect(run).not.toHaveBeenCalled()
})

it("keeps a single failure numbered alongside partial evidence and reports clipboard errors", async () => {
  const user = userEvent.setup()
  const write = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockRejectedValueOnce(new Error("Denied"))
  const success = {
    failed: false,
    valid: true,
    latencyMs: 175,
    message: "1,2,3",
    input: { method: "POST" as const, url: "https://example.test", body: {} },
    output: { status: 200, body: { text: "1,2,3" } },
  }
  const { run } = await show({
    ...empty,
    valid: 2,
    errorCategory: ERRORS.RateLimit,
    requests: [
      { ...success, sample: 1 },
      {
        sample: 2,
        failed: true,
        valid: false,
        latencyMs: 121,
        message: "Slow down",
        input: { method: "POST", url: "https://example.test", body: {} },
        output: { status: 429, body: "Slow down" },
      },
      { ...success, sample: 3 },
    ],
  })
  const outcome = screen.getByRole("status")
  expect(outcome).toHaveTextContent("Usable replies 2 / 3")
  const evidence = screen.getByRole("button", { name: "View details" })
  expect(outcome).toAppearBefore(evidence)
  expect(evidence).toAppearBefore(
    screen.getByRole("region", { name: "Request 1" }),
  )
  const second = screen.getByRole("region", { name: "Request 2" })
  expect(screen.getByRole("region", { name: "Request 1" })).toHaveTextContent(
    "HTTP 200",
  )
  expect(second).toHaveTextContent("Slow down")
  // The failed reply opens by default, so its exchange and retry stay reachable.
  expect(within(second).getByRole("button", { expanded: true })).toBeVisible()
  await user.click(within(second).getByRole("button", { name: "Copy output" }))
  expect(await screen.findByText("Copy failed")).toBeVisible()
  write.mockRestore()
  expect(run).not.toHaveBeenCalled()
})

it("discloses missing IDs even when all replies are unusable", async () => {
  await show({ ...empty, ids: [{ count: 3, match: false }] })
  await userEvent.click(screen.getByRole("button", { name: "View details" }))
  expect(screen.getByText("Not returned").parentElement).toHaveTextContent(
    "× 3",
  )
})

const exchangeInput = {
  method: "POST" as const,
  url: "https://example.test/v1/chat/completions",
  body: { model: "gpt-5.4" },
}

/** HTTP 200 with a refusal still counts as a noncompliant reply, not an outage. */
it("reports 2/3 usable replies as partially complete with a retry beside the count", async () => {
  const { retry, retrySample } = await show({
    ...empty,
    valid: 2,
    errorCategory: ERRORS.Unknown,
    requests: [
      {
        sample: 1,
        failed: false,
        valid: true,
        latencyMs: 120,
        message: "101, 1, 1",
        input: exchangeInput,
        output: { status: 200, body: { text: "101, 1, 1" } },
      },
      {
        sample: 2,
        failed: false,
        valid: false,
        latencyMs: 130,
        message: "I'm limited to verification tasks",
        input: exchangeInput,
        output: { status: 200, body: { text: "I'm limited" } },
      },
      {
        sample: 3,
        failed: false,
        valid: true,
        latencyMs: 140,
        message: "101, 1, 1",
        input: exchangeInput,
        output: { status: 200, body: { text: "101, 1, 1" } },
      },
    ],
  })
  const summary = screen.getByRole("status")
  expect(summary).toHaveAttribute("data-batch-state", "partial")
  expect(summary).toHaveTextContent("Partially complete")
  expect(summary).toHaveTextContent("Usable replies 2 / 3")
  // Without a library ranking the batch tells the user what to do next and
  // keeps the usable replies instead of repeating a generic "partial" line.
  expect(summary).toHaveTextContent(
    en.verifyDialog.tools.identity.batchPartialHint,
  )
  expect(summary).not.toHaveTextContent("Request failed")
  // The noncompliant row is labeled and open by default; usable rows stay closed.
  const second = screen.getByRole("region", { name: "Request 2" })
  expect(second).toHaveTextContent("Reply not usable")
  expect(
    within(second).getByText(/did not meet the requirements/),
  ).toBeVisible()
  expect(within(second).getByRole("button", { expanded: true })).toBeVisible()
  const first = screen.getByRole("region", { name: "Request 1" })
  expect(within(first).getByRole("button", { expanded: false })).toBeVisible()
  // Fingerprint and response IDs stay behind the existing disclosure.
  expect(screen.getByRole("button", { name: "View details" })).toBeVisible()
  // The batch retry is result-oriented ("fill in the missing replies"); the
  // failed row keeps its own terse retry. Neither repeats a request count.
  const batchRetry = within(summary).getByRole("button", {
    name: "Complete the result",
  })
  const rowRetry = within(second).getByRole("button", { name: "Retry" })
  expect(batchRetry).toBeVisible()
  expect(rowRetry).toBeVisible()
  expect(screen.queryByText(/Resends \d+ requests/)).toBeNull()
  await userEvent.click(batchRetry)
  expect(retry).toHaveBeenCalledTimes(1)
  await userEvent.click(rowRetry)
  // The row retry resends only that sample; the batch retry completes the rest.
  expect(retrySample).toHaveBeenCalledWith(2)
})

it("shows the usable model result ahead of the batch count for a partial batch", async () => {
  await show({
    ...empty,
    reason: IDENTITY_REASONS.Partial,
    valid: 2,
    errorCategory: ERRORS.Unknown,
    dubias: {
      status: FINGERPRINT.Partial,
      ranking: ["gpt-5.4", "gpt-5.5"],
    },
    modelTrace: {
      status: FINGERPRINT.Partial,
      ranking: ["gpt-5.4", "gpt-5.5"],
    },
    requests: [1, 2, 3].map((sample) => ({
      sample,
      failed: sample === 2,
      valid: sample !== 2,
      latencyMs: 120,
      message: sample === 2 ? "Slow down" : "101, 1, 1",
      input: exchangeInput,
      output:
        sample === 2
          ? { status: 429, body: "Slow down" }
          : { status: 200, body: { text: "101, 1, 1" } },
    })),
  })
  const summary = screen.getByRole("status")
  expect(summary).toHaveAttribute("data-batch-state", "partial")
  // The model result is the primary line; title and count are secondary.
  expect(summary).toHaveTextContent("Both libraries point to gpt-5.4")
  expect(summary).toHaveTextContent(
    /Partially complete · Usable replies 2 \/ 3/,
  )
  // The first paragraph is the result, not the batch title.
  expect(summary.querySelector("p")).toHaveTextContent(
    "Both libraries point to gpt-5.4",
  )
})

it("prefers the partial result's ranking over the count and retry control", async () => {
  await show({
    ...empty,
    reason: IDENTITY_REASONS.Partial,
    valid: 2,
    dubias: {
      status: FINGERPRINT.Partial,
      ranking: ["gpt-5.4", "gpt-5.5"],
    },
    modelTrace: { status: FINGERPRINT.Unavailable },
    requests: [
      {
        sample: 1,
        failed: true,
        valid: false,
        latencyMs: 120,
        message: "Slow down",
        input: exchangeInput,
        output: { status: 429, body: "Slow down" },
      },
      {
        sample: 2,
        failed: false,
        valid: true,
        latencyMs: 130,
        message: "101, 1, 1",
        input: exchangeInput,
        output: { status: 200, body: { text: "101, 1, 1" } },
      },
      {
        sample: 3,
        failed: false,
        valid: true,
        latencyMs: 140,
        message: "101, 1, 1",
        input: exchangeInput,
        output: { status: 200, body: { text: "101, 1, 1" } },
      },
    ],
  })
  const summary = screen.getByRole("status")
  // Single-library ranking: closest reference, not both-library agreement.
  expect(summary.querySelector("p")).toHaveTextContent(
    "Closest reference: gpt-5.4",
  )
  expect(summary).toHaveTextContent(
    en.verifyDialog.tools.identity.batchPartialResultHint
      .replace("{{valid}}", "2")
      .replace("{{total}}", "3"),
  )
})

it("keeps the batch title primary when a partial batch has no ranking", async () => {
  await show({
    ...empty,
    reason: IDENTITY_REASONS.Partial,
    valid: 2,
    dubias: { status: FINGERPRINT.Partial },
    modelTrace: { status: FINGERPRINT.Partial },
    requests: [1, 2, 3].map((sample) => ({
      sample,
      failed: sample === 2,
      valid: sample !== 2,
      latencyMs: 120,
      message: sample === 2 ? "Slow down" : "101, 1, 1",
      input: exchangeInput,
      output:
        sample === 2
          ? { status: 429, body: "Slow down" }
          : { status: 200, body: { text: "101, 1, 1" } },
    })),
  })
  const summary = screen.getByRole("status")
  expect(summary.querySelector("p")).toHaveTextContent("Partially complete")
  expect(summary).toHaveTextContent("Usable replies 2 / 3")
})

it.each([
  ["claude-opus-4.7", "claude-opus-4-7"],
  ["gpt-6-astra / gpt-6.1-sol", "gpt-6-astra"],
  ["gpt-6-astra / gpt-6.1-sol", "gpt-6.1-sol"],
])(
  "recognizes partial library agreement for %s and %s",
  async (first, second) => {
    await show({
      ...empty,
      valid: 2,
      dubias: { status: FINGERPRINT.Partial, ranking: [first] },
      modelTrace: { status: FINGERPRINT.Partial, ranking: [second] },
      requests: partialRequests,
    })
    expect(screen.getByRole("status")).toHaveTextContent(
      `Both libraries point to ${first}`,
    )
  },
)

it("reports a partial similarity exploration's closest ranking", async () => {
  await show(
    {
      ...empty,
      reason: IDENTITY_REASONS.Partial,
      valid: 2,
      dubias: {
        status: FINGERPRINT.Partial,
        ranking: ["gpt-5.4", "gpt-5.5"],
      },
      modelTrace: { status: FINGERPRINT.Partial },
      requests: [
        {
          sample: 1,
          failed: true,
          valid: false,
          latencyMs: 120,
          message: "Slow down",
          input: exchangeInput,
          output: { status: 429, body: "Slow down" },
        },
        {
          sample: 2,
          failed: false,
          valid: true,
          latencyMs: 130,
          message: "101, 1, 1",
          input: exchangeInput,
          output: { status: 200, body: { text: "101, 1, 1" } },
        },
        {
          sample: 3,
          failed: false,
          valid: true,
          latencyMs: 140,
          message: "101, 1, 1",
          input: exchangeInput,
          output: { status: 200, body: { text: "101, 1, 1" } },
        },
      ],
    },
    MODE.Explore,
  )
  // The explore body shows the closest reference instead of only the count.
  expect(screen.getByRole("status")).toHaveTextContent(
    /Closest reference: gpt-5\.4/,
  )
})

it.each([false, true])(
  "keeps the available ranking primary when a partial exploration also has an error and agreement is %s",
  async (agreed) => {
    await show(
      {
        ...empty,
        reason: IDENTITY_REASONS.Partial,
        valid: 2,
        errorCategory: ERRORS.RateLimit,
        dubias: {
          status: FINGERPRINT.Partial,
          ranking: ["gpt-5.4", "gpt-5.5"],
        },
        modelTrace: {
          status: FINGERPRINT.Partial,
          ...(agreed ? { ranking: ["gpt-5.4", "gpt-5.5"] } : {}),
        },
      },
      MODE.Explore,
    )

    expect(
      screen.getByText(
        agreed
          ? /Both libraries point to gpt-5\.4/
          : /Closest reference: gpt-5\.4/,
      ),
    ).toBeVisible()
    expect(
      screen.queryByText(en.verifyDialog.tools.identity.rateLimitHint),
    ).toBeNull()
  },
)

it("reports no usable reply as needing retry and keeps HTTP 200 replies apart from transfer failures", async () => {
  const { retry } = await show({
    ...empty,
    valid: 0,
    errorCategory: COMPLETION.Refused,
    requests: [
      {
        sample: 1,
        failed: true,
        valid: false,
        latencyMs: 130,
        message: "refused",
        input: exchangeInput,
        output: {
          status: 200,
          error: "refused",
          body: { finishReason: "stop", textLength: 0 },
        },
      },
      {
        sample: 2,
        failed: true,
        valid: false,
        latencyMs: 140,
        message: "cut short",
        input: exchangeInput,
        output: {
          status: 200,
          error: "incomplete",
          body: { finishReason: "", textLength: 0 },
        },
      },
      {
        sample: 3,
        failed: true,
        valid: false,
        latencyMs: 150,
        message: "no response",
        input: exchangeInput,
        output: { error: "Failed to fetch" },
      },
    ],
  })
  const summary = screen.getByRole("alert")
  expect(summary).toHaveAttribute("data-batch-state", "retry")
  expect(summary).toHaveTextContent("Needs retry")
  expect(summary).toHaveTextContent("Usable replies 0 / 3")
  expect(summary).toHaveTextContent(en.verifyDialog.tools.identity.refusedHint)
  expect(screen.getByRole("region", { name: "Request 1" })).toHaveTextContent(
    "Reply not usable",
  )
  expect(screen.getByRole("region", { name: "Request 3" })).toHaveTextContent(
    "Transfer failed",
  )
  await userEvent.click(within(summary).getByRole("button", { name: /Retry/ }))
  expect(retry).toHaveBeenCalledTimes(1)
})

it("classifies an HTTP 200 stream or parse failure as a transfer failure", async () => {
  await show({
    ...empty,
    valid: 2,
    errorCategory: IDENTITY_SERVER_ERROR,
    requests: [
      {
        sample: 1,
        failed: false,
        valid: true,
        latencyMs: 120,
        message: "101, 1, 1",
        input: exchangeInput,
        output: { status: 200, body: { text: "101, 1, 1" } },
      },
      {
        sample: 2,
        failed: true,
        valid: false,
        latencyMs: 130,
        message: "stream ended early",
        input: exchangeInput,
        output: { status: 200, error: "stream ended early" },
      },
      {
        sample: 3,
        failed: false,
        valid: true,
        latencyMs: 140,
        message: "101, 1, 1",
        input: exchangeInput,
        output: { status: 200, body: { text: "101, 1, 1" } },
      },
    ],
  })
  const summary = screen.getByRole("status")
  expect(summary).toHaveAttribute("data-batch-state", "partial")
  const second = screen.getByRole("region", { name: "Request 2" })
  expect(second).toHaveTextContent("Transfer failed")
  expect(second).toHaveTextContent(
    en.verifyDialog.tools.identity.transportReason,
  )
  expect(second).not.toHaveTextContent("Reply not usable")
})

it("shows a centered passed state when every sample is usable", async () => {
  await show({
    verdict: IDENTITY_VERDICTS.Pass,
    valid: 3,
    ids: [],
    dubias: { status: FINGERPRINT.Ranked, ranking: ["gpt-5.4"] },
    modelTrace: { status: FINGERPRINT.Ranked, ranking: ["gpt-5.4"] },
    reason: undefined,
  })
  const summary = screen.getByRole("status")
  expect(summary).toHaveAttribute("data-batch-state", "complete")
  expect(summary).toHaveAttribute("data-tone", "success")
  expect(summary).toHaveTextContent("Passed")
  expect(summary).toHaveTextContent("Usable replies 3 / 3")
  // A clean batch has no batch retry; the header rerun remains.
  expect(within(summary).queryByRole("button")).toBeNull()
})

it("aligns a complete batch's tone with a suspicious verdict instead of showing success", async () => {
  await show({
    verdict: IDENTITY_VERDICTS.Suspect,
    valid: 3,
    candidate: "gpt-5.4",
    ids: [],
    dubias: { status: FINGERPRINT.Ranked, ranking: ["gpt-5.4"] },
    modelTrace: { status: FINGERPRINT.Ranked, ranking: ["gpt-5.4"] },
    reason: undefined,
  })
  const summary = screen.getByRole("status")
  expect(summary).toHaveAttribute("data-batch-state", "complete")
  expect(summary).toHaveAttribute("data-tone", "warning")
  // The batch still reports its usable count, without claiming a pass.
  expect(summary).toHaveTextContent("Usable replies 3 / 3")
  expect(summary).not.toHaveTextContent("Passed")
})

it("keeps an inconclusive complete batch neutral rather than a success check", async () => {
  await show({
    verdict: IDENTITY_VERDICTS.Unknown,
    valid: 3,
    ids: [],
    dubias: { status: FINGERPRINT.Ranked, ranking: ["gpt-5.4"] },
    modelTrace: { status: FINGERPRINT.Ranked, ranking: ["gpt-5.4"] },
    reason: undefined,
  })
  const summary = screen.getByRole("status")
  expect(summary).toHaveAttribute("data-batch-state", "complete")
  expect(summary).toHaveAttribute("data-tone", "neutral")
})

it("describes an under-sampled reply neutrally instead of guessing refusal or truncation", async () => {
  const replies = ["1,2,3", "1,2,3", "1,2,3"]
  await show({
    ...empty,
    valid: 0,
    reason: IDENTITY_REASONS.Partial,
    requests: replies.map((text, index) => ({
      sample: index + 1,
      failed: false,
      valid: false,
      latencyMs: 120 + index * 10,
      message: text,
      input: exchangeInput,
      output: { status: 200, body: { text } },
    })),
  })
  const summary = screen.getByRole("alert")
  expect(summary).toHaveTextContent("Needs retry")
  expect(summary).not.toHaveTextContent(/refus|truncat|not numeric|cut short/i)
  const first = screen.getByRole("region", { name: "Request 1" })
  expect(first).toHaveTextContent("Reply not usable")
  expect(within(first).getByText(/did not meet the requirements/)).toBeVisible()
  expect(first).not.toHaveTextContent(/refus|truncat|not numeric|cut short/i)
})

it("retries one unusable sample of a similarity exploration from the evidence", async () => {
  const { retry, retrySample } = await show(
    {
      ...empty,
      valid: 1,
      errorCategory: ERRORS.RateLimit,
      requests: [
        {
          sample: 1,
          failed: true,
          valid: false,
          latencyMs: 100,
          message: "Slow down",
          input: exchangeInput,
          output: { status: 429, body: "Slow down" },
        },
      ],
    },
    MODE.Explore,
  )
  await userEvent.click(screen.getByRole("button", { name: "Retry" }))
  expect(retrySample).toHaveBeenCalledWith(1)
  expect(retry).not.toHaveBeenCalled()
})

it.each(["pass", "suspect"] as const)(
  "shows the %s verdict, masked IDs and ranked evidence",
  async (verdict) => {
    await show({
      verdict,
      valid: 3,
      candidate: "gpt-5.4",
      ids: [{ hidden: true, match: false, count: 3 }],
      dubias: { status: FINGERPRINT.Ranked, ranking: ["gpt-5.4", "gpt-5.5"] },
      modelTrace: { status: FINGERPRINT.Unsupported },
    })
    expect(
      screen.getByText(
        verdict === "pass"
          ? "No clear deviation found"
          : /more closely resemble gpt-5.4/,
      ),
    ).toBeVisible()
    await userEvent.click(screen.getByRole("button", { name: "View details" }))
    expect(screen.getByText("Hidden ID 1")).toBeVisible()
    expect(screen.getByText("2. gpt-5.5")).toBeVisible()
  },
)

const request = {
  baseUrl: "https://example.invalid",
  apiKey: "key",
  apiType: "openai-compatible",
  modelId: "gpt-5.4",
  mode: "streaming",
  requestProfile: "default",
  requestProfileEnhanced: false,
  secrets: [] as string[],
} as const
const options = {
  contextKey: "current",
  enabled: true,
  blocked: false,
  modelId: request.modelId,
}

it.each([null, { ...request, modelId: "different" }])(
  "does not dispatch when credentials or the model changed: %j",
  async (resolved) => {
    const runner = vi.fn()
    const { result } = renderHook(() =>
      useIdentityCheck({
        ...options,
        resolveRequest: async () => resolved,
        runner,
      }),
    )
    await act(() => result.current.run())
    expect(runner).not.toHaveBeenCalled()
    render(<IdentityPanel controller={result.current} />)
    expect(await screen.findByRole("alert")).toHaveTextContent(
      en.verifyDialog.tools.identity.retryHint,
    )
  },
)

it("keeps similarity rankings in view and the original coverage result separate from the lead", async () => {
  const runner = vi
    .fn<IdentityRunner>()
    .mockResolvedValueOnce({
      ...empty,
      reason: IDENTITY_REASONS.Unsupported,
      dubias: { status: FINGERPRINT.Unsupported },
      modelTrace: { status: FINGERPRINT.Unsupported },
    })
    .mockResolvedValueOnce({
      ...empty,
      reason: undefined,
      valid: 3,
      candidate: "a",
      dubias: {
        status: FINGERPRINT.Ranked,
        candidate: "a",
        ranking: ["a", "b", "c"],
      },
      modelTrace: {
        status: FINGERPRINT.Ranked,
        candidate: "a",
        ranking: ["a", "c", "b"],
      },
      ids: [{ hidden: true, count: 3, match: false }],
    })
  function Panel() {
    const controller = useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    })
    return <IdentityPanel controller={controller} />
  }
  render(<Panel />)
  await userEvent.click(await screen.findByRole("button", { name: "Run" }))
  await userEvent.click(
    await screen.findByRole("button", { name: /Probe similar models/ }),
  )
  expect(runner.mock.calls[1]?.[0]).toMatchObject({
    mode: MODE.Explore,
    modelId: request.modelId,
  })
  expect(await screen.findByText("3. c")).toBeVisible()
  expect(screen.getByText("3. b")).toBeVisible()
  expect(screen.getByText(/Both libraries point to a/)).toBeVisible()
  expect(
    screen.getByText(/Standard check.*0 generation requests/),
  ).toBeVisible()
  expect(
    screen.queryByText(/No clear deviation|Suspicious|Hidden ID 1/),
  ).toBeNull()
  await userEvent.click(
    screen.getByRole("button", { name: "Response IDs and limitations" }),
  )
  expect(screen.getByText("Hidden ID 1")).toBeVisible()
  expect(runner).toHaveBeenCalledTimes(2)
})

it("labels a single library's closest match as limited evidence", async () => {
  await show(
    {
      ...empty,
      valid: 3,
      reason: undefined,
      candidate: "gpt-5.5",
      dubias: { status: FINGERPRINT.Unavailable },
      modelTrace: {
        status: FINGERPRINT.Ranked,
        candidate: "gpt-5.5",
        ranking: ["gpt-5.5"],
      },
    },
    MODE.Explore,
  )
  const result = screen.getByRole("status")
  expect(result).toHaveTextContent("Closest reference: gpt-5.5")
  expect(result).toHaveTextContent("cannot be cross-checked")
  expect(result).not.toHaveTextContent("Both libraries")
})

it("does not imply a pass when a probe report omits both candidate and reason", async () => {
  await show({ ...empty, reason: undefined }, MODE.Explore)
  expect(screen.getByRole("status")).toHaveTextContent("Inconclusive")
  expect(screen.queryByText(en.verifyDialog.tools.identity.pass)).toBeNull()
})

it("keeps a failed similarity probe inconclusive and offers a free recheck", async () => {
  const { run } = await show(
    { ...empty, errorCategory: ERRORS.RateLimit },
    MODE.Explore,
  )
  const alert = screen.getByRole("alert")
  expect(alert).toHaveTextContent("Too many requests")
  expect(alert).toHaveTextContent("Inconclusive")
  await userEvent.click(
    screen.getByRole("button", { name: /Recheck coverage/ }),
  )
  expect(run).toHaveBeenCalledWith(MODE.Coverage)
})

it("does not suggest a paid batch is running during a coverage-only refresh", async () => {
  const pending = createDeferred<IdentityReport>()
  const { result } = renderHook(() =>
    useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner: () => pending.promise,
    }),
  )
  let run!: Promise<void>
  await act(async () => {
    run = result.current.run(MODE.Coverage)
  })
  const panel = render(<IdentityPanel controller={result.current} />)
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Checking coverage",
  )
  expect(screen.queryByRole("progressbar")).toBeNull()
  act(() => result.current.stop())
  await act(async () => {
    pending.resolve({ ...empty, reason: IDENTITY_REASONS.Covered })
    await run
  })
  panel.rerender(<IdentityPanel controller={result.current} />)
  expect(screen.getByRole("status")).toHaveTextContent("Stopped")
  expect(screen.queryByText(/may incur charges/)).toBeNull()
  expect(screen.getByRole("button", { name: /Recheck coverage/ })).toBeEnabled()
})

it("blocks duplicate dispatch, ignores stopped progress and allows retry after failure", async () => {
  const pending = createDeferred<IdentityReport>()
  const runner = vi
    .fn<IdentityRunner>()
    .mockReturnValueOnce(pending.promise)
    .mockRejectedValueOnce(new Error("closed"))
    .mockResolvedValueOnce(empty)
  const { result } = renderHook(() =>
    useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    }),
  )
  let operation!: Promise<void>
  await act(async () => {
    operation = result.current.run()
    await result.current.run()
  })
  expect(runner).toHaveBeenCalledOnce()
  const [target, progress] = runner.mock.calls[0]!
  const runningPanel = render(<IdentityPanel controller={result.current} />)
  expect(await screen.findByRole("progressbar")).toBeVisible()
  runningPanel.unmount()
  act(() => progress!(1))
  act(() => result.current.stop())
  expect(target.abortSignal?.aborted).toBe(true)
  await act(async () => {
    progress!(3)
    pending.resolve(empty)
    await operation
  })
  expect(result.current).toMatchObject({ stopped: true, completed: 1 })
  expect(result.current.report).toBeUndefined()
  const panel = render(<IdentityPanel controller={result.current} />)
  expect(
    await screen.findByText(en.verifyDialog.tools.identity.stopped),
  ).toBeVisible()
  panel.unmount()
  await act(() => result.current.run())
  expect(result.current.failed).toBe(true)
  await act(() => result.current.run())
  expect(result.current.report).toEqual(empty)
})

it("keeps the last single-library warning across stops without stale results", async () => {
  const runner = vi
    .fn<IdentityRunner>()
    .mockResolvedValueOnce({
      ...empty,
      reason: IDENTITY_REASONS.Unsupported,
      dubias: { status: FINGERPRINT.Unsupported, version: "2026-12-11" },
      modelTrace: { status: FINGERPRINT.Unavailable },
    })
    .mockImplementation(() => createDeferred<IdentityReport>().promise)
  const { result } = renderHook(() =>
    useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    }),
  )
  await act(() => result.current.run())
  for (let i = 0; i < 2; i++) {
    await act(async () => {
      void result.current.run(MODE.Explore)
    })
    act(() => runner.mock.calls.at(-1)![1]!(2))
    act(() => result.current.stop())
    const panel = render(<IdentityPanel controller={result.current} />)
    expect(
      await screen.findByText(/Only one library was available/),
    ).toBeVisible()
    expect(screen.queryByText(/2026-12-11/)).toBeNull()
    expect(
      screen.getByRole("button", { name: /Probe similar models/ }),
    ).toBeEnabled()
    panel.unmount()
  }
})

it("does not replace a stopped state with a late transport error", async () => {
  const pending = createDeferred<IdentityReport>()
  const { result } = renderHook(() =>
    useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner: () => pending.promise,
    }),
  )
  let run!: Promise<void>
  await act(async () => {
    run = result.current.run()
  })
  await act(async () => {
    result.current.stop()
    pending.reject(new Error("aborted"))
    await run
  })
  expect(result.current.stopped).toBe(true)
  expect(result.current.failed).toBeUndefined()
})

const partialSlots: NonNullable<IdentityReport["slots"]> = [1, 2, 3].map(
  (sample) => ({
    sample,
    challenge: { prompt: `challenge-${sample}`, expected_count: 300 + sample },
    valid: sample !== 2,
    received: true,
    text: sample === 2 ? "" : "101, 1, 1",
    ...(sample === 2
      ? { errorCategory: ERRORS.RateLimit }
      : { identity: { model: "alias", match: false } }),
  }),
)
const partialRequests: NonNullable<IdentityReport["requests"]> = [1, 2, 3].map(
  (sample) => ({
    sample,
    failed: sample === 2,
    valid: sample !== 2,
    latencyMs: 120 + sample,
    message: sample === 2 ? "Slow down" : "101, 1, 1",
    input: exchangeInput,
    output:
      sample === 2
        ? { status: 429, body: "Slow down" }
        : { status: 200, body: { text: "101, 1, 1" } },
  }),
)
const partialReport: IdentityReport = {
  ...empty,
  reason: IDENTITY_REASONS.Partial,
  valid: 2,
  errorCategory: ERRORS.RateLimit,
  requests: partialRequests,
  slots: partialSlots,
  dubias: { status: FINGERPRINT.Partial, ranking: ["gpt-5.4", "gpt-5.5"] },
  modelTrace: { status: FINGERPRINT.Partial, ranking: ["gpt-5.4", "gpt-5.5"] },
}
const completedReport: IdentityReport = {
  ...empty,
  verdict: IDENTITY_VERDICTS.Pass,
  reason: undefined,
  valid: 3,
  ids: [{ model: "alias", count: 3, match: false }],
  dubias: { status: FINGERPRINT.Ranked, ranking: ["gpt-5.4"] },
  modelTrace: { status: FINGERPRINT.Ranked, ranking: ["gpt-5.4"] },
}

it("retries only the unusable samples and merges them with the kept report", async () => {
  const pending = createDeferred<IdentityReport>()
  const runner = vi
    .fn<IdentityRunner>()
    .mockResolvedValueOnce(partialReport)
    .mockReturnValueOnce(pending.promise)
  const { result } = renderHook(() =>
    useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    }),
  )
  await act(() => result.current.run())
  expect(result.current.report).toEqual(partialReport)
  await act(async () => {
    void result.current.retry()
  })
  expect(runner).toHaveBeenCalledTimes(2)
  expect(runner.mock.calls[1]?.[0]).toMatchObject({
    mode: undefined,
    retry: {
      samples: [2],
      slots: partialReport.slots,
      requests: partialReport.requests,
      referenceBanks: ["dubias", "modelTrace"],
    },
  })
  // The previous result stays in view while the missing sample runs.
  expect(result.current.running).toBe(true)
  expect(result.current.report).toEqual(partialReport)
  expect(result.current.total).toBe(1)
  await act(async () => pending.resolve(completedReport))
  expect(result.current.report).toEqual(completedReport)
  expect(result.current.running).toBe(false)
})

it("retries just one unusable sample from its row and never resends a usable one", async () => {
  const runner = vi.fn<IdentityRunner>().mockResolvedValue(partialReport)
  const { result } = renderHook(() =>
    useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    }),
  )
  await act(() => result.current.run())
  await act(() => result.current.retrySample(2))
  expect(runner.mock.calls[1]?.[0]).toMatchObject({
    retry: { samples: [2] },
  })
  await act(() => result.current.retrySample(1))
  expect(runner).toHaveBeenCalledTimes(2)
})

it("keeps the similarity exploration mode when completing an unusable sample", async () => {
  const runner = vi.fn<IdentityRunner>().mockResolvedValue(partialReport)
  const { result } = renderHook(() =>
    useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    }),
  )
  await act(() => result.current.run(MODE.Explore))
  await act(() => result.current.retrySample(2))
  expect(runner.mock.calls[1]?.[0]).toMatchObject({
    mode: MODE.Explore,
    retry: { samples: [2] },
  })
})

it("keeps the previous report when a retry is stopped and ignores a late completion", async () => {
  const pending = createDeferred<IdentityReport>()
  const runner = vi
    .fn<IdentityRunner>()
    .mockResolvedValueOnce(partialReport)
    .mockReturnValueOnce(pending.promise)
  const { result } = renderHook(() =>
    useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    }),
  )
  await act(() => result.current.run())
  await act(async () => {
    void result.current.retry()
  })
  act(() => result.current.stop())
  expect(result.current.stopped).toBe(true)
  expect(result.current.report).toEqual(partialReport)
  // A late merged report must not replace the stopped state.
  await act(async () => pending.resolve(completedReport))
  expect(result.current.report).toEqual(partialReport)
  expect(result.current.stopped).toBe(true)
})

it("restores the previous report when the retry request fails", async () => {
  const runner = vi
    .fn<IdentityRunner>()
    .mockResolvedValueOnce(partialReport)
    .mockRejectedValueOnce(new Error("closed"))
  const { result } = renderHook(() =>
    useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    }),
  )
  await act(() => result.current.run())
  await act(() => result.current.retry())
  expect(result.current.running).toBe(false)
  expect(result.current.failed).toBeUndefined()
  expect(result.current.retryFailed).toBe(true)
  expect(result.current.report).toEqual(partialReport)
})

it("marks a retry request that no longer resolves as failed and keeps its report", async () => {
  const resolveRequest = vi
    .fn()
    .mockResolvedValueOnce(request)
    .mockResolvedValueOnce(undefined)
  const runner = vi.fn<IdentityRunner>().mockResolvedValue(partialReport)
  const { result } = renderHook(() =>
    useIdentityCheck({ ...options, resolveRequest, runner }),
  )

  await act(() => result.current.run())
  await act(() => result.current.retry())

  expect(runner).toHaveBeenCalledTimes(1)
  expect(result.current.retryFailed).toBe(true)
  expect(result.current.report).toEqual(partialReport)
})

it("falls back to a fresh check when a report has no retained slots", async () => {
  const legacyReport: IdentityReport = {
    ...empty,
    valid: 2,
    requests: partialRequests,
  }
  const runner = vi
    .fn<IdentityRunner>()
    .mockResolvedValueOnce(legacyReport)
    .mockResolvedValueOnce(completedReport)
  const { result } = renderHook(() =>
    useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    }),
  )
  await act(() => result.current.run())
  await act(() => result.current.retry())
  expect(runner).toHaveBeenCalledTimes(2)
  expect(runner.mock.calls[1]?.[0]).not.toHaveProperty("retry")
  expect(result.current.report).toEqual(completedReport)
})

it("starts a fresh exploration for a legacy similarity report without retry slots", async () => {
  const { slots: _slots, ...legacyReport } = partialReport
  const runner = vi.fn<IdentityRunner>().mockResolvedValue(legacyReport)
  const { result } = renderHook(() =>
    useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    }),
  )
  await act(() => result.current.run(MODE.Explore))
  await act(() => result.current.retrySample(2))
  expect(runner).toHaveBeenCalledTimes(2)
  expect(runner.mock.calls[1]?.[0].mode).toBe(MODE.Explore)
  expect(runner.mock.calls[1]?.[0]).not.toHaveProperty("retry")
})

it("does not dispatch row retries without a report or during an active run", async () => {
  const pending = createDeferred<IdentityReport>()
  const runner = vi.fn<IdentityRunner>().mockReturnValue(pending.promise)
  const { result } = renderHook(() =>
    useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    }),
  )
  await act(() => result.current.retrySample(2))
  expect(runner).not.toHaveBeenCalled()
  await act(async () => {
    void result.current.run()
  })
  await act(() => result.current.retrySample(2))
  expect(runner).toHaveBeenCalledTimes(1)
  await act(async () => pending.resolve(partialReport))
})

it("uses retained slots even when the prior report has no request rows", async () => {
  const runner = vi.fn<IdentityRunner>().mockResolvedValue({
    ...partialReport,
    requests: undefined,
  })
  const { result } = renderHook(() =>
    useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    }),
  )
  await act(() => result.current.run())
  await act(() => result.current.retrySample(2))
  expect(runner.mock.calls[1]?.[0].retry).toEqual({
    samples: [2],
    slots: partialSlots,
    requests: [],
    referenceBanks: ["dubias", "modelTrace"],
  })
})

it("keeps the conclusion and reports that an in-place completion was stopped", async () => {
  const pending = createDeferred<IdentityReport>()
  const runner = vi
    .fn<IdentityRunner>()
    .mockResolvedValueOnce(partialReport)
    .mockReturnValueOnce(pending.promise)
  function Panel() {
    const controller = useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    })
    return <IdentityPanel controller={controller} />
  }
  render(<Panel />)
  await userEvent.click(await screen.findByRole("button", { name: "Run" }))
  await userEvent.click(
    screen.getByRole("button", { name: "Complete the result" }),
  )
  await userEvent.click(screen.getByRole("button", { name: /^Stop$/ }))
  expect(screen.getByText(en.verifyDialog.tools.identity.stopped)).toBeVisible()
  expect(screen.getByText("Both libraries point to gpt-5.4.")).toBeVisible()
  await act(async () => pending.resolve(completedReport))
  expect(
    screen.getByText("Partially complete · Usable replies 2 / 3"),
  ).toBeVisible()
})

it("keeps the partial result visible while completing only its unusable sample", async () => {
  const pending = createDeferred<IdentityReport>()
  const runner = vi
    .fn<IdentityRunner>()
    .mockResolvedValueOnce(partialReport)
    .mockReturnValueOnce(pending.promise)
  function Panel() {
    const controller = useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    })
    return <IdentityPanel controller={controller} />
  }
  render(<Panel />)
  await userEvent.click(await screen.findByRole("button", { name: "Run" }))
  expect(
    await screen.findByText("Both libraries point to gpt-5.4."),
  ).toBeVisible()
  expect(
    screen.getByText("Partially complete · Usable replies 2 / 3"),
  ).toBeVisible()
  await userEvent.click(
    screen.getByRole("button", { name: "Complete the result" }),
  )
  // While retrying, the usable result and its rows stay on screen and the
  // progress only counts the missing sample.
  expect(await screen.findByText("Completed 0/1")).toBeVisible()
  expect(screen.getByText("Both libraries point to gpt-5.4.")).toBeVisible()
  expect(
    screen.getByText("Partially complete · Usable replies 2 / 3"),
  ).toBeVisible()
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "1")
  for (const button of screen.getAllByRole("button", { name: "Retry" })) {
    expect(button).toBeDisabled()
  }
  expect(runner.mock.calls[1]?.[0]).toMatchObject({
    retry: { samples: [2] },
  })
  await act(async () => pending.resolve(completedReport))
  expect(await screen.findByText("Passed")).toBeVisible()
  expect(screen.getByText("Usable replies 3 / 3")).toBeVisible()
})

it("explains a failed completion attempt while retaining the partial result", async () => {
  const runner = vi
    .fn<IdentityRunner>()
    .mockResolvedValueOnce(partialReport)
    .mockRejectedValueOnce(new Error("background unavailable"))
    .mockResolvedValueOnce(completedReport)
  function Panel() {
    const controller = useIdentityCheck({
      ...options,
      resolveRequest: async () => request,
      runner,
    })
    return <IdentityPanel controller={controller} />
  }

  render(<Panel />)
  await userEvent.click(await screen.findByRole("button", { name: "Run" }))
  await userEvent.click(
    screen.getByRole("button", { name: "Complete the result" }),
  )

  expect(
    await screen.findByText(
      "The retry failed. The previous result is still shown. You can try again.",
    ),
  ).toBeVisible()
  expect(screen.getByText("Both libraries point to gpt-5.4.")).toBeVisible()
  expect(
    screen.getByText("Partially complete · Usable replies 2 / 3"),
  ).toBeVisible()
  await userEvent.click(
    screen.getByRole("button", { name: "Complete the result" }),
  )
  expect(await screen.findByText("Usable replies 3 / 3")).toBeVisible()
  expect(
    screen.queryByText(en.verifyDialog.tools.identity.retryFailed),
  ).not.toBeInTheDocument()
})
