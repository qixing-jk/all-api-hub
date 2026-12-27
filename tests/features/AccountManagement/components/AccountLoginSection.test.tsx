import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  ACCOUNT_LOGIN_CONFIGURATION_KINDS,
  ACCOUNT_LOGIN_METHODS,
  ACCOUNT_LOGIN_PROVIDERS,
  ACCOUNT_PASSWORD_IDENTITIES,
} from "~/constants/accountLogin"
import {
  AGENT_ROUTER_AUTHORIZATION_MESSAGES,
  AUTO_CHECKIN_METHOD_IDS,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { AccountLoginSection } from "~/features/AccountManagement/components/AccountDialog/login/AccountLoginSection"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { IncognitoAccessNotice } from "~/features/Permissions/components/IncognitoAccessNotice"
import enAccountDialog from "~/locales/en/accountDialog.json"
import * as loginCapabilities from "~/services/accountLogin/capabilities"
import { AuthTypeEnum } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
} from "~/types/autoCheckin"
import { LOGIN_PROVIDER_EVIDENCE_OUTCOMES } from "~/types/loginProviderEvidence"
import {
  detectBrowserFamily,
  isDesktopDevice,
  isFirefox,
} from "~/utils/browser/index"
import { isAllowedIncognitoAccess } from "~/utils/browser/runtime"
import { createTab } from "~/utils/browser/tabs"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

vi.mock("~/utils/browser/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/browser/runtime")>()),
  isAllowedIncognitoAccess: vi.fn(),
  getRuntimeId: () => "test-extension",
}))
vi.mock("~/utils/browser/tabs", () => ({ createTab: vi.fn() }))
vi.mock("~/utils/browser/index", () => ({
  detectBrowserFamily: vi.fn(() => "chromium"),
  isFirefox: vi.fn(() => false),
  isDesktopDevice: vi.fn(() => true),
}))

const props = {
  authType: AuthTypeEnum.Cookie,
  siteUrl: "https://agentrouter.org",
  login: {
    methodId: ACCOUNT_LOGIN_METHODS.Password,
    credentials: { username: "", password: "" },
  },
  onChange: vi.fn(),
}

const accountDialogLocales = import.meta.glob<typeof enAccountDialog>(
  "../../../../src/locales/*/accountDialog.json",
  { eager: true, import: "default" },
)

it.each(
  Object.entries(accountDialogLocales).filter(
    ([path]) => !path.includes("/en/"),
  ),
)("localizes the login issue title and details in %s", (_, { login }) => {
  for (const key of ["identityMismatch", "evidenceExplanation"] as const) {
    expect(login[key]).toBeTruthy()
    expect.soft(login[key]).not.toBe(enAccountDialog.login[key])
  }
})

describe("account login guidance", () => {
  const savedLogin = { methodId: ACCOUNT_LOGIN_PROVIDERS.LinuxDo }
  const claim = {
    provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
    providerLabel: "Linux DO",
    owner: { id: "owner-1", site_name: "Other account" },
  }
  const success = {
    provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
    scope: props.siteUrl,
    identity: "811",
    outcome: LOGIN_PROVIDER_EVIDENCE_OUTCOMES.Success,
    at: 1700000000000,
  } as const
  it.each([
    { state: "saved", login: savedLogin, loginEvidence: undefined },
    { state: "unset", login: undefined, loginEvidence: undefined },
    { state: "success", login: savedLogin, loginEvidence: success },
  ])(
    "opens the $state method directly without extra status or evidence rows",
    async ({ login, loginEvidence }) => {
      render(
        <AccountLoginSection
          {...props}
          siteType={SITE_TYPES.NEW_API}
          login={login}
          userId={success.identity}
          savedLogin={login}
          loginEvidence={loginEvidence}
        />,
      )
      const method = await screen.findByRole("combobox", {
        name: "accountDialog:login.method",
      })
      expect(method).toHaveTextContent(
        login ? "Linux DO" : "accountDialog:login.notConfigured",
      )
      expect(screen.queryByRole("alert")).toBeNull()
      expect(screen.queryByRole("note")).toBeNull()
      expect(screen.queryByRole("status")).toBeNull()
      expect(
        screen.queryByRole("button", {
          name: "accountDialog:login.viewEvidence",
        }),
      ).toBeNull()
      method.focus()
      await userEvent.keyboard("{Enter}")
      expect(
        await screen.findByRole("option", { name: "Linux DO" }),
      ).toBeVisible()
    },
  )

  it("labels the Sub2API access token expiry separately from session readiness", async () => {
    render(
      <AccountLoginSection
        {...props}
        siteUrl="https://sub.example.org"
        siteType={SITE_TYPES.SUB2API}
        authType={AuthTypeEnum.AccessToken}
        sub2apiSession={{ configured: true, tokenExpiresAt: 1800000000000 }}
      />,
    )
    expect(
      await screen.findByText("accountDialog:login.sub2apiSessionReady"),
    ).toBeVisible()
    expect(
      screen.getByText(/accountDialog:form.session.sub2api.tokenExpiresAt/),
    ).toBeVisible()
  })

  const failure = {
    accountId: "account-1",
    accountName: "Example",
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
    rawMessage: "Login expired",
    timestamp: 1700000000000,
  } as const
  const savedProps = {
    ...props,
    siteType: SITE_TYPES.NEW_API,
    userId: "811",
    login: savedLogin,
    savedLogin,
  }

  it.each([
    { login: savedLogin, label: "Linux DO" },
    { login: props.login, label: enAccountDialog.login.passwordMethod },
  ])(
    "uses the same $label in the selector and saved login details",
    async ({ login, label }) => {
      const i18n = await createResourceTestI18n({
        en: { accountDialog: enAccountDialog },
      })
      render(
        <I18nextProvider i18n={i18n}>
          <AccountLoginSection
            {...savedProps}
            login={login}
            savedLogin={login}
            checkInResult={failure}
          />
        </I18nextProvider>,
      )
      expect(await screen.findByRole("combobox")).toHaveTextContent(label)
      const alert = await screen.findByRole("alert")
      await userEvent.click(
        within(alert).getByRole("button", {
          name: enAccountDialog.login.viewEvidence,
        }),
      )
      expect(alert).toHaveTextContent("Login method: " + label)
    },
  )

  it("shows a single login failure with an actionable selector and optional details", async () => {
    render(<AccountLoginSection {...savedProps} checkInResult={failure} />)
    const alert = await screen.findByRole("alert")
    expect(screen.getAllByText("Login expired")).toHaveLength(1)
    expect(alert.querySelector("time")).toHaveAttribute(
      "datetime",
      "2023-11-14T22:13:20.000Z",
    )
    await userEvent.click(
      within(alert).getByRole("button", { name: "accountDialog:login.change" }),
    )
    expect(screen.getByRole("combobox")).toHaveFocus()
    const detail = within(alert).getByRole("button", {
      name: "accountDialog:login.viewEvidence",
    })
    detail.focus()
    await userEvent.keyboard("{Enter}")
    expect(detail).toHaveAttribute("aria-expanded", "true")
    expect(
      within(alert).getByText("accountDialog:login.evidenceExplanation"),
    ).toBeVisible()
  })

  it("retains expanded details when a draft switches back to the saved method", async () => {
    const view = (login: { methodId: string } = savedLogin) => (
      <AccountLoginSection
        {...savedProps}
        login={login}
        checkInResult={failure}
      />
    )
    const { rerender } = render(view())
    await userEvent.click(
      await screen.findByRole("button", {
        name: "accountDialog:login.viewEvidence",
      }),
    )
    rerender(view({ methodId: ACCOUNT_LOGIN_PROVIDERS.Github }))
    expect(screen.queryByRole("alert")).toBeNull()
    rerender(view())
    expect(
      screen.getByText("accountDialog:login.evidenceExplanation"),
    ).toBeVisible()
  })

  it("keeps legacy authentication messages actionable without a reason code", async () => {
    render(
      <AccountLoginSection
        {...savedProps}
        checkInResult={{
          ...failure,
          reasonCode: undefined,
          messageKey: getAutoCheckinSkipReasonTranslationKey(
            AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
          ),
        }}
      />,
    )
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "accountDialog:login.checkInFailureDescription",
    )
  })

  it("does not label an unrelated failed check-in as a login failure", async () => {
    render(
      <AccountLoginSection
        {...savedProps}
        checkInResult={{
          ...failure,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.NETWORK_ERROR,
          rawMessage: "Network error",
        }}
      />,
    )
    expect(await screen.findByRole("combobox")).toBeVisible()
    expect(screen.queryByText(/Network error/)).toBeNull()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  const mismatch = {
    ...success,
    outcome: LOGIN_PROVIDER_EVIDENCE_OUTCOMES.IdentityMismatch,
    at: 1700000001000,
  } as const

  it.each([false, true])(
    "only shows failures newer than the matching login success (newer %s)",
    async (newer) => {
      render(
        <AccountLoginSection
          {...savedProps}
          loginEvidence={{
            ...mismatch,
            outcome: LOGIN_PROVIDER_EVIDENCE_OUTCOMES.Success,
          }}
          checkInResult={{
            ...failure,
            timestamp: mismatch.at + (newer ? 1 : -1),
          }}
        />,
      )
      expect(await screen.findByRole("combobox")).toBeVisible()
      if (newer)
        expect(screen.getByRole("alert")).toHaveTextContent("Login expired")
      else expect(screen.queryByRole("alert")).toBeNull()
    },
  )

  const agentRouterFailure = {
    ...failure,
    methodId: AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
    timestamp: mismatch.at + 60000,
  }

  it.each([
    AGENT_ROUTER_AUTHORIZATION_MESSAGES.Login,
    AGENT_ROUTER_AUTHORIZATION_MESSAGES.Timeout,
  ])(
    "shows a newer AgentRouter %s instead of a stale mismatch",
    async (messageKey) => {
      render(
        <AccountLoginSection
          {...savedProps}
          loginEvidence={mismatch}
          checkInResult={{ ...agentRouterFailure, messageKey }}
        />,
      )
      await screen.findByRole("combobox")
      const alert = screen.getByRole("alert")
      expect(alert).toHaveTextContent(messageKey)
      expect(alert.querySelector("time")).toHaveAttribute(
        "datetime",
        "2023-11-14T22:14:21.000Z",
      )
      expect(alert).toHaveTextContent(
        "accountDialog:login.checkInFailureDescription",
      )
      expect(
        screen.queryByText("accountDialog:login.identityMismatchHelp"),
      ).toBeNull()
      await userEvent.click(
        within(alert).getByRole("button", {
          name: "accountDialog:login.change",
        }),
      )
      expect(screen.getByRole("combobox")).toHaveFocus()
    },
  )

  it.each([
    { ...failure, timestamp: mismatch.at - 1 },
    { ...failure, timestamp: mismatch.at },
    { ...failure, timestamp: mismatch.at + 1 },
    agentRouterFailure,
    {
      ...agentRouterFailure,
      messageKey: AGENT_ROUTER_AUTHORIZATION_MESSAGES.Login,
      timestamp: mismatch.at,
    },
    {
      ...agentRouterFailure,
      messageKey: AGENT_ROUTER_AUTHORIZATION_MESSAGES.Timeout,
      timestamp: mismatch.at - 1,
    },
    {
      ...agentRouterFailure,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      messageKey: AGENT_ROUTER_AUTHORIZATION_MESSAGES.Verification,
    },
    {
      ...agentRouterFailure,
      methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
      messageKey: AGENT_ROUTER_AUTHORIZATION_MESSAGES.Login,
    },
  ] as const)(
    "keeps identity mismatch actions for %j",
    async (checkInResult) => {
      const onChange = vi.fn()
      render(
        <AccountLoginSection
          {...savedProps}
          onChange={onChange}
          loginEvidence={mismatch}
          checkInResult={checkInResult}
        />,
      )
      const notice = await screen.findByRole("note")
      expect(notice.querySelector("time")).toHaveAttribute(
        "datetime",
        "2023-11-14T22:13:21.000Z",
      )
      expect(notice).toHaveTextContent(
        "accountDialog:login.identityMismatchHelp",
      )
      expect(screen.queryByText("Login expired")).toBeNull()
      await userEvent.click(
        within(notice).getByRole("button", {
          name: "accountDialog:login.chooseAnotherMethod",
        }),
      )
      expect(screen.getByRole("combobox")).toHaveFocus()
      await userEvent.click(
        within(notice).getByRole("button", {
          name: "accountDialog:login.clearSelection",
        }),
      )
      expect(onChange).toHaveBeenCalledWith(undefined)
    },
  )

  it.each([
    { identity: "812" },
    { scope: "https://other.example" },
    { provider: ACCOUNT_LOGIN_PROVIDERS.Github },
    { at: Date.now() + 86400000 },
  ])("ignores unrelated mismatch evidence %j", async (patch) => {
    render(
      <AccountLoginSection
        {...savedProps}
        loginEvidence={{ ...mismatch, ...patch }}
      />,
    )
    expect(await screen.findByRole("combobox")).toBeVisible()
    expect(
      screen.queryByText("accountDialog:login.identityMismatch"),
    ).toBeNull()
  })

  it.each([{ checkInResult: failure }, { loginEvidence: mismatch }])(
    "downgrades old login problems after changing methods %j",
    async (history) => {
      render(
        <AccountLoginSection
          {...savedProps}
          {...history}
          login={{ methodId: ACCOUNT_LOGIN_PROVIDERS.Github }}
        />,
      )
      expect(
        await screen.findByText("accountDialog:login.previousMethodIssue"),
      ).toBeVisible()
      expect(screen.queryByRole("alert")).toBeNull()
      expect(
        screen.queryByRole("button", {
          name: "accountDialog:login.clearSelection",
        }),
      ).toBeNull()
    },
  )

  it("keeps provider conflicts and recovery actions visible next to the selector", async () => {
    const onEditClaimOwner = vi.fn()
    const onChange = vi.fn()
    render(
      <AccountLoginSection
        {...savedProps}
        loginEvidence={mismatch}
        onChange={onChange}
        claimedLoginProviders={[claim]}
        onEditClaimOwner={onEditClaimOwner}
      />,
    )

    const conflict = await screen.findByRole("note")
    expect(conflict).toHaveTextContent(
      "messages:errors.validation.loginProviderInUse",
    )
    const editOwner = within(conflict).getByRole("button", {
      name: "accountDialog:login.editClaimOwnerMethod",
    })
    expect(
      screen.queryByText("accountDialog:login.identityMismatchHelp"),
    ).toBeNull()
    await userEvent.click(editOwner)
    expect(onEditClaimOwner).toHaveBeenCalledWith("owner-1")
    await userEvent.click(
      within(conflict).getByRole("button", {
        name: "accountDialog:login.clearSelection",
      }),
    )
    expect(onChange).toHaveBeenCalledWith(undefined)
    expect(
      screen.queryByRole("combobox", { name: "accountDialog:login.method" }),
    ).toBeVisible()
  })

  it("explains claimed login methods and offers owner recovery before a choice is made", async () => {
    const onEditClaimOwner = vi.fn()
    render(
      <AccountLoginSection
        {...props}
        siteType={SITE_TYPES.NEW_API}
        login={undefined}
        claimedLoginProviders={[claim]}
        onEditClaimOwner={onEditClaimOwner}
      />,
    )

    const guidance = await screen.findByRole("note")
    expect(guidance).toHaveTextContent(
      "accountDialog:login.claimedMethodsUnavailable",
    )
    const editOwner = within(guidance).getByRole("button", {
      name: "accountDialog:login.editClaimOwnerMethod",
    })
    await userEvent.click(editOwner)
    expect(onEditClaimOwner).toHaveBeenCalledWith("owner-1")
    const methodSelector = screen.getByRole("combobox", {
      name: "accountDialog:login.method",
    })
    expect(methodSelector).toBeInTheDocument()
    await userEvent.click(methodSelector)
    expect(
      await screen.findByRole("option", { name: /Linux DO.*login.claimedBy/ }),
    ).toHaveAttribute("aria-disabled", "true")
  })

  it("explains disabled claimed methods when password is already selected", async () => {
    render(
      <AccountLoginSection
        {...props}
        siteType={SITE_TYPES.NEW_API}
        claimedLoginProviders={[claim]}
        onEditClaimOwner={vi.fn()}
      />,
    )

    expect(
      await screen.findByText("accountDialog:login.claimedMethodsUnavailable"),
    ).toBeVisible()
    await userEvent.click(
      screen.getByRole("combobox", { name: "accountDialog:login.method" }),
    )
    expect(
      await screen.findByRole("option", { name: /Linux DO.*login.claimedBy/ }),
    ).toHaveAttribute("aria-disabled", "true")
  })

  it("maps claimed methods to same-named owners and deduplicates owner actions", async () => {
    const user = userEvent.setup()
    const onEditClaimOwner = vi.fn()
    const i18n = await createResourceTestI18n({
      en: {
        accountDialog: enAccountDialog,
      },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <AccountLoginSection
          {...props}
          siteType={SITE_TYPES.NEW_API}
          claimedLoginProviders={[
            {
              provider: ACCOUNT_LOGIN_PROVIDERS.Github,
              providerLabel: "GitHub",
              owner: { id: "owner-1", site_name: "Shared account name" },
            },
            {
              provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
              providerLabel: "Linux DO",
              owner: { id: "owner-1", site_name: "Shared account name" },
            },
            {
              provider: ACCOUNT_LOGIN_PROVIDERS.Github,
              providerLabel: "GitHub",
              owner: { id: "owner-1", site_name: "Shared account name" },
            },
            {
              provider: "claude",
              providerLabel: "Claude",
              owner: { id: "owner-2", site_name: "Shared account name" },
            },
          ]}
          onEditClaimOwner={onEditClaimOwner}
        />
      </I18nextProvider>,
    )

    const guidance = await screen.findByRole("note")
    expect(within(guidance).getAllByRole("button")).toHaveLength(2)
    await user.click(
      within(guidance).getByRole("button", {
        name: "Edit Shared account name (GitHub, Linux DO)",
      }),
    )
    expect(onEditClaimOwner).toHaveBeenLastCalledWith("owner-1")
    await user.click(
      within(guidance).getByRole("button", {
        name: "Edit Shared account name (Claude)",
      }),
    )
    expect(onEditClaimOwner).toHaveBeenLastCalledWith("owner-2")
  })

  it("points Sub2API session setup back to account authentication", async () => {
    render(
      <AccountLoginSection
        {...props}
        siteType={SITE_TYPES.SUB2API}
        authType={AuthTypeEnum.AccessToken}
        sub2apiSession={{
          configured: false,
          action: {
            onAcquire: vi.fn(),
            isImporting: false,
            isAcquiring: false,
          },
        }}
      />,
    )

    expect(
      await screen.findByText("accountDialog:login.sub2apiSessionSettings"),
    ).toBeVisible()
  })

  it.each([
    [" ", "existing password", "usernameOrEmail"],
    ["member", "", "password"],
  ] as const)(
    "associates the visible login error with the missing credential (%s, %s)",
    async (username, password, field) => {
      render(
        <AccountLoginSection
          {...props}
          siteType={SITE_TYPES.NEW_API}
          siteUrl="https://gateway.example"
          login={{
            methodId: ACCOUNT_LOGIN_METHODS.Password,
            credentials: { username, password },
          }}
          validationProps={{
            "aria-invalid": true,
            "aria-describedby": "login-error",
          }}
          feedback={
            <p id="login-error">Complete the selected login credentials</p>
          }
        />,
      )
      const invalid = await screen.findByLabelText(
        new RegExp(`^accountDialog:login\\.${field}`),
      )
      expect(
        screen.queryByText("accountDialog:login.sub2apiDescription"),
      ).toBeNull()
      expect(invalid).toHaveAttribute("aria-invalid", "true")
      expect(invalid).toHaveAccessibleDescription(
        "Complete the selected login credentials",
      )
      expect(
        screen.getByRole("combobox", { name: "accountDialog:login.method" }),
      ).not.toHaveAttribute("aria-invalid")
    },
  )
  it("describes full-page continuation and offers a retry for its preparation error", async () => {
    const onRetry = vi.fn()
    const onContinue = vi.fn()
    render(
      <AccountLoginSection
        {...props}
        siteType={SITE_TYPES.SUB2API}
        authType={AuthTypeEnum.AccessToken}
        sub2apiSession={{
          configured: false,
          action: {
            onAcquire: vi.fn(),
            isImporting: false,
            isAcquiring: false,
            continuation: {
              sidePanelSupported: false,
              isPending: false,
              disabled: true,
              errorMessage: "Could not prepare the login",
              onContinue,
              onRetry,
            },
          },
        }}
      />,
    )

    const action = await screen.findByRole("button", {
      name: "accountDialog:form.session.sub2api.loginForSession",
    })
    expect(action).toBeDisabled()
    expect(action).toHaveAccessibleDescription(
      "accountDialog:login.sub2apiSessionPrompt accountDialog:form.session.sub2api.loginFullPageHelp",
    )
    const note = screen.getByRole("note")
    expect(note).toHaveTextContent("Could not prepare the login")
    expect(note).not.toHaveAttribute("aria-live")
    await userEvent.click(
      within(note).getByRole("button", { name: "common:actions.retry" }),
    )
    expect(onRetry).toHaveBeenCalledOnce()
    expect(onContinue).not.toHaveBeenCalled()
  })

  it.each(["ready", "loading", "moved"] as const)(
    "handles focus when acquisition completes after focus was %s",
    async (state) => {
      const account = {
        ...props,
        siteType: SITE_TYPES.SUB2API,
        authType: AuthTypeEnum.AccessToken,
      }
      const action = {
        onAcquire: vi.fn(),
        isImporting: false,
        isAcquiring: false,
      }
      const { rerender } = render(
        <AccountLoginSection
          {...account}
          sub2apiSession={{ configured: false, action }}
        />,
      )
      const button = await screen.findByRole("button", {
        name: "accountDialog:form.session.sub2api.loginForSession",
      })
      button.focus()
      expect(button).toHaveFocus()

      const loginMethod = screen.getByRole("combobox", {
        name: "accountDialog:login.method",
      })
      if (state === "loading") {
        rerender(
          <AccountLoginSection
            {...account}
            sub2apiSession={{
              configured: false,
              action: { ...action, isAcquiring: true },
            }}
          />,
        )
        // Chromium blurs the focused button when acquisition disables it.
        button.blur()
      } else if (state === "moved") {
        loginMethod.focus()
      }

      rerender(
        <AccountLoginSection
          {...account}
          sub2apiSession={{ configured: true }}
        />,
      )
      const status = screen
        .getByText("accountDialog:login.sub2apiSessionReady")
        .closest('[role="status"]')
      expect(state === "moved" ? loginMethod : status).toHaveFocus()
    },
  )

  it("lets a Sub2API token account enable recovery without a refresh token", async () => {
    render(
      <AccountLoginSection
        {...props}
        siteType={SITE_TYPES.SUB2API}
        siteUrl="https://sub2api.example"
        authType={AuthTypeEnum.AccessToken}
      />,
    )
    const toggle = await screen.findByRole("switch", {
      name: "accountDialog:login.sub2apiAutomaticRecovery",
    })
    expect(
      screen.getByText("accountDialog:login.sub2apiDescription"),
    ).toBeVisible()
    expect(toggle).not.toBeChecked()
    expect(
      screen.queryByRole("button", {
        name: "accountDialog:form.session.sub2api.loginForSession",
      }),
    ).not.toBeInTheDocument()
    await userEvent.click(toggle)
    expect(props.onChange).toHaveBeenLastCalledWith({
      ...props.login,
      automaticRecovery: true,
    })
  })
  it.each(["importing", "acquiring", "preparing", "blocked"] as const)(
    "prevents a second in-place acquisition while %s",
    async (state) => {
      const onAcquire = vi.fn()
      const onContinue = vi.fn()
      const { rerender } = render(
        <AccountLoginSection
          {...props}
          siteType={SITE_TYPES.SUB2API}
          authType={AuthTypeEnum.AccessToken}
          sub2apiSession={{
            configured: false,
            action: {
              onAcquire,
              isImporting: state === "importing",
              isAcquiring: state === "acquiring",
              continuation: {
                isPending: state === "preparing",
                disabled: state === "blocked",
                sidePanelSupported: true,
                onContinue,
              },
            },
          }}
        />,
      )
      const action = await screen.findByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiLoginSectionAcquireButton,
      )
      expect(action).toBeDisabled()
      expect(action).toHaveAccessibleDescription(
        "accountDialog:login.sub2apiSessionPrompt accountDialog:form.session.sub2api.loginSidePanelHelp",
      )
      if (state === "acquiring" || state === "preparing") {
        expect(action).toHaveAttribute("aria-busy", "true")
      }
      await userEvent.click(action)
      expect(onAcquire).not.toHaveBeenCalled()
      expect(onContinue).not.toHaveBeenCalled()

      rerender(
        <AccountLoginSection
          {...props}
          siteType={SITE_TYPES.SUB2API}
          authType={AuthTypeEnum.AccessToken}
          sub2apiSession={{ configured: true }}
        />,
      )
      expect(action).not.toBeInTheDocument()
      expect(
        screen.getByText("accountDialog:login.sub2apiSessionReady"),
      ).toBeVisible()
    },
  )
  it("only offers Cookie recovery for Cookie authentication and preserves login settings across auth changes", async () => {
    const login = { ...props.login, automaticRecovery: true }
    const target = {
      ...props,
      siteType: SITE_TYPES.ANYROUTER,
      siteUrl: "https://anyrouter.top",
      login,
    }
    const { rerender } = render(<AccountLoginSection {...target} />)
    expect(
      await screen.findByRole("switch", {
        name: "accountDialog:login.automaticRecovery",
      }),
    ).toBeChecked()
    rerender(
      <AccountLoginSection {...target} authType={AuthTypeEnum.AccessToken} />,
    )
    expect(
      screen.queryByRole("switch", {
        name: "accountDialog:login.automaticRecovery",
      }),
    ).not.toBeInTheDocument()
    rerender(<AccountLoginSection {...target} />)
    expect(
      await screen.findByRole("switch", {
        name: "accountDialog:login.automaticRecovery",
      }),
    ).toBeChecked()
    expect(props.onChange).not.toHaveBeenCalled()
  })
  it("keeps the recovery preference and exposes the selector via callback ref", async () => {
    const methodRef = vi.fn()
    render(
      <AccountLoginSection
        {...props}
        methodRef={methodRef}
        login={{ methodId: "linuxdo", automaticRecovery: false }}
        siteUrl="https://gateway.example"
        siteType={SITE_TYPES.NEW_API}
      />,
    )
    const method = await screen.findByRole("combobox", {
      name: "accountDialog:login.method",
    })
    expect(methodRef).toHaveBeenCalledWith(method)
    await userEvent.click(method)
    await userEvent.click(screen.getByRole("option", { name: "Discord" }))
    expect(props.onChange).toHaveBeenLastCalledWith({
      methodId: "discord",
      automaticRecovery: false,
    })
  })

  it("offers and configures the actual adapter's Discord method", async () => {
    render(
      <AccountLoginSection
        {...props}
        login={undefined}
        siteUrl="https://gateway.example"
        siteType={SITE_TYPES.NEW_API}
      />,
    )
    await userEvent.click(
      await screen.findByRole("combobox", {
        name: "accountDialog:login.method",
      }),
    )
    await userEvent.click(screen.getByRole("option", { name: "Discord" }))
    expect(props.onChange).toHaveBeenLastCalledWith({ methodId: "discord" })
  })
  it("does not offer a password method absent from the adapter", async () => {
    render(
      <AccountLoginSection
        {...props}
        login={undefined}
        siteUrl="https://veloera.example"
        siteType={SITE_TYPES.VELOERA}
      />,
    )
    await userEvent.click(
      await screen.findByRole("combobox", {
        name: "accountDialog:login.method",
      }),
    )
    expect(
      screen.queryByRole("option", {
        name: "accountDialog:login.passwordMethod",
      }),
    ).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("option", { name: "OIDC" }))
    expect(props.onChange).toHaveBeenLastCalledWith({ methodId: "oidc" })
  })
  it("preserves an unsupported saved selection and prevents automatic recovery", async () => {
    render(
      <AccountLoginSection
        {...props}
        siteUrl="https://anyrouter.top"
        siteType={SITE_TYPES.ANYROUTER}
        login={{ methodId: "retired-sso", automaticRecovery: true }}
      />,
    )
    expect(
      await screen.findByRole("combobox", {
        name: "accountDialog:login.method",
      }),
    ).toHaveTextContent("retired-sso")
    expect(
      screen.getByRole("switch", {
        name: "accountDialog:login.automaticRecovery",
      }),
    ).toBeDisabled()
    expect(props.onChange).not.toHaveBeenCalled()
  })
  it("keeps credential recovery out of the existing AgentRouter login section", async () => {
    render(<AccountLoginSection {...props} siteType={SITE_TYPES.NEW_API} />)
    await screen.findByRole("combobox", {
      name: "accountDialog:login.method",
    })
    expect(
      screen.queryByRole("switch", {
        name: "accountDialog:login.automaticRecovery",
      }),
    ).not.toBeInTheDocument()
  })
  it("does not transfer automatic recovery to a different login method", async () => {
    const previous = { methodId: "retired-sso", automaticRecovery: true }
    render(
      <AccountLoginSection
        {...props}
        siteType={SITE_TYPES.ANYROUTER}
        siteUrl="https://anyrouter.top"
        login={previous}
        savedLogin={previous}
      />,
    )
    await userEvent.click(
      await screen.findByRole("combobox", {
        name: "accountDialog:login.method",
      }),
    )
    await userEvent.click(
      screen.getByRole("option", {
        name: "accountDialog:login.passwordMethod",
      }),
    )
    expect(props.onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        methodId: ACCOUNT_LOGIN_METHODS.Password,
        automaticRecovery: false,
      }),
    )
  })

  it("lets AnyRouter opt into recovery without changing its selected login", async () => {
    render(
      <AccountLoginSection
        {...props}
        siteUrl="https://anyrouter.top"
        siteType={SITE_TYPES.ANYROUTER}
      />,
    )
    const toggle = await screen.findByRole("switch", {
      name: "accountDialog:login.automaticRecovery",
    })
    expect(toggle).not.toBeChecked()
    await userEvent.click(toggle)
    expect(props.onChange).toHaveBeenLastCalledWith({
      ...props.login,
      automaticRecovery: true,
    })
  })
  afterEach(() => vi.restoreAllMocks())
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(detectBrowserFamily).mockReturnValue("chromium")
    vi.mocked(isFirefox).mockReturnValue(false)
    vi.mocked(isDesktopDevice).mockReturnValue(true)
  })

  it("warns in a confirmation before opening browser settings and preserves edits when cancelled", async () => {
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(false)
    render(<AccountLoginSection {...props} />)
    await screen.findByText("settings:permissions.incognito.recommended")
    expect(
      screen.queryByText("settings:permissions.incognito.explanation"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "settings:permissions.incognito.openChromeSettings",
      }),
    ).not.toBeInTheDocument()
    await userEvent.click(
      screen.getByRole("button", {
        name: /settings:permissions.incognito.(details|manualSteps)/,
      }),
    )
    expect(
      screen.getByText("settings:permissions.incognito.reloadWarning"),
    ).toBeVisible()
    expect(screen.getByRole("dialog")).toBeVisible()
    expect(createTab).not.toHaveBeenCalled()
    await userEvent.click(
      screen.getByRole("button", { name: "common:actions.cancel" }),
    )
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(createTab).not.toHaveBeenCalled()
    expect(
      screen.getByLabelText(/accountDialog:login.usernameOrEmail/),
    ).toHaveValue("")
    await userEvent.click(
      screen.getByRole("button", {
        name: /settings:permissions.incognito.(details|manualSteps)/,
      }),
    )
    expect(
      screen.getByRole("button", {
        name: "settings:permissions.incognito.openChromeSettings",
      }),
    ).toBeVisible()
  })

  it("accepts an email as the New API login identifier without changing the password", async () => {
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
    render(<AccountLoginSection {...props} />)
    fireEvent.change(
      await screen.findByLabelText(/accountDialog:login.usernameOrEmail/),
      { target: { value: "a@example.com" } },
    )
    expect(props.onChange).toHaveBeenLastCalledWith({
      methodId: ACCOUNT_LOGIN_METHODS.Password,
      credentials: { username: "a@example.com", password: "" },
    })
  })

  it("recommends private access, opens this extension's settings and rechecks on return", async () => {
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(false)
    render(<AccountLoginSection {...props} />)
    await userEvent.click(
      await screen.findByRole("button", {
        name: /settings:permissions.incognito.(details|manualSteps)/,
      }),
    )
    expect(
      await screen.findByText("settings:permissions.incognito.recommended"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("settings:permissions.incognito.explanation"),
    ).not.toBeInTheDocument()
    await userEvent.click(
      screen.getByRole("button", {
        name: "settings:permissions.incognito.openChromeSettings",
      }),
    )
    expect(createTab).toHaveBeenCalledWith(
      "chrome://extensions/?id=test-extension",
    )
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
    fireEvent.focus(window)
    await waitFor(() => {
      expect(
        screen.queryByText("settings:permissions.incognito.recommended"),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText("settings:permissions.incognito.enabled"),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText("settings:permissions.incognito.summary"),
      ).not.toBeInTheDocument()
    })
    expect(
      screen.queryByRole("button", {
        name: "settings:permissions.incognito.openChromeSettings",
      }),
    ).not.toBeInTheDocument()
  })
  it.each(Object.values(ACCOUNT_PASSWORD_IDENTITIES))(
    "labels the configured %s identity capability",
    async (passwordIdentity) => {
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
      vi.spyOn(loginCapabilities, "getAccountLoginMethods").mockReturnValue([
        {
          id: "password",
          label: "Password",
          configuration: {
            kind: ACCOUNT_LOGIN_CONFIGURATION_KINDS.Password,
            identity: passwordIdentity,
          },
        },
      ])
      render(<AccountLoginSection {...props} />)
      expect(
        await screen.findByLabelText(
          new RegExp(`accountDialog:login.${passwordIdentity}`),
        ),
      ).toBeInTheDocument()
    },
  )

  it("gives Firefox manual instructions without an unsupported settings link", async () => {
    vi.mocked(isFirefox).mockReturnValue(true)
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(false)
    render(<AccountLoginSection {...props} />)
    await userEvent.click(
      await screen.findByRole("button", {
        name: /settings:permissions.incognito.(details|manualSteps)/,
      }),
    )
    expect(
      await screen.findByText(
        "settings:permissions.incognito.firefoxInstructions",
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "settings:permissions.incognito.openChromeSettings",
      }),
    ).not.toBeInTheDocument()
  })

  it("opens the Edge settings page and explains how to recover if opening fails", async () => {
    vi.mocked(detectBrowserFamily).mockReturnValue("edge")
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(null)
    vi.mocked(createTab).mockRejectedValueOnce(new Error("Blocked"))
    render(<AccountLoginSection {...props} />)
    await userEvent.click(
      await screen.findByRole("button", {
        name: /settings:permissions.incognito.(details|manualSteps)/,
      }),
    )
    expect(
      await screen.findByText("settings:permissions.incognito.unknown"),
    ).toBeInTheDocument()
    await userEvent.click(
      screen.getByRole("button", {
        name: "settings:permissions.incognito.openEdgeSettings",
      }),
    )
    expect(createTab).toHaveBeenCalledWith(
      "edge://extensions/?id=test-extension",
    )
    expect(
      await screen.findByText("settings:permissions.incognito.settingsFailed"),
    ).toBeInTheDocument()
  })

  it("does not check private access or recommend it for OAuth", async () => {
    render(
      <AccountLoginSection
        {...props}
        login={{ methodId: ACCOUNT_LOGIN_PROVIDERS.Github }}
      />,
    )
    await screen.findByRole("combobox", { name: "accountDialog:login.method" })
    expect(isAllowedIncognitoAccess).not.toHaveBeenCalled()
    expect(
      screen.queryByText("settings:permissions.incognito.explanation"),
    ).not.toBeInTheDocument()
  })
  it("provides Safari instructions without offering a Chromium settings action", async () => {
    vi.mocked(detectBrowserFamily).mockReturnValue("safari")
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(false)
    render(<AccountLoginSection {...props} />)
    await userEvent.click(
      await screen.findByRole("button", {
        name: /settings:permissions.incognito.(details|manualSteps)/,
      }),
    )
    expect(
      await screen.findByText(
        "settings:permissions.incognito.safariInstructions",
      ),
    ).toBeInTheDocument()
    expect(createTab).not.toHaveBeenCalled()
    expect(
      screen.queryByRole("button", { name: /open.*Settings/ }),
    ).not.toBeInTheDocument()
  })
  it.each(["chromium", "firefox", "edge"] as const)(
    "uses manual guidance for mobile %s without desktop settings links",
    async (family) => {
      vi.mocked(detectBrowserFamily).mockReturnValue(family)
      vi.mocked(isDesktopDevice).mockReturnValue(false)
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(false)
      render(<AccountLoginSection {...props} />)
      await userEvent.click(
        await screen.findByRole("button", {
          name: /settings:permissions.incognito.(details|manualSteps)/,
        }),
      )
      expect(
        await screen.findByText(
          family === "firefox"
            ? "settings:permissions.incognito.firefoxMobileInstructions"
            : "settings:permissions.incognito.mobileInstructions",
        ),
      ).toBeInTheDocument()
      expect(
        screen.queryByRole("button", { name: /open.*Settings/ }),
      ).not.toBeInTheDocument()
    },
  )

  it.each([false, true])(
    "hides setup actions after private access is granted (management=%s) and restores them if revoked",
    async (management) => {
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
      render(<IncognitoAccessNotice management={management} />)
      if (management) {
        expect(
          await screen.findByText("settings:permissions.status.granted"),
        ).toBeInTheDocument()
        expect(
          screen.getByText("settings:permissions.incognito.summary"),
        ).toBeVisible()
      } else {
        await waitFor(() => {
          expect(isAllowedIncognitoAccess).toHaveBeenCalled()
          expect(
            screen.queryByText("settings:permissions.incognito.enabled"),
          ).not.toBeInTheDocument()
          expect(
            screen.queryByText("settings:permissions.incognito.summary"),
          ).not.toBeInTheDocument()
          expect(screen.queryByRole("button")).not.toBeInTheDocument()
        })
      }
      expect(screen.queryByRole("button")).not.toBeInTheDocument()

      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(false)
      fireEvent.focus(window)
      expect(
        await screen.findByRole("button", {
          name: /settings:permissions.incognito.(details|manualSteps)/,
        }),
      ).toBeVisible()
    },
  )

  it("uses manual instructions for unknown browsers", async () => {
    vi.mocked(detectBrowserFamily).mockReturnValue("unknown")
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(null)
    render(<AccountLoginSection {...props} />)
    await userEvent.click(
      await screen.findByRole("button", {
        name: /settings:permissions.incognito.(details|manualSteps)/,
      }),
    )
    expect(
      await screen.findByText(
        "settings:permissions.incognito.genericInstructions",
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: /open.*Settings/ }),
    ).not.toBeInTheDocument()
  })
  it("refreshes unknown management status when the page becomes visible", async () => {
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(null)
    render(<IncognitoAccessNotice management />)
    expect(
      await screen.findByText("settings:permissions.status.unavailable"),
    ).toBeVisible()
    vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(true)
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
    fireEvent(document, new Event("visibilitychange"))
    expect(
      await screen.findByText("settings:permissions.status.granted"),
    ).toBeVisible()
  })
  it.each(["button", "escape"])(
    "closes manual browser guidance using %s",
    async (action) => {
      vi.mocked(detectBrowserFamily).mockReturnValue("unknown")
      vi.mocked(isAllowedIncognitoAccess).mockResolvedValue(false)
      render(<IncognitoAccessNotice management />)
      await userEvent.click(
        await screen.findByRole("button", {
          name: /settings:permissions.incognito.(details|manualSteps)/,
        }),
      )
      expect(screen.getByRole("dialog")).toBeVisible()
      if (action === "button")
        await userEvent.click(
          screen
            .getAllByRole("button", { name: "common:actions.close" })
            .at(-1)!,
        )
      else await userEvent.keyboard("{Escape}")
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      expect(createTab).not.toHaveBeenCalled()
    },
  )
})
