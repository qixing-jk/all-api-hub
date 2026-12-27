import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react"
import { useTranslation } from "react-i18next"

import { hasOpenFloatingLayer } from "~/components/ui/floating-layer"
import { IDENTITY_TEST_ID } from "~/services/verification/modelQuality/identityConstants"

import { useVerificationWorkspaceHeight } from "./useVerificationWorkspaceHeight"
import {
  VERIFICATION_SETTINGS_TARGETS,
  type VerificationSettingsTarget,
} from "./VerificationSelectionContext"
import type { VerificationTestId } from "./VerificationTestLabel"

const API_TYPE_HIGHLIGHT_MS = 1400

/** Highlight the target when pointer navigation leaves the keyboard focus ring hidden. */
function highlightApiType(field?: HTMLElement | null) {
  field?.animate?.(
    [
      { outline: "2px solid var(--ring)", offset: 0 },
      { outline: "2px solid var(--ring)", offset: 0.7 },
      { outline: "2px solid transparent" },
    ],
    API_TYPE_HIGHLIGHT_MS,
  )
}

/** Own selection, persistent portal targets and sidebar focus within one workspace. */
export function useVerificationWorkspace({
  preparing,
  initialSettingsOpen,
}: {
  preparing: boolean
  initialSettingsOpen: boolean
}) {
  const { t } = useTranslation("aiApiVerification")
  const [selectedId, select] = useState<string | null>(null)
  const { frameRef, isWide, isThreeColumn, availableHeight } =
    useVerificationWorkspaceHeight(selectedId)
  const [manualListCollapsed, setListCollapsed] = useState<boolean>()
  const items = useRef(
    new Map<string, { label?: string; testId?: VerificationTestId }>(),
  )
  const currentTest = items.current.get(selectedId ?? "")
  const selectedTestId = currentTest?.testId
  const listCollapsed =
    manualListCollapsed ?? (!isWide && selectedTestId === IDENTITY_TEST_ID)
  const listToggleRef = useRef<HTMLButtonElement>(null)
  const selectTest = useCallback(
    (id: string) => {
      select(id)
      if (!isWide) {
        setListCollapsed(true)
        requestAnimationFrame(() => {
          const frame = frameRef.current
          if (
            !frame ||
            frame.ownerDocument.activeElement !== frame.ownerDocument.body
          )
            return
          const button = frame.querySelector<HTMLButtonElement>(
            '[data-verification-summary-collapsed] button[aria-expanded="true"]',
          )
          // Restore the list trigger when its selected row is replaced by icons.
          listToggleRef.current?.focus({ preventScroll: true })
          button?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
        })
      }
    },
    [frameRef, isWide],
  )
  const listId = useId()
  const listToggleLabel = t(
    listCollapsed
      ? "verifyDialog.workspace.expandTests"
      : "verifyDialog.workspace.collapseTests",
  )
  const [settingsTarget, setSettingsTarget] = useState<HTMLDivElement | null>(
    null,
  )
  const [headerTarget, setHeaderTarget] = useState<HTMLDivElement | null>(null)
  const [detailTarget] = useState(() => {
    const host = document.createElement("div")
    host.className = "contents"
    return host
  })
  const attachDetails = useCallback(
    (node: HTMLDivElement | null) => {
      if (node && detailTarget.parentElement !== node)
        node.appendChild(detailTarget)
    },
    [detailTarget],
  )
  const [headerStatusTarget, setHeaderStatusTarget] =
    useState<HTMLDivElement | null>(null)
  const [manualSettingsOpen, setManualSettingsOpen] = useState<
    boolean | undefined
  >(initialSettingsOpen ? true : undefined)
  const settingsOpen = preparing || (manualSettingsOpen ?? isThreeColumn)
  const settingsToggleLabel = t(
    settingsOpen
      ? "verifyDialog.workspace.collapseSettings"
      : "verifyDialog.workspace.expandSettings",
  )
  const settingsId = useId()
  const toggleRef = useRef<HTMLButtonElement>(null)
  const settingsRef = useRef<HTMLElement>(null)
  const settingsFocusFrame = useRef<number | null>(null)
  const cancelSettingsFocus = useCallback(() => {
    if (settingsFocusFrame.current === null) return
    cancelAnimationFrame(settingsFocusFrame.current)
    settingsFocusFrame.current = null
  }, [])
  useEffect(() => cancelSettingsFocus, [cancelSettingsFocus])
  const closeSettings = useCallback(() => {
    cancelSettingsFocus()
    setManualSettingsOpen(false)
    if (!isWide) setListCollapsed(true)
    toggleRef.current?.focus()
  }, [cancelSettingsFocus, isWide])
  const openSettings = useCallback(
    (target?: VerificationSettingsTarget) => {
      cancelSettingsFocus()
      setManualSettingsOpen(true)
      if (!isWide) setListCollapsed(true)
      settingsFocusFrame.current = requestAnimationFrame(() => {
        settingsFocusFrame.current = null
        if (target) {
          const field =
            target === VERIFICATION_SETTINGS_TARGETS.ApiType
              ? settingsTarget?.parentElement?.querySelector<HTMLButtonElement>(
                  "[data-verification-api-type]",
                )
              : settingsTarget?.querySelector<HTMLTextAreaElement>(
                  "[data-verification-test-settings]:not([hidden]) [data-verification-reference-answer]",
                )
          const disclosure = field
            ?.closest("[data-verification-settings-card]")
            ?.querySelector<HTMLButtonElement>(":scope > h6 button")
          if (disclosure?.getAttribute("aria-expanded") === "false")
            disclosure.click()
          settingsFocusFrame.current = requestAnimationFrame(() => {
            settingsFocusFrame.current = null
            field?.scrollIntoView?.({ block: "nearest" })
            field?.focus()
            if (target === VERIFICATION_SETTINGS_TARGETS.ApiType) {
              highlightApiType(field)
            }
          })
          return
        }
        // Opening must not steal focus if the user already reached an editor.
        if (toggleRef.current?.matches(":focus")) settingsRef.current?.focus()
      })
    },
    [cancelSettingsFocus, isWide, settingsTarget],
  )
  const toggleSettings = () => {
    if (settingsOpen) closeSettings()
    else openSettings()
  }
  const onSettingsKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (hasOpenFloatingLayer(event.currentTarget)) return
      // Modal's capture handler prevents the browser default before this pane handles Escape.
      if (
        isWide &&
        event.key === "Escape" &&
        event.currentTarget.contains(event.target as Node)
      ) {
        // Portalled calendars and selects own Escape even though React bubbles it here.
        event.preventDefault()
        event.stopPropagation()
        closeSettings()
      }
    },
    [closeSettings, isWide],
  )
  const currentTestLabel = currentTest?.label
  // Keep the selected identity while either mobile sidebar covers the detail.
  const mobileTestSwitcher =
    !isWide && (manualListCollapsed !== undefined || listCollapsed)
  const listToggleText =
    mobileTestSwitcher && currentTestLabel
      ? currentTestLabel
      : t("verifyDialog.workspace.tests")
  const register = useCallback(
    (id: string, label?: string, testId?: VerificationTestId) => {
      items.current.set(id, { label, testId })
      select((current) => current ?? id)
      return () => {
        items.current.delete(id)
        select((current) =>
          current === id
            ? (items.current.keys().next().value ?? null)
            : current,
        )
      }
    },
    [],
  )
  const selection = useMemo(
    () => ({
      selectedId,
      selectedTestId,
      select: selectTest,
      register,
      isWide,
      availableHeight,
      detailTarget,
      detailCovered: !isWide && (settingsOpen || !listCollapsed),
      settingsOpen,
      settingsTarget,
      headerTarget,
      headerStatusTarget,
      onSettingsKeyDown,
      openSettings,
      listCollapsed,
    }),
    [
      selectedId,
      selectedTestId,
      selectTest,
      register,
      isWide,
      availableHeight,
      detailTarget,
      settingsOpen,
      settingsTarget,
      headerTarget,
      headerStatusTarget,
      onSettingsKeyDown,
      openSettings,
      listCollapsed,
    ],
  )
  return {
    frameRef,
    isWide,
    selectedId,
    selection,
    manualListCollapsed,
    listCollapsed,
    setListCollapsed,
    listToggleRef,
    listId,
    listToggleLabel,
    listToggleText,
    mobileTestSwitcher,
    currentTestLabel,
    settingsOpen,
    setManualSettingsOpen,
    settingsToggleLabel,
    settingsId,
    toggleRef,
    settingsRef,
    closeSettings,
    toggleSettings,
    onSettingsKeyDown,
    setHeaderStatusTarget,
    setHeaderTarget,
    setSettingsTarget,
    attachDetails,
  }
}
