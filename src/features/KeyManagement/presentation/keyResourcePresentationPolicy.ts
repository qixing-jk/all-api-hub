import type { TFunction } from "i18next"
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Tag,
  type LucideIcon,
} from "lucide-react"

import {
  ACCOUNT_SITE_ADAPTER_FAMILIES as families,
  type AccountSiteBackendFamily,
} from "~/services/accountSiteDefinitions/contracts"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions/registry"
import { ACCOUNT_KEY_RESOURCE_EDIT_ACTIONS as editActions } from "~/services/apiAdapters/contracts/accountKeyResource"
import type { AccountKeyResourceEditAction } from "~/services/apiAdapters/contracts/accountKeyResource"
import { REQUESTY_KEY_FIELDS } from "~/services/apiAdapters/requesty/keys/keyResourceFields"
import { TEAMO_ROUTER_KEY_FIELDS } from "~/services/apiAdapters/teamorouter/keyEditor"
import { NOFXONE_KEY_FIELDS as nofxoneFields } from "~/services/apiService/nofxone/constants"

import { nanoGptKeyFieldLabels } from "./nanoGptKeyResourceFieldPolicy"
import { trustedRouterKeyLimitLabels } from "./trustedRouterKeyResourceFieldPolicy"

export const KEY_RESOURCE_EDITOR_KINDS = {
  NewApi: "new-api",
  Sub2Api: "sub2api",
  VoApiV2: "voapi-v2",
  AiHubMix: "aihubmix",
  RightCode: "rightcode",
  Grsai: "grsai",
  Cubence: "cubence",
  Krill: "krill",
  Daya: "daya",
  Pmapi: "pmapi",
  Pmplan: "pmplan",
  Dahl: "dahl",
  FoxCode: "foxcode",
  Apione: "apione",
  Emrank: "emrank",
  RouterPark: "routerpark",
  VercelAiGateway: "vercel-ai-gateway",
  OpenRouter: "openrouter",
  RelayFor: "relayfor",
  Requesty: "requesty",
  TrustedRouter: "trustedrouter",
  Novita: "novita",
  NanoGpt: "nanogpt",
  AimlApi: "aimlapi",
  Bananarouter: "bananarouter",
  GptGod: "gptgod",
  Refable: "refable",
  Midcode: "midcode",
  NameOnly: "name-only",
  Empty: "empty",
} as const

export const KEY_RESOURCE_CARD_KINDS = {
  Native: "native",
  OpenRouter: "openrouter",
  Generic: "generic",
} as const

export const KEY_RESOURCE_SCOPE_KINDS = {
  Account: "account",
  Workspace: "workspace",
} as const

type PresentationPolicy = {
  readonly createUnavailableReason?: (t: TFunction) => string
  /** Ordered, self-contained facts for complete inventories with separate window details. */
  readonly summaryFactIds?: readonly string[]
  /** Exact values must remain visible when a provider's reported precision is meaningful. */
  readonly exactBudgetSummaryFactIds?: readonly string[]
  readonly factLabels?: Readonly<Record<string, (t: TFunction) => string>>
  readonly editor: (typeof KEY_RESOURCE_EDITOR_KINDS)[keyof typeof KEY_RESOURCE_EDITOR_KINDS]
  readonly card: (typeof KEY_RESOURCE_CARD_KINDS)[keyof typeof KEY_RESOURCE_CARD_KINDS]
  readonly scope: (typeof KEY_RESOURCE_SCOPE_KINDS)[keyof typeof KEY_RESOURCE_SCOPE_KINDS]
  readonly supportsScopeDiscovery: boolean
  readonly createdKey?: {
    description: (t: TFunction, name: string) => string
    continueLabel: (t: TFunction) => string
    continueIntent: AccountKeyResourceEditAction
  }
  readonly actions?: {
    /** Explicit editor operations; presentation labels never imply behavior. */
    editActions: readonly {
      intent: AccountKeyResourceEditAction
      label: (t: TFunction) => string
      icon: LucideIcon
    }[]
    /** The provider keeps a revoked record even though it leaves the active list. */
    deleteIsRevocation?: boolean
    deleteLabel: (t: TFunction) => string
    deleteTitle: (t: TFunction) => string
    deleteDescription: (t: TFunction, name: string) => string
  }
}

const generic: PresentationPolicy = {
  editor: KEY_RESOURCE_EDITOR_KINDS.Empty,
  card: KEY_RESOURCE_CARD_KINDS.Generic,
  scope: KEY_RESOURCE_SCOPE_KINDS.Account,
  supportsScopeDiscovery: false,
}
const native = {
  card: KEY_RESOURCE_CARD_KINDS.Native,
  scope: KEY_RESOURCE_SCOPE_KINDS.Account,
  supportsScopeDiscovery: false,
} as const

const compatibleEditorPolicy = {
  ...native,
  editor: KEY_RESOURCE_EDITOR_KINDS.NewApi,
}

/** Frontend policies share one complete family registration; services own native facts. */
const policies = {
  [families.NewApiFamily]: compatibleEditorPolicy,
  [families.ShellApiFamily]: compatibleEditorPolicy,
  [families.Sub2Api]: { ...native, editor: KEY_RESOURCE_EDITOR_KINDS.Sub2Api },
  [families.VoApiV2]: { ...native, editor: KEY_RESOURCE_EDITOR_KINDS.VoApiV2 },
  [families.Aihubmix]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.AiHubMix,
  },
  [families.RightCode]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.RightCode,
  },
  [families.Grsai]: { ...native, editor: KEY_RESOURCE_EDITOR_KINDS.Grsai },
  [families.Cubence]: { ...native, editor: KEY_RESOURCE_EDITOR_KINDS.Cubence },
  [families.Krill]: { ...native, editor: KEY_RESOURCE_EDITOR_KINDS.Krill },
  [families.Apione]: { ...native, editor: KEY_RESOURCE_EDITOR_KINDS.Apione },
  [families.Daya]: { ...native, editor: KEY_RESOURCE_EDITOR_KINDS.Daya },
  [families.Pmapi]: { ...native, editor: KEY_RESOURCE_EDITOR_KINDS.Pmapi },
  [families.FoxCode]: { ...native, editor: KEY_RESOURCE_EDITOR_KINDS.FoxCode },
  [families.Emrank]: { ...native, editor: KEY_RESOURCE_EDITOR_KINDS.Emrank },
  [families.RouterPark]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.RouterPark,
  },
  // Native budget and attribution edits retain the existing key identity.
  [families.VercelAiGateway]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.VercelAiGateway,
  },
  [families.AiMlApi]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.AimlApi,
  },
  [families.Xiaoen]: generic,
  [families.NanoGPT]: {
    ...native,
    createUnavailableReason: (t) =>
      t("keyManagement:native.scope.nanoGptManagementOptional"),
    editor: KEY_RESOURCE_EDITOR_KINDS.NanoGpt,
    factLabels: nanoGptKeyFieldLabels,
  },
  [families.Pmplan]: { ...native, editor: KEY_RESOURCE_EDITOR_KINDS.Pmplan },
  [families.OpenRouter]: {
    ...generic,
    editor: KEY_RESOURCE_EDITOR_KINDS.OpenRouter,
    card: KEY_RESOURCE_CARD_KINDS.OpenRouter,
    scope: KEY_RESOURCE_SCOPE_KINDS.Workspace,
    supportsScopeDiscovery: true,
  },
  [families.FreeModel]: {
    ...generic,
    editor: KEY_RESOURCE_EDITOR_KINDS.NameOnly,
  },
  [families.Dahl]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.Dahl,
    createdKey: {
      description: (t, name) =>
        t("keyManagement:native.editor.dahl.createdHelp", { name }),
      continueLabel: (t) => t("keyManagement:native.editor.dahl.allocate"),
      continueIntent: editActions.Allocate,
    },
    actions: {
      editActions: [
        {
          intent: editActions.Rename,
          label: (t) => t("keyManagement:native.editor.dahl.rename"),
          icon: Tag,
        },
        {
          intent: editActions.Allocate,
          label: (t) => t("keyManagement:native.editor.dahl.allocate"),
          icon: ArrowUpFromLine,
        },
        {
          intent: editActions.Return,
          label: (t) => t("keyManagement:native.editor.dahl.return"),
          icon: ArrowDownToLine,
        },
      ],
      deleteIsRevocation: true,
      deleteLabel: (t) => t("keyManagement:native.editor.dahl.revoke"),
      deleteTitle: (t) => t("keyManagement:native.editor.dahl.revokeTitle"),
      deleteDescription: (t, name) =>
        t("keyManagement:native.editor.dahl.revokeDescription", { name }),
    },
  },
  [families.KimiOpenPlatform]: {
    ...generic,
    editor: KEY_RESOURCE_EDITOR_KINDS.NameOnly,
    supportsScopeDiscovery: true,
  },
  [families.SharedChat]: generic,
  [families.TeamRouter]: {
    // Name-only creation, and the console's own "revoke" wording because the
    // record survives the action instead of being deleted.
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.NameOnly,
    factLabels: {
      [TEAMO_ROUTER_KEY_FIELDS.OwnerEmail]: (t) =>
        t("keyManagement:keyDetails.owner"),
      [TEAMO_ROUTER_KEY_FIELDS.RequestCount]: (t) =>
        t("keyManagement:keyDetails.requestCount"),
    },
  },
  [families.Novita]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.Novita,
    createUnavailableReason: (t) =>
      t("keyManagement:dialog.novitaConsoleRequired"),
  },
  [families.Bananarouter]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.Bananarouter,
  },
  [families.Midcode]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.Midcode,
    // The adapter preserves the verified CNY denomination of native credits.
    factLabels: {
      todayConsumed: (t) =>
        t("keyManagement:native.editor.midcode.todayConsumed"),
      totalConsumed: (t) =>
        t("keyManagement:native.editor.midcode.totalConsumed"),
    },
  },
  [families.RelayFor]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.RelayFor,
  },
  [families.GptGod]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.GptGod,
  },
  [families.Refable]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.Refable,
  },
  [families.Weiwan]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.NameOnly,
  },
  [families.Requesty]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.Requesty,
    factLabels: {
      [REQUESTY_KEY_FIELDS.MonthlyLimit]: (t) =>
        t("keyManagement:native.editor.requestyMonthlyLimit"),
    },
  },
  [families.TrustedRouter]: {
    ...native,
    editor: KEY_RESOURCE_EDITOR_KINDS.TrustedRouter,
    factLabels: trustedRouterKeyLimitLabels,
  },
  [families.Nofxone]: {
    ...native,
    summaryFactIds: [nofxoneFields.Expiry, "createdAt", nofxoneFields.Quota],
    exactBudgetSummaryFactIds: [nofxoneFields.Quota],
    createUnavailableReason: (t) =>
      t("keyManagement:native.editor.nofxone.createUnavailable"),
    editor: KEY_RESOURCE_EDITOR_KINDS.Empty,
    factLabels: {
      [nofxoneFields.Quota]: (t) =>
        t("keyManagement:native.editor.nofxone.pointsQuota"),
      [nofxoneFields.FiveHours]: (t) => t("keyManagement:financial.period.5h"),
      [nofxoneFields.Day]: (t) => t("keyManagement:financial.period.day"),
      [nofxoneFields.Week]: (t) => t("keyManagement:financial.period.week"),
    },
  },
  [families.Unsupported]: generic,
  [families.WorkBuddy]: generic,
} satisfies Record<AccountSiteBackendFamily, PresentationPolicy>

/** Unknown providers retain common presentation without interpreting native fields. */
export function getKeyResourcePresentationPolicy(
  siteType: string | undefined,
): PresentationPolicy {
  const family = getAccountSiteDefinition(siteType ?? "")?.adapterFamily
  return family ? policies[family] : generic
}

/** These providers load selectable workspaces or projects from their APIs. */
export function supportsKeyResourceScopeDiscovery(
  siteType: string | undefined,
) {
  return getKeyResourcePresentationPolicy(siteType).supportsScopeDiscovery
}
