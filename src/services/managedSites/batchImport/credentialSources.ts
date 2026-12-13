import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"

type CredentialSource = Pick<
  ApiCredentialProfile,
  "id" | "apiKey" | "baseUrl" | "apiType"
>

/** Compare the original endpoint and protocol, before gateway-specific normalization. */
export function areCredentialSourcesCurrent<T extends CredentialSource>(
  sources: readonly T[],
  profiles: readonly ApiCredentialProfile[],
  matchesAdditionalFields?: (
    source: T,
    current: ApiCredentialProfile,
  ) => boolean,
) {
  const byId = new Map(profiles.map((profile) => [profile.id, profile]))
  return sources.every((source) => {
    const current = byId.get(source.id)
    return (
      current?.apiKey === source.apiKey &&
      current.baseUrl === source.baseUrl &&
      current.apiType === source.apiType &&
      (!matchesAdditionalFields || matchesAdditionalFields(source, current))
    )
  })
}
