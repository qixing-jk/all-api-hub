import {
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type Ref,
} from "react"
import { useTranslation } from "react-i18next"

import {
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "~/components/ui"
import {
  ACCOUNT_LOGIN_CONFIGURATION_KINDS,
  ACCOUNT_PASSWORD_IDENTITIES,
} from "~/constants/accountLogin"
import { AccountFormSection } from "~/features/AccountManagement/components/AccountDialog/form/AccountFormSection"
import {
  ACCOUNT_FORM_SECTION_ELEMENT_IDS,
  ACCOUNT_FORM_SECTIONS,
} from "~/features/AccountManagement/components/AccountDialog/form/accountFormSections"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { IncognitoAccessNotice } from "~/features/Permissions/components/IncognitoAccessNotice"
import { supportsAccountCredentialRecovery } from "~/services/accountCredentialRecovery/policy"
import { getAccountLoginMethods } from "~/services/accountLogin/capabilities"
import type { LoginProviderClaimConflict } from "~/services/accountLogin/providerClaims"
import type { AccountSiteType } from "~/services/accountSiteDefinitions"
import type { AuthTypeEnum } from "~/types"
import type { AccountLoginConfiguration } from "~/types/accountLogin"
import type { CheckinAccountResult } from "~/types/autoCheckin"
import type { LoginProviderEvidence } from "~/types/loginProviderEvidence"

import { getAccountDialogSitePolicy } from "../form/sitePolicy"
import { LoginClaimNotice, LoginIssueNotice } from "./LoginNotices"
import {
  Sub2ApiLoginSession,
  type Sub2ApiLoginSessionState,
} from "./Sub2ApiLoginSession"

export const ACCOUNT_LOGIN_SECTION_ID =
  ACCOUNT_FORM_SECTION_ELEMENT_IDS[ACCOUNT_FORM_SECTIONS.LOGIN]
const UNSET_LOGIN_METHOD = "unset"

/** Existing login configuration, owned by the account rather than its consumers. */
export function AccountLoginSection({
  continuous,
  siteUrl,
  siteType,
  authType,
  login,
  claimedLoginProviders = [],
  onChange,
  methodRef,
  onMethodExit,
  automaticRecoveryDescription,
  validationProps,
  feedback,
  open,
  onOpenChange,
  sub2apiSession,
  savedLogin,
  userId,
  loginEvidence,
  checkInResult,
  onEditClaimOwner,
}: {
  continuous?: boolean
  siteUrl?: string
  siteType?: AccountSiteType
  authType: AuthTypeEnum
  login?: AccountLoginConfiguration
  claimedLoginProviders?: readonly LoginProviderClaimConflict[]
  onChange: (value: AccountLoginConfiguration | undefined) => void
  methodRef?: Ref<HTMLButtonElement>
  onMethodExit?: () => void
  automaticRecoveryDescription?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  validationProps?: Pick<
    ComponentProps<typeof SelectTrigger>,
    "aria-invalid" | "aria-describedby"
  > & {
    "data-account-validation-field"?: string
  }
  feedback?: ReactNode
  sub2apiSession?: Sub2ApiLoginSessionState
  savedLogin?: AccountLoginConfiguration
  userId?: string
  loginEvidence?: LoginProviderEvidence
  checkInResult?: CheckinAccountResult
  onEditClaimOwner?: (accountId: string) => void
}) {
  const { t } = useTranslation("accountDialog")
  const credentials = login?.credentials ?? { username: "", password: "" }
  const passwordDraft = useRef(credentials)
  const [showPassword, setShowPassword] = useState(false)
  const [evidenceOpen, setEvidenceOpen] = useState(false)
  const methodMenuOpen = useRef(false)
  const methodButtonRef = useRef<HTMLButtonElement | null>(null)
  const target = {
    authType,
    site_type: siteType,
    site_url: siteUrl ?? "",
    account_info: { id: userId },
  }
  const methods = getAccountLoginMethods(target)
    .map((method) =>
      method.configuration.kind === ACCOUNT_LOGIN_CONFIGURATION_KINDS.Password
        ? { ...method, label: t("login.passwordMethod") }
        : method,
    )
    .sort(
      (a, b) =>
        Number(
          b.configuration.kind === ACCOUNT_LOGIN_CONFIGURATION_KINDS.Password,
        ) -
        Number(
          a.configuration.kind === ACCOUNT_LOGIN_CONFIGURATION_KINDS.Password,
        ),
    )
  const selectedMethod = methods.find((method) => method.id === login?.methodId)
  const savedMethod = methods.find(
    (method) => method.id === savedLogin?.methodId,
  )
  const passwordIdentity =
    selectedMethod?.configuration.kind ===
    ACCOUNT_LOGIN_CONFIGURATION_KINDS.Password
      ? selectedMethod.configuration.identity
      : undefined
  const offersIndependentSession =
    siteType &&
    getAccountDialogSitePolicy(siteType, siteUrl, undefined, authType)
      .allowSub2ApiRefreshTokenState
  const currentMethodConflicts = claimedLoginProviders.filter(
    (claim) => claim.provider === login?.methodId,
  )
  const unavailableMethodClaims = claimedLoginProviders.filter(
    (claim) => claim.provider !== login?.methodId,
  )
  const focusLoginMethod = () => methodButtonRef.current?.focus()
  const clearLogin = () => onChange(undefined)
  const recoveryLabel = offersIndependentSession
    ? t("login.sub2apiAutomaticRecovery")
    : t("login.automaticRecovery")
  const supportsRecovery = supportsAccountCredentialRecovery(target)
  const invalidUsername = Boolean(
    passwordIdentity && !credentials.username.trim(),
  )
  const invalidPassword = Boolean(passwordIdentity && !credentials.password)
  if (methods.length === 0) return null
  return (
    <AccountFormSection
      continuous={continuous}
      title={t("login.title")}
      defaultOpen
      open={open}
      onOpenChange={onOpenChange}
      testId={ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionLogin}
      id={ACCOUNT_LOGIN_SECTION_ID}
    >
      <FormField
        label={t("login.method")}
        description={
          offersIndependentSession
            ? t("login.sub2apiDescription")
            : supportsRecovery
              ? t("login.recoveryConfigurationDescription")
              : t("login.description")
        }
      >
        <Select
          value={login?.methodId ?? UNSET_LOGIN_METHOD}
          onOpenChange={(open) => {
            methodMenuOpen.current = open
            if (!open) onMethodExit?.()
          }}
          onValueChange={(methodId) => {
            if (passwordIdentity) passwordDraft.current = credentials
            setShowPassword(false)
            if (methodId === UNSET_LOGIN_METHOD) return clearLogin()
            const method = methods.find((item) => item.id === methodId)
            if (!method) return
            onChange({
              methodId,
              ...(method.configuration.kind ===
              ACCOUNT_LOGIN_CONFIGURATION_KINDS.Password
                ? { credentials: passwordDraft.current }
                : {}),
              ...(login?.automaticRecovery === undefined
                ? {}
                : {
                    automaticRecovery:
                      login.methodId === methodId && login.automaticRecovery,
                  }),
            })
          }}
        >
          <SelectTrigger
            ref={(element) => {
              methodButtonRef.current = element
              if (typeof methodRef === "function") methodRef(element)
              else if (methodRef) methodRef.current = element
            }}
            aria-label={t("login.method")}
            onBlur={() => {
              // Opening the menu moves focus to its portalled list of options.
              if (!methodMenuOpen.current) onMethodExit?.()
            }}
            {...(!invalidUsername && !invalidPassword
              ? validationProps
              : undefined)}
          >
            <SelectValue placeholder={t("login.notConfigured")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={UNSET_LOGIN_METHOD}>
              {t("login.notConfigured")}
            </SelectItem>
            {login && !selectedMethod && (
              <SelectItem value={login.methodId} disabled>
                {login.methodId}
              </SelectItem>
            )}
            {methods.map((method) => {
              const claim = unavailableMethodClaims.find(
                (item) => item.provider === method.id,
              )
              return (
                <SelectItem
                  key={method.id}
                  value={method.id}
                  disabled={Boolean(claim)}
                >
                  {method.label}
                  {claim &&
                    t("login.claimedBy", { account: claim.owner.site_name })}
                </SelectItem>
              )
            })}
          </SelectContent>
        </Select>
        {currentMethodConflicts.length === 0 && (
          <LoginIssueNotice
            target={target}
            login={login}
            savedLogin={savedLogin}
            savedMethod={savedMethod}
            loginEvidence={loginEvidence}
            checkInResult={checkInResult}
            evidenceOpen={evidenceOpen}
            onToggleEvidence={() => setEvidenceOpen((value) => !value)}
            onFocusMethod={focusLoginMethod}
            onClear={clearLogin}
          />
        )}
        {claimedLoginProviders.length > 0 && (
          <LoginClaimNotice
            claims={claimedLoginProviders}
            conflicts={currentMethodConflicts}
            onFocusMethod={focusLoginMethod}
            onClear={clearLogin}
            onEditClaimOwner={onEditClaimOwner}
          />
        )}
        {feedback}
      </FormField>
      {supportsRecovery && (
        <FormField
          label={recoveryLabel}
          htmlFor="account-login-automatic-recovery"
          description={
            automaticRecoveryDescription ??
            t("login.automaticRecoveryDescription")
          }
          labelAction={
            <Switch
              id="account-login-automatic-recovery"
              aria-label={recoveryLabel}
              checked={login?.automaticRecovery === true}
              disabled={
                !login ||
                !supportsAccountCredentialRecovery(target, login.methodId)
              }
              onChange={(automaticRecovery) => {
                if (login) onChange({ ...login, automaticRecovery })
              }}
            />
          }
        >
          {null}
        </FormField>
      )}
      {login && passwordIdentity && (
        <>
          <IncognitoAccessNotice />
          <FormField
            label={
              passwordIdentity === ACCOUNT_PASSWORD_IDENTITIES.Email
                ? t("login.email")
                : passwordIdentity === ACCOUNT_PASSWORD_IDENTITIES.Username
                  ? t("login.username")
                  : t("login.usernameOrEmail")
            }
            htmlFor="account-login-username"
            required
          >
            <Input
              id="account-login-username"
              {...(invalidUsername ? validationProps : undefined)}
              autoComplete="username"
              value={credentials.username}
              onChange={(event) =>
                onChange({
                  ...login,
                  credentials: {
                    ...credentials,
                    username: event.target.value,
                  },
                })
              }
              required
            />
          </FormField>
          <FormField
            label={t("login.password")}
            htmlFor="account-login-password"
            description={t("login.passwordDescription")}
            required
          >
            <Input
              id="account-login-password"
              {...(invalidPassword ? validationProps : undefined)}
              type="password"
              autoComplete="off"
              revealable
              revealed={showPassword}
              onRevealedChange={setShowPassword}
              revealLabels={{
                show: t("login.showPassword"),
                hide: t("login.hidePassword"),
              }}
              value={credentials.password}
              onChange={(event) =>
                onChange({
                  ...login,
                  credentials: {
                    ...credentials,
                    password: event.target.value,
                  },
                })
              }
              required
            />
          </FormField>
        </>
      )}
      {offersIndependentSession && sub2apiSession && (
        <Sub2ApiLoginSession session={sub2apiSession} />
      )}
      {offersIndependentSession && (
        <p className="text-xs text-muted-foreground">
          {t("login.sub2apiSessionSettings")}
        </p>
      )}
    </AccountFormSection>
  )
}
