import { act, fireEvent, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import DOMPurify from "dompurify"
import { I18nextProvider } from "react-i18next"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  VERIFICATION_TOOL_STATUSES,
  type VerificationToolsController,
} from "~/features/Verification/api/useVerificationTools"
import { VerificationTestSection } from "~/features/Verification/api/VerificationLayout"
import { VerificationProbeDetails } from "~/features/Verification/api/VerificationProbeDetails"
import { VerificationProbeRow } from "~/features/Verification/api/VerificationProbeRow"
import { VerificationToolsPanel } from "~/features/Verification/api/VerificationToolsPanel"
import en from "~/locales/en/aiApiVerification.json"
import zhCN from "~/locales/zh-CN/aiApiVerification.json"
import {
  VERIFICATION_GENERATION_PART_TYPES,
  VERIFICATION_GENERATION_TOOL_STATES,
} from "~/services/verification/aiApiVerification/generationProgress"
import { getDefaultProbePrompt } from "~/services/verification/aiApiVerification/probes/probePrompts"
import { API_VERIFICATION_PROBE_IDS } from "~/services/verification/aiApiVerification/types"
import {
  AGENT_TEST_OUTCOMES,
  DRAWING_VERIFICATION_OUTCOMES,
  PELICAN_EXECUTION_MODES,
  PELICAN_TEST_PROMPT,
} from "~/services/verification/modelQuality/constants"
import type { PelicanTestResult } from "~/services/verification/modelQuality/pelican"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { createResourceTestI18n, testI18n } from "~~/tests/test-utils/i18n"

const { mockSanitizePelicanSvg } = vi.hoisted(() => ({
  mockSanitizePelicanSvg: vi.fn(),
}))

vi.mock("~/features/Verification/api/pelicanSvgSanitizer", () => ({
  sanitizePelicanSvg: (...args: unknown[]) => mockSanitizePelicanSvg(...args),
}))

const buildPelican = (
  overrides: Partial<PelicanTestResult> = {},
): PelicanTestResult => ({
  runAt: 0,
  latencyMs: 100,
  text: "<svg/>",
  svg: "<svg/>",
  analysis: {
    hasSvg: true,
    viewBox: "0 0 100 50",
    byteSize: 6,
    counts: {
      path: 1,
      circle: 1,
      ellipse: 0,
      rect: 0,
      polygon: 0,
      polyline: 0,
      line: 0,
      text: 0,
      group: 0,
    },
    shapeCount: 2,
    wheelClues: 1,
  },
  ...overrides,
})

const buildDrawingSummary = (
  overrides: Partial<
    NonNullable<VerificationToolsController["pelicanSummary"]>
  > = {},
): NonNullable<VerificationToolsController["pelicanSummary"]> => ({
  target: { kind: "profile-model", profileId: "profile", modelId: "model" },
  targetKey: "profile",
  apiType: "openai-compatible",
  modelId: "model",
  executionMode: PELICAN_EXECUTION_MODES.Reply,
  outcome: DRAWING_VERIFICATION_OUTCOMES.Generated,
  latencyMs: 20000,
  verifiedAt: 1000,
  steps: 0,
  calls: 0,
  files: 1,
  ...overrides,
})

const buildController = (
  overrides: Partial<VerificationToolsController> = {},
): VerificationToolsController => ({
  isRunning: false,
  canRunPelican: true,
  isPelicanRunning: false,
  pelicanStatus: VERIFICATION_TOOL_STATUSES.Idle,
  pelican: null,
  pelicanErrorMessage: null,
  pelicanExecutionMode: PELICAN_EXECUTION_MODES.Reply,
  setPelicanExecutionMode: vi.fn(),
  runPelican: vi.fn(),
  stopPelican: vi.fn(),
  promptIds: [
    API_VERIFICATION_PROBE_IDS.TextGeneration,
    API_VERIFICATION_PROBE_IDS.StructuredOutput,
  ],
  promptDraft: {},
  isPromptsDirty: false,
  isSavingPrompts: false,
  promptSaveError: null,
  promptOverrides: {},
  setPromptDraftValue: vi.fn(),
  resetPrompt: vi.fn(),
  resetAllPrompts: vi.fn(),
  savePrompts: vi.fn(),
  getDefaultPrompt: (probeId) =>
    probeId === "pelican"
      ? PELICAN_TEST_PROMPT
      : getDefaultProbePrompt(probeId),
  ...overrides,
})

const renderPanel = (
  controller: VerificationToolsController,
  showPelicanPreview = true,
) =>
  render(
    <I18nextProvider i18n={testI18n}>
      <VerificationToolsPanel
        controller={controller}
        showPelicanPreview={showPelicanPreview}
        sanitizePelicanSvg={
          showPelicanPreview ? mockSanitizePelicanSvg : undefined
        }
      />
    </I18nextProvider>,
  )

describe("VerificationToolsPanel", () => {
  beforeEach(async () => {
    mockSanitizePelicanSvg.mockReset()
    const sanitizer = await vi.importActual<
      typeof import("~/features/Verification/api/pelicanSvgSanitizer")
    >("~/features/Verification/api/pelicanSvgSanitizer")
    mockSanitizePelicanSvg.mockImplementation((svg: string) =>
      sanitizer.sanitizePelicanSvg(svg, async () => ({ default: DOMPurify })),
    )
  })

  it("keeps the save hint short with its scope available on demand", async () => {
    const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
    render(
      <I18nextProvider i18n={i18n}>
        <VerificationToolsPanel controller={buildController()} />
      </I18nextProvider>,
    )
    const hint = screen.getByText("Auto-save", { exact: true })
    expect(hint).toBeVisible()
    expect(hint).toHaveAccessibleDescription(
      "Auto-saved for this test across accounts and credentials.",
    )
  })
  it("labels a truncated drawing response as partial while retaining its SVG", () => {
    renderPanel(
      buildController({
        pelican: buildPelican({ responseComplete: false }),
        pelicanStatus: VERIFICATION_TOOL_STATUSES.Done,
        pelicanProgress: {
          text: "Partial explanation",
          reasoning: "",
          tools: [],
          step: 1,
          parts: [
            {
              id: "text",
              step: 0,
              type: VERIFICATION_GENERATION_PART_TYPES.Text,
              text: "Partial explanation",
            },
          ],
        },
      }),
    )
    expect(
      screen.getByText("aiApiVerification:verifyDialog.generation.partial"),
    ).toBeVisible()
    expect(screen.getByRole("log")).toHaveTextContent("Partial explanation")
  })
  it("retains the sent prompt when stopped before the first response block", () => {
    const row = (running: boolean) => (
      <I18nextProvider i18n={testI18n}>
        <VerificationProbeRow
          controller={buildController()}
          probeId={API_VERIFICATION_PROBE_IDS.TextGeneration}
          isRunning={running}
          startedAt={1}
          result={null}
          runButtonProps={{ children: "Run" }}
        />
      </I18nextProvider>
    )
    const view = render(row(true))
    view.rerender(row(false))
    expect(
      within(screen.getByRole("log")).getByRole("region", {
        name: "aiApiVerification:verifyDialog.tools.questionAnswer.runQuestion",
      }),
    ).toHaveTextContent("Reply with exactly: OK")
  })
  it("starts with the sent prompt, retains it after edits, and replaces it on retry", async () => {
    const stop = vi.fn()
    const row = (running: boolean, draft: string, startedAt = 1) => (
      <I18nextProvider i18n={testI18n}>
        <VerificationProbeRow
          controller={buildController({
            promptDraft: { "text-generation": draft },
          })}
          probeId={API_VERIFICATION_PROBE_IDS.TextGeneration}
          isRunning={running}
          startedAt={startedAt}
          progress={{ text: "Answer", reasoning: "", tools: [], step: 1 }}
          result={null}
          runButtonProps={{ onClick: stop, loading: running, children: "Run" }}
        />
      </I18nextProvider>
    )
    const view = render(row(true, "Sent prompt"))
    const question = within(screen.getByRole("log")).getByRole("region", {
      name: "aiApiVerification:verifyDialog.tools.questionAnswer.runQuestion",
    })
    expect(question).toHaveTextContent("Sent prompt")
    expect(screen.getByRole("textbox")).toBeDisabled()
    await userEvent.setup().click(
      within(document.querySelector("[data-verification-composer]")!).getByRole(
        "button",
        {
          name: "aiApiVerification:verifyDialog.tools.stop",
        },
      ),
    )
    expect(stop).toHaveBeenCalledOnce()
    view.rerender(row(false, "Next prompt"))
    expect(question).toHaveTextContent("Sent prompt")
    expect(question).not.toHaveTextContent("Next prompt")
    view.rerender(row(true, "Next prompt", 2))
    expect(
      within(screen.getByRole("log")).getByRole("region", {
        name: "aiApiVerification:verifyDialog.tools.questionAnswer.runQuestion",
      }),
    ).toHaveTextContent("Next prompt")
  })
  it("edits and sends a prompt from the detail pane while settings are closed", async () => {
    const user = userEvent.setup()
    const run = vi.fn()
    const controller = buildController()
    render(
      <I18nextProvider i18n={testI18n}>
        <VerificationTestSection tools={null}>
          <VerificationProbeRow
            controller={controller}
            probeId={API_VERIFICATION_PROBE_IDS.TextGeneration}
            result={null}
            runButtonProps={{ onClick: run, children: "Run" }}
          />
        </VerificationTestSection>
      </I18nextProvider>,
    )
    await user.click(
      screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.probes.text-generation",
      }),
    )
    const detail = document.querySelector("[data-verification-detail]")!
    const input = within(detail as HTMLElement).getByRole("textbox")
    expect(input).toBeVisible()
    fireEvent.change(input, {
      target: { value: "Reply with exactly: OK edited" },
    })
    expect(controller.setPromptDraftValue).toHaveBeenCalledWith(
      "text-generation",
      "Reply with exactly: OK edited",
    )
    await user.click(
      within(detail as HTMLElement).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    )
    expect(run).toHaveBeenCalledOnce()
  })
  it("keeps the inspected drawing process when the final artifact arrives", async () => {
    const user = userEvent.setup()
    const progress = {
      text: "Created",
      reasoning: "Inspect workspace",
      tools: [],
      step: 1,
      parts: [
        {
          id: "0",
          step: 1,
          type: VERIFICATION_GENERATION_PART_TYPES.Reasoning,
          text: "Inspect workspace",
        },
        {
          id: "1",
          step: 1,
          type: VERIFICATION_GENERATION_PART_TYPES.Tool,
          toolCallId: "a",
          name: "write_file",
          input: "{}",
          output: "true",
          state: VERIFICATION_GENERATION_TOOL_STATES.OutputAvailable,
        },
      ],
    }
    const panel = (running: boolean) => (
      <I18nextProvider i18n={testI18n}>
        <VerificationToolsPanel
          sanitizePelicanSvg={mockSanitizePelicanSvg}
          controller={buildController({
            isPelicanRunning: running,
            pelicanStartedAt: 1,
            pelicanProgress: progress,
            pelicanStatus: running
              ? VERIFICATION_TOOL_STATUSES.Running
              : VERIFICATION_TOOL_STATUSES.Done,
            pelican: running
              ? null
              : buildPelican({
                  svg: '<svg><circle cx="5" cy="5" r="2"/></svg>',
                  agent: {
                    steps: 1,
                    outcome: AGENT_TEST_OUTCOMES.Completed,
                    files: [],
                    calls: [],
                  },
                }),
          })}
        />
      </I18nextProvider>
    )
    const view = render(panel(true))
    await user.click(
      screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.generation.reasoning",
      }),
    )
    view.rerender(panel(false))
    expect(screen.getByText("Inspect workspace")).toBeVisible()
    expect(screen.getByText("write_file")).toBeVisible()
    expect(await screen.findByTestId("pelican-svg-preview")).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: "aiApiVerification:verifyDialog.tools.agent.calls",
      }),
    ).not.toBeInTheDocument()
  })

  it("previews a safe drawing without a declared viewBox", async () => {
    const i18n = await createResourceTestI18n(
      { "zh-CN": { aiApiVerification: zhCN } },
      "zh-CN",
    )
    render(
      <I18nextProvider i18n={i18n}>
        <VerificationToolsPanel
          sanitizePelicanSvg={mockSanitizePelicanSvg}
          controller={buildController({
            pelican: buildPelican({
              analysis: { ...buildPelican().analysis, viewBox: null },
            }),
          })}
        />
      </I18nextProvider>,
    )
    expect(await screen.findByTestId("pelican-svg-preview")).toBeVisible()
    expect(screen.getByTestId("pelican-result")).toHaveTextContent("viewBox -")
  })

  it("runs drawing from the inline hint only when allowed", async () => {
    const user = userEvent.setup()
    const runPelican = vi.fn()
    const i18n = await createResourceTestI18n(
      { "zh-CN": { aiApiVerification: zhCN } },
      "zh-CN",
    )
    const panel = (canRunPelican: boolean) => (
      <I18nextProvider i18n={i18n}>
        <VerificationToolsPanel
          controller={buildController({ canRunPelican, runPelican })}
        />
      </I18nextProvider>
    )
    const { rerender } = render(panel(false))
    const inlineRun = screen.getByTestId("probe-intro-run-button")
    expect(inlineRun).toBeDisabled()
    await user.click(inlineRun)
    expect(runPelican).not.toHaveBeenCalled()
    rerender(panel(true))
    await user.click(inlineRun)
    expect(runPelican).toHaveBeenCalledOnce()
  })

  it("explains a restored drawing summary and keeps the introduction available to run again", async () => {
    const user = userEvent.setup()
    const runPelican = vi.fn()
    const i18n = await createResourceTestI18n(
      { "zh-CN": { aiApiVerification: zhCN } },
      "zh-CN",
    )
    const controller = buildController({
      runPelican,
      pelicanSummary: buildDrawingSummary({
        verifiedAt: Date.now() - 86400000,
      }),
    })
    render(
      <I18nextProvider i18n={i18n}>
        <VerificationToolsPanel controller={controller} />
      </I18nextProvider>,
    )
    expect(
      screen.getByText(zhCN.verifyDialog.tools.pelican.description),
    ).toBeVisible()
    expect(
      within(
        document.querySelector(
          "[data-verification-introduction]",
        ) as HTMLElement,
      ).getByText(zhCN.verifyDialog.history.storage.drawing),
    ).toBeVisible()
    await user.click(screen.getByTestId("probe-intro-run-button"))
    expect(runPelican).toHaveBeenCalledOnce()
  })

  it.each([
    VERIFICATION_TOOL_STATUSES.Running,
    VERIFICATION_TOOL_STATUSES.Stopped,
    VERIFICATION_TOOL_STATUSES.Error,
  ])(
    "does not attach an old drawing timestamp to current state %s",
    (pelicanStatus) => {
      renderPanel(
        buildController({
          pelicanStatus,
          isPelicanRunning:
            pelicanStatus === VERIFICATION_TOOL_STATUSES.Running,
          pelicanSummary: buildDrawingSummary(),
        }),
      )
      expect(
        screen.getByTestId("pelican-history-summary").querySelector("time"),
      ).toBeNull()
    },
  )

  it.each(Object.values(VERIFICATION_TOOL_STATUSES))(
    "shows the drawing introduction only before a run, state %s",
    (pelicanStatus) => {
      renderPanel(
        buildController({
          pelicanStatus,
          isPelicanRunning:
            pelicanStatus === VERIFICATION_TOOL_STATUSES.Running,
        }),
      )
      const intro = screen.queryByText(
        "aiApiVerification:verifyDialog.intro.startHint",
      )
      if (pelicanStatus === VERIFICATION_TOOL_STATUSES.Idle) {
        expect(intro).toBeVisible()
        expect(
          screen.getByText(
            "aiApiVerification:verifyDialog.tools.pelican.description",
          ),
        ).toBeVisible()
      } else expect(intro).not.toBeInTheDocument()
    },
  )
  it.each([
    [VERIFICATION_TOOL_STATUSES.Running, "verifyDialog.actions.running"],
    [VERIFICATION_TOOL_STATUSES.Stopped, "verifyDialog.status.stopped"],
    [
      VERIFICATION_TOOL_STATUSES.Error,
      "verifyDialog.tools.pelican.outcomes.error",
    ],
  ] as const)(
    "shows the current drawing state %s instead of a prior outcome",
    (pelicanStatus, key) => {
      renderPanel(
        buildController({
          pelicanStatus,
          isPelicanRunning:
            pelicanStatus === VERIFICATION_TOOL_STATUSES.Running,
          pelican: buildPelican(),
        }),
      )
      expect(
        screen
          .getByText(`aiApiVerification:${key}`)
          .closest('[data-slot="badge"]'),
      ).toBeVisible()
      expect(
        screen.queryByText(
          "aiApiVerification:verifyDialog.tools.pelican.outcomes.generated",
        ),
      ).not.toBeInTheDocument()
    },
  )
  it("shows the drawing outcome and elapsed time even before history is available", () => {
    renderPanel(buildController({ pelican: buildPelican() }))
    expect(
      screen.getByRole("region", {
        name: "aiApiVerification:verifyDialog.tools.pelican.title",
      }),
    ).toBeVisible()
    const latency = screen.getByText("100ms")
    expect(latency.closest('[data-slot="badge"]')).toHaveTextContent(
      "aiApiVerification:verifyDialog.tools.pelican.outcomes.generated",
    )
  })
  it("offers an explicit agent opt-in and locks it while running", async () => {
    const user = userEvent.setup()
    const setPelicanExecutionMode = vi.fn()
    const { rerender } = renderPanel(
      buildController({ setPelicanExecutionMode }),
    )
    const toggle = screen.getByRole("switch", {
      name: "aiApiVerification:verifyDialog.tools.agent.label",
    })
    expect(toggle).not.toBeChecked()
    await user.click(toggle)
    expect(setPelicanExecutionMode).toHaveBeenCalledWith(
      PELICAN_EXECUTION_MODES.Agent,
    )
    rerender(
      <I18nextProvider i18n={testI18n}>
        <VerificationToolsPanel
          controller={buildController({
            pelicanExecutionMode: PELICAN_EXECUTION_MODES.Agent,
            setPelicanExecutionMode,
          })}
        />
      </I18nextProvider>,
    )
    expect(toggle).toBeChecked()
    await user.click(toggle)
    expect(setPelicanExecutionMode).toHaveBeenLastCalledWith(
      PELICAN_EXECUTION_MODES.Reply,
    )
    rerender(
      <I18nextProvider i18n={testI18n}>
        <VerificationToolsPanel
          controller={buildController({
            isPelicanRunning: true,
            pelicanExecutionMode: PELICAN_EXECUTION_MODES.Agent,
          })}
        />
      </I18nextProvider>,
    )
    expect(toggle).toBeDisabled()
  })

  it("shows restored drawing metadata with storage details on demand", async () => {
    const user = userEvent.setup()
    renderPanel(
      buildController({
        pelicanSummary: {
          target: {
            kind: "profile-model",
            profileId: "profile",
            modelId: "model",
          },
          targetKey: "profile",
          apiType: "openai-compatible",
          modelId: "model",
          verifiedAt: 1000,
          latencyMs: 500,
          outcome: DRAWING_VERIFICATION_OUTCOMES.Generated,
          executionMode: PELICAN_EXECUTION_MODES.Agent,
          steps: 3,
          calls: 2,
          files: 1,
        },
      }),
    )
    expect(screen.getByTestId("pelican-history-summary")).not.toHaveTextContent(
      "aiApiVerification:verifyDialog.tools.pelican.historyOnly",
    )
    expect(
      screen.getByText("aiApiVerification:verifyDialog.intro.startHint"),
    ).toBeVisible()
    const summary = screen.getByTestId("pelican-history-summary")
    const latency = within(summary).getByText("500ms")
    expect(latency.closest('[data-slot="badge"]')).toHaveTextContent(
      "aiApiVerification:verifyDialog.history.previousResult",
    )
    expect(latency.closest("button")).not.toBeNull()
    expect(summary.querySelector("time")).toHaveAttribute("title")
    const historyBadge = within(summary).getByRole("button", {
      name: /verifyDialog.history.previousResult/,
    })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    await user.hover(historyBadge)
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "aiApiVerification:verifyDialog.history.storage.drawing",
    )
    await user.keyboard("{Escape}")
    expect(screen.queryByTestId("pelican-svg-preview")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "aiApiVerification:verifyDialog.details.result",
      }),
    ).not.toBeInTheDocument()
  })

  it("shows the actual agent outcome, files and tool feedback", async () => {
    const user = userEvent.setup()
    renderPanel(
      buildController({
        pelican: buildPelican({
          agent: {
            steps: 8,
            outcome: AGENT_TEST_OUTCOMES.NoArtifact,
            files: [{ path: "pelican.svg", content: "<svg/>" }],
            calls: [
              {
                toolName: "execute_js",
                input: { code: "return 2" },
                output: { result: 2 },
              },
            ],
          },
        }),
      }),
    )
    expect(
      screen.getByText("aiApiVerification:verifyDialog.tools.agent.noArtifact"),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.tools.agent.calls",
      }),
    )
    expect(screen.getByText("execute_js")).toBeVisible()
    expect(screen.getByText(/return 2/)).toBeVisible()
    await user.click(
      screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.tools.agent.files",
      }),
    )
    expect(screen.getByRole("button", { name: "pelican.svg" })).toBeVisible()
  })

  it("shows the drawing test immediately without starting a model call", () => {
    const runPelican = vi.fn()
    renderPanel(buildController({ runPelican }))
    expect(
      screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.tools.pelican.run",
      }),
    ).toHaveTextContent("aiApiVerification:verifyDialog.actions.runOne")
    expect(
      screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.tools.pelican.run",
      }),
    ).toBeVisible()
    expect(
      screen.getByRole("switch", {
        name: "aiApiVerification:verifyDialog.tools.agent.label",
      }),
    ).toBeVisible()
    expect(runPelican).not.toHaveBeenCalled()
  })

  it("runs and stops the drawing test through the controller", async () => {
    const user = userEvent.setup()
    const runPelican = vi.fn()
    const stopPelican = vi.fn()
    renderPanel(buildController({ runPelican, stopPelican }))

    await user.click(
      screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.tools.pelican.run",
      }),
    )
    expect(runPelican).toHaveBeenCalledTimes(1)

    expect(stopPelican).not.toHaveBeenCalled()
  })

  it("shows a stop action while the drawing test runs", async () => {
    const user = userEvent.setup()
    const stopPelican = vi.fn()
    renderPanel(
      buildController({
        isRunning: true,
        isPelicanRunning: true,
        pelicanStatus: VERIFICATION_TOOL_STATUSES.Running,
        stopPelican,
      }),
    )

    await user.click(
      within(
        document.querySelector("[data-verification-composer]")! as HTMLElement,
      ).getByRole("button", {
        name: "aiApiVerification:verifyDialog.tools.stop",
      }),
    )
    expect(stopPelican).toHaveBeenCalledTimes(1)
  })

  it("reports a stopped drawing run without an error", async () => {
    const user = userEvent.setup()
    const setPelicanExecutionMode = vi.fn()
    renderPanel(
      buildController({
        pelicanStatus: VERIFICATION_TOOL_STATUSES.Stopped,
        setPelicanExecutionMode,
      }),
    )

    expect(
      screen.getByText("aiApiVerification:verifyDialog.tools.stopped"),
    ).toBeVisible()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()

    // The run is over, so the agent opt-in is usable again.
    await user.click(
      screen.getByRole("switch", {
        name: "aiApiVerification:verifyDialog.tools.agent.label",
      }),
    )
    expect(setPelicanExecutionMode).toHaveBeenCalledWith(
      PELICAN_EXECUTION_MODES.Agent,
    )
  })

  it("offers a recent run summary for a restored agent drawing", () => {
    renderPanel(
      buildController({
        pelican: buildPelican({
          agent: {
            steps: 2,
            outcome: AGENT_TEST_OUTCOMES.Completed,
            files: [{ path: "pelican.svg", content: "<svg/>" }],
            calls: [],
          },
        }),
      }),
    )

    expect(screen.getByTestId("agent-test-result")).toHaveTextContent(
      "aiApiVerification:verifyDialog.tools.agent.completed",
    )
  })

  it("disables the drawing test when the model cannot run it", () => {
    renderPanel(buildController({ canRunPelican: false }))

    expect(
      screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.tools.pelican.run",
      }),
    ).toBeDisabled()
  })

  it("renders a drawing with an allowed external image reference without a removal warning", async () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="https://example.com/x.png"/></svg>'
    renderPanel(
      buildController({
        pelicanStatus: VERIFICATION_TOOL_STATUSES.Done,
        pelican: buildPelican({ svg, text: svg }),
      }),
    )

    const preview = await screen.findByTestId("pelican-svg-preview")
    const previewSvg = decodeURIComponent(
      preview.getAttribute("src")!.split(",", 2)[1]!,
    )
    expect(previewSvg).toContain("<svg")
    expect(previewSvg).toContain('<image href="https://example.com/x.png"')
    expect(previewSvg).toContain('viewBox="0 0 10 10"')
    expect(
      screen.queryByText(
        "aiApiVerification:verifyDialog.tools.pelican.contentRemoved",
      ),
    ).not.toBeInTheDocument()
  })

  it("allows same-document gradient references in the preview", async () => {
    const svg =
      '<svg><defs><linearGradient id="sky"><stop offset="0"/></linearGradient></defs><rect fill="url(#sky)"/></svg>'
    renderPanel(
      buildController({
        pelicanStatus: VERIFICATION_TOOL_STATUSES.Done,
        pelican: buildPelican({ svg, text: svg }),
      }),
    )

    expect(await screen.findByTestId("pelican-svg-preview")).toBeVisible()
    expect(mockSanitizePelicanSvg).toHaveBeenCalledWith(svg)
  })

  it("does not render an image while the sanitizer is loading", () => {
    mockSanitizePelicanSvg.mockReturnValueOnce(new Promise(() => {}))
    renderPanel(buildController({ pelican: buildPelican() }))

    expect(screen.queryByTestId("pelican-svg-preview")).not.toBeInTheDocument()
  })

  it("does not load the sanitizer outside the options page preview", () => {
    renderPanel(buildController({ pelican: buildPelican() }), false)

    expect(mockSanitizePelicanSvg).not.toHaveBeenCalled()
    expect(screen.queryByTestId("pelican-svg-preview")).not.toBeInTheDocument()
  })

  it("explains an SVG image load failure instead of leaving a broken preview", async () => {
    renderPanel(buildController({ pelican: buildPelican() }))
    fireEvent.error(await screen.findByTestId("pelican-svg-preview"))
    expect(screen.getByRole("alert")).toHaveTextContent(
      "aiApiVerification:verifyDialog.tools.pelican.previewFailed",
    )
    expect(screen.queryByTestId("pelican-svg-preview")).not.toBeInTheDocument()
  })

  it("shows a preview failure when the sanitizer resource cannot load", async () => {
    mockSanitizePelicanSvg.mockRejectedValueOnce(
      new Error("Sanitizer module load failure"),
    )
    renderPanel(buildController({ pelican: buildPelican() }))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "aiApiVerification:verifyDialog.tools.pelican.previewFailed",
    )
    expect(screen.queryByTestId("pelican-svg-preview")).not.toBeInTheDocument()
  })

  it("shows a preview failure when sanitization produces no valid SVG", async () => {
    mockSanitizePelicanSvg.mockResolvedValueOnce(null)
    renderPanel(buildController({ pelican: buildPelican() }))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "aiApiVerification:verifyDialog.tools.pelican.previewFailed",
    )
    expect(screen.queryByTestId("pelican-svg-preview")).not.toBeInTheDocument()
  })

  it.each(["resolve", "reject"] as const)(
    "keeps the replacement drawing visible when an earlier sanitizer call settles (%s)",
    async (settlement) => {
      const first = createDeferred<null>()
      mockSanitizePelicanSvg.mockReturnValueOnce(first.promise)
      const { rerender } = renderPanel(
        buildController({ pelican: buildPelican() }),
      )
      const svg = "<svg><circle/></svg>"
      rerender(
        <I18nextProvider i18n={testI18n}>
          <VerificationToolsPanel
            controller={buildController({
              pelican: buildPelican({ svg, text: svg }),
            })}
            sanitizePelicanSvg={mockSanitizePelicanSvg}
          />
        </I18nextProvider>,
      )
      const preview = await screen.findByTestId("pelican-svg-preview")
      await act(async () => {
        if (settlement === "resolve") first.resolve(null)
        else first.reject(new Error("Earlier drawing failed"))
      })
      expect(preview).toBeVisible()
      expect(decodeURIComponent(preview.getAttribute("src")!)).toContain(
        "<circle",
      )
      expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    },
  )

  it.each([
    "<svg><script>alert(1)</script></svg>",
    '<svg onload="alert(1)"/>',
    "<svg><foreignObject><div/></foreignObject></svg>",
    '<svg><use href="https://example.com/x.svg#id"/></svg>',
  ])(
    "shows the removal warning and sanitized preview when sanitization removes %s",
    async (svg) => {
      renderPanel(
        buildController({
          pelicanStatus: VERIFICATION_TOOL_STATUSES.Done,
          pelican: buildPelican({ svg, text: svg }),
        }),
      )

      expect(await screen.findByRole("status")).toHaveTextContent(
        "aiApiVerification:verifyDialog.tools.pelican.contentRemoved",
      )
      expect(await screen.findByTestId("pelican-svg-preview")).toBeVisible()
    },
  )

  it("explains when the answer had no SVG", () => {
    renderPanel(
      buildController({
        pelicanStatus: VERIFICATION_TOOL_STATUSES.Done,
        pelican: buildPelican({
          svg: null,
          text: "no drawing",
          analysis: {
            ...buildPelican().analysis,
            hasSvg: false,
            shapeCount: 0,
            wheelClues: 0,
          },
        }),
      }),
    )

    expect(
      screen.getByText("aiApiVerification:verifyDialog.tools.pelican.noSvg"),
    ).toBeInTheDocument()
  })

  it("surfaces a failed request with its sanitized message", () => {
    renderPanel(
      buildController({
        pelicanStatus: VERIFICATION_TOOL_STATUSES.Error,
        pelicanErrorMessage: "HTTP 401: unauthorized",
      }),
    )

    expect(
      screen.getByText(
        "aiApiVerification:verifyDialog.tools.errors.unexpected",
        { exact: false },
      ),
    ).toBeInTheDocument()
  })

  it("renders the drawing prompt editor and reports edits to the controller", async () => {
    const user = userEvent.setup()
    const setPromptDraftValue = vi.fn()
    renderPanel(
      buildController({
        promptDraft: { pelican: "Draw a custom bird" },
        setPromptDraftValue,
      }),
    )

    const settings = screen.getByRole("group", {
      name: "aiApiVerification:verifyDialog.tools.settingsTitle",
    })
    expect(
      within(settings).getByRole("heading", {
        name: "aiApiVerification:verifyDialog.tools.settingsTitle",
      }),
    ).toBeVisible()
    expect(within(settings).getByRole("switch")).toBeVisible()
    const textarea = screen.getByRole("textbox", {
      name: "aiApiVerification:verifyDialog.tools.prompts.editorLabel",
    })
    expect(textarea).toHaveValue("Draw a custom bird")

    await user.type(textarea, "!")
    expect(setPromptDraftValue).toHaveBeenCalledWith(
      "pelican",
      "Draw a custom bird!",
    )
  })

  it("resets the custom pelican prompt", async () => {
    const user = userEvent.setup()
    const resetPrompt = vi.fn()
    renderPanel(
      buildController({
        promptDraft: { pelican: "Custom" },
        resetPrompt,
      }),
    )

    const resetBtn = screen.getByRole("button", {
      name: "aiApiVerification:verifyDialog.tools.prompts.resetOne",
    })
    await user.click(resetBtn)
    expect(resetPrompt).toHaveBeenCalledWith("pelican")
  })

  it("keeps unrelated probe editors out of the drawing section", () => {
    renderPanel(buildController())
    expect(
      screen.queryByTestId("verification-prompt-text-generation"),
    ).not.toBeInTheDocument()
  })
})

const renderPrompt = (
  controller: VerificationToolsController,
  expanded = true,
) => {
  const result = render(
    <I18nextProvider i18n={testI18n}>
      <VerificationProbeDetails
        controller={controller}
        probeId={API_VERIFICATION_PROBE_IDS.TextGeneration}
      />
    </I18nextProvider>,
  )
  const disclosure = screen.queryByRole("button", {
    name: "aiApiVerification:verifyDialog.tools.prompts.editorLabel",
  })
  if (expanded && disclosure) fireEvent.click(disclosure)
  return result
}
describe("VerificationPromptEditor", () => {
  it("keeps a focused composer mounted when results arrive", async () => {
    const user = userEvent.setup()
    const controller = buildController()
    const editor = (result?: string) => (
      <I18nextProvider i18n={testI18n}>
        <VerificationProbeDetails
          controller={controller}
          probeId={API_VERIFICATION_PROBE_IDS.TextGeneration}
          result={result ? { summary: "Completed", output: result } : null}
        />
      </I18nextProvider>
    )
    const { rerender } = render(editor())
    const input = screen.getByRole("textbox")
    await user.click(input)
    rerender(editor("Result"))
    expect(screen.getByRole("textbox")).toBe(input)
    expect(input).toBeVisible()
    expect(input).toHaveFocus()
  })

  it("keeps structured raw output in request details until requested", async () => {
    const user = userEvent.setup()
    render(
      <I18nextProvider i18n={testI18n}>
        <VerificationProbeDetails
          result={{
            summary: "Completed",
            input: { model: "test" },
            output: { answer: "raw evidence" },
          }}
        />
      </I18nextProvider>,
    )
    const output = screen.getByRole("button", {
      name: "aiApiVerification:verifyDialog.generation.requestDetails",
    })
    expect(output).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByText(/raw evidence/)).not.toBeInTheDocument()
    await user.click(output)
    expect(screen.getByText(/raw evidence/)).toBeVisible()
  })

  it("shows the default prompt directly without opening settings", () => {
    renderPrompt(buildController(), false)
    expect(screen.getByRole("textbox")).toHaveValue("Reply with exactly: OK")
    expect(
      screen.queryByRole("button", {
        name: "aiApiVerification:verifyDialog.tools.prompts.editorLabel",
      }),
    ).not.toBeInTheDocument()
  })
  it("shows the saved prompt after expanding its editor", () => {
    renderPrompt(buildController())
    expect(screen.getByRole("textbox")).toHaveValue("Reply with exactly: OK")
    expect(
      screen.queryByRole("button", {
        name: "aiApiVerification:verifyDialog.tools.prompts.edit",
      }),
    ).not.toBeInTheDocument()
  })

  it("offers an icon reset without a custom badge", async () => {
    const user = userEvent.setup()
    const resetPrompt = vi.fn()
    renderPrompt(
      buildController({
        promptDraft: {
          [API_VERIFICATION_PROBE_IDS.TextGeneration]: "Say YES",
        },
        resetPrompt,
      }),
    )

    const row = screen.getByTestId(
      `verification-prompt-${API_VERIFICATION_PROBE_IDS.TextGeneration}`,
    )
    expect(row).not.toHaveTextContent(
      "aiApiVerification:verifyDialog.tools.prompts.customBadge",
    )
    expect(within(row).getByRole("textbox")).toHaveValue("Say YES")

    const reset = within(row).getByRole("button", {
      name: "aiApiVerification:verifyDialog.tools.prompts.resetOne",
    })
    expect(reset).toHaveTextContent("")
    expect(reset).toHaveAttribute(
      "title",
      "aiApiVerification:verifyDialog.tools.prompts.resetOne",
    )
    await user.click(reset)

    expect(resetPrompt).toHaveBeenCalledWith(
      API_VERIFICATION_PROBE_IDS.TextGeneration,
    )
  })

  it("reports edits to the controller as they are typed", async () => {
    const user = userEvent.setup()
    const setPromptDraftValue = vi.fn()
    renderPrompt(buildController({ setPromptDraftValue }))

    const row = screen.getByTestId(
      `verification-prompt-${API_VERIFICATION_PROBE_IDS.TextGeneration}`,
    )
    await user.type(within(row).getByRole("textbox"), "A")

    expect(setPromptDraftValue).toHaveBeenCalledWith(
      API_VERIFICATION_PROBE_IDS.TextGeneration,
      "Reply with exactly: OKA",
    )
  })

  it("renders the prompt editor textbox without a redundant manual save button", () => {
    renderPrompt(buildController())

    expect(
      screen.queryByRole("button", {
        name: "aiApiVerification:verifyDialog.tools.prompts.save",
      }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole("textbox")).toBeInTheDocument()
  })

  it("shows the reset button when custom and calls resetPrompt", async () => {
    const user = userEvent.setup()
    const resetPrompt = vi.fn()
    renderPrompt(
      buildController({
        promptDraft: { [API_VERIFICATION_PROBE_IDS.TextGeneration]: "Edited" },
        resetPrompt,
      }),
    )

    const reset = screen.getByRole("button", {
      name: "aiApiVerification:verifyDialog.tools.prompts.resetOne",
    })
    expect(reset).toBeEnabled()
    await user.click(reset)

    expect(resetPrompt).toHaveBeenCalledWith(
      API_VERIFICATION_PROBE_IDS.TextGeneration,
    )
  })

  it("keeps the reset action out while a save is in flight", () => {
    renderPrompt(
      buildController({
        promptDraft: { [API_VERIFICATION_PROBE_IDS.TextGeneration]: "Edited" },
        isSavingPrompts: true,
      }),
    )

    expect(
      screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.tools.prompts.resetOne",
      }),
    ).toBeDisabled()
  })

  it("re-fits the editor when the textarea is resized", () => {
    const observations: Array<() => void> = []
    const disconnect = vi.fn()
    class RecordingResizeObserver {
      constructor(callback: () => void) {
        observations.push(callback)
      }
      observe() {}
      unobserve() {}
      disconnect = disconnect
    }
    vi.stubGlobal("ResizeObserver", RecordingResizeObserver)

    const { unmount } = renderPrompt(buildController())
    const textarea = screen.getByRole("textbox", {
      name: "aiApiVerification:verifyDialog.tools.prompts.editorLabel",
    }) as HTMLTextAreaElement
    expect(observations).toHaveLength(1)

    // jsdom reports zero measurements, so give the element real ones to stand in
    // for a viewport change and for the content that has to fit inside it.
    let clientWidth = 120
    let scrollHeight = 40
    Object.defineProperty(textarea, "clientWidth", {
      configurable: true,
      get: () => clientWidth,
    })
    Object.defineProperty(textarea, "scrollHeight", {
      configurable: true,
      get: () => scrollHeight,
    })

    observations[0]!()
    expect(textarea.style.height).toBe("40px")

    // A resize that leaves the width alone must not re-measure the content.
    scrollHeight = 99
    observations[0]!()
    expect(textarea.style.height).toBe("40px")

    clientWidth = 200
    scrollHeight = 64
    observations[0]!()
    expect(textarea.style.height).toBe("64px")

    unmount()
    expect(disconnect).toHaveBeenCalled()

    vi.unstubAllGlobals()
  })

  it("shows a saving indicator when prompt is persisting", () => {
    renderPrompt(
      buildController({
        isSavingPrompts: true,
      }),
    )
    expect(screen.getByRole("status")).toBeInTheDocument()
  })

  it("does not offer an editor for a test without an editable prompt", () => {
    renderPrompt(buildController({ promptIds: [] }))
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })

  it("shows a save failure without losing the draft", async () => {
    renderPrompt(
      buildController({
        isPromptsDirty: true,
        promptDraft: {
          [API_VERIFICATION_PROBE_IDS.TextGeneration]: "Edited draft",
        },
        promptSaveError: "storage locked",
      }),
    )

    expect(
      screen.getByText(
        "aiApiVerification:verifyDialog.tools.prompts.saveFailed",
        {
          exact: false,
        },
      ),
    ).toBeInTheDocument()
  })
})

describe("restored verification details", () => {
  it("keeps request details keyboard-accessible without hiding the answer", async () => {
    const user = userEvent.setup()
    render(
      <I18nextProvider i18n={testI18n}>
        <VerificationProbeDetails
          result={{ summary: "Completed", output: "OK" }}
        />
      </I18nextProvider>,
    )
    const trigger = screen.getByRole("button", {
      name: "aiApiVerification:verifyDialog.generation.requestDetails",
    })
    trigger.focus()
    await user.keyboard("{Enter}")
    expect(trigger).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByRole("region", {
        name: "aiApiVerification:verifyDialog.details.result",
      }),
    ).toHaveTextContent("Completed")
    await user.keyboard("{Enter}")
    expect(trigger).toHaveAttribute("aria-expanded", "false")
    expect(trigger).toHaveFocus()
    expect(screen.getByText("OK")).toBeVisible()
  })

  it("does not offer execution details for a persisted summary without input or output", () => {
    render(
      <I18nextProvider i18n={testI18n}>
        <VerificationProbeDetails
          controller={buildController()}
          probeId={API_VERIFICATION_PROBE_IDS.TextGeneration}
          result={{ summary: "Previously passed" }}
        />
      </I18nextProvider>,
    )
    expect(
      screen.queryByRole("button", {
        name: "aiApiVerification:verifyDialog.details.result",
      }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole("region")).toHaveTextContent("Previously passed")
    expect(screen.getByRole("textbox")).toHaveValue("Reply with exactly: OK")
    expect(screen.queryByRole("log")).not.toBeInTheDocument()
  })
})
