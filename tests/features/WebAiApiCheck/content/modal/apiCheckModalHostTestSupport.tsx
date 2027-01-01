import { act, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, expect, vi } from "vitest"

import {
  API_CHECK_MODAL_HOST_READY_EVENT,
  dispatchOpenApiCheckModal,
  type ApiCheckOpenModalDetail,
} from "~/features/WebAiApiCheck/content/events"
import { ApiCheckModalHost } from "~/features/WebAiApiCheck/content/modal/ApiCheckModalHost"
import { WEB_AI_API_CHECK_TEST_IDS } from "~/features/WebAiApiCheck/content/testIds"
import toast from "~/lib/notify/content"
import type { WebAiApiCheckBaseUrlSuggestion } from "~/services/verification/webAiApiCheck/baseUrlHistory"
import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "~/services/verification/webAiApiCheck/messaging"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"
import { render } from "~~/tests/test-utils/render"
import { mockVerificationWorkspaceLayout } from "~~/tests/test-utils/verificationWorkspace"

import {
  completeProductAnalyticsActionMock,
  startProductAnalyticsActionMock,
  updateWebAiApiCheckMock,
  upsertVerificationHistorySummaryMock,
} from "./apiCheckModalHostMocks"

export function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve
    reject = promiseReject
  })
  return { promise, resolve, reject }
}

export function deferBaseUrlHistory(options?: { modelIds: string[] }) {
  const history = createDeferred<{
    success: true
    suggestions: WebAiApiCheckBaseUrlSuggestion[]
  }>()
  vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) => {
    if (type === WebAiApiCheckMessageTypes.GetBaseUrlHistorySuggestions)
      return history.promise
    if (options && type === WebAiApiCheckMessageTypes.FetchModels)
      return { success: true, modelIds: options.modelIds }
    return { success: false }
  })
  return history
}

/**
 * Registers shared mock-reset hooks; call inside each split file's
 * describe block.
 */
export const setupApiCheckModalHostTest = () => {
  beforeEach(() => {
    // These form workflows exercise the desktop pane; JSDOM has no container layout.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200)
    if (vi.isMockFunction(window.getComputedStyle))
      vi.mocked(window.getComputedStyle).mockRestore()
    mockVerificationWorkspaceLayout()
    vi.mocked(toast.success).mockReset()
    vi.mocked(toast.info).mockReset()
    vi.mocked(toast.error).mockReset()
    vi.mocked(toast.dismiss).mockReset()
    startProductAnalyticsActionMock.mockReset()
    completeProductAnalyticsActionMock.mockReset()
    startProductAnalyticsActionMock.mockReturnValue({
      complete: completeProductAnalyticsActionMock,
    })

    updateWebAiApiCheckMock.mockReset()
    updateWebAiApiCheckMock.mockResolvedValue(true)
    upsertVerificationHistorySummaryMock.mockReset()
    upsertVerificationHistorySummaryMock.mockResolvedValue(true)
    vi.mocked(sendRuntimeMessage).mockReset()
    vi.mocked(sendRuntimeMessage).mockResolvedValue({ success: false })
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.ListTags) {
          return {
            success: true,
            tags: [
              { id: "tag-work", name: "Work", createdAt: 1, updatedAt: 1 },
              {
                id: "tag-expiring",
                name: "Expiring",
                createdAt: 2,
                updatedAt: 2,
              },
            ],
          }
        }
        if (type === WebAiApiCheckMessageTypes.CreateTag) {
          return {
            success: true,
            tag: {
              id: "tag-created",
              name: "Created",
              createdAt: 3,
              updatedAt: 3,
            },
          }
        }
        if (type === WebAiApiCheckMessageTypes.RenameTag) {
          return {
            success: true,
            tag: {
              id: "tag-work",
              name: "Renamed",
              createdAt: 1,
              updatedAt: 4,
            },
          }
        }
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: [] }
        }
        return { success: false }
      },
    )
  })
}

export const expectAnalyticsCallsToExcludeSensitiveValues = (
  values: readonly string[],
) => {
  const analyticsCalls = JSON.stringify([
    startProductAnalyticsActionMock.mock.calls,
    completeProductAnalyticsActionMock.mock.calls,
  ])

  for (const value of values) {
    expect(analyticsCalls).not.toContain(value)
  }
}

export const expectTypedApiCheckMessage = (
  type: (typeof WebAiApiCheckMessageTypes)[keyof typeof WebAiApiCheckMessageTypes],
  data: Record<string, unknown>,
) => {
  expect(sendWebAiApiCheckMessage).toHaveBeenCalledWith(type, data)
}

export const getApiCheckMessageCalls = (
  type: (typeof WebAiApiCheckMessageTypes)[keyof typeof WebAiApiCheckMessageTypes],
) =>
  vi
    .mocked(sendWebAiApiCheckMessage)
    .mock.calls.filter((call) => call[0] === type)

const renderSubject = () =>
  render(<ApiCheckModalHost />, {
    withThemeProvider: false,
    withUserPreferencesProvider: false,
  })

export const openModal = async (
  detailOverrides?: Partial<ApiCheckOpenModalDetail>,
) => {
  const defaultDetail: ApiCheckOpenModalDetail = {
    sourceText: "",
    pageUrl: "https://example.com",
    trigger: "contextMenu",
  }

  const hostReady = new Promise<void>((resolve) => {
    window.addEventListener(API_CHECK_MODAL_HOST_READY_EVENT, () => resolve(), {
      once: true,
    })
  })

  await act(async () => {
    renderSubject()
  })
  await hostReady

  await reopenModal({ ...defaultDetail, ...detailOverrides })
}

export const reopenModal = async (detail: ApiCheckOpenModalDetail) => {
  await act(async () => {
    dispatchOpenApiCheckModal(detail)
  })
  const user = userEvent.setup()
  const settings = screen.queryByRole("button", {
    name: "aiApiVerification:verifyDialog.workspace.settings",
  })
  if (settings?.getAttribute("aria-expanded") === "false")
    await user.click(settings)
  const source = screen.getByRole("button", {
    name: "aiApiVerification:verifyDialog.workspace.source",
  })
  if (source.getAttribute("aria-expanded") === "false") await user.click(source)
}

export const startManualProbeSuite = async (
  user: ReturnType<typeof userEvent.setup>,
  options?: { waitForModelId?: string },
) => {
  await openModal()

  const baseUrlInput = await screen.findByPlaceholderText(
    "https://example.com/api",
  )
  const apiKeyInput = await screen.findByPlaceholderText("sk-...")

  await user.click(baseUrlInput)
  await user.paste("https://proxy.example.com/api")
  await user.click(apiKeyInput)
  await user.paste("sk-test-secret-fixture")
  if (options?.waitForModelId) {
    await waitForSelectedModelId(options.waitForModelId)
  }
  await user.click(await screen.findByText("webAiApiCheck:modal.actions.test"))
}

export const waitForSelectedModelId = async (modelId: string) => {
  await waitFor(() => {
    expect(
      screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId),
    ).toHaveTextContent(modelId)
  })
}

export const pasteIntoField = async (
  user: ReturnType<typeof userEvent.setup>,
  field: HTMLElement,
  value: string,
) => {
  await user.click(field)
  await user.paste(value)
}
