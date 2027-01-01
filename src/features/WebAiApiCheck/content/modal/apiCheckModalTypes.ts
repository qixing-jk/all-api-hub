import type { CliRetry } from "~/features/Verification/api/cliRetry"
import type { VerificationModelSwitch } from "~/features/Verification/api/useVerificationModelSwitch"
import type { VerificationToolsController } from "~/features/Verification/api/useVerificationTools"
import { type ApiCheckOpenModalDetail } from "~/features/WebAiApiCheck/content/events"
import type { useVerificationConcurrency } from "~/hooks/verification/useVerificationConcurrency"
import {
  type ApiVerificationApiType,
  type ApiVerificationMode,
  type ApiVerificationProbeId,
  type ApiVerificationRequestProfile,
  type ModelTestModality,
} from "~/services/verification/aiApiVerification"
import type { ApiVerificationProbeResult } from "~/services/verification/aiApiVerification"
import type { VerificationGenerationProgress } from "~/services/verification/aiApiVerification/generationProgress"
import type { WebAiApiCheckBaseUrlSuggestion } from "~/services/verification/webAiApiCheck/baseUrlHistory"
import type { Tag } from "~/types"

export const API_CHECK_VALIDATION_ERRORS = {
  MissingCredentials: "missing-credentials",
  MissingModel: "missing-model",
} as const
export type ApiCheckValidationError =
  (typeof API_CHECK_VALIDATION_ERRORS)[keyof typeof API_CHECK_VALIDATION_ERRORS]

export interface ProbeItemState {
  id: ApiVerificationProbeId
  requiresModelId: boolean
  progress?: VerificationGenerationProgress
  startedAt?: number
  isRunning: boolean
  cliRetry?: CliRetry
  attempts: number
  result: ApiVerificationProbeResult | null
}
export interface ApiCheckModalViewModel {
  concurrency: ReturnType<typeof useVerificationConcurrency>
  pageUrl: string
  isOpen: boolean
  isMinimized: boolean
  restoredDraft: boolean
  hasConflict: boolean
  sessionId: number
  sourceText: string
  baseUrl: string
  baseUrlHistorySuggestions: WebAiApiCheckBaseUrlSuggestion[]
  isBaseUrlHistoryPickerOpen: boolean
  apiKey: string
  extractionMetadata: ApiCheckOpenModalDetail["extraction"]
  apiKeyVisible: boolean
  apiType: ApiVerificationApiType
  verificationMode: ApiVerificationMode
  requestProfileEnhanced: boolean
  requestProfile: ApiVerificationRequestProfile
  modelId: string
  modelModality: ModelTestModality
  modelSwitch: VerificationModelSwitch
  modelIds: string[]
  tags: Tag[]
  selectedTagIds: string[]
  notes: string
  expiresAtInput: string
  sourceUrl: string
  datePickerLanguage: string
  isProfileOptionsOpen: boolean
  hasProfileMetadataInput: boolean
  isFetchingModels: boolean
  fetchModelsError: string | null
  fetchedModelCount: number | null
  popoverPortalContainer: HTMLElement | null
  probes: ProbeItemState[]
  batchCompleted: number
  batchTotal: number
  isRunningAll: boolean
  isStoppingRunAll: boolean
  testStoppedMessage: string | null
  metadataIncomplete: boolean
  isSavingProfile: boolean
  validationError: string | null
  hasAnyResult: boolean
  isAnyProbeRunning: boolean
  /** Shared drawing test + editable probe prompts. */
  verificationTools: VerificationToolsController
  modelListSupported: boolean
  canClose: boolean
  canFetchModels: boolean
  isRunAllActionDisabled: boolean
  canSaveProfile: boolean
  apiTypeOptions: Array<{ value: ApiVerificationApiType; label: string }>
}

export const BASE_URL_EDIT_SOURCES = {
  Input: "input",
  Candidate: "candidate",
} as const
export type BaseUrlEditSource =
  (typeof BASE_URL_EDIT_SOURCES)[keyof typeof BASE_URL_EDIT_SOURCES]

export interface ApiCheckModalActions {
  close: () => void
  minimize: () => void
  restore: () => void
  reextract: () => void
  useSelection: () => void
  stopActiveTests: () => void
  setSourceText: (value: string) => void
  updateBaseUrl: (value: string, source?: BaseUrlEditSource) => void
  setIsBaseUrlHistoryPickerOpen: (isOpen: boolean) => void
  selectBaseUrlHistory: (baseUrl: string) => void
  removeBaseUrlHistory: (baseUrl: string) => void
  setApiKey: (value: string) => void
  setApiKeyVisible: (isVisible: boolean) => void
  matchesProbeTarget: (result: ApiVerificationProbeResult) => boolean
  switchToResponses: (result: ApiVerificationProbeResult) => void
  setApiType: (apiType: ApiVerificationApiType) => void
  setVerificationMode: (mode: ApiVerificationMode) => void
  setRequestProfileEnhanced: (value: boolean) => void
  setRequestProfile: (profile: ApiVerificationRequestProfile) => void
  setModelId: (modelId: string) => void
  setSelectedTagIds: (tagIds: string[]) => void
  setNotes: (notes: string) => void
  setExpiresAtInput: (value: string) => void
  setSourceUrl: (value: string) => void
  setIsProfileOptionsOpen: (isOpen: boolean) => void
  createTag: (name: string) => Promise<Tag>
  renameTag: (tagId: string, name: string) => Promise<Tag>
  fetchModels: () => void
  runProbe: (probeId: ApiVerificationProbeId, cliRetry?: CliRetry) => void
  stopProbe: (probeId: ApiVerificationProbeId) => void
  runAll: () => void
  stopRunAll: () => void
  saveProfile: () => void
}
