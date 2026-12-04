import { writeFileSync } from "node:fs"
import userEvent from "@testing-library/user-event"
import { afterAll, describe, expect, it, vi } from "vitest"

import { CCSwitchExportDialog } from "~/features/CredentialExport/CCSwitchExportDialog"
import { CC_SWITCH_EXPORT_TEST_IDS } from "~/features/CredentialExport/CCSwitchExportDialog.testIds"
import { createAccountExportSource } from "~~/tests/test-utils/credentialExportSources"
import { render, screen, waitFor } from "~~/tests/test-utils/render"

vi.mock("~/services/aiApi/openaiCompatible", () => ({
  discoverOpenAICompatibleModels: async () => ({
    models: [{ id: "claude-sonnet-test" }],
    resolvedBaseUrl: "https://relay.test/proxy/v1",
  }),
}))

const captures: { app: string; url: string }[] = []
afterAll(() => {
  if (process.env.CCSWITCH_LINK_PROBE_OUTPUT)
    writeFileSync(
      process.env.CCSWITCH_LINK_PROBE_OUTPUT,
      JSON.stringify(captures, null, 2),
    )
})

describe("CC Switch export links from the dialog", () => {
  it.each([
    ["claude", "claude", "anthropic", "https://anthropic.test/proxy"],
    [
      "claude-desktop",
      "claudeDesktop",
      "anthropic",
      "https://anthropic.test/proxy",
    ],
    ["codex", "codex", "openai_responses", "https://relay.test/proxy/v1"],
    ["gemini", "gemini", "gemini_native", "https://relay.test/proxy"],
    ["agy", "agy", "gemini_native", "https://relay.test/proxy"],
    ["pi", "pi", "openai_chat", "https://relay.test/proxy/v1"],
    ["mcode", "mcode", "openai_chat", "https://relay.test/proxy/v1"],
    ["kimi", "kimi", "openai_chat", "https://relay.test/proxy/v1"],
    ["dsh", "dsh", "openai_chat", "https://relay.test/proxy/v1"],
    ["omp", "omp", "openai_chat", "https://relay.test/proxy/v1"],
    [
      "grokbuild",
      "grokbuild",
      "openai_responses",
      "https://relay.test/proxy/v1",
    ],
    ["hermes", "hermes", "openai_chat", "https://relay.test/proxy/v1"],
    ["opencode", "opencode", "openai_chat", "https://relay.test/proxy/v1"],
    ["openclaw", "openclaw", "openai_chat", "https://relay.test/proxy/v1"],
  ])(
    "generates a provider link for %s",
    async (app, label, apiFormat, endpoint) => {
      const openSpy = vi.spyOn(window, "open").mockImplementation(() => null)
      const onClose = vi.fn()
      const user = userEvent.setup()
      const source = {
        ...createAccountExportSource(
          {
            id: "probe",
            name: "Example",
            baseUrl: "https://relay.test/proxy/v1",
          },
          { key: "sk-fake+&=测试" },
        ),
        anthropicBaseUrl: "https://anthropic.test/proxy/v1",
      }
      // Account export normalizes the OpenAI-compatible mount before the dialog.
      expect(source.baseUrl).toBe("https://relay.test/proxy")
      render(<CCSwitchExportDialog isOpen onClose={onClose} source={source} />)
      await user.click(
        await screen.findByLabelText("exportTools:provider.fields.app"),
      )
      await user.click(
        await screen.findByRole("option", {
          name: `exportTools:ccswitch.appOptions.${label}`,
        }),
      )
      const formatTestIds: Record<string, string> = {
        openai_chat: CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChat,
        openai_responses: CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIResponses,
      }
      if (formatTestIds[apiFormat]) {
        await user.click(
          await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatSelect),
        )
        await user.click(await screen.findByTestId(formatTestIds[apiFormat]))
      }
      const picker = screen.getByLabelText("exportTools:ccswitch.fields.model")
      await waitFor(() => expect(picker).not.toBeDisabled())
      await user.click(picker)
      await user.click(
        await screen.findByRole("option", { name: "claude-sonnet-test" }),
      )
      await user.click(
        screen.getByRole("button", { name: "common:actions.export" }),
      )
      await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1))
      const url = String(openSpy.mock.calls[0]?.[0])
      const parsed = new URL(url)
      expect(parsed.protocol).toBe("ccswitch:")
      expect(parsed.host).toBe("v1")
      expect(parsed.pathname).toBe("/import")
      expect(Object.fromEntries(parsed.searchParams)).toMatchObject({
        resource: "provider",
        app,
        apiFormat,
        endpoint,
        apiKey: "sk-fake+&=测试",
        model: "claude-sonnet-test",
      })
      expect(onClose).toHaveBeenCalledOnce()
      captures.push({ app, url })
      openSpy.mockRestore()
    },
  )
})
