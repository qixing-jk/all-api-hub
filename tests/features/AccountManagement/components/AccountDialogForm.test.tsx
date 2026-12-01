import userEvent from "@testing-library/user-event"
import { http, HttpResponse } from "msw"
import type { ComponentProps } from "react"
import { createRef, useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ACCOUNT_COOKIE_VALIDATION_STATUS } from "~/constants/accountCookieValidation"
import { ACCOUNT_LOGIN_METHODS } from "~/constants/accountLogin"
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
  type AccountFormHandle,
} from "~/features/AccountManagement/components/AccountDialog/form/AccountForm"
import { ACCOUNT_FORM_MOBILE_DEFAULT_OPEN } from "~/features/AccountManagement/components/AccountDialog/form/accountFormSections"
import { getAccountDialogSitePolicy } from "~/features/AccountManagement/components/AccountDialog/form/sitePolicy"
import {
  ACCOUNT_CREDENTIAL_OPERATIONS,
  createEmptyAccountDialogDraft,
} from "~/features/AccountManagement/components/AccountDialog/models"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { AUTO_CHECKIN_TARGET_IDS } from "~/features/BasicSettings/components/tabs/CheckinRedeem/searchTargets"
import enAccountDialog from "~/locales/en/accountDialog.json"
import enAutoCheckin from "~/locales/en/autoCheckin.json"
import enCommon from "~/locales/en/common.json"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { mergeCheckInDiscoveryResults } from "~/services/checkin/autoCheckin/domain"
import { AuthTypeEnum, type CheckInConfig } from "~/types"
import { server } from "~~/tests/msw/server"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from "~~/tests/test-utils/render"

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
  it.each([
    [
      SITE_TYPES.TEAMO_ROUTER,
      "https://teamorouter.com",
      "teamoRouterCredentials",
    ],
    [SITE_TYPES.NOVITA, "https://novita.ai", "novitaCredentials"],
  ] as const)(
    "focuses manual API key entry before opening %s key management",
    async (siteType, siteUrl, labels) => {
      const user = userEvent.setup()
      const props = createProps()
      props.draft.siteType = siteType
      props.siteUrl = siteUrl
      render(
        <AccountForm
          {...withSitePolicy(props)}
          novitaCredentialActions={
            siteType === SITE_TYPES.NOVITA
              ? {
                  onAcquireConsole: vi.fn(),
                  onVerify: vi.fn(),
                  isVerifying: false,
                }
              : undefined
          }
        />,
      )
      const input = await screen.findByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput,
      )
      await user.click(
        screen.getByRole("button", {
          name: `accountDialog:${labels}.openKeys`,
        }),
      )
      expect(input).toHaveFocus()
    },
  )

  it("preserves the TeamoRouter console token when completing compact API key entry", async () => {
    const props = createProps()
    props.compact = true
    props.siteUrl = "https://teamorouter.com"
    props.draft.siteType = SITE_TYPES.TEAMO_ROUTER
    props.draft.accessToken =
      'teamorouter-credentials:{"apiKey":"sk-teamo-daily","consoleToken":"console-session"}'
    props.onCompleteCompactToken = vi.fn()
    render(<AccountForm {...withSitePolicy(props)} />)
    fireEvent.keyDown(
      await screen.findByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput),
      { key: "Enter" },
    )
    expect(props.onCompleteCompactToken).toHaveBeenCalledWith(
      props.draft.accessToken,
      true,
    )
  })
  it.each([false, true])(
    "shows TeamoRouter credentials separately and preserves the companion when editing (compact: %s)",
    async (compact) => {
      const props = createProps()
      props.compact = compact
      props.siteUrl = "https://teamorouter.cn"
      props.draft.siteType = SITE_TYPES.TEAMO_ROUTER
      props.draft.accessToken =
        'teamorouter-credentials:{"apiKey":"sk-teamo-daily","consoleToken":"console-session"}'
      const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)
      const consoleInput = await screen.findByLabelText(
        "accountDialog:teamoRouterCredentials.console",
      )
      const apiKeyInput = screen.getByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput,
      )
      expect(consoleInput).toHaveValue("console-session")
      expect(apiKeyInput).toHaveValue("sk-teamo-daily")
      expect(consoleInput).not.toBeRequired()
      expect(apiKeyInput).not.toBeRequired()

      fireEvent.change(apiKeyInput, { target: { value: "" } })
      const consoleOnly = vi.mocked(props.onAccessTokenChange).mock
        .lastCall?.[0]
      expect(consoleOnly).toBeTruthy()
      props.draft.accessToken = consoleOnly!
      rerender(<AccountForm {...withSitePolicy(props)} />)
      expect(consoleInput).toHaveValue("console-session")
      expect(consoleInput).toBeRequired()
      expect(apiKeyInput).toHaveValue("")
      expect(apiKeyInput).not.toBeRequired()

      fireEvent.change(apiKeyInput, { target: { value: "sk-teamo-new" } })
      props.draft.accessToken = vi.mocked(
        props.onAccessTokenChange,
      ).mock.lastCall![0]
      rerender(<AccountForm {...withSitePolicy(props)} />)
      fireEvent.change(consoleInput, { target: { value: "" } })
      props.draft.accessToken = vi.mocked(
        props.onAccessTokenChange,
      ).mock.lastCall![0]
      rerender(<AccountForm {...withSitePolicy(props)} />)
      expect(consoleInput).toHaveValue("")
      expect(apiKeyInput).toHaveValue("sk-teamo-new")
      expect(apiKeyInput).toBeRequired()
      expect(consoleInput).not.toBeRequired()
    },
  )
  it.each([
    [
      "https://xingya.site",
      AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn,
      "sessionCheckInTitle",
    ],
    [
      "https://runanytime.hxi.me",
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
      "nativeCheckInTitle",
    ],
  ])(
    "guides %s check-in to the account login fields without changing the draft",
    async (siteUrl, methodId, title) => {
      const props = createProps()
      props.siteUrl = siteUrl
      props.draft.siteType = SITE_TYPES.NEW_API
      props.draft.checkIn = {
        ...props.draft.checkIn,
        selection: { mode: "manual", methodId },
        methodKnowledge: {
          methods: {
            [methodId]: {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt: 1 },
              },
            },
          },
        },
      }
      props.draft.login = {
        methodId: "password",
        credentials: { username: "member", password: "" },
      }
      const user = userEvent.setup()
      const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)
      const section = await screen.findByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
      )
      expect(
        within(section).getByText(`accountDialog:login.${title}`),
      ).toBeVisible()
      expect(
        within(section).getByText("accountDialog:login.checkInMissing"),
      ).toBeVisible()
      await user.click(
        within(section).getByRole("button", {
          name: "accountDialog:login.configure",
        }),
      )
      expect(
        await screen.findByRole("combobox", {
          name: "accountDialog:login.method",
        }),
      ).toHaveFocus()
      expect(props.onLoginChange).not.toHaveBeenCalled()
      props.draft = { ...props.draft, login: { methodId: "linuxdo" } }
      rerender(<AccountForm {...withSitePolicy(props)} />)
      expect(
        within(section).queryByText("accountDialog:login.checkInMissing"),
      ).not.toBeInTheDocument()
      expect(
        within(section).getByRole("button", {
          name: "accountDialog:login.change",
        }),
      ).toBeVisible()
    },
  )

  it("opens login from route focus and invokes configured recovery after Cookie rejection", async () => {
    const props = createProps()
    props.siteUrl = "https://anyrouter.top"
    props.draft.siteType = SITE_TYPES.ANYROUTER
    props.draft.authType = AuthTypeEnum.Cookie
    props.draft.cookieAuthSessionCookie = "session=old"
    props.draft.login = {
      methodId: "password",
      credentials: { username: "member", password: "secret" },
    }
    props.focusSection = "account-login"
    props.cookieRecovery = { pending: false, onRecover: vi.fn() }
    cookieValidation.run.mockResolvedValue({
      status: ACCOUNT_COOKIE_VALIDATION_STATUS.Invalid,
    })
    const user = userEvent.setup()
    render(<AccountForm {...withSitePolicy(props)} />)
    expect(
      await screen.findByRole("combobox", {
        name: "accountDialog:login.method",
      }),
    ).toHaveFocus()
    await user.click(
      screen.getByRole("button", {
        name: "accountDialog:cookieValidation.action",
      }),
    )
    await user.click(
      await screen.findByRole("button", {
        name: "accountDialog:cookieValidation.recover",
      }),
    )
    expect(props.cookieRecovery.onRecover).toHaveBeenCalledOnce()
  })

  it("puts Cookie field guidance beside its label and action guidance on each button", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.ANYROUTER
    props.draft.authType = AuthTypeEnum.Cookie
    props.draft.userId = "17"
    props.draft.accessToken = "saved-token"
    props.draft.cookieAuthSessionCookie = "session=fixture"
    props.siteUrl = "https://anyrouter.top"
    render(<AccountForm {...withSitePolicy(props)} />)
    const credential = await screen.findByRole("group", {
      name: "accountDialog:form.cookie.session.label",
    })
    expect(within(credential).getByRole("textbox")).toHaveValue(
      "session=fixture",
    )
    expect(
      within(credential).getByRole("button", {
        name: "accountDialog:cookieValidation.action",
      }),
    ).toBeEnabled()
    expect(
      within(credential).getByRole("button", {
        name: "accountDialog:cookieValidation.action",
      }),
    ).toHaveAccessibleDescription(
      "accountDialog:cookieValidation.validationExplanation",
    )
    expect(
      screen.getByRole("button", {
        name: "accountDialog:form.cookie.import.label",
      }),
    ).toHaveAccessibleDescription("accountDialog:form.cookie.import.hint")
    const help = await screen.findByRole("button", {
      name: "accountDialog:form.cookie.session.help",
    })
    expect(help).toHaveAccessibleDescription(
      "accountDialog:form.cookie.session.helpDesc",
    )
    expect(
      screen.queryByText(
        "accountDialog:cookieValidation.compatibilityExplanation",
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "accountDialog:cookieValidation.action",
      }),
    ).toBeEnabled()
    expect(
      screen.getByRole("button", {
        name: "accountDialog:login.configureRecovery",
      }),
    ).toBeVisible()
    const user = userEvent.setup()
    await user.click(help)
    expect(help).toHaveFocus()
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "accountDialog:form.cookie.session.helpDesc",
    )
    expect(
      screen.queryByRole("button", {
        name: "accountDialog:cookieValidation.refreshHelp",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByText("accountDialog:login.recoveryConfigurationDescription"),
    ).toBeVisible()
    expect(props.onLoginChange).not.toHaveBeenCalled()
    expect(props.onCookieAuthSessionCookieChange).not.toHaveBeenCalled()
    expect(props.onImportCookieAuthSessionCookie).not.toHaveBeenCalled()
  })
  it("offers shared Cookie verification for New API without login recovery", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.authType = AuthTypeEnum.Cookie
    props.draft.accessToken = "existing-token"
    render(<AccountForm {...withSitePolicy(props)} />)
    await userEvent.setup().click(
      await screen.findByRole("button", {
        name: "accountDialog:cookieValidation.help",
      }),
    )
    expect(
      await screen.findByText(
        "accountDialog:cookieValidation.compatibilityExplanation",
      ),
    ).toBeVisible()
    expect(
      screen.getByText("accountDialog:cookieValidation.savedTokenExplanation"),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: "accountDialog:cookieValidation.action",
      }),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: "accountDialog:login.configureRecovery",
      }),
    ).not.toBeInTheDocument()
  })
  it.each([
    { siteType: SITE_TYPES.NEW_API, token: "" },
    { siteType: SITE_TYPES.NEW_API, token: "  " },
    { siteType: SITE_TYPES.FREEMODEL, token: "" },
  ])(
    "explains Cookie compatibility without inventing a saved Token ($siteType / '$token')",
    async ({ siteType, token }) => {
      const props = createProps()
      props.draft.siteType = siteType
      props.draft.authType = AuthTypeEnum.Cookie
      props.draft.accessToken = token
      render(<AccountForm {...withSitePolicy(props)} />)
      await userEvent.setup().click(
        await screen.findByRole("button", {
          name: "accountDialog:cookieValidation.help",
        }),
      )
      expect(
        await screen.findByText(
          "accountDialog:cookieValidation.compatibilityExplanation",
        ),
      ).toBeVisible()
      expect(
        screen.queryByText(
          "accountDialog:cookieValidation.savedTokenExplanation",
        ),
      ).not.toBeInTheDocument()
      expect(
        screen.getByRole("button", {
          name: "accountDialog:cookieValidation.action",
        }),
      ).toBeVisible()
      expect(
        screen.queryByRole("button", {
          name: "accountDialog:login.configureRecovery",
        }),
      ).not.toBeInTheDocument()
      if (siteType === SITE_TYPES.FREEMODEL)
        expect(
          screen.getAllByText("accountDialog:siteInfo.browserCookieSession")
            .length,
        ).toBeGreaterThan(0)
    },
  )
  it.each([SITE_TYPES.NEW_API, SITE_TYPES.ANYROUTER])(
    "hides Cookie-specific guidance in access-token mode ($siteType)",
    async (siteType) => {
      const props = createProps()
      props.draft.siteType = siteType
      props.draft.authType = AuthTypeEnum.AccessToken
      props.draft.accessToken = "existing-token"
      render(<AccountForm {...withSitePolicy(props)} />)
      await screen.findByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput)
      expect(
        screen.queryByText(
          "accountDialog:cookieValidation.compatibilityExplanation",
        ),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText(
          "accountDialog:cookieValidation.savedTokenExplanation",
        ),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole("button", {
          name: "accountDialog:cookieValidation.action",
        }),
      ).not.toBeInTheDocument()
    },
  )
  it("explains independent Cookie verification and diagnoses a rejected AnyRouter Cookie", async () => {
    const user = userEvent.setup()
    const props = createProps()
    props.draft.siteType = SITE_TYPES.ANYROUTER
    props.draft.authType = AuthTypeEnum.Cookie
    props.draft.accessToken = "valid-token"
    props.draft.userId = "17"
    props.siteUrl = "https://anyrouter.top"
    props.draft.cookieAuthSessionCookie = "session=wrong"
    cookieValidation.run.mockResolvedValue({
      status: ACCOUNT_COOKIE_VALIDATION_STATUS.Invalid,
    })
    render(<AccountForm {...withSitePolicy(props)} />)
    const action = await screen.findByRole("button", {
      name: "accountDialog:cookieValidation.action",
    })
    expect(action).toHaveAccessibleDescription(
      "accountDialog:cookieValidation.validationExplanation",
    )
    await user.click(action)
    expect(await screen.findByRole("status")).toHaveTextContent(
      "accountDialog:cookieValidation.invalid",
    )
    expect(props.onCookieAuthSessionCookieChange).not.toHaveBeenCalled()
    expect(props.onLoginChange).not.toHaveBeenCalled()
  })
  it.each(["", "  ", "saved-token"])(
    "explains independent AnyRouter verification without assuming a saved Token ('%s')",
    async (token) => {
      const props = createProps()
      props.draft.siteType = SITE_TYPES.ANYROUTER
      props.draft.authType = AuthTypeEnum.Cookie
      props.draft.accessToken = token
      render(<AccountForm {...withSitePolicy(props)} />)
      expect(
        await screen.findByRole("button", {
          name: "accountDialog:cookieValidation.action",
        }),
      ).toHaveAccessibleDescription(
        "accountDialog:cookieValidation.validationExplanation",
      )
      await userEvent.setup().click(
        screen.getByRole("button", {
          name: "accountDialog:cookieValidation.help",
        }),
      )
      expect(
        screen.getByText(
          "accountDialog:cookieValidation.compatibilityExplanation",
        ),
      ).toBeVisible()
      if (token.trim()) {
        expect(
          screen.getByText(
            "accountDialog:cookieValidation.savedTokenExplanation",
          ),
        ).toBeVisible()
      } else {
        expect(
          screen.queryByText(
            "accountDialog:cookieValidation.savedTokenExplanation",
          ),
        ).not.toBeInTheDocument()
      }
    },
  )
  it.each([
    { siteType: SITE_TYPES.NEW_API, supportsValidation: true },
    { siteType: SITE_TYPES.ANYROUTER, supportsValidation: false },
  ])(
    "shows Cookie verification by capability ($siteType / $supportsValidation)",
    async ({ siteType, supportsValidation }) => {
      const props = createProps()
      props.draft.siteType = siteType
      props.draft.authType = AuthTypeEnum.Cookie
      props.draft.accessToken = "saved-token"
      const resolved = withSitePolicy(props)
      resolved.sitePolicy.supportsCookieValidation = supportsValidation
      render(<AccountForm {...resolved} />)
      await userEvent.setup().click(
        await screen.findByRole("button", {
          name: "accountDialog:cookieValidation.help",
        }),
      )
      expect(
        screen.getByText(
          "accountDialog:cookieValidation.savedTokenExplanation",
        ),
      ).toBeVisible()
      const action = screen.queryByRole("button", {
        name: "accountDialog:cookieValidation.action",
      })
      const guide = screen.queryByText(
        "accountDialog:cookieValidation.verificationGuide",
      )
      if (supportsValidation) {
        expect(action).toBeVisible()
        expect(guide).toBeVisible()
      } else {
        expect(action).not.toBeInTheDocument()
        expect(guide).not.toBeInTheDocument()
      }
    },
  )
  it("edits the secondary AIMLAPI key without changing the management credential", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.AIMLAPI
    props.draft.aimlApiKey = "old-regular"
    render(<AccountForm {...withSitePolicy(props)} />)
    const input = await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.aimlApiKeyInput,
    )
    expect(input).toHaveAttribute("type", "password")
    fireEvent.change(input, { target: { value: "new-regular" } })
    expect(props.onAimlApiKeyChange).toHaveBeenLastCalledWith("new-regular")
    expect(props.onAccessTokenChange).not.toHaveBeenCalled()
  })

  it("does not present console-only verification as an API-key result and names each reveal action correctly", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NOVITA
    props.draft.accessToken = "novita-console:verified-session"
    render(
      <AccountForm
        {...withSitePolicy(props)}
        novitaCredentialActions={{
          onAcquireConsole: vi.fn(),
          onVerify: vi.fn(),
          isVerifying: false,
          operation: ACCOUNT_CREDENTIAL_OPERATIONS.Console,
          verification: { status: "success", accountLabel: "user@example.com" },
        }}
      />,
    )
    const apiInput = await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput,
    )
    expect(apiInput).toHaveValue("")
    expect(apiInput).not.toHaveAttribute("aria-describedby")
    expect(
      screen.getByRole("button", {
        name: "accountDialog:novitaCredentials.verifyKey",
      }),
    ).toBeDisabled()
    expect(
      screen.getByRole("button", {
        name: "accountDialog:novitaCredentials.showApiKey",
      }),
    ).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: "accountDialog:novitaCredentials.showConsoleToken",
      }),
    ).toBeVisible()
    expect(screen.getByRole("status")).toHaveTextContent(
      "accountDialog:novitaCredentials.consoleVerified",
    )
    expect(
      screen.getByLabelText(/accountDialog:novitaCredentials.console/),
    ).toHaveAccessibleDescription(
      "accountDialog:novitaCredentials.consoleVerified",
    )
  })
  it("keeps console acquisition progress and errors off the API-key field", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NOVITA
    props.draft.accessToken = "sk_existing"
    const actions = {
      onAcquireConsole: vi.fn(),
      onVerify: vi.fn(),
      isVerifying: true,
      operation: ACCOUNT_CREDENTIAL_OPERATIONS.Console,
    }
    const { rerender } = render(
      <AccountForm
        {...withSitePolicy(props)}
        novitaCredentialActions={actions}
      />,
    )
    const apiInput = await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput,
    )
    expect(apiInput).not.toHaveAttribute("aria-busy", "true")
    const consoleInput = screen.getByLabelText(
      "accountDialog:novitaCredentials.console",
    )
    expect(consoleInput).toHaveAttribute("aria-busy", "true")
    rerender(
      <AccountForm
        {...withSitePolicy(props)}
        novitaCredentialActions={{
          ...actions,
          isVerifying: false,
          verification: { status: "error", message: "Sign in to Novita first" },
        }}
      />,
    )
    expect(consoleInput).toHaveAttribute("aria-invalid", "true")
    expect(apiInput).not.toHaveAttribute("aria-invalid", "true")
    expect(consoleInput).toHaveAccessibleDescription("Sign in to Novita first")
  })
  it("edits an API key without discarding the saved console credential and removes the console credential independently", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NOVITA
    props.draft.accessToken =
      'novita-credentials:{"apiKey":"sk_daily","consoleToken":"saved-session"}'
    const user = userEvent.setup()
    render(
      <AccountForm
        {...withSitePolicy(props)}
        novitaCredentialActions={{
          onAcquireConsole: vi.fn(),
          onVerify: vi.fn(),
          isVerifying: false,
        }}
      />,
    )
    const input = await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput,
    )
    expect(input).toHaveValue("sk_daily")
    await user.clear(input)
    expect(props.onAccessTokenChange).toHaveBeenLastCalledWith(
      "novita-console:saved-session",
    )
    const consoleInput = screen.getByLabelText(
      "accountDialog:novitaCredentials.console",
    )
    expect(consoleInput).toHaveValue("saved-session")
    await user.clear(consoleInput)
    expect(props.onAccessTokenChange).toHaveBeenLastCalledWith("sk_daily")
    expect(
      screen.queryByText("accountDialog:novitaCredentials.consoleSaved"),
    ).not.toBeInTheDocument()
  })
  it("shows optional Novita API-key verification and its feedback at the input", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NOVITA
    props.draft.accessToken = "sk_user-key"
    const actions = {
      onAcquireConsole: vi.fn(),
      onVerify: vi.fn(),
      isVerifying: false,
      verification: { status: "success" as const },
    }
    const { rerender } = render(
      <AccountForm
        {...withSitePolicy(props)}
        novitaCredentialActions={actions}
      />,
    )
    const input = await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput,
    )
    const button = screen.getByRole("button", {
      name: "accountDialog:novitaCredentials.verifyKey",
    })
    expect(input.parentElement).toContainElement(button)
    expect(screen.getByRole("status")).toHaveTextContent(
      "accountDialog:novitaCredentials.apiKeyVerified",
    )
    expect(input).toHaveAccessibleDescription(
      "accountDialog:novitaCredentials.apiKeyVerified",
    )
    rerender(
      <AccountForm
        {...withSitePolicy(props)}
        novitaCredentialActions={{
          ...actions,
          verification: { status: "error", message: "Invalid or expired key" },
        }}
      />,
    )
    expect(input).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("status")).toHaveTextContent(
      "Invalid or expired key",
    )
    rerender(
      <AccountForm
        {...withSitePolicy(props)}
        novitaCredentialActions={{
          ...actions,
          isVerifying: true,
          verification: undefined,
        }}
      />,
    )
    expect(input).toBeEnabled()
    expect(screen.getByRole("status")).toHaveTextContent(
      "accountDialog:novitaCredentials.verifying",
    )
    rerender(
      <AccountForm
        {...withSitePolicy(props)}
        novitaCredentialActions={{ ...actions, verification: undefined }}
      />,
    )
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
    expect(input).not.toHaveAttribute("aria-describedby")
  })
  it("offers a discoverable Novita API-key method, acquisition guide and verify action", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NOVITA
    props.draft.accessToken = ""
    props.draft.novitaCredentialMode = ACCOUNT_CREDENTIAL_OPERATIONS.ApiKey
    props.siteUrl = "https://novita.ai"
    const onAcquireConsole = vi.fn()
    const onVerify = vi.fn()
    const { rerender } = render(
      <AccountForm
        {...withSitePolicy(props)}
        novitaCredentialActions={{
          onAcquireConsole,
          onVerify,
          isVerifying: false,
        }}
      />,
    )
    expect(
      await screen.findByText("accountDialog:novitaCredentials.apiKeyScope"),
    ).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: "accountDialog:novitaCredentials.openKeys",
      }),
    ).toBeVisible()
    expect(
      screen.getByRole("button", {
        name: "accountDialog:novitaCredentials.verifyKey",
      }),
    ).toBeDisabled()
    const user = userEvent.setup()
    await user.click(
      screen.getByRole("button", {
        name: "accountDialog:novitaCredentials.detectSession",
      }),
    )
    expect(onAcquireConsole).toHaveBeenCalledOnce()
    props.draft.accessToken = "sk_user-key"
    rerender(
      <AccountForm
        {...withSitePolicy(props)}
        novitaCredentialActions={{
          onAcquireConsole,
          onVerify,
          isVerifying: false,
        }}
      />,
    )
    await user.click(
      screen.getByRole("button", {
        name: "accountDialog:novitaCredentials.verifyKey",
      }),
    )
    expect(onVerify).toHaveBeenCalledOnce()
  })
  afterEach(() => server.resetHandlers())
  it("binds the Vercel team selector to the draft's account identity", async () => {
    server.use(
      http.get("https://api.vercel.com/v2/teams", () =>
        HttpResponse.json({ teams: [{ id: "team_a", slug: "alpha" }] }),
      ),
    )
    const props = createProps()
    props.draft.siteType = SITE_TYPES.VERCEL_AI_GATEWAY
    props.draft.accessToken = "pat"
    props.draft.userId = ""
    render(<AccountForm {...withSitePolicy(props)} continuous />)
    expect(
      await screen.findByTestId("account-management-vercel-team-select"),
    ).toBeVisible()
    await vi.waitFor(() =>
      expect(props.onUserIdChange).toHaveBeenCalledWith("team_a"),
    )
  })
  it("uses the shared site-type glyph for the platform selector", async () => {
    render(<AccountForm {...createProps()} continuous />)
    expect(
      (
        await screen.findByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger)
      ).querySelector("svg"),
    ).toHaveClass("lucide-layers")
  })

  it("pairs directory and section heading icons with distinct section meanings", async () => {
    render(<AccountForm {...createProps()} continuous />)
    const navigation = await screen.findByRole("navigation", {
      name: "accountDialog:sections.navigation",
    })
    for (const [title, icon] of [
      ["siteInfo", "earth"],
      ["accountAuth", "shield-check"],
      ["checkInConfig", "calendar-check-2"],
      ["balanceAndStats", "wallet"],
      ["tagsAndNotes", "tag"],
    ]) {
      const name = `accountDialog:sections.${title}.title`
      const headingIcon = screen
        .getByRole("heading", { name })
        .querySelector("svg")
      const directoryIcon = within(navigation)
        .getByRole("button", { name })
        .querySelector("svg")
      expect(headingIcon).toHaveClass(`lucide-${icon}`)
      expect(headingIcon).toHaveAttribute("aria-hidden", "true")
      expect(directoryIcon?.innerHTML).toBe(headingIcon?.innerHTML)
    }
  })

  it.each([false, true])(
    "keeps one visible edit guidance block in its responsive column (small screen: %s)",
    async (isSmallScreen) => {
      mediaQueryState.isSmallScreen = isSmallScreen
      render(
        <AccountForm
          {...createProps()}
          continuous
          guidance={<p>Edit guidance</p>}
        />,
      )
      const guidance = await screen.findByText("Edit guidance")
      expect(guidance).toBeVisible()
      expect(screen.getAllByText("Edit guidance")).toHaveLength(1)
      expect(guidance.closest("aside") !== null).toBe(!isSmallScreen)
    },
  )

  it.each([AuthTypeEnum.AccessToken, AuthTypeEnum.Cookie])(
    "keeps authentication caution inside a help tooltip in edit mode (%s)",
    async (authType) => {
      const user = userEvent.setup()
      const props = createProps()
      props.draft.authType = authType
      render(<AccountForm {...withSitePolicy(props)} continuous />)
      await screen.findByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.authTypeTrigger)
      expect(
        screen.queryByText("accountDialog:siteInfo.cookieWarning"),
      ).not.toBeInTheDocument()
      const help = screen.getByRole("button", {
        name: "accountDialog:siteInfo.cookieWarning",
      })
      await user.hover(help)
      expect(await screen.findByRole("tooltip")).toHaveTextContent(
        "accountDialog:siteInfo.cookieWarning",
      )
      await user.unhover(help)
      await user.click(
        screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.authTypeTrigger),
      )
      await user.keyboard("{Escape}")
      act(() => help.focus())
      expect(await screen.findByRole("tooltip")).toHaveTextContent(
        "accountDialog:siteInfo.cookieWarning",
      )
    },
  )

  it("labels the editable Cookie and explains browser-session mode once", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.CUBENCE
    props.draft.authType = AuthTypeEnum.Cookie
    render(<AccountForm {...withSitePolicy(props)} continuous />)
    expect(
      await screen.findByRole("textbox", {
        name: "accountDialog:form.cookie.session.label",
      }),
    ).not.toBeRequired()
    expect(
      screen.getAllByText("accountDialog:siteInfo.browserCookieSession"),
    ).toHaveLength(1)
  })

  it("keeps every edit section visible with a directory on small screens", async () => {
    mediaQueryState.isSmallScreen = true
    const user = userEvent.setup()
    const props = createProps()
    render(<AccountForm {...props} continuous />)

    const navigation = await screen.findByRole("navigation", {
      name: "accountDialog:sections.navigation",
    })
    const trigger = within(navigation).getByRole("button", {
      name: "accountDialog:sections.siteInfo.title, accountDialog:sections.navigation",
    })
    await user.click(trigger)
    const links = await screen.findAllByRole("menuitem")
    expect(links).toHaveLength(5)
    const names = [
      "accountDialog:sections.siteInfo.title",
      "accountDialog:sections.accountAuth.title",
      "accountDialog:sections.checkInConfig.title",
      "accountDialog:sections.balanceAndStats.title",
      "accountDialog:sections.tagsAndNotes.title",
    ]
    names.forEach((name, index) =>
      expect(atIndex(links, index)).toHaveAccessibleName(name),
    )
    await user.keyboard("{Escape}")
    expect(trigger).toHaveFocus()
    expect(trigger).toHaveAccessibleName(
      "accountDialog:sections.siteInfo.title, accountDialog:sections.navigation",
    )
    await user.click(trigger)
    expect(
      screen.getByPlaceholderText(
        "accountDialog:form.financial.exchangeRate.placeholder",
      ),
    ).toBeVisible()
    expect(
      within(
        screen.getByTestId(
          ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionSiteInfo,
        ),
      ).getByDisplayValue("alice"),
    ).toBeVisible()
    await user.click(
      screen.getByRole("menuitem", {
        name: "accountDialog:sections.tagsAndNotes.title",
      }),
    )
    expect(screen.getByDisplayValue("existing note")).toBeVisible()
    expect(trigger).toHaveAccessibleName(
      "accountDialog:sections.tagsAndNotes.title, accountDialog:sections.navigation",
    )
    expect(
      screen.getByRole("heading", {
        name: "accountDialog:sections.tagsAndNotes.title",
      }),
    ).toHaveFocus()
    expect(screen.getByDisplayValue("secret-token")).toHaveValue("secret-token")
    expect(props.onNotesChange).not.toHaveBeenCalled()
  })

  it("keeps access-token recovery focus and directory selection in sync in the edit form", async () => {
    mediaQueryState.isSmallScreen = true
    const user = userEvent.setup()
    const ref = createRef<AccountFormHandle>()
    render(<AccountForm {...createProps()} continuous ref={ref} />)
    const navigation = await screen.findByRole("navigation")
    const trigger = within(navigation).getByRole("button", {
      name: "accountDialog:sections.siteInfo.title, accountDialog:sections.navigation",
    })
    await user.click(trigger)
    await user.click(
      screen.getByRole("menuitem", {
        name: "accountDialog:sections.tagsAndNotes.title",
      }),
    )
    act(() => ref.current?.focusAccessToken())
    expect(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput),
    ).toHaveFocus()
    expect(trigger).toHaveTextContent(
      "accountDialog:sections.accountAuth.title",
    )
    expect(trigger).toHaveAccessibleName(
      "accountDialog:sections.accountAuth.title, accountDialog:sections.navigation",
    )
  })

  it("explains that Cubence uses the browser login session without requiring an imported Cookie", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.CUBENCE
    props.draft.authType = AuthTypeEnum.Cookie
    render(<AccountForm {...withSitePolicy(props)} />)
    expect(
      await screen.findAllByText("accountDialog:siteInfo.browserCookieSession"),
    ).toHaveLength(2)
    expect(
      screen.queryByText("accountDialog:form.cookie.session.desc"),
    ).not.toBeInTheDocument()
  })
  beforeEach(() => {
    mediaQueryState.isSmallScreen = false
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const createCheckIn = (input?: {
    siteType?: Parameters<
      typeof createCompatibilityCheckInConfig
    >[0]["siteType"]
    supported?: boolean
    automaticExecutionEnabled?: boolean
    customCheckIn?: CheckInConfig["customCheckIn"]
  }): CheckInConfig =>
    createCompatibilityCheckInConfig({
      siteType: input?.siteType ?? SITE_TYPES.UNKNOWN,
      supported: input?.supported ?? false,
      automaticExecutionEnabled: input?.automaticExecutionEnabled ?? true,
      customCheckIn: input?.customCheckIn,
    })

  /** A selected PM-API method whose deployment enforces its own checkin captcha. */
  const createVerificationGatedCheckIn = (input?: {
    automaticExecutionEnabled?: boolean
  }): CheckInConfig => {
    const checkIn = createEmptyAccountDialogDraft(SITE_TYPES.PMAPI).checkIn
    checkIn.automaticExecutionEnabled =
      input?.automaticExecutionEnabled ?? false
    checkIn.selection = {
      mode: "manual",
      methodId: AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn,
    }
    checkIn.methodKnowledge.methods[AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn] =
      {
        detection: {
          outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
          evidence: {
            source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
            observedAt: 1,
          },
        },
        status: {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
          today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
          requiresManualVerification: true,
          evidence: { source: "probe", observedAt: 1 },
        },
      }
    return checkIn
  }

  const createProps = (): ComponentProps<typeof AccountForm> => ({
    draft: {
      ...createEmptyAccountDialogDraft(),
      authType: AuthTypeEnum.AccessToken,
      siteName: "Example Site",
      username: "alice",
      userId: "12",
      accessToken: "secret-token",
      exchangeRate: "7.2",
      manualBalanceUsd: "",
      notes: "existing note",
      tagIds: [],
      excludeFromTotalBalance: false,
      excludeFromTodayIncome: false,
      cookieAuthSessionCookie: "",
      sub2apiUseRefreshToken: false,
      sub2apiRefreshToken: "",
      sub2apiTokenExpiresAt: null,
      siteType: SITE_TYPES.UNKNOWN,
      checkIn: createCheckIn(),
    },
    sitePolicy: getAccountDialogSitePolicy(SITE_TYPES.UNKNOWN),
    isDetected: false,
    isManualBalanceUsdInvalid: false,
    showAccessToken: false,
    isImportingCookies: false,
    showCookiePermissionWarning: false,
    isImportingSub2apiSession: false,
    onSiteNameChange: vi.fn(),
    onUsernameChange: vi.fn(),
    onUserIdChange: vi.fn(),
    onAccessTokenChange: vi.fn(),
    onAimlApiKeyChange: vi.fn(),
    onExchangeRateChange: vi.fn(),
    onManualBalanceUsdChange: vi.fn(),
    onShowAccessTokenChange: vi.fn(),
    onNotesChange: vi.fn(),
    onSelectedTagIdsChange: vi.fn(),
    onExcludeFromTotalBalanceChange: vi.fn(),
    onExcludeFromTodayIncomeChange: vi.fn(),
    onCookieAuthSessionCookieChange: vi.fn(),
    onImportCookieAuthSessionCookie: vi.fn(),
    onOpenCookiePermissionSettings: vi.fn(),
    onRequestCookieAuthPermissions: vi.fn(),
    onSub2apiUseRefreshTokenChange: vi.fn(),
    onSub2apiRefreshTokenChange: vi.fn(),
    onImportSub2apiSession: vi.fn(),
    tags: [],
    tagCountsById: {},
    createTag: vi.fn(),
    renameTag: vi.fn(),
    deleteTag: vi.fn(),
    onSiteTypeChange: vi.fn(),
    onAuthTypeChange: vi.fn(),
    onLoginChange: vi.fn(),
    onCheckInChange: vi.fn(),
    onCheckInSelectionChange: vi.fn(),
    onRedetectCheckInMethods: vi.fn(),
    isRedetectingCheckInMethods: false,
    checkInRedetectionFeedback: null,
  })

  const withSitePolicy = (
    props: ComponentProps<typeof AccountForm>,
  ): ComponentProps<typeof AccountForm> => ({
    ...props,
    sitePolicy: getAccountDialogSitePolicy(
      props.draft.siteType ?? SITE_TYPES.UNKNOWN,
    ),
  })

  function createAgentRouterProps() {
    const props = createProps()
    props.siteUrl = "https://agentrouter.org"
    props.draft.siteType = SITE_TYPES.NEW_API
    props.draft.authType = AuthTypeEnum.AccessToken
    props.draft.accessToken = "existing-access-token"
    props.draft.checkIn = {
      automaticExecutionEnabled: true,
      selection: {
        mode: "automatic",
        methodId: AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
      },
      methodKnowledge: {
        methods: {
          [AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: 123 },
            },
          },
        },
      },
    }
    return props
  }

  it("configures account login independently of check-in and access-token authentication", async () => {
    const props = createAgentRouterProps()
    render(<AccountForm {...withSitePolicy(props)} />)
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole("combobox", {
        name: "accountDialog:login.method",
      }),
    )
    await user.click(screen.getByRole("option", { name: "Linux DO" }))
    expect(props.onLoginChange).toHaveBeenLastCalledWith({
      methodId: "linuxdo",
    })
    expect(props.onCheckInChange).not.toHaveBeenCalled()
    expect(props.onAuthTypeChange).not.toHaveBeenCalled()
    expect(props.onAccessTokenChange).not.toHaveBeenCalled()
    expect(props.onCookieAuthSessionCookieChange).not.toHaveBeenCalled()
  })

  it.each(["github", "linuxdo"])(
    "only renders login settings and guidance for a selected login check-in method (%s)",
    async (method) => {
      const props = createAgentRouterProps()
      props.draft.login = { methodId: method }
      const { rerender } = render(<AccountForm {...withSitePolicy(props)} />)
      expect(
        await screen.findByRole("combobox", {
          name: "accountDialog:login.method",
        }),
      ).toBeInTheDocument()
      expect(
        screen.getByText("accountDialog:login.checkInTitle"),
      ).toBeInTheDocument()
      props.draft = {
        ...props.draft,
        checkIn: createCheckIn({ siteType: SITE_TYPES.NEW_API }),
      }
      rerender(<AccountForm {...withSitePolicy(props)} />)
      expect(
        screen.queryByRole("combobox", { name: "accountDialog:login.method" }),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText("accountDialog:login.checkInTitle"),
      ).not.toBeInTheDocument()
      expect(props.onLoginChange).not.toHaveBeenCalled()
    },
  )

  it.each([ACCOUNT_LOGIN_METHODS.Password, "native-password", "retired-sso"])(
    "explains unfinished %s edits when switching away hides the fields",
    async (methodId) => {
      const props = createAgentRouterProps()
      props.draft.login = {
        methodId,
        credentials: { username: "member", password: "" },
      }
      props.draft.loginChanged = true
      props.draft.checkIn = createCheckIn({ siteType: SITE_TYPES.NEW_API })
      render(<AccountForm {...withSitePolicy(props)} />)
      expect(
        await screen.findByText("accountDialog:login.incompleteHidden"),
      ).toBeVisible()
      expect(
        screen.queryByRole("combobox", { name: "accountDialog:login.method" }),
      ).not.toBeInTheDocument()
      expect(props.onLoginChange).not.toHaveBeenCalled()
      await userEvent.click(
        screen.getByRole("button", { name: "common:actions.clear" }),
      )
      expect(props.onLoginChange).toHaveBeenLastCalledWith(undefined)
    },
  )

  it.each([false, true])(
    "shows AnyRouter credential recovery without AgentRouter check-in guidance (configured: %s)",
    async (configured) => {
      const props = createProps()
      props.siteUrl = "https://anyrouter.top"
      props.draft.siteType = SITE_TYPES.ANYROUTER
      props.draft.authType = AuthTypeEnum.Cookie
      props.draft.cookieAuthSessionCookie = "session=existing"
      props.draft.checkIn = createCheckIn({
        siteType: SITE_TYPES.ANYROUTER,
        supported: true,
      })
      props.draft.login = configured
        ? {
            methodId: ACCOUNT_LOGIN_METHODS.Password,
            credentials: { username: "member", password: "fixture-password" },
            automaticRecovery: true,
          }
        : undefined
      render(<AccountForm {...withSitePolicy(props)} />)
      const loginSection = await screen.findByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionLogin,
      )
      expect(
        within(loginSection).getByRole("combobox", {
          name: "accountDialog:login.method",
        }),
      ).toBeVisible()
      const recoverySwitch = within(loginSection).getByRole("switch", {
        name: "accountDialog:login.automaticRecovery",
      })
      if (configured) {
        expect(recoverySwitch).toBeChecked()
      } else {
        expect(recoverySwitch).toBeDisabled()
      }
      const checkInSection = screen.getByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
      )
      expect(
        within(checkInSection).queryByText("accountDialog:login.checkInTitle"),
      ).not.toBeInTheDocument()
      expect(
        within(checkInSection).queryByText(
          "accountDialog:login.checkInExplanation",
        ),
      ).not.toBeInTheDocument()
      expect(
        within(checkInSection).queryByText(
          "accountDialog:login.checkInMissing",
        ),
      ).not.toBeInTheDocument()
      expect(props.onCheckInChange).not.toHaveBeenCalled()
      expect(props.onCheckInSelectionChange).not.toHaveBeenCalled()
    },
  )

  it.each([false, true])(
    "guides AnyRouter Cookie authentication to login recovery without changing settings (continuous: %s)",
    async (continuous) => {
      mediaQueryState.isSmallScreen = !continuous
      const props = createProps()
      props.continuous = continuous
      props.siteUrl = "https://anyrouter.top"
      props.draft.siteType = SITE_TYPES.ANYROUTER
      props.draft.authType = AuthTypeEnum.Cookie
      props.draft.cookieAuthSessionCookie = "session=existing"
      props.draft.checkIn = createCheckIn({
        siteType: SITE_TYPES.ANYROUTER,
        supported: true,
      })
      render(<AccountForm {...withSitePolicy(props)} />)
      const user = userEvent.setup()
      const authSection = await screen.findByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionAuth,
      )
      const configure = within(authSection).getByRole("button", {
        name: "accountDialog:login.configureRecovery",
      })
      expect(configure).toHaveAccessibleDescription(
        "accountDialog:login.recoveryGuideSummary",
      )
      const loginSection = screen.getByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionLogin,
      )
      if (!continuous) {
        await user.click(
          within(loginSection).getByRole("button", { name: /login.title/ }),
        )
      }
      await user.click(configure)
      expect(
        within(loginSection).getByRole("combobox", {
          name: "accountDialog:login.method",
        }),
      ).toHaveFocus()
      if (continuous) {
        expect(
          within(screen.getByRole("navigation")).getByRole("button", {
            name: "accountDialog:login.title",
          }),
        ).toHaveAttribute("aria-current", "location")
      }
      expect(props.onLoginChange).not.toHaveBeenCalled()
      expect(props.onCookieAuthSessionCookieChange).not.toHaveBeenCalled()
      expect(props.onCheckInChange).not.toHaveBeenCalled()
    },
  )

  it("does not suggest automatic recovery for AgentRouter Cookie authentication", async () => {
    const props = createAgentRouterProps()
    props.draft.authType = AuthTypeEnum.Cookie
    props.draft.cookieAuthSessionCookie = "session=existing"
    render(<AccountForm {...withSitePolicy(props)} />)
    const authSection = await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionAuth,
    )
    expect(
      within(authSection).queryByRole("button", {
        name: "accountDialog:login.configureRecovery",
      }),
    ).not.toBeInTheDocument()
  })

  it("keeps login-only configuration without offering unsupported recovery after Cookie rejection", async () => {
    const props = createAgentRouterProps()
    props.draft.authType = AuthTypeEnum.Cookie
    props.draft.cookieAuthSessionCookie = "session=invalid"
    cookieValidation.run.mockResolvedValue({
      status: ACCOUNT_COOKIE_VALIDATION_STATUS.Invalid,
    })
    const user = userEvent.setup()
    render(<AccountForm {...withSitePolicy(props)} />)
    await user.click(
      await screen.findByRole("button", {
        name: "accountDialog:cookieValidation.action",
      }),
    )
    expect(
      await screen.findByText("accountDialog:cookieValidation.invalid"),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "accountDialog:login.configureRecovery",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "accountDialog:cookieValidation.recover",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("combobox", { name: "accountDialog:login.method" }),
    ).toBeInTheDocument()
  })

  it("explains login check-in and opens its account configuration on compact screens", async () => {
    mediaQueryState.isSmallScreen = true
    const props = createAgentRouterProps()
    render(<AccountForm {...withSitePolicy(props)} />)
    const user = userEvent.setup()
    const checkInSection = await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
    )
    expect(
      within(checkInSection).getByText("accountDialog:login.checkInTitle"),
    ).toBeInTheDocument()
    expect(
      within(checkInSection).getByText(
        "accountDialog:login.checkInExplanation",
      ),
    ).toBeInTheDocument()
    expect(
      within(checkInSection).getByText("accountDialog:login.checkInMissing"),
    ).toBeInTheDocument()
    const loginSection = screen.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionLogin,
    )
    await user.click(
      within(loginSection).getByRole("button", { name: /login.title/ }),
    )
    await user.click(
      within(checkInSection).getByRole("button", {
        name: "accountDialog:login.configure",
      }),
    )
    expect(
      await screen.findByRole("combobox", {
        name: "accountDialog:login.method",
      }),
    ).toHaveFocus()
    expect(loginSection).toHaveClass("ring-2", "ring-theme-500")
  })

  it.each([false, true])(
    "edits native password credentials without changing API authentication and retains them across method switches (continuous: %s)",
    async (continuous) => {
      const props = createAgentRouterProps()
      props.continuous = continuous
      function StatefulForm() {
        const [login, setLogin] = useState(props.draft.login)
        return (
          <AccountForm
            {...withSitePolicy(props)}
            draft={{ ...props.draft, login }}
            onLoginChange={setLogin}
          />
        )
      }
      render(<StatefulForm />)
      const user = userEvent.setup()
      const method = await screen.findByRole("combobox", {
        name: "accountDialog:login.method",
      })
      await user.click(method)
      await user.click(
        screen.getByRole("option", {
          name: "accountDialog:login.passwordMethod",
        }),
      )
      await user.type(
        screen.getByLabelText(/accountDialog:login.username/),
        "native-member",
      )
      const password = screen.getByLabelText(/accountDialog:login.password\*/)
      expect(password).toHaveAttribute("type", "password")
      await user.type(password, " secret ")
      await user.click(method)
      await user.click(screen.getByRole("option", { name: "GitHub" }))
      expect(
        screen.queryByLabelText(/accountDialog:login.password\*/),
      ).not.toBeInTheDocument()
      await user.click(method)
      await user.click(
        screen.getByRole("option", {
          name: "accountDialog:login.passwordMethod",
        }),
      )
      expect(screen.getByLabelText(/accountDialog:login.username/)).toHaveValue(
        "native-member",
      )
      expect(
        screen.getByLabelText(/accountDialog:login.password\*/),
      ).toHaveValue(" secret ")
      expect(props.onAuthTypeChange).not.toHaveBeenCalled()
      expect(props.onAccessTokenChange).not.toHaveBeenCalled()
    },
  )

  it("does not offer login check-in on other New API sites", async () => {
    const props = createAgentRouterProps()
    props.siteUrl = "https://other.example"
    props.draft.siteType = SITE_TYPES.NEW_API
    render(<AccountForm {...withSitePolicy(props)} />)
    await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionAuth,
    )
    expect(
      screen.queryByRole("combobox", {
        name: "accountDialog:login.method",
      }),
    ).not.toBeInTheDocument()
  })

  it("disables login providers already claimed by another AgentRouter account", async () => {
    const props = createAgentRouterProps()
    props.claimedLoginProviders = [
      {
        provider: "github",
        providerLabel: "GitHub",
        owner: { id: "other-account", site_name: "Other AgentRouter" },
      },
    ]
    render(<AccountForm {...withSitePolicy(props)} />)
    const user = userEvent.setup()

    expect(await screen.findByText(/loginProviderInUse/)).toBeInTheDocument()

    await user.click(
      await screen.findByRole("combobox", {
        name: "accountDialog:login.method",
      }),
    )
    expect(screen.getByRole("option", { name: "GitHub" })).toHaveAttribute(
      "aria-disabled",
      "true",
    )
    expect(
      screen.getByRole("option", { name: "Linux DO" }),
    ).not.toHaveAttribute("aria-disabled", "true")
  })

  it("keeps a claimed provider selectable while it is the stored selection", async () => {
    const props = createAgentRouterProps()
    props.draft.login = { methodId: "github" }
    props.claimedLoginProviders = [
      {
        provider: "github",
        providerLabel: "GitHub",
        owner: { id: "other-account", site_name: "Other AgentRouter" },
      },
    ]
    render(<AccountForm {...withSitePolicy(props)} />)
    const user = userEvent.setup()

    await user.click(
      await screen.findByRole("combobox", {
        name: "accountDialog:login.method",
      }),
    )
    expect(screen.getByRole("option", { name: "GitHub" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    )
  })

  it("clears the stored login provider when the user selects none", async () => {
    const props = createAgentRouterProps()
    props.draft.login = { methodId: "github" }
    render(<AccountForm {...withSitePolicy(props)} />)
    const user = userEvent.setup()

    await user.click(
      await screen.findByRole("combobox", {
        name: "accountDialog:login.method",
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "accountDialog:login.notConfigured",
      }),
    )

    expect(props.onLoginChange).toHaveBeenLastCalledWith(undefined)
  })

  it.each([false, true])(
    "presents optional editable identity with the protected OpenRouter management key (continuous: %s)",
    async (continuous) => {
      const props = createProps()
      props.continuous = continuous
      props.draft.siteType = SITE_TYPES.OPENROUTER
      props.draft.siteName = "OpenRouter"
      props.draft.username = ""
      props.draft.userId = ""

      render(<AccountForm {...withSitePolicy(props)} />)

      expect(
        await screen.findByText(
          "accountDialog:form.credentials.openrouter.label",
        ),
      ).toBeInTheDocument()
      expect(
        screen.getByText("accountDialog:form.credentials.openrouter.guidance"),
      ).toBeInTheDocument()
      expect(
        screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput),
      ).toHaveValue("secret-token")
      const usernameInput = screen.getByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.usernameInput,
      )
      const userIdInput = screen.getByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput,
      )
      expect(usernameInput).not.toBeRequired()
      expect(userIdInput).not.toBeRequired()
      expect(
        screen
          .getByText("accountDialog:form.identity.username")
          .closest("label"),
      ).not.toHaveTextContent("*")
      expect(
        screen.getByText("accountDialog:form.identity.userId").closest("label"),
      ).not.toHaveTextContent("*")
      expect(
        screen.getByRole("button", {
          name: "accountDialog:form.credentials.accessToken.show",
        }),
      ).toBeInTheDocument()
    },
  )

  it("edits NanoGPT management and inference credentials without replacing the other secret", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NANOGPT
    props.draft.accessToken = "sk-nano-mgmt-fixture"
    render(<AccountForm {...withSitePolicy(props)} />)
    const management = await screen.findByLabelText(
      /accountDialog:nanoGptCredentials.managementToken/,
    )
    expect(management).toHaveValue("sk-nano-mgmt-fixture")
    const inference = screen.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput,
    )
    expect(inference).toHaveValue("")
    expect(inference).not.toBeRequired()
    fireEvent.change(inference, { target: { value: "sk-nano-runtime" } })
    expect(props.onAccessTokenChange).toHaveBeenLastCalledWith(
      'nanogpt-credentials:{"apiKey":"sk-nano-runtime","managementToken":"sk-nano-mgmt-fixture"}',
    )
  })

  it.each(["sk-nano-mgmt-fixture", "sk-nano-runtime"])(
    "does not ask to complete NanoGPT credentials when a credential is already present: %s",
    async (credential) => {
      const props = createProps()
      props.draft.siteType = SITE_TYPES.NANOGPT
      props.draft.accessToken = credential
      render(<AccountForm {...withSitePolicy(props)} />)
      await screen.findByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.nanoGptManagementTokenInput,
      )
      expect(
        screen.queryByText(
          "accountDialog:form.credentials.nanoGpt.guidanceTitle",
        ),
      ).not.toBeInTheDocument()
      expect(
        screen.getByText("accountDialog:nanoGptCredentials.managementHelp"),
      ).toBeInTheDocument()
    },
  )

  it("presents NanoGPT's inference-key guidance without a required account id", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NANOGPT
    props.draft.siteName = "NanoGPT"
    props.draft.accessToken = ""
    props.draft.username = ""
    props.draft.userId = ""

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      await screen.findByText("accountDialog:form.credentials.nanoGpt.label"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("accountDialog:form.credentials.nanoGpt.guidanceTitle"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("accountDialog:form.credentials.nanoGpt.guidance"),
    ).toBeInTheDocument()
    // The key alone authenticates; neither identity field may be mandatory.
    expect(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.usernameInput),
    ).not.toBeRequired()
    expect(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput),
    ).not.toBeRequired()
  })

  it("does not repeat inline key instructions when the recovery guide owns them", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NANOGPT
    props.draft.accessToken = ""
    render(
      <AccountForm
        {...withSitePolicy(props)}
        showAccessTokenGuidance={false}
      />,
    )
    expect(
      await screen.findByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(
        "accountDialog:form.credentials.nanoGpt.guidanceTitle",
      ),
    ).not.toBeInTheDocument()
  })

  it("uses credential presentation from the supplied policy regardless of the draft site type", async () => {
    const props = createProps()
    const policy = getAccountDialogSitePolicy(SITE_TYPES.OPENROUTER)

    render(<AccountForm {...props} sitePolicy={policy} />)

    expect(
      await screen.findByText(
        "accountDialog:form.credentials.openrouter.label",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText("accountDialog:form.credentials.openrouter.guidance"),
    ).toBeInTheDocument()
  })

  it("shows configured credential guidance without requiring a title", async () => {
    const props = createProps()
    const policy = getAccountDialogSitePolicy(SITE_TYPES.OPENROUTER)
    policy.accessTokenPresentation.accessTokenGuidanceTitleKey = undefined
    render(<AccountForm {...props} sitePolicy={policy} />)
    expect(
      await screen.findByText(
        "accountDialog:form.credentials.openrouter.guidance",
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(
        "accountDialog:form.credentials.openrouter.guidanceTitle",
      ),
    ).not.toBeInTheDocument()
  })

  it("hides manual OpenRouter guidance after detection fills the management key", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.OPENROUTER
    props.isDetected = true

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      await screen.findByText(
        "accountDialog:form.credentials.openrouter.label",
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("accountDialog:form.credentials.openrouter.guidance"),
    ).not.toBeInTheDocument()
  })

  it("keeps manual OpenRouter guidance when detection has no credential", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.OPENROUTER
    props.draft.accessToken = ""
    props.isDetected = true

    render(<AccountForm {...withSitePolicy(props)} />)

    expect(
      await screen.findByText(
        "accountDialog:form.credentials.openrouter.guidance",
      ),
    ).toBeInTheDocument()
  })

  it.each([
    [SITE_TYPES.OPENROUTER, "OpenRouter"],
    [SITE_TYPES.SUB2API, "Sub2API"],
    [SITE_TYPES.AIHUBMIX, "AIHubMix"],
  ])(
    "describes locked %s authentication using its display name",
    async (siteType, siteTypeLabel) => {
      const props = createProps()
      props.draft.siteType = siteType
      testI18n.addResource(
        "en",
        "accountDialog",
        "siteInfo.authMethodSelectedForSite",
        enAccountDialog.siteInfo.authMethodSelectedForSite,
      )

      try {
        render(<AccountForm {...withSitePolicy(props)} />)

        expect(
          await screen.findByLabelText("accountDialog:siteInfo.authMethod"),
        ).toBeDisabled()
        expect(
          screen.getByText(
            enAccountDialog.siteInfo.authMethodSelectedForSite.replace(
              "{{siteType}}",
              siteTypeLabel,
            ),
          ),
        ).toBeInTheDocument()
      } finally {
        testI18n.removeResourceBundle("en", "accountDialog")
      }
    },
  )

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
      await screen.findByRole("option", { name: SITE_TYPES.NEW_API }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("option", { name: SITE_TYPES.SUB2API }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("option", { name: SITE_TYPES.SHAREDCHAT }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("option", { name: SITE_TYPES.UNKNOWN }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("option", { name: SITE_TYPES.OCTOPUS }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("option", { name: SITE_TYPES.AXON_HUB }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("option", { name: SITE_TYPES.CLAUDE_CODE_HUB }),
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

    // The deployment fact is always stated, and with the switch off it also
    // explains why the account starts out of the run.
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
