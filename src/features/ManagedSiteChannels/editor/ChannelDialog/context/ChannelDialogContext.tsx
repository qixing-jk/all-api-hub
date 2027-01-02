import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react"

import { DoneHubChannelTypeNames } from "~/constants/doneHub"
import { ChannelTypeNames } from "~/constants/newApi"
import type { ManagedSiteType } from "~/constants/siteType"
import { VeloeraChannelTypeNames } from "~/constants/veloera"
import type { ChannelDialogOpeningState } from "~/features/ManagedSiteChannels/editor/ChannelDialog/components/ChannelDialogOpening"
import { toSafeManagedResourceFailure } from "~/features/ManagedSiteChannels/utils/managedResource"
import type { AccountKeyCreationResult } from "~/services/accounts/keys/accountKeyCreation"
import type { ManagedResourceKind } from "~/services/accountSiteDefinitions/contracts"
import type {
  ManagedResourceRef,
  ResourceEditor,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import type { ManagedSiteChannelAssessmentSignals } from "~/services/managedSites/channelAssessmentSignals"
import type { DisplaySiteData } from "~/types"
import type { ManagedResourceMatchCandidate } from "~/types/managedResourceMatching"

export interface ChannelDialogAdvisoryWarning {
  kind: string
  title: string
  description: string
  assessment?: ManagedSiteChannelAssessmentSignals | null
}

export interface NativeChannelCreateDialogConfig {
  siteType: ManagedSiteType
  kind: ManagedResourceKind
  editor: ResourceEditor
  showModelPrefillWarning: boolean
  advisoryWarning: ChannelDialogAdvisoryWarning | null
}

export interface NativeChannelCreateDialogState extends NativeChannelCreateDialogConfig {
  sessionId: number
}

interface ChannelDialogState {
  isOpen: boolean
  onSuccessCallback?: (result: any) => void
  nativeCreate?: NativeChannelCreateDialogState | null
}

interface DuplicateChannelWarningState {
  isOpen: boolean
  existingChannelName: string | null
}

export interface DuplicateChannelWarningDetails {
  ref: ManagedResourceRef
  id: string
  name: string
  type: string
  baseUrl: string
  models: readonly string[]
  modelMapping: readonly { source: string; target: string }[]
  group: readonly string[]
  status: string | null
  priority: number | null
  weight: number | null
}

const parseNewApiModelMapping = (
  value: string | undefined,
): readonly { source: string; target: string }[] => {
  if (!value) return []

  try {
    const parsed: unknown = JSON.parse(value)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return []
    }
    return Object.entries(parsed).flatMap(([source, target]) =>
      source.trim() && typeof target === "string" && target.trim()
        ? [{ source, target }]
        : [],
    )
  } catch {
    return []
  }
}

export const toDuplicateChannelWarningDetails = (
  channel: ManagedResourceMatchCandidate | null | undefined,
): DuplicateChannelWarningDetails | null => {
  if (!channel) return null
  const numericType = Number(channel.type)
  const typeNames =
    channel.ref.siteType === "done-hub"
      ? DoneHubChannelTypeNames
      : channel.ref.siteType === "Veloera"
        ? VeloeraChannelTypeNames
        : channel.ref.siteType === "new-api"
          ? ChannelTypeNames
          : undefined
  const type =
    Number.isInteger(numericType) && typeNames && numericType in typeNames
      ? typeNames[numericType as keyof typeof typeNames]
      : String(channel.type)
  return {
    ref: channel.ref,
    id: channel.ref.resourceId,
    name: channel.name,
    type,
    baseUrl: channel.base_url,
    models: channel.models
      .split(",")
      .map((model) => model.trim())
      .filter(Boolean),
    modelMapping:
      channel.ref.siteType === "new-api"
        ? parseNewApiModelMapping(channel.model_mapping)
        : [],
    group: (channel.group ?? "")
      .split(",")
      .map((group) => group.trim())
      .filter(Boolean),
    status: channel.status === undefined ? null : String(channel.status),
    priority: channel.priority ?? null,
    weight: channel.weight ?? null,
  }
}

interface DefaultTokenQuickCreateDialogState {
  isOpen: boolean
  sessionId: number
  account: DisplaySiteData | null
  notice?: string
  onSuccessCallback?:
    ((createdToken: AccountKeyCreationResult) => void | Promise<void>) | null
}

interface NativeChannelPreparation {
  load: (signal: AbortSignal) => Promise<NativeChannelCreateDialogConfig>
  onSuccess?: (result: any) => void
  shouldContinue?: () => boolean
}

interface ChannelDialogContextValue {
  opening: ChannelDialogOpeningState
  prepareNativeCreateDialog: (
    request: NativeChannelPreparation,
  ) => Promise<boolean>
  retryNativePreparation: () => void

  state: ChannelDialogState
  duplicateChannelWarning: DuplicateChannelWarningState
  duplicateChannelWarningDetails: {
    existingChannel: DuplicateChannelWarningDetails | null
    consoleUrl: string | null
  }
  defaultTokenQuickCreateDialog: DefaultTokenQuickCreateDialogState
  openNativeCreateDialog: (config: {
    nativeCreate: NativeChannelCreateDialogConfig
    onSuccess?: (result: any) => void
  }) => void
  closeDialog: () => void
  completeNativeDialogClose: (sessionId: number) => void
  handleSuccess: (result: any) => void
  openDefaultTokenQuickCreateDialog: (config: {
    account: DisplaySiteData
    notice?: string
    onSuccess?: (createdToken: AccountKeyCreationResult) => void | Promise<void>
  }) => void
  closeDefaultTokenQuickCreateDialog: () => void
  handleDefaultTokenQuickCreateSuccess: (
    createdToken: AccountKeyCreationResult,
  ) => Promise<void>
  requestDuplicateChannelWarning: (options: {
    existingChannelName: string
    existingChannel?: ManagedResourceMatchCandidate | null
    consoleUrl?: string | null
  }) => Promise<boolean>
  resolveDuplicateChannelWarning: (shouldContinue: boolean) => void
}

const ChannelDialogContext = createContext<ChannelDialogContextValue | null>(
  null,
)

/**
 * Provides ChannelDialog state and helpers to descendants.
 * Stores last onSuccess callback in a ref so closures stay stable.
 */
export function ChannelDialogProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [state, setState] = useState<ChannelDialogState>({
    isOpen: false,
  })
  const [duplicateChannelWarning, setDuplicateChannelWarning] =
    useState<DuplicateChannelWarningState>({
      isOpen: false,
      existingChannelName: null,
    })
  const [duplicateChannelWarningDetails, setDuplicateChannelWarningDetails] =
    useState<{
      existingChannel: DuplicateChannelWarningDetails | null
      consoleUrl: string | null
    }>({ existingChannel: null, consoleUrl: null })
  const [defaultTokenQuickCreateDialog, setDefaultTokenQuickCreateDialog] =
    useState<DefaultTokenQuickCreateDialogState>({
      isOpen: false,
      sessionId: 0,
      account: null,
      notice: undefined,
      onSuccessCallback: null,
    })
  const defaultTokenQuickCreateDialogSessionIdRef = useRef(
    defaultTokenQuickCreateDialog.sessionId,
  )
  const defaultTokenQuickCreateOnSuccessRef = useRef(
    defaultTokenQuickCreateDialog.onSuccessCallback,
  )
  const nativeCreateSessionIdRef = useRef(0)
  const [opening, setOpening] = useState<ChannelDialogOpeningState>({
    attemptId: 0,
    status: "idle",
  })
  const preparationGeneration = useRef(0)
  const preparationAbort = useRef<AbortController | undefined>(undefined)
  const preparationRequest = useRef<NativeChannelPreparation | undefined>(
    undefined,
  )
  const cancelPreparation = useCallback(() => {
    preparationGeneration.current += 1
    preparationAbort.current?.abort()
    preparationAbort.current = undefined
    preparationRequest.current = undefined
    setOpening({ attemptId: preparationGeneration.current, status: "idle" })
  }, [])
  useEffect(
    () => () => {
      preparationGeneration.current += 1
      preparationAbort.current?.abort()
      preparationRequest.current = undefined
    },
    [],
  )

  const openNativeCreateDialog = useCallback(
    (config: {
      nativeCreate: NativeChannelCreateDialogConfig
      onSuccess?: (result: any) => void
    }) => {
      cancelPreparation()
      const sessionId = nativeCreateSessionIdRef.current + 1
      nativeCreateSessionIdRef.current = sessionId
      setState({
        isOpen: true,
        onSuccessCallback: config.onSuccess,
        nativeCreate: { ...config.nativeCreate, sessionId },
      })
    },
    [cancelPreparation],
  )

  const closeDialog = useCallback(() => {
    cancelPreparation()
    setState((prev) => ({ ...prev, isOpen: false }))
  }, [cancelPreparation])

  const prepareNativeCreateDialog = useCallback(
    async (request: NativeChannelPreparation): Promise<boolean> => {
      cancelPreparation()
      const attemptId = preparationGeneration.current
      const controller = new AbortController()
      preparationAbort.current = controller
      preparationRequest.current = request
      setState({ isOpen: false })
      setOpening({
        attemptId,
        status: "loading",
        mode: "create",
        reveal: "delayed",
      })
      try {
        const nativeCreate = await request.load(controller.signal)
        if (
          controller.signal.aborted ||
          attemptId !== preparationGeneration.current
        )
          return false
        if (request.shouldContinue && !request.shouldContinue()) {
          cancelPreparation()
          return false
        }
        preparationAbort.current = undefined
        openNativeCreateDialog({ nativeCreate, onSuccess: request.onSuccess })
        return true
      } catch (error) {
        if (
          controller.signal.aborted ||
          attemptId !== preparationGeneration.current
        )
          return false
        setOpening({
          attemptId,
          status: "failure",
          mode: "create",
          failure: toSafeManagedResourceFailure(error),
        })
        return false
      }
    },
    [cancelPreparation, openNativeCreateDialog],
  )

  const retryNativePreparation = useCallback(() => {
    if (opening.status === "failure" && preparationRequest.current)
      void prepareNativeCreateDialog(preparationRequest.current)
  }, [opening, prepareNativeCreateDialog])

  const completeNativeDialogClose = useCallback((sessionId: number) => {
    setState((prev) => {
      if (
        prev.isOpen ||
        !prev.nativeCreate ||
        prev.nativeCreate.sessionId !== sessionId
      )
        return prev
      return {
        isOpen: false,
        nativeCreate: null,
      }
    })
  }, [])

  const onSuccessRef = useRef(state.onSuccessCallback)

  useEffect(() => {
    onSuccessRef.current = state.onSuccessCallback
  }, [state.onSuccessCallback])

  const handleSuccess = useCallback(
    (result: any) => {
      onSuccessRef.current?.(result)
      closeDialog()
    },
    [closeDialog],
  )

  const openDefaultTokenQuickCreateDialog = useCallback(
    (config: {
      account: DisplaySiteData
      notice?: string
      onSuccess?: (
        createdToken: AccountKeyCreationResult,
      ) => void | Promise<void>
    }) => {
      const nextSessionId =
        defaultTokenQuickCreateDialogSessionIdRef.current + 1
      const nextOnSuccess = config.onSuccess ?? null
      defaultTokenQuickCreateDialogSessionIdRef.current = nextSessionId
      defaultTokenQuickCreateOnSuccessRef.current = nextOnSuccess
      setDefaultTokenQuickCreateDialog(() => ({
        isOpen: true,
        sessionId: nextSessionId,
        account: config.account,
        notice: config.notice,
        onSuccessCallback: nextOnSuccess,
      }))
    },
    [],
  )

  const closeDefaultTokenQuickCreateDialog = useCallback(() => {
    const nextSessionId = defaultTokenQuickCreateDialogSessionIdRef.current + 1
    defaultTokenQuickCreateDialogSessionIdRef.current = nextSessionId
    defaultTokenQuickCreateOnSuccessRef.current = null
    setDefaultTokenQuickCreateDialog(() => ({
      isOpen: false,
      sessionId: nextSessionId,
      account: null,
      notice: undefined,
      onSuccessCallback: null,
    }))
  }, [])

  const handleDefaultTokenQuickCreateSuccess = useCallback(
    async (createdToken: AccountKeyCreationResult) => {
      const sessionIdAtInvocation = defaultTokenQuickCreateDialog.sessionId
      if (!defaultTokenQuickCreateDialog.isOpen) {
        return
      }

      if (
        defaultTokenQuickCreateDialogSessionIdRef.current !==
        sessionIdAtInvocation
      ) {
        return
      }

      const callback = defaultTokenQuickCreateOnSuccessRef.current
      closeDefaultTokenQuickCreateDialog()
      await callback?.(createdToken)
    },
    [
      closeDefaultTokenQuickCreateDialog,
      defaultTokenQuickCreateDialog.isOpen,
      defaultTokenQuickCreateDialog.sessionId,
    ],
  )

  const duplicateWarningResolverRef = useRef<
    ((shouldContinue: boolean) => void) | null
  >(null)

  useEffect(() => {
    return () => {
      duplicateWarningResolverRef.current?.(false)
      duplicateWarningResolverRef.current = null
    }
  }, [])

  const requestDuplicateChannelWarning = useCallback(
    async (options: {
      existingChannelName: string
      existingChannel?: ManagedResourceMatchCandidate | null
      consoleUrl?: string | null
    }) => {
      if (duplicateWarningResolverRef.current) {
        duplicateWarningResolverRef.current(false)
        duplicateWarningResolverRef.current = null
      }

      setDuplicateChannelWarning({
        isOpen: true,
        existingChannelName: options.existingChannelName,
      })
      setDuplicateChannelWarningDetails({
        existingChannel: toDuplicateChannelWarningDetails(
          options.existingChannel,
        ),
        consoleUrl: options.consoleUrl ?? null,
      })

      return await new Promise<boolean>((resolve) => {
        duplicateWarningResolverRef.current = resolve
      })
    },
    [],
  )

  const resolveDuplicateChannelWarning = useCallback(
    (shouldContinue: boolean) => {
      duplicateWarningResolverRef.current?.(shouldContinue)
      duplicateWarningResolverRef.current = null
      setDuplicateChannelWarning({
        isOpen: false,
        existingChannelName: null,
      })
      setDuplicateChannelWarningDetails({
        existingChannel: null,
        consoleUrl: null,
      })
    },
    [],
  )

  return (
    <ChannelDialogContext.Provider
      value={{
        state,
        opening,
        prepareNativeCreateDialog,
        retryNativePreparation,
        duplicateChannelWarning,
        duplicateChannelWarningDetails,
        defaultTokenQuickCreateDialog,
        openNativeCreateDialog,
        closeDialog,
        completeNativeDialogClose,
        handleSuccess,
        openDefaultTokenQuickCreateDialog,
        closeDefaultTokenQuickCreateDialog,
        handleDefaultTokenQuickCreateSuccess,
        requestDuplicateChannelWarning,
        resolveDuplicateChannelWarning,
      }}
    >
      {children}
    </ChannelDialogContext.Provider>
  )
}

/**
 * Hook to access ChannelDialog context safely.
 * Throws when called outside ChannelDialogProvider to surface wiring bugs.
 */
export function useChannelDialogContext() {
  const context = useContext(ChannelDialogContext)
  if (!context) {
    throw new Error(
      "useChannelDialogContext must be used within a ChannelDialogProvider",
    )
  }
  return context
}
