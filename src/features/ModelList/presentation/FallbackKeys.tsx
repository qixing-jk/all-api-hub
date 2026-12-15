import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { Badge, Button, SearchableSelect } from "~/components/ui"
import {
  MODEL_LIST_FALLBACK_STATUS_SCOPES,
  type ModelListFallbackStatusScope,
} from "~/features/ModelList/catalog/modelDataTypes"
import { cn } from "~/lib/utils"
import {
  formatAccountRuntimeKeyMaskForSite,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import {
  maskSecretForDisplay,
  normalizeSecretMaskForDisplay,
  SECRET_MASK,
} from "~/utils/core/formatters"
import { openKeysPage } from "~/utils/navigation"

const MAX_VISIBLE_KEY_BUTTONS = 4

export const PRIMARY_SOURCE_KINDS = {
  None: "none",
  Account: "account",
  Plaza: "plaza",
} as const

export type PrimarySource =
  | { kind: typeof PRIMARY_SOURCE_KINDS.None }
  | {
      kind:
        typeof PRIMARY_SOURCE_KINDS.Account | typeof PRIMARY_SOURCE_KINDS.Plaza
      label: string
    }

/** Use the same primary action and label in the drawer and active catalog. */
export function getPrimarySource(
  t: TFunction<"modelList">,
  scope: ModelListFallbackStatusScope,
  plaza: boolean,
): PrimarySource {
  if (scope === MODEL_LIST_FALLBACK_STATUS_SCOPES.RuntimeKey)
    return { kind: PRIMARY_SOURCE_KINDS.None }
  return plaza
    ? { kind: PRIMARY_SOURCE_KINDS.Plaza, label: t("status.fallback.plaza") }
    : {
        kind: PRIMARY_SOURCE_KINDS.Account,
        label: t("status.fallback.account"),
      }
}

/** Open key management scoped to the source account. */
export function ManageKeysButton({
  accountId,
  prominent = false,
}: {
  accountId: string
  prominent?: boolean
}) {
  const { t } = useTranslation("modelList")
  return (
    <Button
      size={prominent ? "sm" : "xs"}
      className="shrink-0"
      variant={prominent ? "default" : "link"}
      onClick={() => void openKeysPage(accountId)}
      rightIcon={<WorkflowTransitionIcon />}
    >
      {t("actions.openSelectedAccountKeys")}
    </Button>
  )
}

/** Show policy groups and only masked credential fragments in both selectors. */
function keyDetails(key: AccountRuntimeKey, t: TFunction<"modelList">) {
  const edges = formatAccountRuntimeKeyMaskForSite(key)
  const mask = edges
    ? normalizeSecretMaskForDisplay(edges.prefix + SECRET_MASK + edges.suffix)
    : maskSecretForDisplay(key.secret)
  const groups = key.modelAccess.groups
  return groups?.length
    ? mask + " · " + t("status.fallback.group", { group: groups.join(", ") })
    : mask
}

/** Present only display-safe metadata. Never resolve credentials to render a picker. */
export function FallbackKeyPicker({
  keys,
  selectedId,
  disabled,
  onSelect,
  inline = false,
}: {
  inline?: boolean
  keys: AccountRuntimeKey[]
  selectedId?: string
  disabled: boolean
  onSelect: (id: string) => void
}) {
  const { t } = useTranslation("modelList")
  if (inline || keys.length > MAX_VISIBLE_KEY_BUTTONS)
    return (
      <SearchableSelect
        className={
          inline
            ? "min-h-7 flex-1 px-2 py-1 text-xs sm:w-44 sm:flex-none"
            : undefined
        }
        contentClassName={inline ? "w-80 max-w-[calc(100vw-1rem)]" : undefined}
        aria-label={
          inline
            ? t("status.fallback.switchKey")
            : t("status.fallback.selectLabel")
        }
        placeholder={t("status.fallback.selectPlaceholder")}
        options={keys.map((key) => ({
          value: key.id,
          label: inline ? key.label : key.label + " · " + keyDetails(key, t),
          suffix: inline ? (
            <span className="max-w-[60%] truncate text-xs text-muted-foreground">
              {keyDetails(key, t)}
            </span>
          ) : undefined,
        }))}
        value={selectedId ?? ""}
        disabled={disabled}
        onChange={onSelect}
      />
    )
  return (
    <div
      role="group"
      aria-label={t("status.fallback.selectLabel")}
      className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
    >
      {keys.map((key) => {
        const selected = key.id === selectedId
        const details = keyDetails(key, t)
        return (
          <Button
            key={key.id}
            variant="outline"
            aria-pressed={selected}
            disabled={disabled}
            onClick={() => onSelect(key.id)}
            className={cn(
              "justify-between rounded-md px-3 py-2 text-left shadow-none",
              selected &&
                "border-primary bg-primary-soft hover:bg-primary-soft-hover",
            )}
          >
            <span className="min-w-0">
              <span
                className="block truncate text-sm font-semibold text-foreground"
                title={key.label}
              >
                {key.label}
              </span>
              <span
                className="block truncate text-xs font-normal text-muted-foreground"
                title={details}
              >
                {details}
              </span>
            </span>
            <Badge
              variant={selected ? "info" : "secondary"}
              size="sm"
              className="shrink-0"
            >
              {selected
                ? t("status.fallback.selected")
                : t("status.fallback.choose")}
            </Badge>
          </Button>
        )
      })}
    </div>
  )
}
