import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  ModelCapabilityBadges,
  ModelCapabilityPopover,
} from "~/features/ModelList/presentation/ModelItem/ModelCapabilityBadges"

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>()

  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string) => key,
    }),
  }
})

describe("ModelCapabilityBadges", () => {
  it("does not render groups when the model has no displayable capabilities", () => {
    const { container } = render(
      <ModelCapabilityBadges
        modelMetadata={{
          id: "example/text-only",
          name: "Text Only",
          provider_id: "example",
          modalities: {
            input: ["text"],
            output: ["text"],
          },
        }}
      />,
    )

    expect(container).toBeEmptyDOMElement()
    expect(
      screen.queryByText("modelCapabilityFilter.groups.input"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("modelCapabilityFilter.groups.output"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("modelCapabilityFilter.groups.capabilities"),
    ).not.toBeInTheDocument()
  })

  it("skips empty capability groups while rendering populated groups", () => {
    render(
      <ModelCapabilityBadges
        modelMetadata={{
          id: "example/image-input",
          name: "Image Input",
          provider_id: "example",
          modalities: {
            input: ["text", "image"],
            output: ["text"],
          },
        }}
      />,
    )

    expect(
      screen.getByText("modelCapabilityFilter.groups.input"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("modelCapabilityFilter.groups.output"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("modelCapabilityFilter.groups.capabilities"),
    ).not.toBeInTheDocument()
  })

  it("renders granular model capability badges with explanations", () => {
    render(
      <ModelCapabilityBadges
        modelMetadata={{
          id: "openai/gpt-image-1",
          name: "GPT Image 1",
          provider_id: "openai",
          capabilities: {
            reasoning: true,
            toolCall: true,
            structuredOutput: true,
          },
          modalities: {
            input: ["text", "image", "audio", "video", "pdf"],
            output: ["text", "image", "audio", "video"],
          },
        }}
      />,
    )

    expect(
      screen.getByText("modelCapabilityFilter.groups.input"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("modelCapabilityFilter.groups.output"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("modelCapabilityFilter.groups.capabilities"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("modelCapabilityFilter.options.imageInput"),
    ).toHaveAttribute(
      "title",
      "modelCapabilityFilter.options.imageInput: modelCapabilityFilter.descriptions.imageInput",
    )
    expect(
      screen.getByText("modelCapabilityFilter.options.imageOutput"),
    ).toHaveAttribute(
      "title",
      "modelCapabilityFilter.options.imageOutput: modelCapabilityFilter.descriptions.imageOutput",
    )
    expect(
      screen.getByText("modelCapabilityFilter.options.audioInput"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("modelCapabilityFilter.options.audioOutput"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("modelCapabilityFilter.options.videoInput"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("modelCapabilityFilter.options.videoOutput"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("modelCapabilityFilter.options.pdf"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("modelCapabilityFilter.options.reasoning"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("modelCapabilityFilter.options.toolCall"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("modelCapabilityFilter.options.structuredOutput"),
    ).toBeInTheDocument()
  })
})

describe("ModelCapabilityPopover", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("previews capabilities on hover after delay and pins on click", async () => {
    vi.useFakeTimers()

    render(
      <ModelCapabilityPopover
        modelMetadata={{
          id: "openai/gpt-4o",
          name: "GPT-4o",
          provider_id: "openai",
          capabilities: { reasoning: true },
          modalities: { input: ["text", "image"], output: ["text"] },
        }}
      />,
    )

    const trigger = screen.getByRole("button", {
      name: "modelCapabilityFilter.label",
    })

    expect(trigger).not.toHaveAttribute("data-base-ui-tooltip-trigger")
    expect(trigger).not.toHaveAttribute("title")

    fireEvent.pointerEnter(trigger)
    expect(
      screen.queryByText("modelCapabilityFilter.options.imageInput"),
    ).not.toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(150)
    })

    expect(
      screen.getByText("modelCapabilityFilter.options.imageInput"),
    ).toBeVisible()

    vi.useRealTimers()
    const user = userEvent.setup()
    await user.click(trigger)
    expect(
      screen.getByText("modelCapabilityFilter.options.reasoning"),
    ).toBeVisible()
    await user.keyboard("{Escape}")
    expect(
      screen.queryByText("modelCapabilityFilter.options.imageInput"),
    ).not.toBeInTheDocument()
  })
})
