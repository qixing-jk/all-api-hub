import type { Locator, Page } from "@playwright/test"

export function waitForNativeKeyEditor(
  page: Page,
  options: { readyField: string | RegExp | Locator; timeoutMs?: number },
): Promise<Locator>

export function openNativeKeyEditor(
  page: Page,
  options: {
    trigger: Locator
    readyField: string | RegExp | Locator
    timeoutMs?: number
  },
): Promise<Locator>

export function setNativeKeyEditorDateTime(
  page: Page,
  trigger: Locator,
  value: string,
): Promise<void>

export function submitNativeKeyEditor(
  page: Page,
  options?: { timeoutMs?: number; waitForClose?: boolean },
): Promise<void>

export function selectNativeKeyMultiSelectValues(
  editor: Locator,
  options: {
    field: string | RegExp
    values: readonly string[]
    timeoutMs?: number
  },
): Promise<void>

export function clearNativeKeyMultiSelect(
  editor: Locator,
  options: { field: string | RegExp },
): Promise<void>
