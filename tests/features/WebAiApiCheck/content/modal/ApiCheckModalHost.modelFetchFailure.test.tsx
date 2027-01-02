import "./apiCheckModalHostMocks"

import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { WEB_AI_API_CHECK_TEST_IDS } from "~/features/WebAiApiCheck/content/testIds"
import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "~/services/verification/webAiApiCheck/messaging"

import {
  openModal,
  setupApiCheckModalHostTest,
} from "./apiCheckModalHostTestSupport"

describe("web model lookup failure recovery", () => {
  setupApiCheckModalHostTest()

  async function openFailedLookup() {
    const lookup = vi
      .fn()
      .mockResolvedValue({ success: false, error: "Invalid token" })
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
      type === WebAiApiCheckMessageTypes.FetchModels
        ? lookup()
        : { success: false },
    )
    await openModal({
      sourceText:
        "base_url=https://relay.example.invalid/v1\napi_key=sk-fixture",
    })
    await screen.findByText("Invalid token")
    return lookup
  }

  it("retries from the closed failure and keeps manual entry available", async () => {
    const user = userEvent.setup()
    const lookup = await openFailedLookup()
    const model = screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId)
    expect(model).toHaveAttribute("aria-expanded", "false")
    const count = lookup.mock.calls.length
    await user.click(
      screen.getByRole("button", { name: "common:actions.retry" }),
    )
    await waitFor(() => expect(lookup).toHaveBeenCalledTimes(count + 1))
    await screen.findByText("Invalid token")
    await user.click(model)
    await user.type(
      screen.getByPlaceholderText("ui:searchableSelect.searchPlaceholder"),
      "manual-model",
    )
    await user.click(
      screen.getByRole("option", { name: /ui:searchableSelect.useValue/ }),
    )
    expect(model).toHaveTextContent("manual-model")
    expect(screen.getByText("Invalid token")).toBeVisible()
    expect(
      screen.getByRole("button", { name: "common:actions.retry" }),
    ).toBeVisible()
  })

  it("retains the previous protocol model action alongside the diagnostic", async () => {
    const user = userEvent.setup()
    await openFailedLookup()
    const protocol = screen.getByRole("combobox", {
      name: "webAiApiCheck:modal.fields.apiType",
    })
    const model = screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId)
    const config = within(screen.getByTestId("verification-config"))
    await user.click(model)
    await user.type(
      screen.getByPlaceholderText("ui:searchableSelect.searchPlaceholder"),
      "previous-openai-model",
    )
    await user.click(
      screen.getByRole("option", { name: /ui:searchableSelect.useValue/ }),
    )
    await user.click(protocol)
    await user.click(screen.getByRole("option", { name: "Anthropic" }))
    await screen.findByText("Invalid token")
    await user.click(model)
    await user.type(
      screen.getByPlaceholderText("ui:searchableSelect.searchPlaceholder"),
      "claude-manual",
    )
    await user.click(
      screen.getByRole("option", { name: /ui:searchableSelect.useValue/ }),
    )
    await user.click(protocol)
    await user.click(screen.getByRole("option", { name: "OpenAI-compatible" }))
    await screen.findByText("Invalid token")
    expect(model).toHaveTextContent("claude-manual")
    expect(
      config.getByRole("button", {
        name: "previous-openai-model",
      }),
    ).toBeVisible()
    const remembered = config.getByRole("button", {
      name: "previous-openai-model",
    })
    await user.click(remembered)
    expect(model).toHaveTextContent("previous-openai-model")
    expect(
      config.queryByRole("button", {
        name: "previous-openai-model",
      }),
    ).not.toBeInTheDocument()
  })
})
