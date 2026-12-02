import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { ProtocolTransitionStrip } from "~/features/AccountManagement/components/AccountDialog/detection/ProtocolTransitionStrip"
import enAccountDialog from "~/locales/en/accountDialog.json"
import zhCNAccountDialog from "~/locales/zh-CN/accountDialog.json"
import zhTWAccountDialog from "~/locales/zh-TW/accountDialog.json"
import { AuthTypeEnum } from "~/types"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"

describe("ProtocolTransitionStrip", () => {
  it("previews the authentication change and preserved account assets before migration", async () => {
    const i18n = await createResourceTestI18n({
      en: { accountDialog: enAccountDialog },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ProtocolTransitionStrip
          feedback={{
            kind: "pending_migration",
            fromSiteType: SITE_TYPES.ANYROUTER,
            toSiteType: SITE_TYPES.NEW_API,
            fromAuthType: AuthTypeEnum.Cookie,
            toAuthType: AuthTypeEnum.AccessToken,
            clearsCookie: true,
            detectedUserId: "42",
          }}
          onConfirmMigration={vi.fn()}
          onKeepCurrentSetup={vi.fn()}
          onUndoMigration={vi.fn()}
          onRetry={vi.fn()}
          onOpenLogin={vi.fn()}
          onFillDetectedUserId={vi.fn()}
          onFocusReturn={vi.fn()}
        />
      </I18nextProvider>,
    )

    expect(screen.getByRole("status")).toHaveTextContent(
      "Authentication changes from Cookie Authentication to Access Token Authentication.",
    )
    expect(screen.getByRole("status")).toHaveTextContent(
      "A new access token will be required",
    )
    expect(screen.getByRole("status")).toHaveTextContent(
      "Balance history, tags, notes, exchange rate",
    )
    expect(
      screen.getByRole("button", { name: "Switch and add token" }),
    ).toBeVisible()
    expect(
      screen.getByTestId("account-dialog-protocol-transition"),
    ).not.toHaveClass("sticky")
  })

  it("uses the localized target site label in the staged migration description", async () => {
    const i18n = await createResourceTestI18n({
      en: { accountDialog: enAccountDialog },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ProtocolTransitionStrip
          feedback={{
            kind: "staged_migration",
            fromSiteType: SITE_TYPES.ANYROUTER,
            toSiteType: SITE_TYPES.NEW_API,
            detectedUserId: "42",
          }}
          onConfirmMigration={vi.fn()}
          onKeepCurrentSetup={vi.fn()}
          onUndoMigration={vi.fn()}
          onRetry={vi.fn()}
          onOpenLogin={vi.fn()}
          onFillDetectedUserId={vi.fn()}
          onFocusReturn={vi.fn()}
        />
      </I18nextProvider>,
    )

    expect(screen.getByRole("status")).toHaveTextContent(
      "The draft now uses New API.",
    )
  })

  it("keeps identity recovery copy readable when no site type is known", async () => {
    const i18n = await createResourceTestI18n({
      en: { accountDialog: enAccountDialog },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ProtocolTransitionStrip
          feedback={{
            kind: "detected_identity_missing",
            suggestedSiteType: undefined,
          }}
          onConfirmMigration={vi.fn()}
          onKeepCurrentSetup={vi.fn()}
          onUndoMigration={vi.fn()}
          onRetry={vi.fn()}
          onOpenLogin={vi.fn()}
          onFillDetectedUserId={vi.fn()}
          onFocusReturn={vi.fn()}
        />
      </I18nextProvider>,
    )

    expect(screen.getByRole("alert")).toHaveTextContent(
      "The site may now use Site type, but it did not provide a User ID.",
    )
  })

  it("does not claim an access-token migration needs another token", async () => {
    const i18n = await createResourceTestI18n({
      en: { accountDialog: enAccountDialog },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ProtocolTransitionStrip
          feedback={{
            kind: "pending_migration",
            fromSiteType: SITE_TYPES.ONE_API,
            toSiteType: SITE_TYPES.NEW_API,
            fromAuthType: AuthTypeEnum.AccessToken,
            toAuthType: AuthTypeEnum.AccessToken,
            detectedUserId: "42",
          }}
          onConfirmMigration={vi.fn()}
          onKeepCurrentSetup={vi.fn()}
          onUndoMigration={vi.fn()}
          onRetry={vi.fn()}
          onOpenLogin={vi.fn()}
          onFillDetectedUserId={vi.fn()}
          onFocusReturn={vi.fn()}
        />
      </I18nextProvider>,
    )

    expect(screen.getByRole("status")).not.toHaveTextContent(
      "Authentication changes from",
    )
    expect(screen.getByRole("status")).not.toHaveTextContent(
      "A new access token will be required",
    )
  })

  it("describes a migration that changes to cookie authentication", async () => {
    const i18n = await createResourceTestI18n({
      en: { accountDialog: enAccountDialog },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ProtocolTransitionStrip
          feedback={{
            kind: "pending_migration",
            fromSiteType: SITE_TYPES.ONE_API,
            toSiteType: SITE_TYPES.NEW_API,
            fromAuthType: AuthTypeEnum.AccessToken,
            toAuthType: AuthTypeEnum.Cookie,
            detectedUserId: "42",
          }}
          onConfirmMigration={vi.fn()}
          onKeepCurrentSetup={vi.fn()}
          onUndoMigration={vi.fn()}
          onRetry={vi.fn()}
          onOpenLogin={vi.fn()}
          onFillDetectedUserId={vi.fn()}
          onFocusReturn={vi.fn()}
        />
      </I18nextProvider>,
    )

    expect(screen.getByRole("status")).toHaveTextContent(
      "Authentication changes from Access Token Authentication to Cookie Authentication.",
    )
    expect(
      screen.getByRole("button", { name: "Apply migration setup" }),
    ).toBeVisible()
  })

  it("does not display a site-type label for a same-site identity mismatch", async () => {
    const i18n = await createResourceTestI18n({
      en: { accountDialog: enAccountDialog },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ProtocolTransitionStrip
          feedback={{
            kind: "identity_mismatch",
            detectedUserId: "43",
          }}
          savedUsername="Saved user"
          savedUserId="42"
          onConfirmMigration={vi.fn()}
          onKeepCurrentSetup={vi.fn()}
          onUndoMigration={vi.fn()}
          onRetry={vi.fn()}
          onOpenLogin={vi.fn()}
          onFillDetectedUserId={vi.fn()}
          onFocusReturn={vi.fn()}
        />
      </I18nextProvider>,
    )

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Different account detected — existing setup kept",
    )
    expect(screen.getByRole("alert")).not.toHaveTextContent("site protocol")
  })

  it("returns focus to re-detect after keeping the current setup", async () => {
    const user = userEvent.setup()
    const onFocusReturn = vi.fn()
    const i18n = await createResourceTestI18n({
      en: { accountDialog: enAccountDialog },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ProtocolTransitionStrip
          feedback={{
            kind: "pending_migration",
            fromSiteType: SITE_TYPES.ANYROUTER,
            toSiteType: SITE_TYPES.NEW_API,
            detectedUserId: "42",
          }}
          onConfirmMigration={vi.fn()}
          onKeepCurrentSetup={vi.fn()}
          onUndoMigration={vi.fn()}
          onRetry={vi.fn()}
          onOpenLogin={vi.fn()}
          onFillDetectedUserId={vi.fn()}
          onFocusReturn={onFocusReturn}
        />
      </I18nextProvider>,
    )

    await user.click(screen.getByRole("button", { name: "Keep current setup" }))
    expect(onFocusReturn).toHaveBeenCalledOnce()
  })

  it("undoes a staged migration and returns focus to re-detect", async () => {
    const user = userEvent.setup()
    const onUndoMigration = vi.fn()
    const onFocusReturn = vi.fn()
    const i18n = await createResourceTestI18n({
      en: { accountDialog: enAccountDialog },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ProtocolTransitionStrip
          feedback={{
            kind: "staged_migration",
            fromSiteType: SITE_TYPES.ANYROUTER,
            toSiteType: SITE_TYPES.NEW_API,
            detectedUserId: "42",
          }}
          onConfirmMigration={vi.fn()}
          onKeepCurrentSetup={vi.fn()}
          onUndoMigration={onUndoMigration}
          onRetry={vi.fn()}
          onOpenLogin={vi.fn()}
          onFillDetectedUserId={vi.fn()}
          onFocusReturn={onFocusReturn}
        />
      </I18nextProvider>,
    )

    await user.click(screen.getByRole("button", { name: "Undo migration" }))

    expect(onUndoMigration).toHaveBeenCalledOnce()
    expect(onFocusReturn).toHaveBeenCalledOnce()
  })

  it("uses the localized site label and returns focus when dismissing a missing identity", async () => {
    const user = userEvent.setup()
    const onKeepCurrentSetup = vi.fn()
    const onFocusReturn = vi.fn()
    const onFillDetectedUserId = vi.fn()
    const i18n = await createResourceTestI18n({
      en: { accountDialog: enAccountDialog },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ProtocolTransitionStrip
          feedback={{
            kind: "saved_identity_missing",
            suggestedSiteType: SITE_TYPES.NEW_API,
            detectedUserId: "42",
          }}
          onConfirmMigration={vi.fn()}
          onKeepCurrentSetup={onKeepCurrentSetup}
          onUndoMigration={vi.fn()}
          onRetry={vi.fn()}
          onOpenLogin={vi.fn()}
          onFillDetectedUserId={onFillDetectedUserId}
          onFocusReturn={onFocusReturn}
        />
      </I18nextProvider>,
    )

    const alert = screen.getByTestId("account-dialog-protocol-transition")
    expect(alert).toHaveTextContent("New API")
    expect(alert).not.toHaveTextContent("new-api")

    await user.click(
      screen.getByRole("button", { name: "Fill detected User ID" }),
    )
    expect(onFillDetectedUserId).toHaveBeenCalledOnce()
    await user.click(screen.getByRole("button", { name: "Close message" }))
    expect(onKeepCurrentSetup).toHaveBeenCalledOnce()
    expect(onFocusReturn).toHaveBeenCalledOnce()
  })

  it.each([
    {
      kind: "identity_mismatch" as const,
      expectedTitle: "Different account detected — existing setup kept",
      detectedIdentity: "Other user · 43",
    },
    {
      kind: "detected_identity_missing" as const,
      expectedTitle: "Could not verify the signed-in account",
      detectedIdentity: undefined,
    },
  ])(
    "offers login and retry guidance for $kind feedback",
    async ({ kind, expectedTitle, detectedIdentity }) => {
      const user = userEvent.setup()
      const onOpenLogin = vi.fn()
      const onRetry = vi.fn()
      const i18n = await createResourceTestI18n({
        en: { accountDialog: enAccountDialog },
      })
      render(
        <I18nextProvider i18n={i18n}>
          <ProtocolTransitionStrip
            feedback={{
              kind,
              suggestedSiteType: SITE_TYPES.NEW_API,
              detectedUsername: "Other user",
              ...(kind === "identity_mismatch" ? { detectedUserId: "43" } : {}),
            }}
            savedUsername="Saved user"
            savedUserId="42"
            onConfirmMigration={vi.fn()}
            onKeepCurrentSetup={vi.fn()}
            onUndoMigration={vi.fn()}
            onRetry={onRetry}
            onOpenLogin={onOpenLogin}
            onFillDetectedUserId={vi.fn()}
            onFocusReturn={vi.fn()}
          />
        </I18nextProvider>,
      )

      const alert = screen.getByRole("alert")
      expect(alert).toHaveTextContent(expectedTitle)
      if (detectedIdentity) expect(alert).toHaveTextContent(detectedIdentity)
      await user.click(
        screen.getByRole("button", { name: "Open site sign-in" }),
      )
      await user.click(screen.getByRole("button", { name: "Re-detect" }))
      expect(onOpenLogin).toHaveBeenCalledOnce()
      expect(onRetry).toHaveBeenCalledOnce()
    },
  )

  it("keeps the confirmation content compact on narrow screens", async () => {
    const i18n = await createResourceTestI18n({
      en: { accountDialog: enAccountDialog },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <ProtocolTransitionStrip
          feedback={{
            kind: "pending_migration",
            fromSiteType: SITE_TYPES.ANYROUTER,
            toSiteType: SITE_TYPES.NEW_API,
            detectedUserId: "42",
          }}
          onConfirmMigration={vi.fn()}
          onKeepCurrentSetup={vi.fn()}
          onUndoMigration={vi.fn()}
          onRetry={vi.fn()}
          onOpenLogin={vi.fn()}
          onFillDetectedUserId={vi.fn()}
          onFocusReturn={vi.fn()}
        />
      </I18nextProvider>,
    )

    expect(screen.getByRole("status")).toHaveClass(
      "max-sm:px-3",
      "max-sm:py-density-2",
    )
    expect(
      screen
        .getByRole("status")
        .querySelector("[data-slot=alert-content] > div"),
    ).toHaveClass("max-sm:space-y-density-1", "max-sm:leading-snug")
  })

  it.each([
    [
      "zh-CN",
      zhCNAccountDialog,
      "认证方式将从 Cookie 认证 切换为 访问令牌认证。",
    ],
    [
      "zh-TW",
      zhTWAccountDialog,
      "驗證方式將從 Cookie 認證 切換為 訪問令牌認證。",
    ],
  ])(
    "preserves spaces around mixed-language labels in %s",
    async (lng, bundle, expected) => {
      const i18n = await createResourceTestI18n(
        { [lng]: { accountDialog: bundle } },
        lng,
      )
      render(
        <I18nextProvider i18n={i18n}>
          <ProtocolTransitionStrip
            feedback={{
              kind: "pending_migration",
              fromSiteType: SITE_TYPES.ANYROUTER,
              toSiteType: SITE_TYPES.NEW_API,
              fromAuthType: AuthTypeEnum.Cookie,
              toAuthType: AuthTypeEnum.AccessToken,
              detectedUserId: "42",
            }}
            onConfirmMigration={vi.fn()}
            onKeepCurrentSetup={vi.fn()}
            onUndoMigration={vi.fn()}
            onRetry={vi.fn()}
            onOpenLogin={vi.fn()}
            onFillDetectedUserId={vi.fn()}
            onFocusReturn={vi.fn()}
          />
        </I18nextProvider>,
      )

      expect(screen.getByRole("status").textContent).toContain(expected)
    },
  )
})
