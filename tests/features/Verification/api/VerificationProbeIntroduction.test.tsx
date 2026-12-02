import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"

import { VerificationProbeIntroduction } from "~/features/Verification/api/VerificationProbeIntroduction"
import type { VerificationTestId } from "~/features/Verification/api/VerificationTestLabel"
import en from "~/locales/en/aiApiVerification.json"
import zhCN from "~/locales/zh-CN/aiApiVerification.json"
import { API_VERIFICATION_PROBE_IDS } from "~/services/verification/aiApiVerification"
import { PELICAN_PROMPT_ID } from "~/services/verification/modelQuality/constants"
import { CONTEXT_CAPACITY_TEST_ID } from "~/services/verification/modelQuality/contextCapacityConstants"
import { NEEDLE_TEST_ID } from "~/services/verification/modelQuality/needleConstants"
import { QUESTION_ANSWER_TEST_ID } from "~/services/verification/modelQuality/questionAnswerConstants"
import { createResourceTestI18n, testI18n } from "~~/tests/test-utils/i18n"

describe("VerificationProbeIntroduction", () => {
  const descriptions: [VerificationTestId, string][] = [
    ...Object.values(API_VERIFICATION_PROBE_IDS).map(
      (id): [VerificationTestId, string] => [
        id,
        zhCN.verifyDialog.intro.probes[id],
      ],
    ),
    [PELICAN_PROMPT_ID, zhCN.verifyDialog.tools.pelican.description],
    [CONTEXT_CAPACITY_TEST_ID, zhCN.verifyDialog.tools.context.hint],
    [NEEDLE_TEST_ID, zhCN.verifyDialog.tools.needle.description],
    [
      QUESTION_ANSWER_TEST_ID,
      zhCN.verifyDialog.tools.questionAnswer.description,
    ],
  ]

  it.each(descriptions)(
    "shows the localized description for %s",
    async (probeId, description) => {
      const i18n = await createResourceTestI18n(
        { "zh-CN": { aiApiVerification: zhCN } },
        "zh-CN",
      )
      render(
        <I18nextProvider i18n={i18n}>
          <VerificationProbeIntroduction
            probeId={probeId}
            title="Test"
            onRun={vi.fn()}
          />
        </I18nextProvider>,
      )
      expect(screen.getByText(description)).toBeInTheDocument()
    },
  )

  it("updates the description when language and selected probe change", async () => {
    const i18n = await createResourceTestI18n(
      { "zh-CN": { aiApiVerification: zhCN }, en: { aiApiVerification: en } },
      "zh-CN",
    )
    const introduction = (probeId: VerificationTestId) => (
      <I18nextProvider i18n={i18n}>
        <VerificationProbeIntroduction
          probeId={probeId}
          title="Test"
          onRun={vi.fn()}
        />
      </I18nextProvider>
    )
    const { rerender } = render(introduction(API_VERIFICATION_PROBE_IDS.Models))
    expect(
      screen.getByText(zhCN.verifyDialog.intro.probes.models),
    ).toBeInTheDocument()
    await act(() => i18n.changeLanguage("en"))
    expect(
      screen.getByText(en.verifyDialog.intro.probes.models),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(zhCN.verifyDialog.intro.probes.models),
    ).not.toBeInTheDocument()
    rerender(introduction(NEEDLE_TEST_ID))
    expect(
      screen.getByText(en.verifyDialog.tools.needle.description),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(en.verifyDialog.intro.probes.models),
    ).not.toBeInTheDocument()
  })

  it("renders visual icon badge, title, and handles missing translations gracefully", () => {
    render(
      <I18nextProvider i18n={testI18n}>
        <VerificationProbeIntroduction
          probeId={API_VERIFICATION_PROBE_IDS.Models}
          title="模型列表"
          onRun={vi.fn()}
        />
      </I18nextProvider>,
    )

    expect(screen.getByTestId("probe-intro-icon")).toBeInTheDocument()
    expect(
      screen.getByRole("heading", { name: "模型列表" }),
    ).toBeInTheDocument()
    expect(
      screen.getByText("aiApiVerification:verifyDialog.intro.probes.models"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("aiApiVerification:verifyDialog.intro.startHint"),
    ).toBeInTheDocument()
  })

  it("renders visual icon badge, title, description, and interactive run button with resources", async () => {
    const user = userEvent.setup()
    const handleRun = vi.fn()
    const i18n = await createResourceTestI18n(
      { "zh-CN": { aiApiVerification: zhCN } },
      "zh-CN",
    )

    render(
      <I18nextProvider i18n={i18n}>
        <VerificationProbeIntroduction
          probeId={API_VERIFICATION_PROBE_IDS.Models}
          title="模型列表"
          onRun={handleRun}
        />
      </I18nextProvider>,
    )

    expect(screen.getByTestId("probe-intro-icon")).toBeInTheDocument()
    expect(
      screen.getByRole("heading", { name: "模型列表" }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(zhCN.verifyDialog.intro.probes.models),
    ).toBeInTheDocument()

    const runButton = screen.getByRole("button", { name: "运行" })
    expect(runButton).toBeEnabled()
    expect(runButton).toHaveAttribute("data-testid", "probe-intro-run-button")
    await user.click(runButton)
    expect(handleRun).toHaveBeenCalledOnce()
  })

  it("disables the run action when disabled is true", async () => {
    const handleRun = vi.fn()
    const i18n = await createResourceTestI18n(
      { "zh-CN": { aiApiVerification: zhCN } },
      "zh-CN",
    )

    render(
      <I18nextProvider i18n={i18n}>
        <VerificationProbeIntroduction
          probeId={API_VERIFICATION_PROBE_IDS.Models}
          title="模型列表"
          onRun={handleRun}
          disabled
        />
      </I18nextProvider>,
    )

    const runButton = screen.getByRole("button", { name: "运行" })
    expect(runButton).toBeDisabled()
  })
})
