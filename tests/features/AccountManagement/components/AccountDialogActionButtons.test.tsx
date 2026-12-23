import userEvent from "@testing-library/user-event"
import type { ComponentProps } from "react"
import { describe, expect, it, vi } from "vitest"

import { DIALOG_MODES } from "~/constants/dialogModes"
import ActionButtons from "~/features/AccountManagement/components/AccountDialog/ActionButtons"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { ACCOUNT_POST_SAVE_WORKFLOW_STEPS } from "~/services/accounts/accountPostSaveWorkflow"
import { render, screen } from "~~/tests/test-utils/render"

describe("AccountDialog ActionButtons", () => {
  const createProps = (): ComponentProps<typeof ActionButtons> => ({
    mode: DIALOG_MODES.ADD,
    url: "https://api.example.com",
    phase: "account-form",
    formSource: "manual",
    isDetecting: false,
    isSaving: false,
    isFormValid: true,
    onAutoDetect: vi.fn(),
    onShowManualForm: vi.fn(),
    onClose: vi.fn(),
    onAutoConfig: vi.fn().mockResolvedValue(undefined),
    isAutoConfiguring: false,
    accountPostSaveWorkflowStep: ACCOUNT_POST_SAVE_WORKFLOW_STEPS.Idle,
    formId: "account-form",
  })

  it("offers one credential detection action when editing an unverified account", async () => {
    const user = userEvent.setup()
    const props = {
      ...createProps(),
      mode: DIALOG_MODES.EDIT,
      detectFromCredential: true,
      formSource: "existing-account" as const,
    }
    render(
      <ActionButtons
        {...props}
        autoDetectPresentation={{
          idleLabel: "Verify credentials",
          pendingLabel: "Verifying",
          reDetectLabel: "Verify credentials",
        }}
      />,
    )
    const buttons = await screen.findAllByRole("button", {
      name: "Verify credentials",
    })
    expect(buttons).toHaveLength(1)
    await user.click(buttons[0]!)
    expect(props.onAutoDetect).toHaveBeenCalledOnce()
  })

  it("shows the pre-form auto-detect layout in add mode and disables it without a URL", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.url = "   "
    props.phase = "site-input"

    render(<ActionButtons {...props} />)

    const autoDetectButton = await screen.findByRole("button", {
      name: "accountDialog:mode.autoDetect",
    })
    const manualAddButton = await screen.findByRole("button", {
      name: "accountDialog:mode.manualAdd",
    })

    expect(autoDetectButton).toBeDisabled()
    expect(manualAddButton).toBeDisabled()
    expect(screen.getAllByRole("button")).toEqual([
      autoDetectButton,
      manualAddButton,
    ])
    expect(
      screen.queryByRole("button", { name: "common:actions.cancel" }),
    ).not.toBeInTheDocument()

    await user.click(autoDetectButton)
    await user.click(manualAddButton)

    expect(props.onAutoDetect).not.toHaveBeenCalled()
    expect(props.onShowManualForm).not.toHaveBeenCalled()
  })

  it("names the canonical OpenRouter action as a Management Key creation", async () => {
    const props = createProps()
    props.url = "https://openrouter.ai"
    props.phase = "site-input"

    render(
      <ActionButtons
        {...props}
        autoDetectPresentation={{
          idleLabel: "accountDialog:mode.createOpenRouterManagementKey",
          pendingLabel: "accountDialog:mode.creatingOpenRouterManagementKey",
          reDetectLabel: "accountDialog:mode.createOpenRouterManagementKey",
          multiline: true,
        }}
      />,
    )

    expect(
      await screen.findByRole("button", {
        name: "accountDialog:mode.createOpenRouterManagementKey",
      }),
    ).toBeEnabled()
    expect(
      screen.queryByRole("button", { name: "accountDialog:mode.autoDetect" }),
    ).not.toBeInTheDocument()
  })

  it("keeps the ordinary site action named Auto Detect", async () => {
    const props = createProps()
    props.phase = "site-input"

    render(<ActionButtons {...props} />)

    expect(
      await screen.findByRole("button", {
        name: "accountDialog:mode.autoDetect",
      }),
    ).toBeEnabled()
    expect(
      screen.queryByRole("button", {
        name: "accountDialog:mode.createOpenRouterManagementKey",
      }),
    ).not.toBeInTheDocument()
  })

  it("keeps the manual add action available while auto-detect is already running", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.isDetecting = true
    props.phase = "site-input"

    render(<ActionButtons {...props} />)

    expect(
      await screen.findByRole("button", {
        name: /accountDialog:mode\.detecting/i,
      }),
    ).toBeDisabled()

    const manualAddButton = await screen.findByRole("button", {
      name: "accountDialog:mode.manualAdd",
    })
    expect(manualAddButton).toBeEnabled()

    await user.click(manualAddButton)

    expect(props.onShowManualForm).toHaveBeenCalledTimes(1)
  })

  it("shows edit-mode cancel, re-detect, and save actions without add-only controls", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.mode = DIALOG_MODES.EDIT

    render(<ActionButtons {...props} />)

    expect(
      await screen.findByRole("button", {
        name: "accountDialog:mode.reDetect",
      }),
    ).toHaveClass("bg-(--button-outline-bg)")

    expect(
      await screen.findByRole("button", { name: "common:actions.cancel" }),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole("button", {
        name: "accountDialog:mode.reDetect",
      }),
    ).toBeEnabled()

    const submitButton = await screen.findByRole("button", {
      name: "accountDialog:actions.saveChanges",
    })
    expect(submitButton).toBeEnabled()
    expect(submitButton).toHaveAttribute("form", "account-form")
    expect(
      screen.queryByRole("button", {
        name: "accountDialog:actions.configToManagedSite",
      }),
    ).toBeNull()

    await user.click(
      await screen.findByRole("button", { name: "common:actions.cancel" }),
    )
    await user.click(
      await screen.findByRole("button", {
        name: "accountDialog:mode.reDetect",
      }),
    )

    expect(props.onClose).toHaveBeenCalledTimes(1)
    expect(props.onAutoDetect).toHaveBeenCalledTimes(1)
  })

  it("shows the multiline pending label while re-detecting OpenRouter", async () => {
    const props = createProps()
    props.mode = DIALOG_MODES.EDIT
    props.isDetecting = true

    render(
      <ActionButtons
        {...props}
        autoDetectPresentation={{
          idleLabel: "accountDialog:mode.createOpenRouterManagementKey",
          pendingLabel: "accountDialog:mode.creatingOpenRouterManagementKey",
          reDetectLabel: "accountDialog:mode.createOpenRouterManagementKey",
          multiline: true,
        }}
      />,
    )

    expect(
      await screen.findByRole("button", {
        name: "accountDialog:mode.creatingOpenRouterManagementKey",
      }),
    ).toBeDisabled()
  })

  it("keeps re-detect available after detection and locks save while detection is running", async () => {
    const props = createProps()
    props.mode = DIALOG_MODES.EDIT
    props.formSource = "detected"
    props.isDetecting = true

    render(<ActionButtons {...props} />)

    expect(
      await screen.findByRole("button", {
        name: "accountDialog:mode.detecting",
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole("button", { name: "accountDialog:actions.saveChanges" }),
    ).toBeDisabled()
  })

  it("locks both save actions during inline detection of a complete manual draft", async () => {
    const props = createProps()
    const { rerender } = render(<ActionButtons {...props} isDetecting />)
    const configure = await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.autoConfigButton,
    )
    const save = screen.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.confirmAddButton,
    )
    expect(configure).toBeDisabled()
    expect(save).toBeDisabled()
    await userEvent.setup().click(configure)
    expect(props.onAutoConfig).not.toHaveBeenCalled()
    rerender(<ActionButtons {...props} />)
    expect(configure).toBeEnabled()
    expect(save).toBeEnabled()
  })

  it("shows add-mode auto-config and save actions, and wires the auto-config handler", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.formSource = "manual"

    render(<ActionButtons {...props} />)

    expect(
      await screen.findByRole("button", { name: "common:actions.cancel" }),
    ).toHaveClass("hidden sm:inline-flex")
    expect(
      await screen.findByRole("button", {
        name: "accountDialog:actions.saveAccount",
      }),
    ).toBeEnabled()

    const autoConfigButton = await screen.findByRole("button", {
      name: "accountDialog:actions.autoConfigAriaLabel",
    })
    expect(autoConfigButton).toHaveAttribute(
      "title",
      "accountDialog:actions.autoConfigTitle",
    )

    await user.click(autoConfigButton)

    expect(props.onAutoConfig).toHaveBeenCalledTimes(1)
  })

  it("keeps auto-detect available when add-mode detection falls back to an invalid manual form", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.phase = "account-form"
    props.formSource = "manual"
    props.isFormValid = false

    render(<ActionButtons {...props} />)

    const autoDetectButton = await screen.findByRole("button", {
      name: "accountDialog:mode.autoDetect",
    })
    const manualAddButton = await screen.findByRole("button", {
      name: "accountDialog:mode.manualAdd",
    })

    expect(autoDetectButton).toBeEnabled()
    expect(manualAddButton).toBeEnabled()
    expect(
      screen.queryByRole("button", { name: "common:actions.cancel" }),
    ).not.toBeInTheDocument()
    expect(screen.getAllByRole("button")).toEqual([
      autoDetectButton,
      manualAddButton,
    ])
    expect(
      screen.queryByRole("button", {
        name: "accountDialog:actions.autoConfigAriaLabel",
      }),
    ).toBeNull()

    await user.click(autoDetectButton)

    expect(props.onAutoDetect).toHaveBeenCalledTimes(1)
  })

  it("disables auto-config and shows the blocking reason when the visible form becomes invalid", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.formSource = "detected"
    props.isFormValid = false

    render(<ActionButtons {...props} />)

    const autoConfigButton = await screen.findByRole("button", {
      name: "accountDialog:actions.autoConfigAriaLabel",
    })

    expect(autoConfigButton).toBeDisabled()
    expect(autoConfigButton).toHaveAttribute(
      "title",
      "accountDialog:actions.autoConfigRequiresValidAccount",
    )

    await user.click(autoConfigButton)

    expect(props.onAutoConfig).not.toHaveBeenCalled()
  })

  it("pairs an enabled primary Save with secondary detection when the draft has validation issues", async () => {
    render(
      <ActionButtons
        {...createProps()}
        formSource="manual"
        isFormValid={false}
        hasValidationIssues
      />,
    )
    const detect = await screen.findByRole("button", {
      name: "accountDialog:mode.autoDetect",
    })
    expect(detect).toHaveClass("w-full sm:w-auto")
    expect(detect).toHaveAttribute("data-variant", "outline")
    expect(detect.querySelector(".lucide-sparkles")).toBeInTheDocument()
    const save = screen.getByRole("button", {
      name: "accountDialog:actions.saveAccount",
    })
    expect(save).toBeEnabled()
    expect(save).toHaveAttribute("data-variant", "default")
    expect(save.querySelector(".lucide-check")).toBeInTheDocument()
    expect(
      screen.queryByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.autoConfigButton),
    ).not.toBeInTheDocument()
  })

  it("stretches credential detection across the narrow full-form footer", async () => {
    render(<ActionButtons {...createProps()} detectFromCredential />)
    expect(
      await screen.findByRole("button", {
        name: "accountDialog:mode.autoDetect",
      }),
    ).toHaveClass("w-full sm:w-auto")
  })

  it("switches submit labels for detected and saving states and disables submission while busy", async () => {
    const props = createProps()
    props.formSource = "detected"

    const { rerender } = render(<ActionButtons {...props} />)

    expect(
      await screen.findByRole("button", {
        name: "accountDialog:actions.confirmAdd",
      }),
    ).toBeEnabled()

    rerender(
      <ActionButtons
        {...props}
        isSaving={true}
        isAutoConfiguring={true}
        formSource="manual"
      />,
    )

    expect(
      await screen.findByRole("button", { name: /common:status\.saving/i }),
    ).toBeDisabled()
    expect(
      await screen.findByRole("button", {
        name: "accountDialog:actions.autoConfigAriaLabel",
      }),
    ).toBeDisabled()
    expect(
      screen.getByText("accountDialog:actions.configuring"),
    ).toBeInTheDocument()
  })
})
