import userEvent from "@testing-library/user-event"
import { createRef, type ComponentProps } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { BASIC_SETTINGS_TAB_IDS } from "~/constants/basicSettingsTabs"
import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import AccountForm, {
  resolveRedetectedSiteType,
  type AccountFormHandle,
} from "~/features/AccountManagement/components/AccountDialog/form/AccountForm"
import { ACCOUNT_FORM_MOBILE_DEFAULT_OPEN } from "~/features/AccountManagement/components/AccountDialog/form/accountFormSections"
import { createEmptyAccountDialogDraft } from "~/features/AccountManagement/components/AccountDialog/models"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementSiteTypeOptionTestId,
} from "~/features/AccountManagement/testIds"
import { AUTO_CHECKIN_TARGET_IDS } from "~/features/BasicSettings/components/tabs/CheckinRedeem/searchTargets"
import enAccountDialog from "~/locales/en/accountDialog.json"
import enAutoCheckin from "~/locales/en/autoCheckin.json"
import enCommon from "~/locales/en/common.json"
import { mergeCheckInDiscoveryResults } from "~/services/checkin/autoCheckin/domain"
import * as notifications from "~/services/notifications/browserNotificationAvailability"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { SITE_TYPE_MISMATCH_OUTCOMES } from "~/services/siteDetection/siteTypeMismatch"
import { AuthTypeEnum } from "~/types"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from "~~/tests/test-utils/render"

import {
  createCheckIn,
  createProps,
  createVerificationGatedCheckIn,
  withSitePolicy,
} from "./AccountDialogForm.testSupport"

const mediaQueryState = {
  isSmallScreen: false,
}

const cookieValidation = vi.hoisted(() => ({ run: vi.fn() }))
vi.mock("~/services/accounts/cookieValidation", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("~/services/accounts/cookieValidation")
  >()),
  validateAccountCookie: cookieValidation.run,
}))

vi.mock("~/hooks/useMediaQuery", () => ({
  useIsSmallScreen: () => mediaQueryState.isSmallScreen,
  useMediaQuery: (query: string) =>
    query === "(max-width: 639px)"
      ? mediaQueryState.isSmallScreen
      : !mediaQueryState.isSmallScreen,
}))

vi.mock("~/features/AccountManagement/components/TagPicker", () => ({
  TagPicker: ({
    selectedTagIds,
    onSelectedTagIdsChange,
    placeholder,
  }: {
    selectedTagIds: string[]
    onSelectedTagIdsChange: (value: string[]) => void
    placeholder: string
  }) => (
    <button
      type="button"
      onClick={() => onSelectedTagIdsChange([...selectedTagIds, "tag-1"])}
    >
      {placeholder}
    </button>
  ),
}))

vi.mock("~/utils/core/formatters", () => ({
  formatLocaleDateTime: vi.fn(() => "formatted-expiry"),
}))

vi.mock("~/utils/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/navigation")>()),
  openSettingsTabInNewTab: vi.fn(),
}))

const { openSettingsTabInNewTab } = await import("~/utils/navigation")

describe("AccountDialog AccountForm", () => {
  beforeEach(() => {
    mediaQueryState.isSmallScreen = false
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("clears the previous site-type suggestion when redetection agrees", async () => {
    const mismatchFeedback = {
      kind: "completed" as const,
      decisionOutcome: "resolved" as const,
      selectedMethodDisabled: false,
      saveRequired: false,
      unknownReasons: [],
      siteTypeCheckOutcome: SITE_TYPE_MISMATCH_OUTCOMES.Mismatch,
      siteTypeSuggestion: {
        storedSiteType: SITE_TYPES.NEW_API,
        suggestedSiteType: SITE_TYPES.ROUTERPARK,
      },
    }
    expect(resolveRedetectedSiteType(SITE_TYPES.ROUTERPARK, null)).toBe(
      SITE_TYPES.ROUTERPARK,
    )
    expect(
      resolveRedetectedSiteType(SITE_TYPES.NEW_API, mismatchFeedback),
    ).toBe(SITE_TYPES.ROUTERPARK)
    expect(
      resolveRedetectedSiteType(SITE_TYPES.ROUTERPARK, {
        ...mismatchFeedback,
        siteTypeCheckOutcome: SITE_TYPE_MISMATCH_OUTCOMES.Agrees,
        siteTypeSuggestion: undefined,
      }),
    ).toBeUndefined()
    expect(
      resolveRedetectedSiteType(SITE_TYPES.ROUTERPARK, {
        ...mismatchFeedback,
        siteTypeCheckOutcome: SITE_TYPE_MISMATCH_OUTCOMES.Undetermined,
        siteTypeSuggestion: undefined,
      }),
    ).toBe(SITE_TYPES.ROUTERPARK)
  })

  it("keeps the detected type as a restore target after the draft stops matching the account", async () => {
    const onSiteTypeChange = vi.fn()
    const props = createProps()
    props.isDetected = true
    props.siteUrl = "https://detected.example.invalid"
    props.detectionAccountId = "saved-account"
    props.feedbackAccountId = "saved-account"
    props.draft.siteType = SITE_TYPES.NEW_API
    props.onSiteTypeChange = onSiteTypeChange

    const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)
    expect(
      await screen.findByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeDetection),
    ).toHaveTextContent("accountDialog:siteTypeSelector.detected.title")

    const manuallySelected: ComponentProps<typeof AccountForm> = {
      ...props,
      feedbackAccountId: undefined,
      draft: { ...props.draft, siteType: SITE_TYPES.ROUTERPARK },
    }
    rerender(<AccountForm {...withSitePolicy(manuallySelected)} />)

    expect(
      screen.getByText("accountDialog:siteTypeSelector.mismatch.title"),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "accountDialog:siteTypeSelector.restoreDetectedType",
      }),
    )
    expect(onSiteTypeChange).toHaveBeenCalledWith(SITE_TYPES.NEW_API)

    const changedUrl: ComponentProps<typeof AccountForm> = {
      ...manuallySelected,
      siteUrl: "https://other.example.invalid",
    }
    rerender(<AccountForm {...withSitePolicy(changedUrl)} />)

    expect(
      screen.queryByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeDetection),
    ).not.toBeInTheDocument()
  })

  it("does not reseed a cleared suggestion from a later manual choice", async () => {
    const props = createProps()
    props.isDetected = true
    props.siteUrl = "https://detected.example.invalid"
    props.detectionAccountId = "saved-account"
    props.feedbackAccountId = "saved-account"
    props.draft.siteType = SITE_TYPES.NEW_API

    const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)
    expect(
      await screen.findByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeDetection),
    ).toBeInTheDocument()

    const agreed: ComponentProps<typeof AccountForm> = {
      ...props,
      checkInRedetectionFeedback: {
        kind: "completed",
        decisionOutcome: "unknown",
        selectedMethodDisabled: false,
        saveRequired: false,
        unknownReasons: [],
        siteTypeCheckOutcome: SITE_TYPE_MISMATCH_OUTCOMES.Agrees,
      },
    }
    rerender(<AccountForm {...withSitePolicy(agreed)} />)
    expect(
      screen.queryByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeDetection),
    ).not.toBeInTheDocument()

    const manuallySelected: ComponentProps<typeof AccountForm> = {
      ...props,
      feedbackAccountId: undefined,
      draft: { ...props.draft, siteType: SITE_TYPES.ROUTERPARK },
    }
    rerender(<AccountForm {...withSitePolicy(manuallySelected)} />)

    expect(
      screen.queryByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeDetection),
    ).not.toBeInTheDocument()
  })
  it("seeds a fresh detection that lands after the URL changed", async () => {
    const props = createProps()
    props.isDetected = true
    props.siteUrl = "https://first.example.invalid"
    props.detectionAccountId = "saved-account"
    props.detectionRevision = 0
    props.draft.siteType = SITE_TYPES.NEW_API

    const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)
    expect(
      await screen.findByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeDetection),
    ).toHaveTextContent("accountDialog:siteTypeSelector.detected.title")

    const changedUrl: ComponentProps<typeof AccountForm> = {
      ...props,
      siteUrl: "https://second.example.invalid",
      draft: { ...props.draft, siteType: SITE_TYPES.ROUTERPARK },
    }
    rerender(<AccountForm {...withSitePolicy(changedUrl)} />)
    expect(
      screen.queryByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeDetection),
    ).not.toBeInTheDocument()

    const detected: ComponentProps<typeof AccountForm> = {
      ...changedUrl,
      detectionRevision: 1,
      draft: { ...changedUrl.draft, siteType: SITE_TYPES.VELOERA },
    }
    rerender(<AccountForm {...withSitePolicy(detected)} />)

    expect(
      await screen.findByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeDetection),
    ).toHaveTextContent("accountDialog:siteTypeSelector.detected.title")
  })

  it("renders the desktop sections in the expected order and groups auth fields together", async () => {
    const props = createProps()

    render(<AccountForm {...withSitePolicy(props)} />)

    const sections = await screen.findAllByTestId(
      /^account-management-account-form-section-(site-info|auth|tags-notes|check-in|balance)$/,
    )
    expect(sections).toHaveLength(5)
    expect(sections.map((section) => section.dataset.testid)).toEqual([
      "account-management-account-form-section-site-info",
      "account-management-account-form-section-auth",
      "account-management-account-form-section-tags-notes",
      "account-management-account-form-section-check-in",
      "account-management-account-form-section-balance",
    ])

    expect(
      screen.getByText("accountDialog:sections.siteInfo.title"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("accountDialog:sections.accountAuth.title"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("accountDialog:sections.tagsAndNotes.title"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("accountDialog:sections.checkInConfig.title"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("accountDialog:form.checkIn.status.label"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("accountDialog:form.checkIn.status.unsupported"),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("switch", {
        name: "accountDialog:form.checkIn.status.label",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByText("accountDialog:sections.balanceAndStats.title"),
    ).toBeInTheDocument()

    const authSection = screen.getByTestId(
      "account-management-account-form-section-auth",
    )
    expect(
      within(authSection).getByRole("combobox", {
        name: "accountDialog:siteInfo.authMethod",
      }),
    ).toBeInTheDocument()
    expect(within(authSection).getByDisplayValue("alice")).toBeInTheDocument()
    expect(
      within(authSection).getByPlaceholderText(
        "accountDialog:form.identity.userId",
      ),
    ).toBeInTheDocument()
    expect(
      within(authSection).getByDisplayValue("secret-token"),
    ).toBeInTheDocument()
  })

  it("omits login guidance when login is not available for the current authentication mode", () => {
    const props = createProps()
    props.siteUrl = "https://anyrouter.top"
    props.draft.siteType = SITE_TYPES.ANYROUTER
    props.draft.authType = AuthTypeEnum.AccessToken
    props.draft.checkIn = createCheckIn({ siteType: SITE_TYPES.ANYROUTER })

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      screen.queryByRole("combobox", { name: "accountDialog:login.method" }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionLogin),
    ).not.toBeInTheDocument()
  })

  it("omits guidance when account login has no current purpose", () => {
    const props = createProps()
    props.draft.login = undefined

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      screen.queryByRole("combobox", { name: "accountDialog:login.method" }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionLogin),
    ).not.toBeInTheDocument()
  })

  it("propagates auth type changes from the grouped auth section", async () => {
    const user = userEvent.setup()
    const props = createProps()

    render(<AccountForm {...withSitePolicy(props)} />)

    await user.click(
      await screen.findByTestId("account-management-auth-type-trigger"),
    )
    await user.click(
      await screen.findByRole("option", {
        name: "accountDialog:siteInfo.authType.cookieAuth",
      }),
    )

    expect(props.onAuthTypeChange).toHaveBeenCalledWith(AuthTypeEnum.Cookie)
  })

  it("uses text input for manual account identities across account site types", async () => {
    const props = createProps()

    const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)

    const newApiUserIdInput = await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput,
    )
    expect(newApiUserIdInput).toHaveAttribute("type", "text")
    expect(newApiUserIdInput).toHaveAttribute("autocomplete", "off")
    expect(newApiUserIdInput).toHaveAttribute(
      "placeholder",
      "accountDialog:form.identity.userId",
    )
    expect(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.usernameInput),
    ).toBeRequired()
    expect(newApiUserIdInput).toBeRequired()
    expect(
      screen.getByText("accountDialog:form.identity.username").closest("label"),
    ).toHaveTextContent("*")
    expect(
      screen.getByText("accountDialog:form.identity.userId").closest("label"),
    ).toHaveTextContent("*")

    props.draft.siteType = SITE_TYPES.AIHUBMIX
    props.draft.userId = "aihubmix-user"

    rerender(<AccountForm {...withSitePolicy(props)} />)

    const userIdInput = screen.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput,
    )
    expect(userIdInput).toHaveAttribute("type", "text")
    expect(userIdInput).toHaveAttribute("autocomplete", "off")
    expect(userIdInput).toHaveAttribute(
      "placeholder",
      "accountDialog:form.identity.userId",
    )
  })

  it("only lists account site types in the site type selector", async () => {
    const user = userEvent.setup()
    const props = createProps()

    render(<AccountForm {...withSitePolicy(props)} />)

    await user.click(
      await screen.findByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    )

    expect(
      await screen.findByTestId(
        getAccountManagementSiteTypeOptionTestId(SITE_TYPES.NEW_API),
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByTestId(
        getAccountManagementSiteTypeOptionTestId(SITE_TYPES.SUB2API),
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByTestId(
        getAccountManagementSiteTypeOptionTestId(SITE_TYPES.SHAREDCHAT),
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByTestId(
        getAccountManagementSiteTypeOptionTestId(SITE_TYPES.UNKNOWN),
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByTestId(
        getAccountManagementSiteTypeOptionTestId(SITE_TYPES.OCTOPUS),
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByTestId(
        getAccountManagementSiteTypeOptionTestId(SITE_TYPES.AXON_HUB),
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByTestId(
        getAccountManagementSiteTypeOptionTestId(SITE_TYPES.CLAUDE_CODE_HUB),
      ),
    ).not.toBeInTheDocument()
  })

  it("disables auth type changes when the account data is detected", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.isDetected = true

    render(<AccountForm {...withSitePolicy(props)} />)

    const authTypeTrigger = await screen.findByTestId(
      "account-management-auth-type-trigger",
    )
    expect(authTypeTrigger).toBeDisabled()

    await user.click(authTypeTrigger)

    expect(
      screen.queryByRole("option", {
        name: "accountDialog:siteInfo.authType.cookieAuth",
      }),
    ).not.toBeInTheDocument()
    expect(props.onAuthTypeChange).not.toHaveBeenCalled()
  })

  it("uses a consistent section subtree on mobile and honors the default-open layout", async () => {
    mediaQueryState.isSmallScreen = true
    const user = userEvent.setup()
    const props = createProps()

    render(<AccountForm {...withSitePolicy(props)} />)

    const siteInfoSection = await screen.findByTestId(
      "account-management-account-form-section-site-info",
    )
    const authSection = screen.getByTestId(
      "account-management-account-form-section-auth",
    )
    const balanceSection = screen.getByTestId(
      "account-management-account-form-section-balance",
    )

    expect(siteInfoSection).toHaveAttribute("data-layout", "mobile-collapsible")
    expect(siteInfoSection).toHaveAttribute(
      "data-default-open",
      String(ACCOUNT_FORM_MOBILE_DEFAULT_OPEN["site-info"]),
    )
    expect(authSection).toHaveAttribute(
      "data-default-open",
      String(ACCOUNT_FORM_MOBILE_DEFAULT_OPEN["account-auth"]),
    )
    expect(balanceSection).toHaveAttribute(
      "data-default-open",
      String(ACCOUNT_FORM_MOBILE_DEFAULT_OPEN.balance),
    )

    expect(
      within(siteInfoSection).getByText(
        "accountDialog:sections.siteInfo.title",
      ),
    ).toBeInTheDocument()
    expect(
      within(authSection).getByRole("combobox", {
        name: "accountDialog:siteInfo.authMethod",
      }),
    ).toBeInTheDocument()
    expect(
      within(balanceSection).queryByPlaceholderText(
        "accountDialog:form.financial.exchangeRate.placeholder",
      ),
    ).not.toBeInTheDocument()

    await user.click(
      within(balanceSection).getByRole("button", {
        name: /accountDialog:sections\.balanceAndStats\.title/i,
      }),
    )

    expect(
      within(balanceSection).getByPlaceholderText(
        "accountDialog:form.financial.exchangeRate.placeholder",
      ),
    ).toBeInTheDocument()
  })

  it.each([
    ["username", ACCOUNT_MANAGEMENT_TEST_IDS.usernameInput],
    ["userId", ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput],
  ] as const)(
    "opens the mobile authentication section to focus %s",
    async (field, id) => {
      mediaQueryState.isSmallScreen = true
      const props = createProps()
      const ref = createRef<AccountFormHandle>()
      const user = userEvent.setup()
      render(<AccountForm {...withSitePolicy(props)} ref={ref} />)
      const auth = within(
        await screen.findByTestId(
          ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionAuth,
        ),
      )
      await user.click(
        auth.getByRole("button", {
          name: "accountDialog:sections.accountAuth.title",
        }),
      )
      expect(screen.queryByTestId(id)).not.toBeInTheDocument()
      act(() => ref.current?.focusIssue(field))
      expect(await screen.findByTestId(id)).toHaveFocus()
    },
  )

  it.each([false, true])(
    "propagates core field edits, exposes access-token controls, and surfaces validation states (continuous: %s)",
    async (continuous) => {
      const user = userEvent.setup()
      const props = createProps()
      props.continuous = continuous
      props.draft.exchangeRate = "0"
      props.draft.manualBalanceUsd = "-1"
      props.isManualBalanceUsdInvalid = true

      render(<AccountForm {...withSitePolicy(props)} />)

      const accessTokenInput = await screen.findByDisplayValue("secret-token")
      expect(accessTokenInput).toHaveAttribute("type", "password")
      expect(
        screen.getByText("accountDialog:form.financial.exchangeRate.invalid"),
      ).toBeInTheDocument()
      expect(
        screen.getByText("accountDialog:form.financial.manualBalance.error"),
      ).toBeInTheDocument()

      fireEvent.change(await screen.findByDisplayValue("Example Site"), {
        target: { value: "Example Site Updated" },
      })
      fireEvent.change(screen.getByDisplayValue("alice"), {
        target: { value: "alice cooper" },
      })
      fireEvent.change(
        screen.getByPlaceholderText("accountDialog:form.identity.userId"),
        {
          target: { value: "77" },
        },
      )
      fireEvent.change(accessTokenInput, {
        target: { value: "secret-token next" },
      })
      await user.click(
        screen.getByRole("button", {
          name: "accountDialog:form.credentials.accessToken.show",
        }),
      )
      fireEvent.change(
        screen.getByPlaceholderText(
          "accountDialog:form.financial.exchangeRate.placeholder",
        ),
        { target: { value: "8.8" } },
      )
      fireEvent.change(
        screen.getByPlaceholderText(
          "accountDialog:form.financial.manualBalance.placeholder",
        ),
        { target: { value: "12.5" } },
      )
      await user.click(
        screen.getByRole("switch", {
          name: "accountDialog:form.financial.excludeFromTotalBalance.label",
        }),
      )
      await user.click(
        screen.getByRole("switch", {
          name: "accountDialog:form.financial.excludeFromTodayIncome.label",
        }),
      )
      await user.click(
        screen.getByRole("button", {
          name: "ui:tagPicker.placeholder",
        }),
      )
      fireEvent.change(
        screen.getByPlaceholderText("accountDialog:form.notes.placeholder"),
        {
          target: { value: "existing note updated" },
        },
      )

      expect(props.onSiteNameChange).toHaveBeenLastCalledWith(
        "Example Site Updated",
      )
      expect(props.onUsernameChange).toHaveBeenLastCalledWith("alice cooper")
      expect(props.onUserIdChange).toHaveBeenLastCalledWith("77")
      expect(props.onAccessTokenChange).toHaveBeenLastCalledWith(
        "secret-token next",
      )
      expect(props.onShowAccessTokenChange).toHaveBeenCalledWith(true)
      expect(props.onExchangeRateChange).toHaveBeenLastCalledWith("8.8")
      expect(props.onManualBalanceUsdChange).toHaveBeenLastCalledWith("12.5")
      expect(props.onExcludeFromTotalBalanceChange).toHaveBeenCalledWith(true)
      expect(props.onExcludeFromTodayIncomeChange).toHaveBeenCalledWith(true)
      expect(props.onSelectedTagIdsChange).toHaveBeenCalledWith(["tag-1"])
      expect(props.onNotesChange).toHaveBeenLastCalledWith(
        "existing note updated",
      )
    },
  )

  it("renders the access token as visible text when showAccessToken is enabled", async () => {
    const props = createProps()
    props.showAccessToken = true

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(await screen.findByDisplayValue("secret-token")).toHaveAttribute(
      "type",
      "text",
    )
  })

  it.each([false, true])(
    "shows cookie-auth import fallback UI and permission guidance when cookie auth is selected (continuous: %s)",
    async (continuous) => {
      const user = userEvent.setup()
      const props = createProps()
      props.continuous = continuous
      props.draft.authType = AuthTypeEnum.Cookie
      props.draft.cookieAuthSessionCookie = "session=abc"
      props.isImportingCookies = true
      props.showCookiePermissionWarning = true

      render(<AccountForm {...withSitePolicy(props)} />)

      expect(
        await screen.findByText(
          "accountDialog:messages.importCookiesPermissionDenied",
        ),
      ).toBeInTheDocument()
      const importButton = screen.getByRole("button", {
        name: "accountDialog:messages.importCookiesLoading",
      })
      expect(importButton).toHaveAttribute("aria-busy", "true")
      expect(importButton).toBeDisabled()

      await user.click(importButton)
      expect(props.onImportCookieAuthSessionCookie).not.toHaveBeenCalled()

      const permissionHelpButton = screen.getByRole("button", {
        name: "accountDialog:form.cookie.permissions.helpAction",
      })
      expect(permissionHelpButton).not.toHaveAttribute("aria-busy")
      await user.click(permissionHelpButton)
      fireEvent.change(screen.getByDisplayValue("session=abc"), {
        target: { value: "session=abc; Path=/" },
      })

      expect(props.onOpenCookiePermissionSettings).toHaveBeenCalledTimes(1)
      expect(props.onCookieAuthSessionCookieChange).toHaveBeenLastCalledWith(
        "session=abc; Path=/",
      )
    },
  )

  it("marks the cookie-auth textarea as required and shows the idle import CTA", async () => {
    const props = createProps()
    props.draft.authType = AuthTypeEnum.Cookie

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      await screen.findByRole("button", {
        name: "accountDialog:form.cookie.import.label",
      }),
    ).toBeEnabled()
    expect(
      await screen.findByPlaceholderText(
        "accountDialog:form.cookie.session.placeholder",
      ),
    ).toBeRequired()
  })

  it.each([false, true])(
    "shows compact Cookie permission guidance with accessible details (continuous: %s)",
    async (continuous) => {
      const user = userEvent.setup()
      const props = createProps()
      props.draft.authType = AuthTypeEnum.Cookie
      props.cookieAuthPermissionsGranted = false
      props.continuous = continuous

      const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)

      const recommendation = await screen.findByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.cookiePermissionRecommendation,
      )
      expect(recommendation).toHaveRole("note")
      expect(recommendation).toHaveTextContent(
        "accountDialog:form.cookie.permissions.needed",
      )
      expect(
        screen.getByText(
          "accountDialog:form.cookie.permissions.recommendationDesc",
        ),
      ).toBeInTheDocument()
      expect(
        screen.queryByText("accountDialog:form.cookiePermissionManualFallback"),
      ).not.toBeInTheDocument()

      const grantButton = screen.getByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.cookiePermissionGrantButton,
      )
      expect(grantButton).toHaveTextContent(
        "accountDialog:form.cookie.permissions.enableShort",
      )
      await user.click(grantButton)

      expect(props.onRequestCookieAuthPermissions).toHaveBeenCalledTimes(1)

      props.isRequestingCookieAuthPermissions = true
      rerender(<AccountForm {...withSitePolicy(props)} />)

      const applyingButton = screen.getByRole("button", {
        name: "common:status.applying",
      })
      expect(applyingButton).toBeDisabled()
      expect(applyingButton).toHaveAttribute("aria-busy", "true")
      await user.click(applyingButton)
      expect(props.onRequestCookieAuthPermissions).toHaveBeenCalledTimes(1)
      expect(
        screen.getByPlaceholderText(
          "accountDialog:form.cookie.session.placeholder",
        ),
      ).toBeRequired()
    },
  )

  it("defaults to Browser session and lets the user select Independent session", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.SUB2API
    const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)
    const browserSession = await screen.findByRole("radio", {
      name: "accountDialog:form.session.sub2api.browserSession",
    })
    const independentSession = screen.getByRole("radio", {
      name: "accountDialog:form.session.sub2api.independentSession",
    })
    expect(browserSession).toBeChecked()
    expect(browserSession).toHaveAccessibleDescription(
      "accountDialog:form.session.sub2api.browserSessionDescription",
    )
    expect(independentSession).not.toBeChecked()
    expect(independentSession).toHaveAccessibleDescription(
      "accountDialog:form.session.sub2api.independentSessionDescription",
    )
    expect(
      screen.queryByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiManualDisclosure),
    ).not.toBeInTheDocument()
    await userEvent.click(independentSession)
    expect(props.onSub2apiUseRefreshTokenChange).toHaveBeenCalledWith(true)
    props.draft.sub2apiUseRefreshToken = true
    rerender(<AccountForm {...withSitePolicy(props)} />)
    expect(independentSession).toBeChecked()
  })

  it("keeps the manual disclosure open when clicking the selected Independent session", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.draft.siteType = SITE_TYPES.SUB2API
    props.draft.sub2apiUseRefreshToken = true
    render(<AccountForm {...withSitePolicy(props)} />)

    const selectedMode = await screen.findByRole("radio", {
      name: "accountDialog:form.session.sub2api.independentSession",
    })
    expect(selectedMode).toBeChecked()
    const manual = screen.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiManualDisclosure,
    )
    await user.click(manual)
    await user.click(
      screen.getByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiIndependentSessionOption,
      ),
    )
    expect(props.onSub2apiUseRefreshTokenChange).not.toHaveBeenCalled()
    expect(manual).toHaveAttribute("aria-expanded", "true")
  })

  it.each([false, true])(
    "renders Sub2API refresh-token controls, visibility toggles, and expiry metadata (continuous: %s)",
    async (continuous) => {
      const user = userEvent.setup()
      const props = createProps()
      props.continuous = continuous
      props.draft.siteType = SITE_TYPES.SUB2API
      props.draft.sub2apiUseRefreshToken = true
      props.draft.sub2apiRefreshToken = "refresh-secret"
      props.draft.sub2apiTokenExpiresAt = 1700000000000
      props.isImportingSub2apiSession = true

      const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)

      expect(
        await screen.findByText(
          "accountDialog:form.session.sub2api.sessionConfigured",
        ),
      ).toBeInTheDocument()
      expect(
        screen.getByText(
          "accountDialog:form.checkIn.selection.automaticPending",
        ),
      ).toBeInTheDocument()
      expect(
        screen.queryByText("accountDialog:form.checkIn.status.desc"),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole("switch", {
          name: "accountDialog:form.checkIn.status.label",
        }),
      ).not.toBeInTheDocument()
      expect(
        screen.getByText("formatted-expiry", { exact: false }),
      ).toBeVisible()
      const disclosure = screen.getByRole("button", {
        name: "accountDialog:form.session.sub2api.manualEdit",
      })
      expect(disclosure).toHaveAttribute("aria-expanded", "false")
      expect(screen.queryByDisplayValue("refresh-secret")).toBeNull()
      await user.click(disclosure)

      const refreshTokenInput = screen.getByDisplayValue("refresh-secret")
      expect(refreshTokenInput).toHaveAttribute("type", "password")

      await user.click(
        screen.getByRole("button", {
          name: "accountDialog:form.session.sub2api.showRefreshToken",
        }),
      )
      expect(screen.getByDisplayValue("refresh-secret")).toHaveAttribute(
        "type",
        "text",
      )

      fireEvent.change(screen.getByDisplayValue("refresh-secret"), {
        target: { value: "refresh-secret-next" },
      })

      expect(props.onSub2apiRefreshTokenChange).toHaveBeenLastCalledWith(
        "refresh-secret-next",
      )

      expect(props.onImportSub2apiSession).not.toHaveBeenCalled()
      const importingButton = screen.getByRole("button", {
        name: "accountDialog:form.session.sub2api.importing",
      })
      expect(importingButton).toBeDisabled()
      expect(importingButton).toHaveAttribute("aria-busy", "true")

      props.isImportingSub2apiSession = false
      rerender(<AccountForm {...withSitePolicy(props)} />)

      await user.click(
        screen.getByRole("button", {
          name: "accountDialog:form.session.sub2api.importRefreshToken",
        }),
      )
      expect(props.onImportSub2apiSession).toHaveBeenCalledTimes(1)
      await user.click(
        screen.getByRole("radio", {
          name: "accountDialog:form.session.sub2api.browserSession",
        }),
      )
      expect(props.onSub2apiUseRefreshTokenChange).toHaveBeenCalledWith(false)
      expect(disclosure).toHaveAttribute("aria-expanded", "false")
    },
  )

  it("focuses the visible session action after validation and the input when manual options are open", async () => {
    const props = createProps()
    props.siteUrl = "https://confirmed.example"
    props.draft.siteType = SITE_TYPES.SUB2API
    props.draft.sub2apiUseRefreshToken = true
    props.draft.login = {
      methodId: "password",
      credentials: { username: "member", password: "secret" },
    }
    props.draft.userId = "17"
    props.isWebsiteSessionBound = true
    props.onAcquireSub2apiSession = vi.fn()
    props.validationIssues = [{ field: "refreshToken", kind: "missing" }]
    props.feedbackStage = "submitted"
    const ref = createRef<AccountFormHandle>()
    const user = userEvent.setup()
    const { rerender } = render(
      <AccountForm {...withSitePolicy(props)} ref={ref} />,
    )
    const acquire = await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiLoginSessionButton,
    )
    act(() => ref.current?.focusIssue("refreshToken"))
    expect(acquire).toHaveFocus()
    expect(acquire).not.toHaveAttribute("aria-invalid")
    expect(acquire).toHaveAccessibleDescription(
      /accountDialog:form\.session\.sub2api\.validationAcquire/,
    )
    const disclosure = screen.getByRole("button", {
      name: "accountDialog:form.session.sub2api.manualImport",
    })
    await user.click(disclosure)
    expect(
      screen.getByText("accountDialog:form.session.sub2api.importBoundHelp"),
    ).toBeVisible()
    expect(
      screen.queryByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiImportSessionButton,
      ),
    ).toBeNull()
    const token = screen.getByLabelText(
      "accountDialog:form.session.sub2api.refreshToken",
    )
    expect(token).toHaveAttribute("aria-invalid", "true")
    expect(token).toHaveAccessibleDescription(
      "accountDialog:form.session.sub2api.validationPaste accountDialog:form.session.sub2api.importBoundHelp",
    )
    const feedback = screen.getByText(
      "accountDialog:form.session.sub2api.validationPaste",
    )
    expect(token.closest('[data-slot="field"]')).toContainElement(feedback)
    act(() => ref.current?.focusIssue("refreshToken"))
    expect(token).toHaveFocus()
    await user.click(disclosure)
    props.draft.sub2apiRefreshToken = "issued"
    rerender(<AccountForm {...withSitePolicy(props)} ref={ref} />)
    expect(acquire).toHaveAccessibleName(
      "accountDialog:form.session.sub2api.reacquire",
    )
    expect(
      screen.queryByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiRefreshTokenInput,
      ),
    ).toBeNull()
  })

  it("guides manual entry when the editor has no independent login action", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.SUB2API
    props.draft.sub2apiUseRefreshToken = true
    props.validationIssues = [{ field: "refreshToken", kind: "missing" }]
    props.feedbackStage = "submitted"
    const user = userEvent.setup()
    render(<AccountForm {...withSitePolicy(props)} />)
    const disclosure = await screen.findByRole("button", {
      name: "accountDialog:form.session.sub2api.manualImport",
    })
    expect(disclosure).not.toHaveAttribute("aria-invalid")
    expect(disclosure).toHaveAccessibleDescription(
      "accountDialog:form.session.sub2api.validationManual",
    )
    await user.click(disclosure)
    expect(
      screen.getByLabelText("accountDialog:form.session.sub2api.refreshToken"),
    ).toHaveAccessibleDescription("accountDialog:validation.requiredField")
  })

  it("focuses login setup without marking the button as an invalid field", async () => {
    const props = createProps()
    props.siteUrl = "https://ordinary.example"
    props.draft.siteType = SITE_TYPES.SUB2API
    props.draft.sub2apiUseRefreshToken = true
    props.draft.login = undefined
    props.isWebsiteSessionBound = true
    props.onAcquireSub2apiSession = vi.fn()
    props.validationIssues = [{ field: "refreshToken", kind: "missing" }]
    props.feedbackStage = "submitted"
    const ref = createRef<AccountFormHandle>()
    render(<AccountForm {...withSitePolicy(props)} ref={ref} />)
    const setup = await screen.findByRole("button", {
      name: "accountDialog:form.session.sub2api.loginSetupAction",
    })
    act(() => ref.current?.focusIssue("refreshToken"))
    expect(setup).toHaveFocus()
    expect(setup).not.toHaveAttribute("aria-invalid")
    expect(setup).toHaveAccessibleDescription(
      "accountDialog:form.session.sub2api.validationSetup",
    )
    await userEvent.setup().click(
      screen.getByRole("button", {
        name: "accountDialog:form.session.sub2api.manualImport",
      }),
    )
    expect(
      screen.getByText(
        "accountDialog:form.session.sub2api.importBoundUnavailable",
      ),
    ).toBeVisible()
    expect(
      screen.getByLabelText("accountDialog:form.session.sub2api.refreshToken"),
    ).toHaveAccessibleDescription(
      "accountDialog:form.session.sub2api.validationPaste accountDialog:form.session.sub2api.importBoundUnavailable",
    )
    expect(
      screen.queryByText("accountDialog:form.session.sub2api.importBoundHelp"),
    ).toBeNull()
  })

  it("asks for the User ID after validation when Account Login is already configured", async () => {
    const props = createProps()
    props.siteUrl = "https://ordinary.example"
    props.draft.siteType = SITE_TYPES.SUB2API
    props.draft.userId = ""
    props.draft.sub2apiUseRefreshToken = true
    props.draft.login = {
      methodId: "password",
      credentials: { username: "member@example.com", password: "secret" },
    }
    props.onAcquireSub2apiSession = vi.fn()
    props.validationIssues = [{ field: "refreshToken", kind: "missing" }]
    props.feedbackStage = "submitted"
    const ref = createRef<AccountFormHandle>()
    render(<AccountForm {...withSitePolicy(props)} ref={ref} />)

    const disclosure = await screen.findByRole("button", {
      name: "accountDialog:form.session.sub2api.manualImport",
    })
    expect(
      screen.getByText("accountDialog:form.session.sub2api.validationUserId"),
    ).toBeVisible()
    expect(disclosure).toHaveAccessibleDescription(
      "accountDialog:form.session.sub2api.validationUserId",
    )
    act(() => ref.current?.focusIssue("refreshToken"))
    expect(disclosure).toHaveFocus()
  })

  it("explains a blocked Sub2API login handoff and allows preparation to be retried", async () => {
    const props = createProps()
    props.siteUrl = "https://ordinary.example"
    props.draft.siteType = SITE_TYPES.SUB2API
    props.draft.userId = "17"
    props.draft.sub2apiUseRefreshToken = true
    props.draft.login = {
      methodId: "password",
      credentials: { username: "member@example.com", password: "secret" },
    }
    const retry = vi.fn()
    props.onAcquireSub2apiSession = vi.fn()
    props.sub2apiSessionContinuation = {
      disabled: true,
      isPending: false,
      sidePanelSupported: true,
      errorMessage: "Preparation failed",
      onContinue: vi.fn(),
      onRetry: retry,
    }
    render(<AccountForm {...withSitePolicy(props)} />)
    const error = await screen.findByRole("alert")
    expect(error).toHaveTextContent("Preparation failed")
    expect(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiLoginSessionButton),
    ).toBeDisabled()
    const user = userEvent.setup()
    await user.click(
      screen.getByRole("button", {
        name: "accountDialog:form.session.sub2api.manualImport",
      }),
    )
    await user.click(
      screen.getByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiImportSessionButton,
      ),
    )
    expect(props.onImportSub2apiSession).toHaveBeenCalledOnce()
    expect(props.sub2apiSessionContinuation.onContinue).not.toHaveBeenCalled()
    await user.click(
      within(error).getByRole("button", { name: "common:actions.retry" }),
    )
    expect(retry).toHaveBeenCalledOnce()
  })

  it("shows Sub2API login prerequisites and focuses Account Login from the refresh fields", async () => {
    const props = createProps()
    props.siteUrl = "https://ordinary.example"
    props.draft.siteType = SITE_TYPES.SUB2API
    props.draft.userId = ""
    props.draft.login = undefined
    props.draft.sub2apiUseRefreshToken = true
    props.onAcquireSub2apiSession = vi.fn()
    render(<AccountForm {...withSitePolicy(props)} />)
    expect(
      await screen.findByText(
        "accountDialog:form.session.sub2api.loginNeedsUserIdAndSetup",
      ),
    ).toBeVisible()
    await userEvent.setup().click(
      screen.getByRole("button", {
        name: "accountDialog:form.session.sub2api.loginSetupAction",
      }),
    )
    expect(
      screen.getByRole("combobox", { name: "accountDialog:login.method" }),
    ).toHaveFocus()
  })
  it.each([
    ["", true, "session.sub2api.loginNeedsUserId"],
    ["17", false, "session.sub2api.loginNeedsSetup"],
  ] as const)(
    "offers only the missing login setup step for user %j (configured %s)",
    async (userId, configured, message) => {
      const props = createProps()
      props.siteUrl = "https://ordinary.example"
      props.draft.siteType = SITE_TYPES.SUB2API
      props.draft.sub2apiUseRefreshToken = true
      props.draft.userId = userId
      props.draft.login = configured
        ? {
            methodId: "password",
            credentials: { username: "member@example.com", password: "secret" },
          }
        : undefined
      props.onAcquireSub2apiSession = vi.fn()
      render(<AccountForm {...withSitePolicy(props)} />)
      expect(
        await screen.findByText(`accountDialog:form.${message}`),
      ).toBeVisible()
      expect(
        screen.getAllByText(
          "accountDialog:form.session.sub2api.independentSession",
        ),
      ).toHaveLength(1)
      expect(
        screen.queryByTestId(
          ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiLoginSectionAcquireButton,
        ),
      ).not.toBeInTheDocument()
      const setup = screen.queryByRole("button", {
        name: "accountDialog:form.session.sub2api.loginSetupAction",
      })
      if (configured) expect(setup).toBeNull()
      else expect(setup).toBeVisible()
    },
  )

  it.each(["editor", "sidePanel", "fullPage"] as const)(
    "offers login acquisition with a separate manual disclosure in the %s",
    async (context) => {
      const props = createProps()
      props.siteUrl = "https://ordinary.example"
      props.draft.siteType = SITE_TYPES.SUB2API
      props.draft.sub2apiUseRefreshToken = true
      props.draft.userId = "17"
      props.draft.login = {
        methodId: "password",
        credentials: { username: "member@example.com", password: "secret" },
      }
      props.onAcquireSub2apiSession = vi.fn()
      const continueLogin = vi.fn()
      if (context !== "editor") {
        props.sub2apiSessionContinuation = {
          isPending: false,
          sidePanelSupported: context === "sidePanel",
          onContinue: continueLogin,
        }
      }
      const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)
      const disclosure = await screen.findByRole("button", {
        name: "accountDialog:form.session.sub2api.manualImport",
      })
      expect(disclosure).toHaveAttribute("aria-expanded", "false")
      expect(
        screen.queryByTestId(
          ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiImportSessionButton,
        ),
      ).toBeNull()
      await userEvent.setup().click(disclosure)
      const original = await screen.findByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiImportSessionButton,
      )
      expect(original).toHaveTextContent(
        "accountDialog:form.session.sub2api.importRefreshToken",
      )
      expect(original).toHaveAccessibleDescription(
        "accountDialog:form.session.sub2api.importSessionHelp",
      )
      const token = screen.getByLabelText(
        "accountDialog:form.session.sub2api.refreshToken",
      )
      expect(token.closest('[data-slot="field"]')).toContainElement(original)
      const user = userEvent.setup()
      await user.click(original)
      expect(props.onImportSub2apiSession).toHaveBeenCalledOnce()
      expect(props.onAcquireSub2apiSession).not.toHaveBeenCalled()
      expect(continueLogin).not.toHaveBeenCalled()
      const loginButton = screen.getByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiLoginSessionButton,
      )
      expect(loginButton).toHaveAccessibleName(
        "accountDialog:form.session.sub2api.loginForSession",
      )
      expect(
        screen.getByText("accountDialog:form.session.sub2api.noSession"),
      ).toBeVisible()
      expect(loginButton).toHaveAccessibleDescription(
        context === "editor"
          ? "accountDialog:form.session.sub2api.loginSessionHelp"
          : context === "sidePanel"
            ? "accountDialog:form.session.sub2api.loginSidePanelHelp"
            : "accountDialog:form.session.sub2api.loginFullPageHelp",
      )
      expect(loginButton.querySelector("svg.lucide-log-in")).toBeInTheDocument()
      await user.click(loginButton)
      if (context !== "editor") {
        expect(
          loginButton.querySelector("svg.lucide-arrow-up-right"),
        ).toBeInTheDocument()
        expect(continueLogin).toHaveBeenCalledExactlyOnceWith()
        expect(props.onAcquireSub2apiSession).not.toHaveBeenCalled()
      } else {
        expect(props.onAcquireSub2apiSession).toHaveBeenCalledOnce()
      }
      const localButton = screen.getByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiLoginSectionAcquireButton,
      )
      expect(localButton).toHaveAccessibleName(
        "accountDialog:form.session.sub2api.loginForSession",
      )
      await user.click(localButton)
      if (context === "editor") {
        expect(props.onAcquireSub2apiSession).toHaveBeenCalledTimes(2)
      } else {
        expect(continueLogin).toHaveBeenCalledTimes(2)
        expect(props.onAcquireSub2apiSession).not.toHaveBeenCalled()
      }
      props.draft.sub2apiRefreshToken = "issued"
      rerender(<AccountForm {...withSitePolicy(props)} />)
      expect(localButton).not.toBeInTheDocument()
      expect(
        screen.getByText("accountDialog:login.sub2apiSessionReady"),
      ).toBeVisible()
    },
  )

  it("stores a deployment's renamed check-in route for the selected method", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })
    props.draft.checkIn.selection = {
      mode: "manual",
      methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
    }
    props.draft.checkIn.methodKnowledge.methods[
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    ] = {
      detection: {
        outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
        evidence: { source: "probe", observedAt: 10 },
      },
    }
    const onCheckInChange = vi.mocked(props.onCheckInChange)

    render(<AccountForm {...withSitePolicy(props)} />)

    const field = await screen.findByLabelText(
      "accountDialog:form.checkIn.route.label",
    )
    expect(field).toHaveAttribute("placeholder", "/api/user/checkin")

    fireEvent.change(field, { target: { value: "/api/user/daily-9f3k" } })

    expect(onCheckInChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        routeOverrides: {
          [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: expect.objectContaining(
            { path: "/api/user/daily-9f3k" },
          ),
        },
      }),
    )
  })

  it("edits a native page path independently and blocks invalid destinations", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })
    props.draft.checkIn.customCheckIn = { url: "https://welfare.example/" }
    render(
      <form aria-label="Account editor">
        <AccountForm {...withSitePolicy(props)} />
      </form>,
    )
    const field = await screen.findByLabelText(
      "accountDialog:form.checkIn.page.path",
    )
    fireEvent.change(field, { target: { value: "//elsewhere.example/invite" } })
    expect(field).toBeInvalid()
    expect(field).toHaveValue("//elsewhere.example/invite")
    expect(props.onCheckInChange).not.toHaveBeenCalled()
    fireEvent.change(field, { target: { value: "/invite?tab=daily#/claim" } })
    expect(field).toBeValid()
    expect(props.onCheckInChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        nativePagePath: "/invite?tab=daily#/claim",
        customCheckIn: { url: "https://welfare.example/" },
      }),
    )
    fireEvent.change(field, { target: { value: "" } })
    expect(props.onCheckInChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ nativePagePath: undefined }),
    )
  })

  it("retains invalid route text and blocks form submission until corrected", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })
    render(
      <form aria-label="Account editor">
        <AccountForm {...withSitePolicy(props)} />
      </form>,
    )
    const field = await screen.findByLabelText(
      "accountDialog:form.checkIn.route.label",
    )
    await user.click(field)
    await user.paste("https://example.com/api/user/daily")

    expect(field).toHaveValue("https://example.com/api/user/daily")
    expect(
      screen.getByText("accountDialog:form.checkIn.route.invalid"),
    ).toBeVisible()
    expect(field).toBeInvalid()
    expect(
      (
        screen.getByRole("form", { name: "Account editor" }) as HTMLFormElement
      ).checkValidity(),
    ).toBe(false)
    expect(props.onCheckInChange).not.toHaveBeenCalled()

    await user.clear(field)
    await user.type(field, "/api/user/daily")
    expect(field).toHaveValue("/api/user/daily")
    expect(field).toBeValid()
    expect(
      screen.queryByText("accountDialog:form.checkIn.route.invalid"),
    ).not.toBeInTheDocument()
    expect(props.onCheckInChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        routeOverrides: {
          [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: expect.objectContaining(
            { path: "/api/user/daily" },
          ),
        },
      }),
    )
  })

  it("records manual provenance and a fresh timestamp after editing a discovered route", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })
    props.draft.checkIn.routeOverrides = {
      [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
        path: "/api/user/old",
        source: "discovery",
        observedAt: 1,
      },
    }
    render(<AccountForm {...withSitePolicy(props)} />)
    const field = await screen.findByLabelText(
      "accountDialog:form.checkIn.route.label",
    )
    const before = Date.now()
    fireEvent.change(field, { target: { value: "/api/user/manual" } })

    const updated = vi.mocked(props.onCheckInChange).mock.lastCall?.[0]
    expect(
      updated?.routeOverrides?.[AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn],
    ).toEqual({
      path: "/api/user/manual",
      source: "manual",
      observedAt: expect.any(Number),
    })
    expect(
      updated?.routeOverrides?.[AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]
        ?.observedAt,
    ).toBeGreaterThanOrEqual(before)
  })

  it("clears a configured deployment path using the field's clear button", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })
    props.draft.checkIn.routeOverrides = {
      [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
        path: "/api/user/custom",
        source: "manual",
        observedAt: 1,
      },
    }
    render(<AccountForm {...withSitePolicy(props)} />)
    const field = await screen.findByLabelText(
      "accountDialog:form.checkIn.route.label",
    )
    const clear = within(field.parentElement!).getByRole("button", {
      name: "Clear",
    })
    await user.click(clear)
    expect(field).toHaveValue("")
    expect(props.onCheckInChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ routeOverrides: undefined }),
    )
  })

  it("does not offer a route path for a site whose methods have no route override", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.SUB2API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.SUB2API,
      supported: true,
    })

    render(<AccountForm {...withSitePolicy(props)} />)

    await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
    )
    expect(
      screen.queryByLabelText("accountDialog:form.checkIn.route.label"),
    ).not.toBeInTheDocument()
  })

  it("offers a route path before any method is confirmed", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })
    const onCheckInChange = vi.mocked(props.onCheckInChange)

    render(<AccountForm {...withSitePolicy(props)} />)

    const field = await screen.findByLabelText(
      "accountDialog:form.checkIn.route.label",
    )
    fireEvent.change(field, { target: { value: "/api/user/daily-9f3k" } })

    expect(onCheckInChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        routeOverrides: {
          [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: expect.objectContaining(
            { path: "/api/user/daily-9f3k" },
          ),
        },
      }),
    )
  })

  it("updates auto check-in and custom check-in config with the expected fallback defaults", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: false,
    })
    const onCheckInChange = vi.mocked(props.onCheckInChange)

    const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)

    await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
    )

    fireEvent.change(
      screen.getByPlaceholderText("https://example.com/console/topup"),
      { target: { value: "https://redeem.example.com/" } },
    )
    expect(onCheckInChange).toHaveBeenLastCalledWith({
      ...props.draft.checkIn,
      customCheckIn: { url: "", redeemUrl: "https://redeem.example.com/" },
    })

    fireEvent.change(screen.getByPlaceholderText("https://cdk.example.com/"), {
      target: { value: "https://check.example.com/" },
    })
    expect(onCheckInChange).toHaveBeenLastCalledWith({
      ...props.draft.checkIn,
      customCheckIn: {
        openRedeemWithCheckIn: true,
        url: "https://check.example.com/",
      },
    })

    const nextCheckIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: false,
      customCheckIn: {
        url: "https://check.example.com/",
        openRedeemWithCheckIn: false,
        redeemUrl: "",
      },
    })
    props.draft.checkIn = nextCheckIn

    rerender(<AccountForm {...withSitePolicy(props)} />)

    await user.click(
      screen.getByRole("switch", {
        name: "accountDialog:form.checkIn.automatic.enabled",
      }),
    )
    expect(onCheckInChange).toHaveBeenCalledWith({
      ...nextCheckIn,
      automaticExecutionEnabled: true,
    })

    await user.click(
      screen.getByRole("switch", {
        name: "accountDialog:form.checkIn.external.openRedeem",
      }),
    )
    expect(onCheckInChange).toHaveBeenCalledWith({
      ...nextCheckIn,
      customCheckIn: {
        ...nextCheckIn.customCheckIn,
        openRedeemWithCheckIn: true,
      },
    })

    fireEvent.change(
      screen.getByPlaceholderText("https://example.com/console/topup"),
      { target: { value: "https://redeem.example.com/" } },
    )
    expect(onCheckInChange).toHaveBeenLastCalledWith({
      ...nextCheckIn,
      customCheckIn: {
        ...nextCheckIn.customCheckIn,
        redeemUrl: "https://redeem.example.com/",
      },
    })

    onCheckInChange.mockClear()
    const missingRedeemToggleCheckIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      customCheckIn: {
        url: "https://check.example.com/",
      },
    })
    props.draft.checkIn = missingRedeemToggleCheckIn

    rerender(<AccountForm {...withSitePolicy(props)} />)

    await user.click(
      screen.getByRole("switch", {
        name: "accountDialog:form.checkIn.external.openRedeem",
      }),
    )
    expect(onCheckInChange).toHaveBeenCalledWith({
      ...missingRedeemToggleCheckIn,
      customCheckIn: {
        ...missingRedeemToggleCheckIn.customCheckIn,
        openRedeemWithCheckIn: false,
      },
    })
  })

  it("shows auto check-in for a selected method even when automatic execution is disabled", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: false,
    })

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      await screen.findByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
      ),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole("switch", {
        name: "accountDialog:form.checkIn.automatic.enabled",
      }),
    )

    expect(props.onCheckInChange).toHaveBeenCalledWith({
      ...props.draft.checkIn,
      automaticExecutionEnabled: true,
    })
  })

  it("hides the continuation choice while the account stays out of automatic check-in", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.PMAPI
    props.draft.checkIn = createVerificationGatedCheckIn()

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      await screen.findByText(
        "accountDialog:form.checkIn.manualVerification.title",
      ),
    ).toBeVisible()
    expect(
      screen.getByText("accountDialog:form.checkIn.manualVerification.desc"),
    ).toBeVisible()
    expect(
      screen.getByText(
        "accountDialog:form.checkIn.manualVerification.switchOffDesc",
      ),
    ).toBeVisible()
    // The continuation preference is only consulted once a run reaches the
    // claim, so the choice stays hidden until the account takes part.
    expect(
      screen.queryByRole("combobox", {
        name: "accountDialog:form.checkIn.verificationContinuation.label",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "accountDialog:form.checkIn.verificationContinuation.openSettings",
      }),
    ).not.toBeInTheDocument()
  })

  it("keeps the pending status visible alongside the web assistance choice", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.PMPLAN
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.PMPLAN,
      supported: true,
    })
    props.draft.checkIn.selection = {
      mode: "manual",
      methodId: AUTO_CHECKIN_METHOD_IDS.PmplanDailyCheckIn,
    }
    render(<AccountForm {...withSitePolicy(props)} />)
    expect(
      await screen.findByRole("combobox", {
        name: "accountDialog:form.checkIn.verificationContinuation.label",
      }),
    ).toBeVisible()
    expect(
      screen.getByText("accountDialog:form.checkIn.automatic.pendingDesc"),
    ).toBeVisible()
  })

  it.each([true, false])(
    "offers PM-Plan web assistance only for participating accounts (automatic=%s)",
    async (automaticExecutionEnabled) => {
      const props = createProps()
      props.draft.siteType = SITE_TYPES.PMPLAN
      const config = createCheckIn({
        siteType: SITE_TYPES.PMPLAN,
        supported: true,
        automaticExecutionEnabled,
      })
      const methodId = AUTO_CHECKIN_METHOD_IDS.PmplanDailyCheckIn
      config.selection = { mode: "manual", methodId }
      config.methodKnowledge.methods[methodId] =
        createVerificationGatedCheckIn().methodKnowledge.methods[
          AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn
        ]
      props.draft.checkIn = config
      render(<AccountForm {...withSitePolicy(props)} />)

      expect(
        await screen.findByText(
          "accountDialog:form.checkIn.manualVerification.title",
        ),
      ).toBeVisible()
      const choice = screen.queryByRole("combobox", {
        name: "accountDialog:form.checkIn.verificationContinuation.label",
      })
      const offNotice = screen.queryByText(
        "accountDialog:form.checkIn.manualVerification.switchOffDesc",
      )
      if (automaticExecutionEnabled) {
        expect(choice).toBeVisible()
        expect(offNotice).not.toBeInTheDocument()
      } else {
        expect(choice).not.toBeInTheDocument()
        expect(offNotice).toBeVisible()
      }
    },
  )

  it.each([
    ["quiet", "available", "shieldTurnstileAssistQuietNotice"],
    ["notify", "available", "shieldTurnstileAssistNotify"],
    [
      "both",
      "permission_required",
      "turnstileNotificationStatus.permission_required",
    ],
  ] as const)(
    "shows inherited reminder channels for %s with %s notifications",
    async (mode, availability, label) => {
      vi.spyOn(
        notifications,
        "getBrowserNotificationAvailability",
      ).mockResolvedValue(availability)
      vi.spyOn(userPreferences, "getPreferences").mockResolvedValue({
        ...DEFAULT_PREFERENCES,
        autoCheckin: {
          ...DEFAULT_PREFERENCES.autoCheckin!,
          continueWhenVerificationRequired: true,
        },
        tempWindowFallback: {
          ...DEFAULT_PREFERENCES.tempWindowFallback!,
          turnstileAssistPresentation: mode,
        },
      })
      const props = createProps()
      props.draft.siteType = SITE_TYPES.PMAPI
      props.draft.checkIn = createVerificationGatedCheckIn({
        automaticExecutionEnabled: true,
      })
      render(<AccountForm {...withSitePolicy(props)} />)
      expect(await screen.findByText(`settings:refresh.${label}`)).toBeVisible()
      expect(
        screen.getByRole("combobox", {
          name: "accountDialog:form.checkIn.verificationContinuation.label",
        }),
      ).toHaveTextContent(
        "accountDialog:form.checkIn.verificationContinuation.inheritOn",
      )
    },
  )

  it("shows the shared reminder mode for a local opt-in and preserves the account draft", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.PMAPI
    props.draft.checkIn = {
      ...createVerificationGatedCheckIn({ automaticExecutionEnabled: true }),
      continueWhenVerificationRequired: true,
    }
    render(<AccountForm {...withSitePolicy(props)} />)
    expect(
      await screen.findByText("settings:refresh.shieldTurnstileAssistPage"),
    ).toBeVisible()
    await userEvent.setup().click(
      screen.getByRole("button", {
        name: "settings:refresh.manageVerificationReminders",
      }),
    )
    expect(openSettingsTabInNewTab).toHaveBeenCalledWith(
      BASIC_SETTINGS_TAB_IDS.Notifications,
      {
        anchor: "shield-turnstile-assist",
        highlight: true,
        keepCurrentWindow: true,
      },
    )
  })

  it("shows the resolved global value and links to the setting that owns it", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.draft.siteType = SITE_TYPES.PMAPI
    props.draft.checkIn = createVerificationGatedCheckIn({
      automaticExecutionEnabled: true,
    })

    render(<AccountForm {...withSitePolicy(props)} />)

    const assist = await screen.findByRole("combobox", {
      name: "accountDialog:form.checkIn.verificationContinuation.label",
    })
    // Inheriting is not an answer on its own: the account shows what it
    // resolves to so the operator does not have to open settings to find out.
    // The default global preference is off.
    expect(assist).toHaveTextContent(
      "accountDialog:form.checkIn.verificationContinuation.inheritOff",
    )

    await user.click(
      screen.getByRole("button", {
        name: "accountDialog:form.checkIn.verificationContinuation.openSettings",
      }),
    )

    expect(openSettingsTabInNewTab).toHaveBeenCalledWith(
      BASIC_SETTINGS_TAB_IDS.CheckinRedeem,
      {
        anchor: AUTO_CHECKIN_TARGET_IDS.continueWhenVerificationRequired,
        highlight: true,
        keepCurrentWindow: true,
      },
    )
  })

  it.each([
    [true, "accountDialog:form.checkIn.verificationContinuation.off", false],
    [
      true,
      "accountDialog:form.checkIn.verificationContinuation.inheritOff",
      undefined,
    ],
    [
      false,
      "accountDialog:form.checkIn.verificationContinuation.inheritOff",
      undefined,
    ],
  ] as const)(
    "changes an explicit continuation override %s using %s",
    async (initial, option, expected) => {
      const user = userEvent.setup()
      const props = createProps()
      props.draft.siteType = SITE_TYPES.PMAPI
      props.draft.checkIn = {
        ...createVerificationGatedCheckIn({ automaticExecutionEnabled: true }),
        continueWhenVerificationRequired: initial,
      }
      render(<AccountForm {...withSitePolicy(props)} />)
      await user.click(
        await screen.findByRole("combobox", {
          name: "accountDialog:form.checkIn.verificationContinuation.label",
        }),
      )
      await user.click(await screen.findByRole("option", { name: option }))
      expect(props.onCheckInChange).toHaveBeenCalledWith({
        ...props.draft.checkIn,
        continueWhenVerificationRequired: expected,
      })
    },
  )

  it("explains a verification-gated check-in and stores the account-level assist override", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.draft.siteType = SITE_TYPES.PMAPI
    props.draft.checkIn = createVerificationGatedCheckIn({
      automaticExecutionEnabled: true,
    })

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      await screen.findByText(
        "accountDialog:form.checkIn.manualVerification.title",
      ),
    ).toBeVisible()
    expect(
      screen.getByText("accountDialog:form.checkIn.manualVerification.desc"),
    ).toBeVisible()

    const assist = screen.getByRole("combobox", {
      name: "accountDialog:form.checkIn.verificationContinuation.label",
    })
    expect(assist).toHaveTextContent(
      "accountDialog:form.checkIn.verificationContinuation.inheritOff",
    )

    await user.click(assist)
    await user.click(
      await screen.findByRole("option", {
        name: "accountDialog:form.checkIn.verificationContinuation.on",
      }),
    )

    expect(props.onCheckInChange).toHaveBeenCalledWith({
      ...props.draft.checkIn,
      continueWhenVerificationRequired: true,
    })
  })

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.SUB2API])(
    "leaves a new %s account in automatic mode without a selected method",
    async (siteType) => {
      const props = createProps()
      props.draft.siteType = siteType
      props.draft.checkIn = createEmptyAccountDialogDraft(siteType).checkIn
      expect(props.draft.checkIn.selection).toEqual({ mode: "automatic" })
      expect(props.draft.checkIn.methodKnowledge.methods).toEqual({})

      render(<AccountForm {...withSitePolicy(props)} />)

      expect(
        await screen.findByRole("switch", {
          name: "accountDialog:form.checkIn.automatic.enabled",
        }),
      ).toBeChecked()
      expect(
        screen.getByText("accountDialog:form.checkIn.automatic.pendingDesc"),
      ).toBeVisible()
      expect(
        screen.getByRole("combobox", {
          name: "accountDialog:form.checkIn.method.label",
        }),
      ).toHaveTextContent(
        "accountDialog:form.checkIn.selection.automaticLabelWithDetail",
      )
      expect(
        screen.getByText(
          "accountDialog:form.checkIn.selection.automaticPending",
        ),
      ).toBeVisible()
    },
  )

  it("distinguishes a confirmed unavailable method from one awaiting confirmation", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: false,
    })
    props.draft.checkIn.methodKnowledge.methods["new-api:daily-checkin"] = {
      detection: {
        outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported,
        evidence: {
          source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
          observedAt: 200,
        },
      },
    }
    props.draft.checkIn.methodKnowledge.methods["xingya:daily-checkin"] =
      props.draft.checkIn.methodKnowledge.methods["new-api:daily-checkin"]

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      await screen.findByRole("combobox", {
        name: "accountDialog:form.checkIn.method.label",
      }),
    ).toHaveTextContent(
      "accountDialog:form.checkIn.selection.automaticLabelWithDetail",
    )
    expect(
      screen.getByText(
        "accountDialog:form.checkIn.selection.automaticUnavailable",
      ),
    ).toBeVisible()
    expect(
      screen.getByText("accountDialog:form.checkIn.status.unsupported"),
    ).toBeVisible()
    expect(
      screen.queryByText("accountDialog:form.checkIn.status.pending"),
    ).not.toBeInTheDocument()
  })

  it("explains ambiguous and unknown detection without exposing site identifiers", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })
    props.draft.checkIn.methodKnowledge.methods[
      "new-api:daily-checkin"
    ]!.detection = {
      outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown,
      reason: "timeout",
      attemptedAt: 200,
    }

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      await screen.findByText(
        "accountDialog:form.checkIn.selection.unconfirmed",
      ),
    ).toBeVisible()
  })

  it("keeps the manually selected method when detection of another method failed", async () => {
    const props = createProps()
    const selectedMethod = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    props.draft.siteType = SITE_TYPES.NEW_API
    const checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })
    props.draft.checkIn = {
      ...checkIn,
      selection: { mode: "manual", methodId: selectedMethod },
      methodKnowledge: {
        methods: {
          ...checkIn.methodKnowledge.methods,
          [AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn]: {
            detection: {
              outcome: "unknown",
              reason: "timeout",
              attemptedAt: 200,
            },
          },
        },
      },
    }

    render(<AccountForm {...withSitePolicy(props)} />)

    const selection = await screen.findByRole("combobox", {
      name: "accountDialog:form.checkIn.method.label",
    })
    expect(selection).toHaveAccessibleDescription(
      expect.stringContaining("accountDialog:form.checkIn.status.unknown"),
    )
    expect(selection).toHaveAccessibleDescription(
      expect.stringContaining("accountDialog:form.checkIn.selection.manual"),
    )
    expect(
      screen.queryByText("accountDialog:form.checkIn.selection.unconfirmed"),
    ).not.toBeInTheDocument()
  })

  it("explains that the editable daily check-in route does not change the selected Free Tokens method", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.siteUrl = "https://a6api.cc"
    const methodId = AUTO_CHECKIN_METHOD_IDS.A6ApiFreeTokenCheckIn
    props.draft.checkIn = mergeCheckInDiscoveryResults({
      config: createCheckIn({ siteType: SITE_TYPES.NEW_API, supported: true }),
      candidateMethodIds: [methodId],
      detections: {
        [methodId]: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 300 },
        },
      },
      completedAt: 300,
    })
    render(<AccountForm {...withSitePolicy(props)} />)
    expect(
      await screen.findByRole("textbox", {
        name: "accountDialog:form.checkIn.route.forMethod",
      }),
    ).toBeEnabled()
    expect(
      screen.getByText("accountDialog:form.checkIn.route.unaffectedMethod"),
    ).toBeVisible()
    expect(
      screen.queryByText("accountDialog:form.checkIn.route.desc"),
    ).not.toBeInTheDocument()
  })

  it("does not promise account refresh is read-only on the FreeGG allowance deployment", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.siteUrl = "https://freegg.app"
    const methodId = AUTO_CHECKIN_METHOD_IDS.FreeGgDailyAllowance
    props.draft.checkIn = mergeCheckInDiscoveryResults({
      config: createCheckIn({ siteType: SITE_TYPES.NEW_API, supported: true }),
      candidateMethodIds: [methodId],
      detections: {
        [methodId]: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 300 },
        },
      },
      completedAt: 300,
    })
    render(<AccountForm {...withSitePolicy(props)} />)
    expect(
      await screen.findByRole("combobox", {
        name: "accountDialog:form.checkIn.method.label",
      }),
    ).toBeVisible()
    expect(
      screen.queryByText("accountDialog:form.checkIn.status.desc"),
    ).not.toBeInTheDocument()
    expect(
      screen.getByText("autoCheckin:methods.freeGgAllowance.description"),
    ).toBeVisible()
    expect(
      screen.queryByRole("textbox", {
        name: "accountDialog:form.checkIn.route.label",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("textbox", {
        name: "accountDialog:form.checkIn.route.forMethod",
      }),
    ).toBeVisible()
  })

  it("shows retained detection failures consistently and recovers after a confirmed probe", async () => {
    const props = createProps()
    const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = mergeCheckInDiscoveryResults({
      config: createCheckIn({ siteType: SITE_TYPES.NEW_API, supported: true }),
      candidateMethodIds: [methodId],
      detections: {
        [methodId]: {
          outcome: "unknown",
          reason: "permission_denied",
          attemptedAt: 200,
        },
      },
      completedAt: 200,
    })
    props.checkInRedetectionFeedback = {
      kind: "completed",
      decisionOutcome: "unknown",
      selectedMethodDisabled: false,
      saveRequired: false,
      unknownReasons: ["permission_denied"],
    }

    const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      await screen.findByText(
        "accountDialog:form.checkIn.selection.unconfirmed",
      ),
    ).toBeVisible()
    expect(
      screen.queryByText("accountDialog:form.checkIn.status.unknown"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("accountDialog:form.checkIn.status.desc"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("accountDialog:form.checkIn.selection.automatic"),
    ).not.toBeInTheDocument()

    props.draft.checkIn = mergeCheckInDiscoveryResults({
      config: props.draft.checkIn,
      candidateMethodIds: [methodId],
      detections: {
        [methodId]: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 300 },
        },
      },
      completedAt: 300,
    })
    props.checkInRedetectionFeedback = null
    rerender(<AccountForm {...withSitePolicy(props)} />)
    expect(
      await screen.findByText("accountDialog:form.checkIn.status.desc"),
    ).toBeVisible()
    expect(
      screen.getByText("accountDialog:form.checkIn.selection.automatic"),
    ).toBeVisible()
    expect(
      screen.queryByText("accountDialog:form.checkIn.selection.unconfirmed"),
    ).not.toBeInTheDocument()
  })

  it("keeps the selected method and automatic control when status is unavailable", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })
    props.draft.checkIn.methodKnowledge.methods[
      "new-api:daily-checkin"
    ]!.status = {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
      reason: "network",
      attemptedAt: 200,
    }

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      await screen.findByText("accountDialog:form.checkIn.status.unavailable"),
    ).toBeVisible()
    expect(
      screen.getByRole("switch", {
        name: "accountDialog:form.checkIn.automatic.enabled",
      }),
    ).toBeChecked()
  })

  it("shows the automatic result in the trigger with a concise redetection hint", async () => {
    testI18n.addResourceBundle("en", "accountDialog", enAccountDialog)
    testI18n.addResourceBundle("en", "autoCheckin", enAutoCheckin)
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })

    try {
      render(<AccountForm {...withSitePolicy(props)} />)

      const methodSelect = await screen.findByRole("combobox", {
        name: enAccountDialog.form.checkIn.method.label,
      })
      expect(methodSelect).toHaveTextContent(
        "Automatic selection: Daily check-in",
      )
      expect(methodSelect).not.toHaveTextContent("New API")
      expect(methodSelect).toHaveAccessibleDescription(
        "When auto check-in is on, unsupported methods trigger re-detection.",
      )
    } finally {
      testI18n.removeResourceBundle("en", "accountDialog")
      testI18n.removeResourceBundle("en", "autoCheckin")
    }
  })

  it("names a third-party check-in protocol and explains its compatibility boundary", async () => {
    testI18n.addResourceBundle("en", "accountDialog", enAccountDialog)
    testI18n.addResourceBundle("en", "autoCheckin", enAutoCheckin)
    const props = createProps()
    const methodId = AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn
    props.draft.siteType = SITE_TYPES.SUB2API
    props.draft.checkIn = {
      automaticExecutionEnabled: true,
      methodKnowledge: {
        methods: {
          [methodId]: {
            detection: {
              outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
              evidence: {
                source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
                observedAt: 200,
              },
            },
          },
        },
      },
      selection: {
        mode: "automatic",
        methodId,
      },
    }

    try {
      render(<AccountForm {...withSitePolicy(props)} />)

      expect(
        await screen.findByRole("combobox", {
          name: enAccountDialog.form.checkIn.method.label,
        }),
      ).toHaveTextContent("Automatic selection: Sub2API Pro daily check-in")
      expect(
        screen.getByText(
          "This method uses the third-party Sub2API Pro check-in protocol and only works on deployments that support it.",
        ),
      ).toBeVisible()
    } finally {
      testI18n.removeResourceBundle("en", "accountDialog")
      testI18n.removeResourceBundle("en", "autoCheckin")
    }
  })

  it.each([
    { mode: "automatic", outcome: "matched", status: null },
    {
      mode: "automatic",
      outcome: "unknown",
      status:
        "Site support for the selected method is unconfirmed. Select “Detect method” to verify.",
    },
    {
      mode: "manual",
      outcome: "unsupported",
      status:
        "Select “Detect method” to check whether this method is still available.",
    },
    { mode: "manual", outcome: "matched", status: null },
  ] as const)(
    "keeps the BizDecipher scope distinct when a $mode method is $outcome",
    async ({ mode, outcome, status }) => {
      testI18n.addResourceBundle("en", "accountDialog", enAccountDialog)
      testI18n.addResourceBundle("en", "autoCheckin", enAutoCheckin)
      const props = createProps()
      const methodId = AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn
      props.draft.siteType = SITE_TYPES.SUB2API
      props.draft.checkIn = {
        automaticExecutionEnabled: true,
        selection: { mode, methodId },
        methodKnowledge: {
          methods: {
            [methodId]: {
              detection:
                outcome === "unknown"
                  ? { outcome, reason: "network", attemptedAt: 200 }
                  : { outcome, evidence: { source: "probe", observedAt: 200 } },
            },
          },
        },
      }

      try {
        render(<AccountForm {...withSitePolicy(props)} />)
        const method = await screen.findByRole("combobox", {
          name: enAccountDialog.form.checkIn.method.label,
        })
        const section = within(
          screen.getByTestId(
            ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
          ),
        )
        const scope =
          "Only claims the daily free gift. Draws that cost points or balance are available on the site."
        const redetection =
          "When auto check-in is on, unsupported methods trigger re-detection."

        expect(method).toHaveTextContent("BizDecipher daily free gift")
        if (status) {
          expect(section.getByRole("status")).toHaveTextContent(status)
          expect(method).toHaveAccessibleDescription(
            `${status} Scope: ${scope}`,
          )
          expect(section.queryByText(redetection)).not.toBeInTheDocument()
        } else {
          expect(section.queryByRole("status")).not.toBeInTheDocument()
          expect(method).toHaveAccessibleDescription(
            mode === "automatic" ? `${redetection} ${scope}` : scope,
          )
        }
        if (mode === "manual") {
          expect(
            section.getByRole("button", {
              name: "Restore automatic selection",
            }),
          ).toBeVisible()
        }
      } finally {
        testI18n.removeResourceBundle("en", "accountDialog")
        testI18n.removeResourceBundle("en", "autoCheckin")
      }
    },
  )

  it("explains that a manual selection stays fixed", async () => {
    testI18n.addResourceBundle("en", "accountDialog", enAccountDialog)
    testI18n.addResourceBundle("en", "autoCheckin", enAutoCheckin)
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = {
      ...createCheckIn({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
      }),
      selection: {
        mode: "manual",
        methodId: "new-api:daily-checkin",
      },
    }

    try {
      render(<AccountForm {...withSitePolicy(props)} />)

      expect(
        await screen.findByRole("combobox", {
          name: enAccountDialog.form.checkIn.method.label,
        }),
      ).toHaveTextContent("Daily check-in")
      expect(
        screen.getByText(
          "This method is fixed and will not switch automatically.",
        ),
      ).toBeVisible()
    } finally {
      testI18n.removeResourceBundle("en", "accountDialog")
      testI18n.removeResourceBundle("en", "autoCheckin")
    }
  })

  it("explains that automatic check-in is paused when the site disables the selected method", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    props.draft.checkIn.methodKnowledge.methods[
      "new-api:daily-checkin"
    ]!.status = {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: 200,
      },
    }

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      await screen.findByText("accountDialog:form.checkIn.status.disabled"),
    ).toBeVisible()
    expect(
      screen.getByText("accountDialog:form.checkIn.automatic.pausedBySiteDesc"),
    ).toBeVisible()
    expect(
      screen.getByRole("switch", {
        name: "accountDialog:form.checkIn.automatic.enabled",
      }),
    ).toBeChecked()
  })

  it("supports manual selection, restoring automatic selection, and redetection", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })
    props.draft.checkIn.methodKnowledge.methods["xingya:daily-checkin"] = {
      detection: {
        outcome: "unsupported",
        evidence: { source: "probe", observedAt: 200 },
      },
    }

    const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)

    await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
    )

    expect(
      screen.getByRole("combobox", {
        name: "accountDialog:form.checkIn.method.label",
      }),
    ).toHaveTextContent(
      "accountDialog:form.checkIn.selection.automaticLabelWithDetail",
    )

    await user.click(
      screen.getByText("accountDialog:form.checkIn.method.label"),
    )
    expect(screen.getByRole("listbox")).toBeVisible()
    await user.keyboard("{Escape}")

    await user.click(
      screen.getByRole("combobox", {
        name: "accountDialog:form.checkIn.method.label",
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "autoCheckin:methods.generic.name",
      }),
    )
    expect(props.onCheckInSelectionChange).toHaveBeenCalledWith(
      expect.objectContaining({
        selection: {
          mode: "manual",
          methodId: "new-api:daily-checkin",
        },
      }),
    )

    props.draft.checkIn = atIndex(
      vi.mocked(props.onCheckInSelectionChange).mock.calls,
      0,
    )[0]
    rerender(<AccountForm {...withSitePolicy(props)} />)
    await user.click(
      screen.getByRole("combobox", {
        name: "accountDialog:form.checkIn.method.label",
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "accountDialog:form.checkIn.selection.automaticLabel",
      }),
    )
    expect(props.onCheckInSelectionChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selection: {
          mode: "automatic",
          methodId: "new-api:daily-checkin",
        },
      }),
    )

    await user.click(
      screen.getByRole("button", {
        name: "accountDialog:form.checkIn.selection.restoreAutomatic",
      }),
    )
    expect(props.onCheckInSelectionChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        selection: {
          mode: "automatic",
          methodId: "new-api:daily-checkin",
        },
      }),
    )

    await user.click(
      screen.getByRole("button", {
        name: "accountDialog:form.checkIn.method.detect",
      }),
    )
    expect(props.onRedetectCheckInMethods).toHaveBeenCalledOnce()
  })

  it("allows redetection while a manually selected method is unconfirmed", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = {
      ...createCheckIn({
        siteType: SITE_TYPES.NEW_API,
        supported: false,
      }),
      selection: {
        mode: "manual",
        methodId: "new-api:daily-checkin",
      },
    }

    render(<AccountForm {...withSitePolicy(props)} />)

    await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
    )

    expect(
      screen.getByText("accountDialog:form.checkIn.selection.unconfirmed", {
        exact: false,
      }),
    ).toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "accountDialog:form.checkIn.method.detect",
      }),
    )
    expect(props.onRedetectCheckInMethods).toHaveBeenCalledOnce()
  })

  it("shows progress while re-detecting check-in methods", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: false,
    })
    props.isRedetectingCheckInMethods = true

    render(<AccountForm {...withSitePolicy(props)} />)

    const button = await screen.findByRole("button", {
      name: "accountDialog:form.checkIn.method.redetecting",
    })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute("aria-busy", "true")
  })

  it("keeps the redetection result visible and explains that edit-mode changes must be saved", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })
    props.checkInRedetectionFeedback = {
      kind: "completed",
      decisionOutcome: "resolved",
      selectedMethodDisabled: false,
      saveRequired: true,
      unknownReasons: [],
    }

    render(<AccountForm {...withSitePolicy(props)} />)

    const feedback = await screen.findByRole("status", {
      name: "accountDialog:messages.checkInRedetectResolved",
    })
    expect(
      within(feedback).getByText(
        "accountDialog:messages.checkInRedetectSaveRequired",
      ),
    ).toBeVisible()
  })

  it("explains why redetection was inconclusive without asking to save it", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })
    props.checkInRedetectionFeedback = {
      kind: "completed",
      decisionOutcome: "unknown",
      selectedMethodDisabled: false,
      saveRequired: false,
      unknownReasons: ["timeout"],
    }

    render(<AccountForm {...withSitePolicy(props)} />)

    const feedback = await screen.findByRole("status", {
      name: "accountDialog:messages.checkInRedetectUnknown",
    })
    expect(
      within(feedback).getByText(
        "accountDialog:messages.checkInRedetectUnknownReasons.timeout",
      ),
    ).toBeVisible()
    expect(
      within(feedback).queryByText(
        "accountDialog:messages.checkInRedetectSaveRequired",
      ),
    ).not.toBeInTheDocument()
  })

  it.each([
    ["network", "network"],
    ["authentication_required", "authentication_required"],
    ["permission_denied", "permission_denied"],
    ["source_unavailable", "source_unavailable"],
    ["identity_mismatch", "identity_mismatch"],
    ["invalid_response", "invalid_response"],
    ["credential_persistence_failed", "credential_persistence_failed"],
  ] as const)(
    "explains an inconclusive redetection caused by %s",
    async (reason, messageKey) => {
      const props = createProps()
      props.draft.siteType = SITE_TYPES.NEW_API
      props.draft.checkIn = createCheckIn({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
      })
      props.checkInRedetectionFeedback = {
        kind: "completed",
        decisionOutcome: "unknown",
        selectedMethodDisabled: false,
        saveRequired: false,
        unknownReasons: [reason],
      }

      render(<AccountForm {...withSitePolicy(props)} />)

      const feedback = await screen.findByRole("status", {
        name: "accountDialog:messages.checkInRedetectUnknown",
      })
      expect(
        within(feedback).getByText(
          `accountDialog:messages.checkInRedetectUnknownReasons.${messageKey}`,
        ),
      ).toBeVisible()
    },
  )

  it.each([
    ["ambiguous", false, "accountDialog:messages.checkInRedetectAmbiguous"],
    ["unsupported", false, "accountDialog:messages.checkInRedetectUnsupported"],
    ["unknown", false, "accountDialog:messages.checkInRedetectUnknown"],
    ["resolved", true, "accountDialog:messages.checkInRedetectDisabled"],
  ] as const)(
    "presents %s redetection feedback",
    async (decisionOutcome, selectedMethodDisabled, expectedTitle) => {
      const props = createProps()
      props.draft.siteType = SITE_TYPES.NEW_API
      props.draft.checkIn = createCheckIn({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
      })
      props.checkInRedetectionFeedback = {
        kind: "completed",
        decisionOutcome,
        selectedMethodDisabled,
        saveRequired: false,
        unknownReasons: [],
      }

      render(<AccountForm {...withSitePolicy(props)} />)

      expect(
        await screen.findByRole("status", { name: expectedTitle }),
      ).toHaveAttribute("aria-live", "polite")
    },
  )

  it("announces redetection failures assertively", async () => {
    testI18n.addResourceBundle("en", "common", enCommon)
    testI18n.addResourceBundle("en", "accountDialog", enAccountDialog)
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
    })
    props.checkInRedetectionFeedback = {
      kind: "failed",
      reason: "operation",
      diagnostic: "Example redetection failure",
    }

    try {
      render(<AccountForm {...withSitePolicy(props)} />)

      expect(
        await screen.findByRole("alert", {
          name: "Operation failed: Example redetection failure",
        }),
      ).toHaveAttribute("aria-live", "assertive")
    } finally {
      testI18n.removeResourceBundle("en", "accountDialog")
      testI18n.removeResourceBundle("en", "common")
    }
  })

  it("offers support without a detector when an unsupported account retains a previous method", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.AIHUBMIX
    props.draft.checkIn = createCheckIn({
      siteType: SITE_TYPES.AIHUBMIX,
      supported: false,
      automaticExecutionEnabled: true,
    })
    props.draft.checkIn.selection = {
      mode: "manual",
      methodId: AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn,
    }

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      await screen.findByText("accountDialog:form.checkIn.status.unsupported", {
        exact: false,
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "accountDialog:checkInFeedback.request",
      }),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: "accountDialog:form.checkIn.method.detect",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("accountDialog:form.checkIn.status.desc"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("switch", {
        name: "accountDialog:form.checkIn.automatic.enabled",
      }),
    ).not.toBeInTheDocument()
  })
  it.each(["idle", "working", "failed"] as const)(
    "supports management-key creation state %s and preserves recovery guidance",
    async (status) => {
      const props = createProps()
      props.draft.siteType = SITE_TYPES.REQUESTY
      props.draft.accessToken = ""
      const onCreate = vi.fn()
      render(
        <AccountForm
          {...withSitePolicy(props)}
          autoCreateAccessToken={{
            enabled: true,
            status,
            onCreate,
            message: "Check the console before retrying",
          }}
        />,
      )
      const button = await screen.findByRole("button", {
        name: "accountDialog:form.credentials.creation.label",
      })
      if (status === "working") expect(button).toBeDisabled()
      else {
        await userEvent.setup().click(button)
        expect(onCreate).toHaveBeenCalledOnce()
      }
      if (status === "failed")
        expect(
          screen.getByText("Check the console before retrying"),
        ).toBeVisible()
      else
        expect(
          screen.queryByText("Check the console before retrying"),
        ).not.toBeInTheDocument()
    },
  )
})
