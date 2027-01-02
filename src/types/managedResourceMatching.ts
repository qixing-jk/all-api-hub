import type { KeyMaskEvidence } from "~/services/accountTokens/keyMaskEvidence"
import type { ManagedResourceRef } from "~/services/apiAdapters/contracts/managedResourceNative"

/** Native resource facts needed for duplicate and token-status matching. */
export interface ManagedResourceMatchCandidate {
  ref: ManagedResourceRef
  name: string
  type: number | string
  base_url: string
  models: string
  /** Safe native routing facts, when the provider returns them with the match. */
  group?: string
  /** New API's JSON-encoded model redirect mapping, when returned by the native search. */
  model_mapping?: string
  status?: number | string
  priority?: number
  weight?: number
  key?: string
  /** Complete native key-pool identities; absent means the inventory cannot prove membership. */
  keyIdentities?: readonly string[]
  /** Confirmed anchored masks for the COMPLETE key pool; omit for samples or unknown formats. */
  keyMasks?: readonly KeyMaskEvidence[]
}
export interface ManagedResourceMatchList {
  items: ManagedResourceMatchCandidate[]
  total: number
  type_counts: Record<string, number>
}
