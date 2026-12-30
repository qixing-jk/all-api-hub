import { act, renderHook } from "@testing-library/react"
import { assert, expect, it } from "vitest"

import { DIALOG_MODES } from "~/constants/dialogModes"
import { SITE_TYPES } from "~/constants/siteType"
import { useAccountDialogDraft } from "~/features/AccountManagement/components/AccountDialog/form/useAccountDialogDraft"
import { accountPresentation } from "~/services/accounts/accountStorage/accountPresentation"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { validateAndSaveAccount } from "~/services/accounts/editing/accountCreation"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"

it("keeps custom links editable on other sites but never saves them after switching to WorkBuddy", async () => {
  const url = "https://www.workbuddy.cn"
  const { result } = renderHook(() =>
    useAccountDialogDraft({ mode: DIALOG_MODES.ADD, url }),
  )
  const customCheckIn = {
    url: "https://other.example/check-in",
    redeemUrl: "https://other.example/redeem",
    openRedeemWithCheckIn: true,
  }
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.NEW_API))
  act(() => result.current.setCheckIn(buildCheckInConfig({ customCheckIn })))
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.WORKBUDDY))
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.NEW_API))
  expect(result.current.draft.checkIn.customCheckIn).toEqual(customCheckIn)

  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.WORKBUDDY))
  const { draft } = result.current
  const saved = await validateAndSaveAccount({
    ...draft,
    url,
    username: "Sky",
    userId: "009",
    cookieAuthSessionCookie: "session=domestic",
    checkInConfig: draft.checkIn,
    options: { deferDataRefresh: true, skipAutoProvisionKeyOnAccountAdd: true },
  })
  expect(saved.success).toBe(true)
  const account = await accountQueries.getAccountById(saved.accountId!)
  assert(account)
  expect(account.site_type).toBe(SITE_TYPES.WORKBUDDY)
  expect(account.checkIn.customCheckIn).toBeUndefined()

  // An existing draft account with stale links must not expose them on its row.
  const stale = { ...account, checkIn: { ...account.checkIn, customCheckIn } }
  expect(
    accountPresentation.convertToDisplayData(stale).checkIn?.customCheckIn,
  ).toBeUndefined()
  expect(
    accountPresentation.convertToDisplayData({
      ...stale,
      site_type: SITE_TYPES.NEW_API,
    }).checkIn?.customCheckIn,
  ).toMatchObject(customCheckIn)
})

it("fills a site's default exchange rate without keeping it for another site", () => {
  const { result } = renderHook(() =>
    useAccountDialogDraft({ mode: DIALOG_MODES.ADD, url: "" }),
  )
  const rate = () => result.current.draft.exchangeRate
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.TRUSTED_ROUTER))
  expect(Number(rate())).toBeGreaterThan(0)
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.NEW_API))
  expect(rate()).toBe("")

  act(() => result.current.setExchangeRate("6.5"))
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.TRUSTED_ROUTER))
  expect(rate()).toBe("6.5")
})

it("keeps a typed exchange rate that happens to match the site's default", () => {
  const { result } = renderHook(() =>
    useAccountDialogDraft({ mode: DIALOG_MODES.ADD, url: "" }),
  )
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.TRUSTED_ROUTER))
  const defaultRate = result.current.draft.exchangeRate
  act(() => result.current.setExchangeRate(defaultRate))
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.NEW_API))
  expect(result.current.draft.exchangeRate).toBe(defaultRate)
})

it("clears NanoGPT paired credentials when switching to a different provider", () => {
  const { result } = renderHook(() =>
    useAccountDialogDraft({ mode: DIALOG_MODES.ADD, url: "" }),
  )
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.NANOGPT))
  act(() =>
    result.current.updateDraft((prev) => ({
      ...prev,
      accessToken:
        'nanogpt-credentials:{"apiKey":"inference","managementToken":"management"}',
    })),
  )
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.NEW_API))
  expect(result.current.draft.accessToken).toBe("")
})

it("clears another provider's access token when switching into NanoGPT", () => {
  const { result } = renderHook(() =>
    useAccountDialogDraft({ mode: DIALOG_MODES.ADD, url: "" }),
  )
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.NEW_API))
  act(() =>
    result.current.updateDraft((prev) => ({
      ...prev,
      accessToken: "other-provider-secret",
    })),
  )
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.NANOGPT))
  expect(result.current.draft.accessToken).toBe("")
})

it.each([
  [
    SITE_TYPES.MIDCODE,
    SITE_TYPES.NEW_API,
    'midcode-credentials:{"apiKey":"fixture-key","consoleToken":"fixture-session"}',
  ],
  [SITE_TYPES.NEW_API, SITE_TYPES.MIDCODE, "other-provider-secret"],
])(
  "clears credentials when switching from %s to %s",
  (from, to, accessToken) => {
    const { result } = renderHook(() =>
      useAccountDialogDraft({ mode: DIALOG_MODES.ADD, url: "" }),
    )
    act(() => result.current.changeSiteTypeDraft(from))
    act(() =>
      result.current.updateDraft((draft) => ({ ...draft, accessToken })),
    )
    act(() => result.current.changeSiteTypeDraft(to))
    expect(result.current.draft.accessToken).toBe("")
  },
)

it("replaces automatic platform defaults when switching site types", () => {
  const { result } = renderHook(() =>
    useAccountDialogDraft({ mode: DIALOG_MODES.ADD, url: "" }),
  )
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.NOVITA))
  expect(result.current.draft.siteName).toBe("Novita AI")
  act(() => result.current.changeSiteTypeDraft(SITE_TYPES.NEW_API))
  expect(result.current.draft.siteName).toBe("")
})

it.each(["My site", "Novita AI", ""])(
  "protects an explicit name %j from automatic updates until reset",
  (name) => {
    const { result } = renderHook(() =>
      useAccountDialogDraft({ mode: DIALOG_MODES.ADD, url: "" }),
    )
    act(() => result.current.setAutomaticSiteName("Page title"))
    act(() => result.current.setSiteName(name))
    act(() => {
      result.current.setAutomaticSiteName("Late page title")
      result.current.changeSiteTypeDraft(SITE_TYPES.NOVITA)
    })
    expect(result.current.draft.siteName).toBe(name)
    act(() => result.current.resetSiteName())
    act(() => result.current.setAutomaticSiteName("New site"))
    expect(result.current.draft.siteName).toBe("New site")
  },
)

it("retains manual routes while invalidating learned routes after credential edits", () => {
  const { result } = renderHook(() =>
    useAccountDialogDraft({
      mode: DIALOG_MODES.EDIT,
      url: "https://example.com",
    }),
  )
  act(() =>
    result.current.setDraft((prev) => ({
      ...prev,
      checkIn: buildCheckInConfig({
        routeOverrides: {
          "new-api:daily-checkin": {
            path: "/api/manual",
            source: "manual",
            observedAt: 1,
          },
          "veloera:daily-checkin": {
            path: "/api/learned",
            source: "discovery",
            observedAt: 1,
          },
        },
        methodKnowledge: { methods: {}, lastFullDiscoveryAt: 100 },
      }),
    })),
  )
  act(() =>
    result.current.updateDraft((prev) => ({
      ...prev,
      accessToken: "replacement",
    })),
  )
  expect(result.current.draft.checkIn.routeOverrides).toEqual({
    "new-api:daily-checkin": {
      path: "/api/manual",
      source: "manual",
      observedAt: 1,
    },
  })
  expect(
    result.current.draft.checkIn.methodKnowledge.lastFullDiscoveryAt,
  ).toBeUndefined()
})

it("keeps manually edited balance independent from other account fields", () => {
  const { result } = renderHook(() =>
    useAccountDialogDraft({
      mode: DIALOG_MODES.ADD,
      url: "https://example.com",
    }),
  )
  act(() => {
    result.current.setManualBalanceUsd("123.45")
    result.current.setSiteName("My site")
  })
  expect(result.current.draft.manualBalanceUsd).toBe("123.45")
  expect(result.current.draft.siteName).toBe("My site")
})

it("marks explicit login edits and clears independently from other fields", () => {
  const { result } = renderHook(() =>
    useAccountDialogDraft({
      mode: DIALOG_MODES.ADD,
      url: "https://example.com",
    }),
  )
  const login = {
    methodId: "password",
    credentials: { username: "alice", password: "secret" },
  }
  act(() => {
    result.current.setSiteName("Retained")
    result.current.setLogin(login)
  })
  expect(result.current.draft.login).toEqual(login)
  expect(result.current.draft.loginChanged).toBe(true)
  act(() => result.current.setLogin(undefined))
  expect(result.current.draft.login).toBeUndefined()
  expect(result.current.draft.loginChanged).toBe(true)
  expect(result.current.draft.siteName).toBe("Retained")
})
