import type { AccountRuntimeKeyModelAccess } from "~/services/accounts/keys/runtimeKeyModelAccess"
import { LAOZHANG_AUTO_GROUP } from "~/services/apiAdapters/newApi/keys/laozhangKeyResourceFields"
import { projectNewApiTokenModelAccess } from "~/services/apiAdapters/newApi/keys/tokenModelAccess"
import type { NewApiToken } from "~/services/apiService/newApiFamily/tokenTypes"

/** Includes LaoZhang's explicit fallbacks without guessing its auto-group policy. */
export function projectLaozhangTokenModelAccess(
  token: NewApiToken,
): AccountRuntimeKeyModelAccess {
  const modelAccess = projectNewApiTokenModelAccess({
    ...token,
    // LaoZhang's group=auto follows a different deployment-level policy.
    auto_groups: undefined,
  })
  if (
    token.group?.trim() === LAOZHANG_AUTO_GROUP ||
    typeof token.fallback_groups !== "string"
  ) {
    return modelAccess
  }

  const fallbackGroups = token.fallback_groups
    .split(",")
    .map((group) => group.trim())
    .filter((group) => group.length > 0 && group !== LAOZHANG_AUTO_GROUP)
  if (!fallbackGroups.length) return modelAccess
  if (!modelAccess.groups) return modelAccess

  return {
    ...modelAccess,
    groups: [...new Set([...modelAccess.groups, ...fallbackGroups])],
  }
}
