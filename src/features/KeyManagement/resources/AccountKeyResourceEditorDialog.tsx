import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"

import {
  ActionGroup,
  Alert,
  Button,
  ConfirmDialog,
  InlineMessage,
  Modal,
} from "~/components/ui"
import {
  ACCOUNT_KEY_RESOURCE_EDITOR_MODES as editorModes,
  ACCOUNT_KEY_EDITOR_NOTICE_PLACEMENTS as placements,
  ACCOUNT_KEY_EDITOR_NOTICE_VARIANTS as variants,
  type AccountKeyEditorNoticeVariant,
  type AccountKeyResourceEditorMode,
} from "~/features/KeyManagement/constants"
import { getNativeKeyResourceEditorPresentation } from "~/features/KeyManagement/presentation/nativeKeyResourceFieldPolicy"
import { feedbackDescription } from "~/features/KeyManagement/resources/accountKeyResourceEditorFeedback"
import { useAccountKeyResourceEditorDraft } from "~/features/KeyManagement/resources/useAccountKeyResourceEditorDraft"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import {
  NativeResourceEditorBody,
  NativeResourceEditorLoadingSkeleton,
  useNativeResourceEditorLoadingVisibility,
} from "~/features/ResourceEditor"
import type { NativeResourceEditorOpeningState } from "~/features/ResourceEditor/opening/nativeResourceEditorOpeningState"
import {
  ACCOUNT_KEY_RESOURCE_EDIT_ACTIONS as editActions,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as failureCodes,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import type {
  AccountKeyResourceEditAction,
  AccountKeyResourceEditor,
  EditableResourceProjection,
  ResourceFailure,
  ResourceFieldDescriptor,
  ResourceFieldOption,
} from "~/services/apiAdapters/contracts/accountKeyResource"

export type AccountKeyResourceEditorDialogState = {
  /** Stable for the dialog session; changes only when opening a different editor. */
  editorId: number
  siteType: string
  mode: AccountKeyResourceEditorMode
  action?: AccountKeyResourceEditAction
  checkModelGroup?: AccountKeyResourceEditor["checkModelGroup"]
  fields: readonly ResourceFieldDescriptor[]
  initialValues: EditableResourceProjection
  values: EditableResourceProjection
  feedback?: ResourceFailure | null
  optionsByField?: Readonly<Record<string, readonly ResourceFieldOption[]>>
  optionFailuresByField?: Readonly<Record<string, ResourceFailure | undefined>>
  loadingFieldIds?: readonly string[]
  /** A confirmed mutation keeps the shell mounted long enough for Modal to settle focus. */
  terminalClose?: boolean
}

export type AccountKeyResourceEditorOpeningState =
  NativeResourceEditorOpeningState<
    AccountKeyResourceEditorDialogState["mode"],
    ResourceFailure
  > & { readonly action?: AccountKeyResourceEditAction }

export type AccountKeyResourceEditorDialogProps = {
  notice?:
    | string
    | {
        variant: AccountKeyEditorNoticeVariant
        description: string
        placement?: typeof placements.Footer
      }
  editor: AccountKeyResourceEditorDialogState | null
  /** View-only closing shell retained while Modal settles its focus workflow. */
  terminalCloseEditor?: AccountKeyResourceEditorDialogState | null
  opening?: AccountKeyResourceEditorOpeningState
  onRetryOpening?: (attemptId: number) => void
  onCancelOpening?: (attemptId: number) => void
  onClose: (editorId: number) => void
  onTerminalCloseSettled?: (editorId: number) => void
  onSubmit: (
    editorId: number,
    values: EditableResourceProjection,
  ) => Promise<unknown> | void
  /** The controller owns the projection so asynchronous corrections cannot lose local edits. */
  onValuesChange: (editorId: number, values: EditableResourceProjection) => void
  onLoadOptions?: (
    editorId: number,
    fieldId: string,
    values: EditableResourceProjection,
  ) => void
  /** Kept stable by the controller across editor -> one-time-secret handoff. */
  focusWorkflowId?: string | number
  /**
   * A submit sent while the inventory is reloading is dropped without feedback,
   * so the save control stays pressed until the read it depends on settles.
   */
  isInventoryRefreshing?: boolean
}

/** Renders the provider's native projection while its controller owns operations. */
export function AccountKeyResourceEditorDialog({
  editor,
  terminalCloseEditor = null,
  opening = { attemptId: 0, status: "idle" },
  onRetryOpening,
  onCancelOpening,
  onClose,
  onTerminalCloseSettled,
  onSubmit,
  onValuesChange,
  onLoadOptions,
  focusWorkflowId,
  notice,
  isInventoryRefreshing = false,
}: AccountKeyResourceEditorDialogProps) {
  const { t } = useTranslation()
  const editorCloseRequestRef = useRef<(() => void) | null>(null)
  const [editorFooterHost, setEditorFooterHost] =
    useState<HTMLDivElement | null>(null)
  const [committedCloseEditorId, setCommittedCloseEditorId] = useState<
    number | null
  >(null)
  const [committedCloseOpeningAttemptId, setCommittedCloseOpeningAttemptId] =
    useState<number | null>(null)
  useEffect(() => {
    if (
      committedCloseEditorId !== null &&
      committedCloseEditorId !== editor?.editorId
    )
      setCommittedCloseEditorId(null)
  }, [committedCloseEditorId, editor?.editorId])
  useEffect(() => {
    if (
      committedCloseOpeningAttemptId !== null &&
      committedCloseOpeningAttemptId !== opening.attemptId
    )
      setCommittedCloseOpeningAttemptId(null)
  }, [committedCloseOpeningAttemptId, opening.attemptId])
  const activeEditor = editor ?? terminalCloseEditor
  const isLoadingVisible = useNativeResourceEditorLoadingVisibility(
    opening.status === "loading"
      ? { attemptId: opening.attemptId, reveal: opening.reveal }
      : null,
  )
  const activeOpening =
    opening.status === "failure"
      ? opening
      : opening.status === "loading" && isLoadingVisible
        ? opening
        : null
  const isOpen = activeEditor !== null || activeOpening !== null
  if (!isOpen) return null
  const isOpening = activeEditor === null
  const editorMode = activeEditor?.mode ?? activeOpening?.mode
  const title =
    (activeEditor
      ? getNativeKeyResourceEditorPresentation(
          activeEditor.siteType,
          activeEditor.mode,
          { fields: activeEditor.fields, action: activeEditor.action },
        ).title?.(t, activeEditor.values)
      : undefined) ??
    (editorMode === editorModes.Create
      ? t("keyManagement:native.editor.title.create")
      : t("keyManagement:native.editor.title.edit"))
  const requestClose = () => {
    if (activeEditor) {
      if (
        activeEditor.terminalClose ||
        committedCloseEditorId === activeEditor.editorId
      ) {
        if (activeEditor.terminalClose) {
          if (onTerminalCloseSettled) {
            onTerminalCloseSettled(activeEditor.editorId)
          } else {
            onClose(activeEditor.editorId)
          }
        } else {
          onClose(activeEditor.editorId)
        }
        return
      }
      editorCloseRequestRef.current?.()
      return
    }
    if (committedCloseOpeningAttemptId === opening.attemptId) {
      onCancelOpening?.(opening.attemptId)
    } else {
      setCommittedCloseOpeningAttemptId(opening.attemptId)
    }
  }

  if (!activeEditor && activeOpening?.action === editActions.Rotate) {
    const preparing = activeOpening.status === "loading"
    return (
      <ConfirmDialog
        intent="destructive"
        isOpen
        title={t("keyManagement:native.actions.rotate")}
        description={t("keyManagement:native.lifecycle.rotateDescription")}
        confirmLabel={t(
          preparing
            ? "keyManagement:native.actions.rotate"
            : "keyManagement:native.editor.opening.retry",
        )}
        confirmDisabled={preparing || !onRetryOpening}
        cancelLabel={t("common:actions.cancel")}
        onConfirm={() => onRetryOpening?.(opening.attemptId)}
        onClose={requestClose}
        focusWorkflowId={focusWorkflowId}
        terminalCloseKey={
          committedCloseOpeningAttemptId === opening.attemptId
            ? `opening-${opening.attemptId}`
            : null
        }
        panelTestId={KEY_MANAGEMENT_TEST_IDS.nativeEditor}
        details={
          preparing ? (
            <p role="status" className="text-sm text-muted-foreground">
              {t("common:status.loading")}
            </p>
          ) : (
            <Alert
              variant="destructive"
              role="alert"
              description={feedbackDescription(activeOpening.failure, t)}
            />
          )
        }
      />
    )
  }

  if (activeEditor?.action === editActions.Rotate) {
    return (
      <KeyRotationConfirmation
        key={activeEditor.editorId}
        editor={activeEditor}
        onSubmit={onSubmit}
        onClose={onClose}
        onTerminalCloseSettled={onTerminalCloseSettled}
        focusWorkflowId={focusWorkflowId}
      />
    )
  }

  const footerNotice =
    typeof notice === "object" && notice.placement === placements.Footer
  const message =
    notice && activeEditor && !activeEditor.terminalClose ? (
      typeof notice !== "string" && notice.variant === variants.Default ? (
        <InlineMessage role="status">{notice.description}</InlineMessage>
      ) : (
        <Alert
          compact
          variant={typeof notice === "string" ? undefined : notice.variant}
          description={typeof notice === "string" ? notice : notice.description}
        />
      )
    ) : null
  return (
    <Modal
      isOpen
      onClose={requestClose}
      title={title}
      size="lg"
      header={<h2 className="text-base font-semibold">{title}</h2>}
      footer={
        isOpening ? (
          <ActionGroup>
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setCommittedCloseOpeningAttemptId(opening.attemptId)
              }
              disabled={!onCancelOpening}
            >
              {t(
                opening.status === "loading"
                  ? "common:actions.cancel"
                  : "common:actions.close",
              )}
            </Button>
            {opening.status === "failure" ? (
              <Button
                type="button"
                onClick={() => onRetryOpening?.(opening.attemptId)}
                disabled={!onRetryOpening}
              >
                {t("keyManagement:native.editor.opening.retry")}
              </Button>
            ) : null}
          </ActionGroup>
        ) : activeEditor && !activeEditor.terminalClose ? (
          <>
            {footerNotice ? (
              <div className="mb-density-3 max-h-[25dvh] overflow-y-auto">
                {message}
              </div>
            ) : null}
            <div ref={setEditorFooterHost} className="contents" />
          </>
        ) : undefined
      }
      footerTestId={KEY_MANAGEMENT_TEST_IDS.nativeEditorFooter}
      focusFallbackKey={
        activeEditor
          ? activeEditor.editorId
          : `${opening.attemptId}:${opening.status}`
      }
      terminalCloseKey={
        activeEditor?.terminalClose ||
        committedCloseEditorId === activeEditor?.editorId
          ? activeEditor?.editorId
          : committedCloseOpeningAttemptId === opening.attemptId && isOpening
            ? `opening-${opening.attemptId}`
            : null
      }
      focusWorkflowId={focusWorkflowId}
      panelTestId={KEY_MANAGEMENT_TEST_IDS.nativeEditor}
    >
      {!footerNotice && message}
      {activeEditor && !activeEditor.terminalClose ? (
        <AccountKeyResourceEditorDialogSession
          key={activeEditor.editorId}
          editor={activeEditor}
          onSubmit={onSubmit}
          onValuesChange={onValuesChange}
          onLoadOptions={onLoadOptions}
          isInventoryRefreshing={isInventoryRefreshing}
          onRequestCloseRef={editorCloseRequestRef}
          onCommitClose={(editorId) => setCommittedCloseEditorId(editorId)}
          footerHost={editorFooterHost}
        />
      ) : activeOpening ? (
        <AccountKeyResourceEditorOpeningContent opening={activeOpening} />
      ) : null}
    </Modal>
  )
}

/** Presents the state of a native editor launch without creating a second modal. */
function AccountKeyResourceEditorOpeningContent({
  opening,
}: {
  opening: Exclude<AccountKeyResourceEditorOpeningState, { status: "idle" }>
}) {
  const { t } = useTranslation()
  if (opening.status === "loading") {
    return (
      <NativeResourceEditorLoadingSkeleton
        accessibleLabel={t("keyManagement:native.editor.opening.loading")}
        testId={KEY_MANAGEMENT_TEST_IDS.nativeEditorLoading}
      />
    )
  }

  return (
    <Alert
      variant="destructive"
      compact
      role="alert"
      aria-live="polite"
      aria-atomic="true"
      title={t("keyManagement:native.editor.opening.failed")}
      description={feedbackDescription(opening.failure, t)}
    />
  )
}

type AccountKeyResourceEditorDialogSessionProps = Pick<
  AccountKeyResourceEditorDialogProps,
  "onSubmit" | "onValuesChange" | "onLoadOptions" | "isInventoryRefreshing"
> & {
  editor: AccountKeyResourceEditorDialogState
  onRequestCloseRef: { current: (() => void) | null }
  onCommitClose: (editorId: number) => void
  footerHost: HTMLDivElement | null
}

/** Owns local UI state for one immutable editor session. */
function AccountKeyResourceEditorDialogSession({
  editor,
  onSubmit,
  onValuesChange,
  onLoadOptions,
  isInventoryRefreshing = false,
  onRequestCloseRef,
  onCommitClose,
  footerHost,
}: AccountKeyResourceEditorDialogSessionProps) {
  const { t, i18n } = useTranslation()
  const {
    presentation,
    values,
    isSubmitting,
    confirmDiscard,
    setConfirmDiscard,
    controlledOptionStates,
    hasUnresolvedDependentOptions,
    updateValues,
    close,
    requestClose,
    submit,
  } = useAccountKeyResourceEditorDraft({
    editor,
    onSubmit,
    onValuesChange,
    onLoadOptions,
    isInventoryRefreshing,
    onCommitClose,
  })
  onRequestCloseRef.current = requestClose
  const groupCheck = editor.checkModelGroup?.(values)
  const feedback =
    editor.feedback?.code === failureCodes.InheritedGroupChanged &&
    groupCheck?.matches
      ? null
      : editor.feedback
  const fieldIssues = feedback?.fieldIssues
  const canSubmit =
    presentation.canSubmit?.(values) !== false &&
    groupCheck?.canSubmit !== false
  return (
    <>
      {/* Keep the keyed session state local while using Modal's fixed footer. */}
      {footerHost
        ? createPortal(
            <ActionGroup>
              <Button
                type="button"
                className="hidden sm:inline-flex"
                variant="outline"
                disabled={isSubmitting}
                onClick={requestClose}
              >
                {t("common:actions.cancel")}
              </Button>
              <Button
                type="button"
                className="w-full sm:w-auto"
                loading={isSubmitting}
                disabled={
                  hasUnresolvedDependentOptions ||
                  isInventoryRefreshing ||
                  !canSubmit
                }
                onClick={() => void submit()}
                data-testid={KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton}
              >
                {presentation.submitLabel?.(t, values) ??
                  t("keyManagement:native.editor.actions.save")}
              </Button>
            </ActionGroup>,
            footerHost,
          )
        : null}
      {presentation.summary ? (
        <Alert
          variant="default"
          compact
          role="status"
          aria-live="polite"
          aria-atomic="true"
          title={presentation.summary.title(t)}
          description={presentation.summary.describe(values, t, i18n.language)}
        />
      ) : null}
      {feedback && !fieldIssues?.length ? (
        <Alert
          variant="destructive"
          compact
          title={t("keyManagement:native.editor.feedback.title")}
          description={feedbackDescription(feedback, t)}
        />
      ) : null}
      <ConfirmDialog
        isOpen={confirmDiscard}
        intent="destructive"
        onClose={() => setConfirmDiscard(false)}
        title={t("keyManagement:native.editor.unsaved.title")}
        description={t("keyManagement:native.editor.unsaved.description")}
        cancelLabel={t("keyManagement:native.editor.unsaved.keepEditing")}
        confirmLabel={t("keyManagement:native.editor.unsaved.discard")}
        onConfirm={close}
      />
      <NativeResourceEditorBody
        t={t}
        descriptors={editor.fields}
        policy={presentation.policy}
        sectionOrder={presentation.sectionOrder}
        sectionLabelResolvers={presentation.sectionLabelResolvers}
        values={values}
        fieldIssues={fieldIssues}
        disabled={isSubmitting}
        onValueChange={updateValues}
        renderFieldOverride={(field) =>
          presentation.renderField?.(field, {
            values,
            initialValues: editor.initialValues,
            onValueChange: updateValues,
            onSubmit: () => {
              if (!isSubmitting && !hasUnresolvedDependentOptions && canSubmit)
                void submit()
            },
          })
        }
        controlledOptionStates={controlledOptionStates}
        onRetryControlledOptions={(fieldId) =>
          onLoadOptions?.(editor.editorId, fieldId, values)
        }
      />
    </>
  )
}

/** Rotation invalidates a live credential and requires its own destructive confirmation. */
function KeyRotationConfirmation({
  editor,
  onSubmit,
  onClose,
  onTerminalCloseSettled,
  focusWorkflowId,
}: Pick<
  AccountKeyResourceEditorDialogProps,
  "onSubmit" | "onClose" | "onTerminalCloseSettled" | "focusWorkflowId"
> & {
  editor: AccountKeyResourceEditorDialogState
}) {
  const { t } = useTranslation()
  const workingRef = useRef(false)
  const [isWorking, setIsWorking] = useState(false)
  const [isClosing, setIsClosing] = useState(false)
  const confirm = async () => {
    if (workingRef.current || editor.terminalClose || isClosing) return
    workingRef.current = true
    setIsWorking(true)
    try {
      await onSubmit(editor.editorId, editor.values)
    } finally {
      workingRef.current = false
      setIsWorking(false)
    }
  }
  return (
    <ConfirmDialog
      intent="destructive"
      isOpen
      title={t("keyManagement:native.actions.rotate")}
      description={t("keyManagement:native.lifecycle.rotateDescription")}
      confirmLabel={t("keyManagement:native.actions.rotate")}
      cancelLabel={t("common:actions.cancel")}
      confirmButtonTestId={KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton}
      panelTestId={KEY_MANAGEMENT_TEST_IDS.nativeEditor}
      focusWorkflowId={focusWorkflowId}
      terminalCloseKey={
        editor.terminalClose || isClosing ? editor.editorId : null
      }
      isWorking={isWorking}
      onConfirm={() => void confirm()}
      onClose={() => {
        if (editor.terminalClose)
          (onTerminalCloseSettled ?? onClose)(editor.editorId)
        else if (isClosing) onClose(editor.editorId)
        else if (!workingRef.current) setIsClosing(true)
      }}
      details={
        editor.feedback ? (
          <Alert
            variant="destructive"
            role="alert"
            description={feedbackDescription(editor.feedback, t)}
          />
        ) : undefined
      }
    />
  )
}
