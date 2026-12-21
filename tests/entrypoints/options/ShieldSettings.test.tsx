import userEvent from "@testing-library/user-event"
import type { TFunction } from "i18next"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  TEMP_CONTEXT_MODES,
  TEMP_CONTEXT_PREFERENCE_MODES,
  type TempContextPreferenceMode,
} from "~/constants/tempContextMode"
import {
  getShieldDevTriggerPreset,
  SHIELD_DEV_TRIGGER_PRESET_IDS,
} from "~/features/BasicSettings/components/tabs/Refresh/automaticFeatureSettings"
import { getShieldDevTriggerPresetLabel } from "~/features/BasicSettings/components/tabs/Refresh/protectionBypass/ProtectionBypassDevTrigger"
import {
  executeShieldDevTrigger,
  parseShieldDevTriggerDelay,
} from "~/features/BasicSettings/components/tabs/Refresh/protectionBypass/protectionBypassDevTriggerRuntime"
import ShieldSettings from "~/features/BasicSettings/components/tabs/Refresh/protectionBypass/ShieldSettings"
import { SHIELD_SETTINGS_TARGET_IDS } from "~/features/BasicSettings/components/tabs/Refresh/searchTargets"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import {
  PROTECTION_BYPASS_AUTOMATIC_FEATURES,
  type ProtectionBypassAutomaticFeature,
} from "~/services/protectionBypass/contracts"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

const {
  canUseTempWindowFetchMock,
  createBrowserFocusObservationMock,
  executeProtectionBypassTaskMock,
  getProtectionBypassUiVariantMock,
  isDevelopmentModeMock,
  isProtectionBypassFirefoxEnvMock,
  openSettingsTabMock,
  readBrowserFocusStateMock,
  useUserPreferencesContextMock,
} = vi.hoisted(() => ({
  canUseTempWindowFetchMock: vi.fn(),
  createBrowserFocusObservationMock: vi.fn(),
  executeProtectionBypassTaskMock: vi.fn(),
  getProtectionBypassUiVariantMock: vi.fn(),
  isDevelopmentModeMock: vi.fn(),
  isProtectionBypassFirefoxEnvMock: vi.fn(),
  openSettingsTabMock: vi.fn(),
  readBrowserFocusStateMock: vi.fn(),
  useUserPreferencesContextMock: vi.fn(),
}))

vi.mock("~/contexts/UserPreferencesContext", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/contexts/UserPreferencesContext")>()

  return {
    ...actual,
    useUserPreferencesContext: () => useUserPreferencesContextMock(),
  }
})

vi.mock("~/utils/browser/protectionBypass", () => ({
  ProtectionBypassUiVariants: {
    TempWindowOnly: "tempWindowOnly",
    TempWindowWithCookieInterceptor: "tempWindowWithCookieInterceptor",
  },
  getProtectionBypassUiVariant: () => getProtectionBypassUiVariantMock(),
  isProtectionBypassFirefoxEnv: () => isProtectionBypassFirefoxEnvMock(),
}))

vi.mock("~/utils/browser/tempWindowFetch", () => ({
  canUseTempWindowFetch: () => canUseTempWindowFetchMock(),
  executeProtectionBypassTask: (...args: unknown[]) =>
    executeProtectionBypassTaskMock(...args),
}))

vi.mock("~/utils/browser/browserFocus", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/browserFocus")>()

  return {
    ...actual,
    createBrowserFocusObservation: (...args: unknown[]) =>
      createBrowserFocusObservationMock(...args),
    readBrowserFocusState: () => readBrowserFocusStateMock(),
  }
})

vi.mock("~/utils/core/environment", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/core/environment")>()

  return {
    ...actual,
    isDevelopmentMode: () => isDevelopmentModeMock(),
  }
})

vi.mock("~/utils/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/navigation")>()

  return {
    ...actual,
    openSettingsTab: (...args: unknown[]) => openSettingsTabMock(...args),
  }
})

const completeExternalAutomaticFeatureBypass = {
  account_refresh: true,
  balance_history: false,
  checkin: true,
  redemption_assist: false,
  ldoh_site_lookup: true,
  key_management: false,
  model_list: false,
  managed_site_channels: true,
  managed_site_model_sync: false,
}

const automaticFeatureCheckboxNames = {
  [PROTECTION_BYPASS_AUTOMATIC_FEATURES.AccountRefresh]:
    "settings:refresh.shieldAutomaticFeatureAccountRefresh",
  [PROTECTION_BYPASS_AUTOMATIC_FEATURES.BalanceHistory]:
    "settings:refresh.shieldAutomaticFeatureBalanceHistory",
  [PROTECTION_BYPASS_AUTOMATIC_FEATURES.Checkin]:
    "settings:refresh.shieldAutomaticFeatureCheckin",
  [PROTECTION_BYPASS_AUTOMATIC_FEATURES.RedemptionAssist]:
    "settings:refresh.shieldAutomaticFeatureRedemptionAssist",
  [PROTECTION_BYPASS_AUTOMATIC_FEATURES.LdohSiteLookup]:
    "settings:refresh.shieldAutomaticFeatureLdohSiteLookup",
  [PROTECTION_BYPASS_AUTOMATIC_FEATURES.KeyManagement]:
    "settings:refresh.shieldAutomaticFeatureKeyManagement",
  [PROTECTION_BYPASS_AUTOMATIC_FEATURES.ModelList]:
    "settings:refresh.shieldAutomaticFeatureModelList",
  [PROTECTION_BYPASS_AUTOMATIC_FEATURES.ManagedSiteChannels]:
    "settings:refresh.shieldAutomaticFeatureManagedSiteChannels",
  [PROTECTION_BYPASS_AUTOMATIC_FEATURES.ManagedSiteModelSync]:
    "settings:refresh.shieldAutomaticFeatureManagedSiteModelSync",
} as const satisfies Record<ProtectionBypassAutomaticFeature, string>

function createFocusObservationController(
  observation = {
    start: "focused",
    transition: "remained_focused",
    end: "focused",
  },
) {
  return {
    finish: vi.fn().mockResolvedValue(observation),
    cancel: vi.fn(),
  }
}

function getAutomaticFeatureCheckbox(
  feature: ProtectionBypassAutomaticFeature,
) {
  return screen.getByRole("checkbox", {
    name: automaticFeatureCheckboxNames[feature],
  })
}

function expectAutomaticFeatureCheckboxStates(
  expected: Record<ProtectionBypassAutomaticFeature, boolean>,
) {
  for (const [feature, checked] of Object.entries(expected) as [
    ProtectionBypassAutomaticFeature,
    boolean,
  ][]) {
    const checkbox = getAutomaticFeatureCheckbox(feature)
    if (checked) {
      expect(checkbox).toBeChecked()
    } else {
      expect(checkbox).not.toBeChecked()
    }
  }
}

describe("ShieldSettings", () => {
  const updateTempWindowFallback = vi.fn()
  let focusObservationController = createFocusObservationController()

  it("automatically saves valid window dimensions on blur and immediately restores defaults", async () => {
    const user = userEvent.setup()
    const { rerender } = render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const width = screen.getByRole("spinbutton", {
      name: "settings:refresh.shieldWindowWidth",
    })
    const height = screen.getByRole("spinbutton", {
      name: "settings:refresh.shieldWindowHeight",
    })
    expect(width).toHaveValue(600)
    expect(height).toHaveValue(720)
    await user.clear(width)
    await user.type(width, "800")
    expect(updateTempWindowFallback).not.toHaveBeenCalled()
    await user.tab()
    expect(updateTempWindowFallback).toHaveBeenLastCalledWith({
      windowWidth: 800,
    })
    await user.clear(height)
    await user.type(height, "1000")
    await user.tab()
    expect(updateTempWindowFallback).toHaveBeenLastCalledWith({
      windowHeight: 1000,
    })
    expect(
      screen.queryByRole("button", { name: "common:actions.save" }),
    ).not.toBeInTheDocument()
    const context = useUserPreferencesContextMock.mock.results.at(-1)!.value
    useUserPreferencesContextMock.mockReturnValue({
      ...context,
      tempWindowFallback: {
        ...context.tempWindowFallback,
        windowWidth: 800,
        windowHeight: 1000,
      },
    })
    rerender(<ShieldSettings />)
    await user.click(
      screen.getByRole("button", {
        name: "settings:refresh.shieldWindowSizeReset",
      }),
    )
    expect(width).toHaveValue(600)
    expect(height).toHaveValue(720)
    await user.tab()
    expect(updateTempWindowFallback).toHaveBeenLastCalledWith({
      windowWidth: 600,
      windowHeight: 720,
    })
  })

  it("leaves reminder controls to Notifications", () => {
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    expect(
      screen.queryByRole("switch", {
        name: "settings:refresh.shieldTurnstileAssistPage",
      }),
    ).not.toBeInTheDocument()
  })

  it("keeps a failed window-size draft available for retry", async () => {
    const user = userEvent.setup()
    updateTempWindowFallback
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true })
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const width = screen.getByRole("spinbutton", {
      name: "settings:refresh.shieldWindowWidth",
    })
    await user.clear(width)
    await user.type(width, "900")
    await user.tab()
    expect(width).toHaveValue(900)
    await user.click(width)
    await user.tab()
    expect(updateTempWindowFallback).toHaveBeenCalledTimes(2)
    expect(updateTempWindowFallback).toHaveBeenLastCalledWith({
      windowWidth: 900,
    })
  })

  it("does not save empty or out-of-range window dimensions", async () => {
    const user = userEvent.setup()
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const height = screen.getByRole("spinbutton", {
      name: "settings:refresh.shieldWindowHeight",
    })
    await user.clear(height)
    await user.tab()
    expect(height).toBeInvalid()
    await user.type(height, "9999")
    await user.tab()
    expect(height).toBeInvalid()
    expect(updateTempWindowFallback).not.toHaveBeenCalled()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    focusObservationController = createFocusObservationController()
    readBrowserFocusStateMock.mockResolvedValue("focused")
    createBrowserFocusObservationMock.mockReturnValue(
      focusObservationController,
    )
    testI18n.addResourceBundle(
      "en",
      "settings",
      {
        refresh: {
          shieldDevFocusTitle: "This run",
          shieldDevFocusStart: "Start: {{state}}",
          shieldDevFocusDuring: "During: {{transition}}",
          shieldDevFocusEnd: "End: {{state}}",
          shieldDevFocusStateFocused: "browser in foreground",
          shieldDevFocusStateUnfocused: "browser in background",
          shieldDevFocusStateUnknown: "unable to determine",
          shieldDevFocusTransitionRemainedFocused:
            "browser remained in foreground",
          shieldDevFocusTransitionRemainedUnfocused:
            "browser remained in background",
          shieldDevFocusTransitionForegrounded:
            "browser returned to foreground",
          shieldDevFocusTransitionBackgrounded: "browser moved to background",
          shieldDevFocusTransitionMixed:
            "browser moved between foreground and background",
          shieldDevFocusTransitionUnknown: "unable to determine",
        },
      },
      true,
      true,
    )
    updateTempWindowFallback.mockResolvedValue({ ok: true })
    canUseTempWindowFetchMock.mockResolvedValue(true)
    executeProtectionBypassTaskMock.mockResolvedValue({
      success: true,
      status: 200,
      data: "ok",
    })
    getProtectionBypassUiVariantMock.mockReturnValue(
      "tempWindowWithCookieInterceptor",
    )
    isDevelopmentModeMock.mockReturnValue(false)
    isProtectionBypassFirefoxEnvMock.mockReturnValue(false)
    useUserPreferencesContextMock.mockReturnValue({
      tempWindowFallback: {
        enabled: true,
        automaticFeatureBypass: {
          account_refresh: true,
          balance_history: true,
          checkin: true,
          redemption_assist: true,
          ldoh_site_lookup: true,
          key_management: true,
          model_list: true,
          managed_site_channels: true,
          managed_site_model_sync: true,
        },
        tempContextMode: "composite",
      },
      updateTempWindowFallback,
    })
  })

  it("resets temporary page settings without touching shared reminders", async () => {
    useUserPreferencesContextMock.mockReturnValue({
      tempWindowFallback: {
        ...DEFAULT_PREFERENCES.tempWindowFallback,
        enabled: false,
        turnstileAssistPresentation: "both",
      },
      updateTempWindowFallback,
    })
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.reset" }),
    )
    await waitFor(() =>
      expect(updateTempWindowFallback).toHaveBeenCalledExactlyOnceWith(
        expect.not.objectContaining({
          turnstileAssistPresentation: expect.anything(),
        }),
      ),
    )
    expect(updateTempWindowFallback).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true }),
    )
  })

  it("keeps window drafts and offers retry when a size reset throws", async () => {
    updateTempWindowFallback.mockRejectedValueOnce(new Error("disk full"))
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const input = screen.getByRole("spinbutton", {
      name: "settings:refresh.shieldWindowWidth",
    })
    fireEvent.change(input, { target: { value: "1000" } })
    const reset = screen.getByRole("button", {
      name: "settings:refresh.shieldWindowSizeReset",
    })
    fireEvent.click(reset)
    expect(
      await screen.findByText("settings:messages.saveSettingsFailed"),
    ).toHaveAttribute("role", "alert")
    expect(input).toHaveValue(1000)
    expect(reset).toBeEnabled()
  })

  it("lists all opening methods in accessible preference order", async () => {
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const methodGroup = screen.getByRole("group", {
      name: "settings:refresh.shieldMethodTitle",
    })
    const methodButtons = within(methodGroup).getAllByRole("button")

    expect(methodButtons).toHaveLength(4)
    expect(methodButtons[0]).toHaveAccessibleName(
      "settings:refresh.shieldMethodAuto settings:refresh.shieldMethodRecommended",
    )
    expect(methodButtons[1]).toHaveAccessibleName(
      "settings:refresh.shieldMethodTab",
    )
    expect(methodButtons[2]).toHaveAccessibleName(
      "settings:refresh.shieldMethodComposite",
    )
    expect(methodButtons[3]).toHaveAccessibleName(
      "settings:refresh.shieldMethodWindow",
    )
    await waitFor(() => {
      expect(
        screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
      ).not.toBeInTheDocument()
    })
  })

  it("keeps long opening methods inside a shrinkable wrapping pane", async () => {
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await waitFor(() => {
      expect(
        screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
      ).not.toBeInTheDocument()
    })

    const methodGroup = screen.getByRole("group", {
      name: "settings:refresh.shieldMethodTitle",
    })
    const methodLayout = methodGroup.parentElement
    const rightPane = methodLayout?.parentElement

    // JSDOM cannot resolve container-query geometry, so protect the three
    // constraints that prevent max-content buttons from crushing the copy.
    expect(rightPane).toHaveClass("[@container(min-width:42rem)]:flex-1")
    expect(rightPane).not.toHaveClass("[@container(min-width:42rem)]:flex-none")
    expect(methodLayout).toHaveClass("items-stretch")
    expect(methodLayout).not.toHaveClass(
      "[@container(min-width:42rem)]:items-end",
    )
    expect(methodGroup).toHaveClass("max-w-full", "w-full")
  })

  it("renders the opening methods at their canonical target", async () => {
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    expect(
      document.getElementById(SHIELD_SETTINGS_TARGET_IDS.method),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(
        screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
      ).not.toBeInTheDocument()
    })
  })

  it("requests Automatic persistence then reflects external synchronization", async () => {
    const { rerender } = render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    expect(
      screen.getByRole("button", {
        name: "settings:refresh.shieldMethodComposite",
        pressed: true,
      }),
    ).toBeInTheDocument()
    const autoButton = screen.getByRole("button", {
      name: /^settings:refresh\.shieldMethodAuto/,
    })

    fireEvent.click(autoButton)

    expect(updateTempWindowFallback).toHaveBeenCalledWith({
      tempContextMode: "auto",
    })

    useUserPreferencesContextMock.mockReturnValue({
      tempWindowFallback: {
        enabled: true,
        automaticFeatureBypass: completeExternalAutomaticFeatureBypass,
        tempContextMode: TEMP_CONTEXT_PREFERENCE_MODES.Auto,
      },
      updateTempWindowFallback,
    })
    rerender(<ShieldSettings />)

    expect(
      screen.getByRole("button", {
        name: /^settings:refresh\.shieldMethodAuto/,
        pressed: true,
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "settings:refresh.shieldMethodComposite",
        pressed: false,
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByText("settings:refresh.shieldMethodHintAuto"),
    ).not.toHaveAttribute("aria-hidden")
    expect(
      screen.getByText("settings:refresh.shieldMethodHintComposite"),
    ).toHaveAttribute("aria-hidden", "true")
    await waitFor(() => {
      expect(
        screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
      ).not.toBeInTheDocument()
    })
  })

  it("shows the permission warning when temp-window access is unavailable", async () => {
    canUseTempWindowFetchMock.mockResolvedValue(false)

    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    expect(
      await screen.findByText("settings:refresh.shieldPermissionWarningTitle"),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:refresh.shieldPermissionAction",
      }),
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:permissions.actions.refresh",
      }),
    )

    expect(openSettingsTabMock).toHaveBeenCalledWith("permissions", {
      preserveHistory: true,
    })
    expect(canUseTempWindowFetchMock).toHaveBeenCalledTimes(2)

    expect(
      within(
        document.getElementById(SHIELD_SETTINGS_TARGET_IDS.enabled)!,
      ).getByRole("switch"),
    ).toBeEnabled()
    expect(
      screen.getByRole("button", {
        name: /^settings:refresh\.shieldMethodTab/,
      }),
    ).toBeEnabled()
    for (const feature of Object.values(PROTECTION_BYPASS_AUTOMATIC_FEATURES)) {
      expect(getAutomaticFeatureCheckbox(feature)).toBeEnabled()
    }
  })

  it("keeps manual policy controls editable when automatic bypass is off", async () => {
    useUserPreferencesContextMock.mockReturnValue({
      tempWindowFallback: {
        enabled: false,
        automaticFeatureBypass: {
          account_refresh: true,
          balance_history: true,
          checkin: true,
          redemption_assist: true,
          ldoh_site_lookup: true,
          key_management: true,
          model_list: true,
          managed_site_channels: true,
          managed_site_model_sync: true,
        },
        tempContextMode: "composite",
      },
      updateTempWindowFallback,
    })

    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const method = await screen.findByRole("button", {
      name: /^settings:refresh\.shieldMethodTab/,
    })
    expect(method).toBeEnabled()
    for (const feature of Object.values(PROTECTION_BYPASS_AUTOMATIC_FEATURES)) {
      expect(getAutomaticFeatureCheckbox(feature)).toBeEnabled()
    }
  })

  it("updates fallback methods and complete automatic feature maps", async () => {
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const tabModeButton = screen.getByRole("button", {
      name: /^settings:refresh\.shieldMethodTab/,
    })
    await waitFor(() => {
      expect(tabModeButton).toBeEnabled()
    })

    fireEvent.click(tabModeButton)

    const accountRefreshCheckbox = getAutomaticFeatureCheckbox(
      PROTECTION_BYPASS_AUTOMATIC_FEATURES.AccountRefresh,
    )

    await waitFor(() => {
      expect(accountRefreshCheckbox).toBeEnabled()
    })

    fireEvent.click(accountRefreshCheckbox)

    await waitFor(() => {
      expect(updateTempWindowFallback).toHaveBeenCalledWith({
        tempContextMode: "tab",
      })
    })
    expect(updateTempWindowFallback).toHaveBeenCalledWith(
      expect.objectContaining({
        automaticFeatureBypass: expect.objectContaining({
          account_refresh: false,
        }),
      }),
    )
  })

  it("updates the automatic bypass master switch", async () => {
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    fireEvent.click(
      within(
        document.getElementById(SHIELD_SETTINGS_TARGET_IDS.enabled)!,
      ).getByRole("switch"),
    )

    expect(updateTempWindowFallback).toHaveBeenCalledWith({ enabled: false })
    await waitFor(() => {
      expect(
        screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
      ).not.toBeInTheDocument()
    })
  })

  it.each([
    [
      TEMP_CONTEXT_PREFERENCE_MODES.Auto,
      "settings:refresh.shieldMethodHintAuto",
      "settings:refresh.shieldMethodAuto settings:refresh.shieldMethodRecommended",
    ],
    [
      TEMP_CONTEXT_MODES.Tab,
      "settings:refresh.shieldMethodHintTab",
      "settings:refresh.shieldMethodTab",
    ],
    [
      TEMP_CONTEXT_MODES.Composite,
      "settings:refresh.shieldMethodHintComposite",
      "settings:refresh.shieldMethodComposite",
    ],
    [
      TEMP_CONTEXT_MODES.Window,
      "settings:refresh.shieldMethodHintWindow",
      "settings:refresh.shieldMethodWindow",
    ],
  ] as const)(
    "exposes only the selected %s temporary-context method hint",
    async (mode, selectedHint, selectedButtonName) => {
      let currentMode: TempContextPreferenceMode =
        mode === TEMP_CONTEXT_PREFERENCE_MODES.Auto
          ? TEMP_CONTEXT_MODES.Composite
          : TEMP_CONTEXT_PREFERENCE_MODES.Auto
      useUserPreferencesContextMock.mockImplementation(() => ({
        tempWindowFallback: {
          enabled: true,
          automaticFeatureBypass: completeExternalAutomaticFeatureBypass,
          tempContextMode: currentMode,
        },
        updateTempWindowFallback,
      }))

      const { rerender } = render(<ShieldSettings />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })
      currentMode = mode
      rerender(<ShieldSettings />)

      const methodGroup = screen.getByRole("group", {
        name: "settings:refresh.shieldMethodTitle",
      })
      const pressedButtons = within(methodGroup).getAllByRole("button", {
        pressed: true,
      })
      expect(pressedButtons).toHaveLength(1)
      expect(pressedButtons[0]).toHaveAccessibleName(selectedButtonName)
      expect(screen.getByText(selectedHint)).not.toHaveAttribute("aria-hidden")
      const allHints = [
        "settings:refresh.shieldMethodHintAuto",
        "settings:refresh.shieldMethodHintTab",
        "settings:refresh.shieldMethodHintComposite",
        "settings:refresh.shieldMethodHintWindow",
      ] as const
      for (const hint of allHints) {
        if (hint !== selectedHint) {
          expect(screen.getByText(hint)).toHaveAttribute("aria-hidden", "true")
        }
      }
      await waitFor(() => {
        expect(
          screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
        ).not.toBeInTheDocument()
      })
    },
  )

  it("accepts a pending feature write before synchronizing a later external update", async () => {
    const context = {
      tempWindowFallback: {
        enabled: true,
        automaticFeatureBypass: completeExternalAutomaticFeatureBypass,
        tempContextMode: TEMP_CONTEXT_MODES.Composite,
      },
      updateTempWindowFallback,
    }
    useUserPreferencesContextMock.mockImplementation(() => context)
    const { rerender } = render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const accountRefresh = getAutomaticFeatureCheckbox(
      PROTECTION_BYPASS_AUTOMATIC_FEATURES.AccountRefresh,
    )

    fireEvent.click(accountRefresh)
    await waitFor(() => expect(accountRefresh).not.toBeChecked())

    context.tempWindowFallback = {
      ...context.tempWindowFallback,
      automaticFeatureBypass: { ...completeExternalAutomaticFeatureBypass },
    }
    rerender(<ShieldSettings />)
    expect(accountRefresh).not.toBeChecked()

    context.tempWindowFallback = {
      ...context.tempWindowFallback,
      automaticFeatureBypass: {
        ...completeExternalAutomaticFeatureBypass,
        account_refresh: false,
      },
    }
    rerender(<ShieldSettings />)

    context.tempWindowFallback = {
      ...context.tempWindowFallback,
      automaticFeatureBypass: completeExternalAutomaticFeatureBypass,
    }
    rerender(<ShieldSettings />)

    await waitFor(() => expect(accountRefresh).toBeChecked())
  })

  it("keeps rapid automatic-feature changes in the latest complete map", async () => {
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const accountRefresh = getAutomaticFeatureCheckbox(
      PROTECTION_BYPASS_AUTOMATIC_FEATURES.AccountRefresh,
    )
    const balanceHistory = getAutomaticFeatureCheckbox(
      PROTECTION_BYPASS_AUTOMATIC_FEATURES.BalanceHistory,
    )
    fireEvent.click(accountRefresh)
    fireEvent.click(balanceHistory)

    await waitFor(() => {
      expect(updateTempWindowFallback).toHaveBeenCalledTimes(2)
    })
    expect(updateTempWindowFallback).toHaveBeenLastCalledWith({
      automaticFeatureBypass: expect.objectContaining({
        account_refresh: false,
        balance_history: false,
      }),
    })
  })

  it("restores the complete external feature map when the latest write returns false", async () => {
    const latestWrite = createDeferred<{ ok: boolean }>()
    updateTempWindowFallback.mockReturnValueOnce(latestWrite.promise)
    useUserPreferencesContextMock.mockReturnValue({
      tempWindowFallback: {
        enabled: true,
        automaticFeatureBypass: completeExternalAutomaticFeatureBypass,
        tempContextMode: "composite",
      },
      updateTempWindowFallback,
    })

    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const accountRefresh = getAutomaticFeatureCheckbox(
      PROTECTION_BYPASS_AUTOMATIC_FEATURES.AccountRefresh,
    )
    fireEvent.click(accountRefresh)

    await waitFor(() => {
      expect(updateTempWindowFallback).toHaveBeenCalledWith({
        automaticFeatureBypass: {
          ...completeExternalAutomaticFeatureBypass,
          account_refresh: false,
        },
      })
    })
    expect(accountRefresh).not.toBeChecked()

    await act(async () => {
      latestWrite.resolve({ ok: false })
      await latestWrite.promise
    })

    expect(accountRefresh).toBeChecked()
    expectAutomaticFeatureCheckboxStates(completeExternalAutomaticFeatureBypass)
  })

  it("restores the complete external feature map when the latest write rejects", async () => {
    const latestWrite = createDeferred<{ ok: boolean }>()
    updateTempWindowFallback.mockReturnValueOnce(latestWrite.promise)
    useUserPreferencesContextMock.mockReturnValue({
      tempWindowFallback: {
        enabled: true,
        automaticFeatureBypass: completeExternalAutomaticFeatureBypass,
        tempContextMode: "composite",
      },
      updateTempWindowFallback,
    })

    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const accountRefresh = getAutomaticFeatureCheckbox(
      PROTECTION_BYPASS_AUTOMATIC_FEATURES.AccountRefresh,
    )
    fireEvent.click(accountRefresh)

    await waitFor(() => {
      expect(updateTempWindowFallback).toHaveBeenCalledWith({
        automaticFeatureBypass: {
          ...completeExternalAutomaticFeatureBypass,
          account_refresh: false,
        },
      })
    })
    expect(accountRefresh).not.toBeChecked()

    await act(async () => {
      latestWrite.reject(new Error("write rejected"))
      await latestWrite.promise.catch(() => undefined)
    })

    expect(accountRefresh).toBeChecked()
    expectAutomaticFeatureCheckboxStates(completeExternalAutomaticFeatureBypass)
  })

  it.each([
    {
      name: "returns false",
      settleOlderWrite: (
        write: ReturnType<typeof createDeferred<{ ok: boolean }>>,
      ) => write.resolve({ ok: false }),
    },
    {
      name: "rejects",
      settleOlderWrite: (
        write: ReturnType<typeof createDeferred<{ ok: boolean }>>,
      ) => write.reject(new Error("older write rejected")),
    },
  ])(
    "keeps newer confirmed feature choices when an older write $name",
    async ({ settleOlderWrite }) => {
      const olderWrite = createDeferred<{ ok: boolean }>()
      const newerWrite = createDeferred<{ ok: boolean }>()
      updateTempWindowFallback
        .mockReturnValueOnce(olderWrite.promise)
        .mockReturnValueOnce(newerWrite.promise)

      render(<ShieldSettings />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })

      const accountRefresh = getAutomaticFeatureCheckbox(
        PROTECTION_BYPASS_AUTOMATIC_FEATURES.AccountRefresh,
      )
      const balanceHistory = getAutomaticFeatureCheckbox(
        PROTECTION_BYPASS_AUTOMATIC_FEATURES.BalanceHistory,
      )
      fireEvent.click(accountRefresh)
      fireEvent.click(balanceHistory)

      await waitFor(() => {
        expect(updateTempWindowFallback).toHaveBeenCalledTimes(2)
      })
      expect(balanceHistory).not.toBeChecked()

      await act(async () => {
        newerWrite.resolve({ ok: true })
        await newerWrite.promise
      })
      await act(async () => {
        settleOlderWrite(olderWrite)
        await olderWrite.promise.catch(() => undefined)
      })

      expect(accountRefresh).not.toBeChecked()
      expect(balanceHistory).not.toBeChecked()
    },
  )

  it("runs the interactive Turnstile preset through the real token-wait task", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    executeProtectionBypassTaskMock.mockResolvedValue({
      success: true,
      status: 200,
    })

    await executeShieldDevTrigger({
      presetId: "turnstile_interactive" as never,
      url: "http://127.0.0.1:8787/",
    })

    expect(executeProtectionBypassTaskMock).toHaveBeenCalledWith(
      expect.objectContaining({
        execution: expect.objectContaining({ feature: "checkin" }),
        task: {
          kind: "turnstile_fetch",
          params: expect.objectContaining({
            originUrl: "http://127.0.0.1:8787",
            pageUrl: "http://127.0.0.1:8787/?scenario=interactive",
            fetchUrl: "http://127.0.0.1:8787/verify",
            turnstileTokenPlacement: "json-body",
            fetchOptions: expect.objectContaining({
              method: "POST",
              credentials: "omit",
            }),
          }),
        },
      }),
    )
  })

  it("starts three independent Turnstile requests concurrently and preserves a failed result", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    const first = createDeferred<{ success: boolean; status: number }>()
    executeProtectionBypassTaskMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ success: false, error: "window closed" })
      .mockResolvedValueOnce({ success: true, status: 200 })

    const result = executeShieldDevTrigger({
      presetId: "turnstile_queue" as never,
      url: "http://127.0.0.1:8787/",
    })
    expect(executeProtectionBypassTaskMock).toHaveBeenCalledTimes(3)
    expect(
      executeProtectionBypassTaskMock.mock.calls.map(
        ([request]) => request.task.params.originUrl,
      ),
    ).toEqual([
      "http://127.0.0.1:8787",
      "http://127.0.0.1:8788",
      "http://127.0.0.1:8789",
    ])
    const requestIds = executeProtectionBypassTaskMock.mock.calls.map(
      ([request]) => request.task.params.requestId,
    )
    expect(new Set(requestIds).size).toBe(3)
    first.resolve({ success: true, status: 200 })
    await expect(result).resolves.toMatchObject({
      success: false,
      error: expect.stringContaining("window closed"),
    })
  })

  it("returns success when all concurrent Turnstile requests succeed", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    executeProtectionBypassTaskMock.mockResolvedValue({
      success: true,
      status: 200,
    })

    const result = await executeShieldDevTrigger({
      presetId: "turnstile_queue" as never,
      url: "http://127.0.0.1:8787/",
    })
    expect(result).toEqual({ success: true, status: 200 })
  })

  it("rejects when Turnstile queue ports exceed 65535", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    await expect(
      executeShieldDevTrigger({
        presetId: "turnstile_queue" as never,
        url: "http://127.0.0.1:65534/",
      }),
    ).rejects.toThrow("Invalid Turnstile test server port.")
  })

  it("blocks development-trigger execution outside development mode", async () => {
    await expect(
      executeShieldDevTrigger({
        presetId: SHIELD_DEV_TRIGGER_PRESET_IDS.AccountRefreshScheduled,
        url: "https://example.invalid/protected",
      }),
    ).rejects.toThrow(/development mode/i)

    expect(executeProtectionBypassTaskMock).not.toHaveBeenCalled()
  })

  it("does not send Turnstile test tokens to non-local targets", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    await expect(
      executeShieldDevTrigger({
        presetId: SHIELD_DEV_TRIGGER_PRESET_IDS.TurnstileInteractive,
        url: "https://example.com/",
      }),
    ).rejects.toThrow(/loopback/)
    expect(executeProtectionBypassTaskMock).not.toHaveBeenCalled()
  })

  it("prefills the local server when a Turnstile preset is selected", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    const user = userEvent.setup()
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    await user.click(
      screen.getByRole("combobox", {
        name: "settings:refresh.shieldDevTriggerPresetLabel",
      }),
    )
    await user.click(
      await screen.findByRole("option", {
        name: "settings:refresh.shieldDevTriggerPresetTurnstileInteractive",
      }),
    )
    expect(
      screen.getByRole("textbox", {
        name: "settings:refresh.shieldDevTriggerUrlLabel",
      }),
    ).toHaveValue("http://127.0.0.1:8787/")
    expect(
      screen.getByText("settings:refresh.shieldDevTriggerTurnstileHint"),
    ).toBeInTheDocument()
    await user.click(
      screen.getByRole("combobox", {
        name: "settings:refresh.shieldDevTriggerPresetLabel",
      }),
    )
    await user.click(
      await screen.findByRole("option", {
        name: "settings:refresh.shieldDevTriggerPresetAccountRefreshScheduled",
      }),
    )
    expect(
      screen.getByRole("textbox", {
        name: "settings:refresh.shieldDevTriggerUrlLabel",
      }),
    ).toHaveValue("https://example.com/")
  })

  it("rejects an unexpected development-trigger preset label", () => {
    expect(() =>
      getShieldDevTriggerPresetLabel(
        vi.fn() as unknown as TFunction,
        "future-preset" as never,
      ),
    ).toThrow("Unexpected development trigger preset: future-preset")
  })

  it("falls back to the default development-trigger preset for unknown input", () => {
    expect(getShieldDevTriggerPreset("future-preset" as never).id).toBe(
      SHIELD_DEV_TRIGGER_PRESET_IDS.AccountRefreshScheduled,
    )
  })

  it("rejects fractional development-trigger delays", () => {
    expect(parseShieldDevTriggerDelay("1.5")).toBeNull()
  })

  it("prefills the development trigger URL", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    await waitFor(() => {
      expect(
        screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
      ).not.toBeInTheDocument()
    })

    expect(
      screen.getByRole("textbox", {
        name: "settings:refresh.shieldDevTriggerUrlLabel",
      }),
    ).toHaveValue("https://example.com/")
  })

  it("keeps the development trigger in a shrinkable right pane", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    await waitFor(() => {
      expect(
        screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
      ).not.toBeInTheDocument()
    })

    const form = screen.getByTestId("shield-dev-trigger-form")
    const rightPane = form.parentElement

    // JSDOM cannot calculate container-query widths, so protect the
    // shrinkability constraints exercised by the headed browser smoke.
    expect(rightPane).toHaveClass("[@container(min-width:42rem)]:flex-1")
    expect(form).toHaveClass("min-w-0")
    expect(form).not.toHaveClass("[@container(min-width:42rem)]:min-w-[32rem]")
  })

  it("delays a development preset before submitting its real protected task", async () => {
    isDevelopmentModeMock.mockReturnValue(true)

    try {
      render(<ShieldSettings />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })
      await waitFor(() => {
        expect(
          screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
        ).not.toBeInTheDocument()
      })
      vi.useFakeTimers()

      fireEvent.change(
        screen.getByRole("textbox", {
          name: "settings:refresh.shieldDevTriggerUrlLabel",
        }),
        { target: { value: "https://example.invalid/protected" } },
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "settings:refresh.shieldDevTriggerStart",
        }),
      )

      expect(executeProtectionBypassTaskMock).not.toHaveBeenCalled()
      expect(readBrowserFocusStateMock).not.toHaveBeenCalled()
      expect(createBrowserFocusObservationMock).not.toHaveBeenCalled()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(4_999)
      })
      expect(executeProtectionBypassTaskMock).not.toHaveBeenCalled()
      expect(readBrowserFocusStateMock).not.toHaveBeenCalled()
      expect(createBrowserFocusObservationMock).not.toHaveBeenCalled()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })

      expect(readBrowserFocusStateMock).toHaveBeenCalledTimes(1)
      expect(createBrowserFocusObservationMock).toHaveBeenCalledWith("focused")
      expect(
        readBrowserFocusStateMock.mock.invocationCallOrder[0],
      ).toBeLessThan(
        atIndex(executeProtectionBypassTaskMock.mock.invocationCallOrder, 0),
      )
      expect(
        createBrowserFocusObservationMock.mock.invocationCallOrder[0],
      ).toBeLessThan(
        atIndex(executeProtectionBypassTaskMock.mock.invocationCallOrder, 0),
      )
      expect(executeProtectionBypassTaskMock).toHaveBeenCalledWith({
        execution: {
          version: 2,
          kind: "automatic",
          feature: "account_refresh",
          trigger: "scheduled",
          surface: "background",
        },
        task: {
          kind: "api_fallback_fetch",
          params: {
            originUrl: "https://example.invalid/protected",
            fetchUrl: "https://example.invalid/protected",
            fetchOptions: {
              credentials: "include",
              method: "GET",
            },
            requestId: expect.any(String),
            responseType: "text",
          },
        },
      })
      expect(focusObservationController.finish).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    {
      observation: {
        start: "focused",
        transition: "backgrounded",
        end: "unfocused",
      },
      expectedStart: "Start: browser in foreground",
      expectedDuring: "During: browser moved to background",
      expectedEnd: "End: browser in background",
    },
    {
      observation: {
        start: "unfocused",
        transition: "remained_unfocused",
        end: "unfocused",
      },
      expectedStart: "Start: browser in background",
      expectedDuring: "During: browser remained in background",
      expectedEnd: "End: browser in background",
    },
    {
      observation: {
        start: "focused",
        transition: "mixed",
        end: "focused",
      },
      expectedStart: "Start: browser in foreground",
      expectedDuring: "During: browser moved between foreground and background",
      expectedEnd: "End: browser in foreground",
    },
  ])(
    "shows the focus outcome for a completed development trigger",
    async ({ observation, expectedStart, expectedDuring, expectedEnd }) => {
      isDevelopmentModeMock.mockReturnValue(true)
      focusObservationController.finish.mockResolvedValueOnce(observation)
      const view = render(<ShieldSettings />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })

      fireEvent.change(
        screen.getByRole("spinbutton", {
          name: "settings:refresh.shieldDevTriggerDelayLabel",
        }),
        { target: { value: "0" } },
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "settings:refresh.shieldDevTriggerStart",
        }),
      )

      const result = await screen.findByRole("group", { name: "This run" })
      expect(within(result).getByText("This run")).toBeInTheDocument()
      expect(within(result).getByText(expectedStart)).toBeInTheDocument()
      expect(within(result).getByText(expectedDuring)).toBeInTheDocument()
      expect(within(result).getByText(expectedEnd)).toBeInTheDocument()
      expect(focusObservationController.finish).toHaveBeenCalledTimes(1)
      expect(focusObservationController.cancel).not.toHaveBeenCalled()
      view.unmount()
      expect(focusObservationController.cancel).not.toHaveBeenCalled()
    },
  )

  it("uses locale-controlled singular wording for the countdown", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    testI18n.addResourceBundle(
      "en",
      "settings",
      {
        refresh: {
          shieldDevTriggerCountdown_one: "Triggers in {{count}} second",
          shieldDevTriggerCountdown_other: "Triggers in {{count}} seconds",
        },
      },
      true,
      true,
    )

    try {
      render(<ShieldSettings />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })
      await waitFor(() => {
        expect(
          screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
        ).not.toBeInTheDocument()
      })
      vi.useFakeTimers()

      fireEvent.change(
        screen.getByRole("spinbutton", {
          name: "settings:refresh.shieldDevTriggerDelayLabel",
        }),
        { target: { value: "1" } },
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "settings:refresh.shieldDevTriggerStart",
        }),
      )

      expect(screen.getByText("Triggers in 1 second")).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
      testI18n.removeResourceBundle("en", "settings")
    }
  })

  it("rejects an empty development-trigger delay instead of treating it as immediate", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    await waitFor(() => {
      expect(
        screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
      ).not.toBeInTheDocument()
    })

    fireEvent.change(
      screen.getByRole("textbox", {
        name: "settings:refresh.shieldDevTriggerUrlLabel",
      }),
      { target: { value: "https://example.invalid/protected" } },
    )
    fireEvent.change(
      screen.getByRole("spinbutton", {
        name: "settings:refresh.shieldDevTriggerDelayLabel",
      }),
      { target: { value: "" } },
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:refresh.shieldDevTriggerStart",
      }),
    )

    expect(executeProtectionBypassTaskMock).not.toHaveBeenCalled()
    expect(
      screen.getByText("settings:refresh.shieldDevTriggerInvalidDelay"),
    ).toHaveAttribute("role", "alert")
  })

  it("rejects a non-HTTP development-trigger URL", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    await waitFor(() => {
      expect(
        screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
      ).not.toBeInTheDocument()
    })

    fireEvent.change(
      screen.getByRole("textbox", {
        name: "settings:refresh.shieldDevTriggerUrlLabel",
      }),
      { target: { value: "file:///protected" } },
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:refresh.shieldDevTriggerStart",
      }),
    )

    expect(executeProtectionBypassTaskMock).not.toHaveBeenCalled()
    expect(
      screen.getByText("settings:refresh.shieldDevTriggerInvalidUrl"),
    ).toHaveAttribute("role", "alert")
  })

  it("preserves a useful development-trigger failure message", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    executeProtectionBypassTaskMock.mockResolvedValueOnce({
      success: false,
      error: "Request rejected by the target",
    })
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    await waitFor(() => {
      expect(
        screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
      ).not.toBeInTheDocument()
    })

    fireEvent.change(
      screen.getByRole("spinbutton", {
        name: "settings:refresh.shieldDevTriggerDelayLabel",
      }),
      { target: { value: "0" } },
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:refresh.shieldDevTriggerStart",
      }),
    )

    expect(
      await screen.findByText("Request rejected by the target"),
    ).toHaveAttribute("role", "alert")
    expect(
      await screen.findByRole("group", { name: "This run" }),
    ).toBeInTheDocument()
    expect(focusObservationController.finish).toHaveBeenCalledTimes(1)
  })

  it("retranslates a blank trigger failure without executing or observing focus again", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    executeProtectionBypassTaskMock.mockRejectedValueOnce(new Error("   "))
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    await waitFor(() => {
      expect(
        screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
      ).not.toBeInTheDocument()
    })

    fireEvent.change(
      screen.getByRole("spinbutton", {
        name: "settings:refresh.shieldDevTriggerDelayLabel",
      }),
      { target: { value: "0" } },
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:refresh.shieldDevTriggerStart",
      }),
    )

    expect(
      await screen.findByText(
        "settings:refresh.shieldDevTriggerFailureFallback",
      ),
    ).toHaveAttribute("role", "alert")
    expect(
      await screen.findByRole("group", { name: "This run" }),
    ).toBeInTheDocument()
    expect(focusObservationController.finish).toHaveBeenCalledTimes(1)
    testI18n.addResourceBundle(
      "zh-CN",
      "settings",
      (await import("~/locales/zh-CN/settings.json")).default,
    )
    try {
      await act(async () => {
        await testI18n.changeLanguage("zh-CN")
      })
      expect(
        screen.getByText(
          testI18n.t("settings:refresh.shieldDevTriggerFailureFallback"),
        ),
      ).toHaveAttribute("role", "alert")
      expect(executeProtectionBypassTaskMock).toHaveBeenCalledTimes(1)
      expect(focusObservationController.finish).toHaveBeenCalledTimes(1)
      expect(
        screen.getByRole("spinbutton", {
          name: testI18n.t("settings:refresh.shieldDevTriggerDelayLabel"),
        }),
      ).toHaveValue(0)
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "settings")
    }
  })

  it("keeps the request result when focus observation is unavailable", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    readBrowserFocusStateMock.mockRejectedValueOnce(
      new Error("focus API unavailable"),
    )
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    fireEvent.change(
      screen.getByRole("spinbutton", {
        name: "settings:refresh.shieldDevTriggerDelayLabel",
      }),
      { target: { value: "0" } },
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:refresh.shieldDevTriggerStart",
      }),
    )

    expect(
      await screen.findByText("settings:refresh.shieldDevTriggerSuccess"),
    ).toHaveAttribute("role", "status")
    const result = await screen.findByRole("group", { name: "This run" })
    expect(
      within(result).getByText("Start: unable to determine"),
    ).toBeInTheDocument()
    expect(
      within(result).getByText("During: unable to determine"),
    ).toBeInTheDocument()
    expect(
      within(result).getByText("End: unable to determine"),
    ).toBeInTheDocument()
    expect(createBrowserFocusObservationMock).not.toHaveBeenCalled()
  })

  it("replaces the prior focus outcome when another run completes", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    const firstController = createFocusObservationController({
      start: "focused",
      transition: "remained_focused",
      end: "focused",
    })
    const secondController = createFocusObservationController({
      start: "unfocused",
      transition: "foregrounded",
      end: "focused",
    })
    createBrowserFocusObservationMock
      .mockReturnValueOnce(firstController)
      .mockReturnValueOnce(secondController)
    readBrowserFocusStateMock
      .mockResolvedValueOnce("focused")
      .mockResolvedValueOnce("unfocused")
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    fireEvent.change(
      screen.getByRole("spinbutton", {
        name: "settings:refresh.shieldDevTriggerDelayLabel",
      }),
      { target: { value: "0" } },
    )

    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:refresh.shieldDevTriggerStart",
      }),
    )
    expect(
      within(await screen.findByRole("group", { name: "This run" })).getByText(
        "During: browser remained in foreground",
      ),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:refresh.shieldDevTriggerStart",
      }),
    )
    expect(
      within(await screen.findByRole("group", { name: "This run" })).getByText(
        "During: browser returned to foreground",
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("During: browser remained in foreground"),
    ).not.toBeInTheDocument()
    expect(screen.getAllByRole("group", { name: "This run" })).toHaveLength(1)
    expect(firstController.finish).toHaveBeenCalledTimes(1)
    expect(secondController.finish).toHaveBeenCalledTimes(1)
  })

  it("cancels a waiting development trigger", async () => {
    isDevelopmentModeMock.mockReturnValue(true)

    try {
      render(<ShieldSettings />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })
      await waitFor(() => {
        expect(
          screen.queryByText("settings:refresh.shieldPermissionWarningTitle"),
        ).not.toBeInTheDocument()
      })
      fireEvent.change(
        screen.getByRole("spinbutton", {
          name: "settings:refresh.shieldDevTriggerDelayLabel",
        }),
        { target: { value: "0" } },
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "settings:refresh.shieldDevTriggerStart",
        }),
      )
      expect(
        await screen.findByRole("group", { name: "This run" }),
      ).toBeInTheDocument()
      vi.useFakeTimers()

      fireEvent.change(
        screen.getByRole("spinbutton", {
          name: "settings:refresh.shieldDevTriggerDelayLabel",
        }),
        { target: { value: "5" } },
      )
      fireEvent.change(
        screen.getByRole("textbox", {
          name: "settings:refresh.shieldDevTriggerUrlLabel",
        }),
        { target: { value: "https://example.invalid/protected" } },
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "settings:refresh.shieldDevTriggerStart",
        }),
      )
      expect(
        screen.queryByRole("group", { name: "This run" }),
      ).not.toBeInTheDocument()
      fireEvent.click(
        screen.getByRole("button", {
          name: "common:actions.cancel",
        }),
      )

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000)
      })

      expect(executeProtectionBypassTaskMock).toHaveBeenCalledTimes(1)
      expect(readBrowserFocusStateMock).toHaveBeenCalledTimes(1)
      expect(createBrowserFocusObservationMock).toHaveBeenCalledTimes(1)
      expect(
        screen.queryByRole("group", { name: "This run" }),
      ).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it("keeps the development trigger busy while the protected task is in flight", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    const pendingRequest = createDeferred<{
      success: boolean
      status: number
      data: string
    }>()
    executeProtectionBypassTaskMock.mockReturnValueOnce(pendingRequest.promise)

    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    fireEvent.change(
      screen.getByRole("spinbutton", {
        name: "settings:refresh.shieldDevTriggerDelayLabel",
      }),
      { target: { value: "0" } },
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:refresh.shieldDevTriggerStart",
      }),
    )

    const busyButton = await screen.findByRole("button", {
      name: "settings:refresh.shieldDevTriggerRunning",
    })

    // The protected request runs for as long as the target page takes, so the
    // trigger needs a busy state and a progress affordance rather than only a
    // relabelled button.
    expect(busyButton).toHaveAttribute("aria-busy", "true")
    expect(busyButton.querySelector("svg.animate-spin")).not.toBeNull()

    await act(async () => {
      pendingRequest.resolve({ success: true, status: 200, data: "ok" })
      await pendingRequest.promise
    })

    await waitFor(() => {
      const idleButton = screen.getByRole("button", {
        name: "settings:refresh.shieldDevTriggerStart",
      })
      expect(idleButton).not.toHaveAttribute("aria-busy")
      expect(idleButton.querySelector("svg.animate-spin")).toBeNull()
    })
  })

  it("cancels focus observation without updating after unmount", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    const pendingRequest = createDeferred<{
      success: boolean
      status: number
      data: string
    }>()
    executeProtectionBypassTaskMock.mockReturnValueOnce(pendingRequest.promise)
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined)

    try {
      const view = render(<ShieldSettings />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })
      fireEvent.change(
        screen.getByRole("spinbutton", {
          name: "settings:refresh.shieldDevTriggerDelayLabel",
        }),
        { target: { value: "0" } },
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "settings:refresh.shieldDevTriggerStart",
        }),
      )
      await waitFor(() => {
        expect(executeProtectionBypassTaskMock).toHaveBeenCalledTimes(1)
      })

      view.unmount()
      expect(focusObservationController.cancel).toHaveBeenCalledTimes(1)

      await act(async () => {
        pendingRequest.resolve({ success: true, status: 200, data: "ok" })
        await pendingRequest.promise
      })

      expect(focusObservationController.finish).toHaveBeenCalledTimes(1)
      expect(consoleError).not.toHaveBeenCalled()
    } finally {
      consoleError.mockRestore()
    }
  })

  it("does not start a request when focus sampling rejects after unmount", async () => {
    isDevelopmentModeMock.mockReturnValue(true)
    const pendingFocusRead = createDeferred<"focused">()
    readBrowserFocusStateMock.mockReturnValueOnce(pendingFocusRead.promise)
    const view = render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    fireEvent.change(
      screen.getByRole("spinbutton", {
        name: "settings:refresh.shieldDevTriggerDelayLabel",
      }),
      { target: { value: "0" } },
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:refresh.shieldDevTriggerStart",
      }),
    )
    expect(readBrowserFocusStateMock).toHaveBeenCalledTimes(1)

    view.unmount()
    await act(async () => {
      pendingFocusRead.reject(new Error("focus API unavailable"))
      await pendingFocusRead.promise.catch(() => undefined)
    })

    expect(createBrowserFocusObservationMock).not.toHaveBeenCalled()
    expect(executeProtectionBypassTaskMock).not.toHaveBeenCalled()
  })

  it("uses the selected existing behavior preset", async () => {
    const user = userEvent.setup()
    isDevelopmentModeMock.mockReturnValue(true)
    render(<ShieldSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await user.click(
      screen.getByRole("combobox", {
        name: "settings:refresh.shieldDevTriggerPresetLabel",
      }),
    )
    await user.click(
      await screen.findByRole("option", {
        name: "settings:refresh.shieldDevTriggerPresetCheckinScheduled",
      }),
    )
    await user.type(
      screen.getByRole("textbox", {
        name: "settings:refresh.shieldDevTriggerUrlLabel",
      }),
      "https://example.invalid/protected",
    )
    fireEvent.change(
      screen.getByRole("spinbutton", {
        name: "settings:refresh.shieldDevTriggerDelayLabel",
      }),
      { target: { value: "0" } },
    )
    await user.click(
      screen.getByRole("button", {
        name: "settings:refresh.shieldDevTriggerStart",
      }),
    )

    await waitFor(() => {
      expect(executeProtectionBypassTaskMock).toHaveBeenCalledWith(
        expect.objectContaining({
          execution: expect.objectContaining({
            feature: "checkin",
            trigger: "scheduled",
            surface: "background",
          }),
        }),
      )
    })
  })
})
