import userEvent from "@testing-library/user-event"
import { http, HttpResponse } from "msw"
import { createRef, useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ACCOUNT_COOKIE_VALIDATION_STATUS } from "~/constants/accountCookieValidation"
import { ACCOUNT_LOGIN_METHODS } from "~/constants/accountLogin"
import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import AccountForm, {
  type AccountFormHandle,
} from "~/features/AccountManagement/components/AccountDialog/form/AccountForm"
import { getAccountDialogSitePolicy } from "~/features/AccountManagement/components/AccountDialog/form/sitePolicy"
import { ACCOUNT_CREDENTIAL_OPERATIONS } from "~/features/AccountManagement/components/AccountDialog/models"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import enAccountDialog from "~/locales/en/accountDialog.json"
import { AuthTypeEnum } from "~/types"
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

import {
  createAgentRouterProps,
  createCheckIn,
  createProps,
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
      if (siteType === SITE_TYPES.FREEMODEL)
        props.siteUrl = "https://freemodel.dev"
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
  it("uses the shared site-type glyph for a known platform", async () => {
    const props = createProps()
    props.draft.siteType = SITE_TYPES.NEW_API
    render(<AccountForm {...props} continuous />)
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

  it.each([
    ["", "7.2", false],
    ["5", "7.2", true],
    ["", "invalid", true],
  ] as const)(
    "shows balance fields for WorkBuddy only to correct a retained override %s or rate %s",
    async (manualBalanceUsd, exchangeRate, visible) => {
      const props = createProps()
      props.siteUrl = "https://www.workbuddy.cn"
      Object.assign(props.draft, {
        siteType: SITE_TYPES.WORKBUDDY,
        authType: AuthTypeEnum.Cookie,
        manualBalanceUsd,
        exchangeRate,
      })
      render(<AccountForm {...withSitePolicy(props)} continuous />)
      expect(
        await screen.findByTestId(
          ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionAuth,
        ),
      ).toBeVisible()
      expect(
        Boolean(
          screen.queryByTestId(
            ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionBalance,
          ),
        ),
      ).toBe(visible)
      expect(
        screen.getByTestId(
          ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
        ),
      ).toBeVisible()
    },
  )

  it("labels the editable Cookie and explains browser-session mode once", async () => {
    const props = createProps()
    props.siteUrl = "https://cubence.com"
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
    props.siteUrl = "https://cubence.com"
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
      await user.click(within(loginSection).getByRole("combobox"))
      await user.click(
        screen.getByRole("option", {
          name: "accountDialog:login.passwordMethod",
        }),
      )
      expect(props.onLoginChange).toHaveBeenLastCalledWith(
        expect.objectContaining({
          methodId: ACCOUNT_LOGIN_METHODS.Password,
          automaticRecovery: true,
        }),
      )
    },
  )

  it.each(["collapse", "cancel", "cleared login"])(
    "discards the AnyRouter recovery suggestion on %s",
    async (exit) => {
      mediaQueryState.isSmallScreen = true
      const props = createProps()
      props.siteUrl = "https://anyrouter.top"
      props.draft.siteType = SITE_TYPES.ANYROUTER
      props.draft.authType = AuthTypeEnum.Cookie
      props.draft.cookieAuthSessionCookie = "session=existing"
      props.draft.loginChanged = exit === "cleared login"
      render(<AccountForm {...withSitePolicy(props)} />)
      const user = userEvent.setup()
      const login = within(
        await screen.findByTestId(
          ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionLogin,
        ),
      )
      await user.click(
        within(
          screen.getByTestId(
            ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionAuth,
          ),
        ).getByRole("button", {
          name: "accountDialog:login.configureRecovery",
        }),
      )
      expect(login.getByRole("combobox")).toHaveFocus()
      if (exit === "collapse") {
        const heading = login.getByRole("button", { name: /login.title/ })
        await user.click(heading)
        expect(login.queryByRole("combobox")).not.toBeInTheDocument()
        await user.click(heading)
      } else if (exit === "cancel") {
        await user.click(login.getByRole("combobox"))
        await user.keyboard("{Escape}")
        expect(screen.queryByRole("listbox")).not.toBeInTheDocument()
      }
      await user.click(login.getByRole("combobox"))
      await user.click(
        screen.getByRole("option", {
          name: "accountDialog:login.passwordMethod",
        }),
      )
      expect(props.onLoginChange).toHaveBeenLastCalledWith({
        methodId: ACCOUNT_LOGIN_METHODS.Password,
        credentials: { username: "", password: "" },
      })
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

    expect(
      await screen.findByText("accountDialog:login.claimedMethodsUnavailable"),
    ).toBeVisible()

    await user.click(
      await screen.findByRole("combobox", {
        name: "accountDialog:login.method",
      }),
    )
    expect(
      screen.getByRole("option", { name: /GitHub.*login.claimedBy/ }),
    ).toHaveAttribute("aria-disabled", "true")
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
})

it("labels and describes the optional GPT-GOD backup credential", async () => {
  const props = createProps()
  props.draft.authType = AuthTypeEnum.Cookie
  props.draft.siteType = SITE_TYPES.GPTGOD
  const onChange = vi.fn()
  render(
    <AccountForm
      {...withSitePolicy(props)}
      gptGodBackupKey={{ value: "", onChange }}
    />,
  )
  const input = await screen.findByLabelText(
    "accountDialog:form.credentials.gptgod.backupKeyLabel",
  )
  expect(input).toHaveAccessibleDescription(
    "accountDialog:form.credentials.gptgod.backupKeyHelp",
  )
  expect(input).toHaveAttribute("type", "password")
  fireEvent.change(input, { target: { value: "test-backup" } })
  expect(onChange).toHaveBeenCalledWith("test-backup")
})
