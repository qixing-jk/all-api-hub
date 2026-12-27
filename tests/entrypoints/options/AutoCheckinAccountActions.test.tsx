import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import AutoCheckin from "~/entrypoints/options/pages/AutoCheckin"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
  PRODUCT_ANALYTICS_TARGET_KINDS,
} from "~/services/productAnalytics/contracts"
import {
  PROTECTION_BYPASS_SURFACES,
  PROTECTION_BYPASS_USER_COMMANDS,
  type ProtectionBypassSurface,
  type ProtectionBypassUserCommand,
} from "~/services/protectionBypass/contracts"
import { AutoCheckinMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import { CHECKIN_RESULT_STATUS } from "~/types/autoCheckin"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { openSettingsTab } from "~/utils/navigation"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

const { toast, getCurrentTempWindowRequestSourceMock } = vi.hoisted(() => ({
  toast: {
    loading: vi.fn(),
    dismiss: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
    promise: vi.fn(
      async (
        promise: Promise<unknown>,
        handlers?: {
          success?: string | ((value: any) => string)
          error?: string | ((error: Error) => string)
        },
      ) => {
        try {
          const value = await promise
          return typeof handlers?.success === "function"
            ? handlers.success(value)
            : (handlers?.success ?? value)
        } catch (error) {
          if (typeof handlers?.error === "function") {
            return handlers.error(error as Error)
          }

          if (handlers?.error) {
            return handlers.error
          }

          throw error
        }
      },
    ),
  },
  getCurrentTempWindowRequestSourceMock: vi.fn(),
}))

vi.mock("~/lib/notify", () => ({
  default: toast,
}))

const {
  setAccountDisabledMock,
  deleteAccountMock,
  withProtectionBypassUserCommandMock,
} = vi.hoisted(() => ({
  setAccountDisabledMock: vi.fn(),
  deleteAccountMock: vi.fn(),
  withProtectionBypassUserCommandMock: vi.fn(),
}))

const {
  startProductAnalyticsActionMock,
  completeProductAnalyticsActionMock,
  trackProductAnalyticsActionCompletedMock,
  trackProductAnalyticsActionStartedMock,
} = vi.hoisted(() => ({
  startProductAnalyticsActionMock: vi.fn(),
  completeProductAnalyticsActionMock: vi.fn(),
  trackProductAnalyticsActionCompletedMock: vi.fn(),
  trackProductAnalyticsActionStartedMock: vi.fn(),
}))

vi.mock("~/services/accounts/accountStorage/accountMutations", () => ({
  accountMutations: {
    setAccountDisabled: (...args: any[]) => setAccountDisabledMock(...args),
    deleteAccount: (...args: any[]) => deleteAccountMock(...args),
  },
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: startProductAnalyticsActionMock,
  trackProductAnalyticsActionCompleted:
    trackProductAnalyticsActionCompletedMock,
  trackProductAnalyticsActionStarted: trackProductAnalyticsActionStartedMock,
}))

vi.mock("~/services/protectionBypass/client", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/protectionBypass/client")>()
  return {
    ...actual,
    withProtectionBypassUserCommand: withProtectionBypassUserCommandMock,
  }
})

vi.mock("~/utils/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/navigation")>()

  return {
    ...actual,
    openSettingsTab: vi.fn(),
  }
})

vi.mock("~/services/checkin/autoCheckin/messaging", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/services/checkin/autoCheckin/messaging")
    >()

  return {
    ...actual,
    sendAutoCheckinMessage: async (
      type: string,
      data?: Record<string, unknown>,
    ) => {
      const { sendRuntimeMessage } =
        await import("~/utils/browser/runtimeMessages")
      return sendRuntimeMessage(type, data)
    },
  }
})

vi.mock("~/utils/browser/tempWindowRequestSource", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/utils/browser/tempWindowRequestSource")
    >()
  return {
    ...actual,
    getCurrentTempWindowRequestSource: getCurrentTempWindowRequestSourceMock,
  }
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe("AutoCheckin account actions", () => {
  beforeEach(() => {
    getCurrentTempWindowRequestSourceMock.mockReturnValue(
      TEMP_WINDOW_REQUEST_SOURCES.Background,
    )
    startProductAnalyticsActionMock.mockReturnValue({
      complete: completeProductAnalyticsActionMock,
    })
    trackProductAnalyticsActionCompletedMock.mockReset()
    withProtectionBypassUserCommandMock.mockImplementation(
      async (
        command: ProtectionBypassUserCommand,
        surface: ProtectionBypassSurface,
        work: (execution: unknown) => Promise<unknown>,
      ) => work(userCommandExecution(command, surface)),
    )
  })

  it("shows an empty setup when the scheduler has no persisted status", async () => {
    const browserApi = await import("~/utils/browser/runtimeMessages")
    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus)
          return { success: true, data: null }
        return { success: true }
      },
    )
    render(<AutoCheckin routeParams={{}} />)
    expect(await screen.findByText("autoCheckin:execution.title")).toBeVisible()
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "autoCheckin:execution.runNow" }),
      ).toBeEnabled(),
    )
    expect(
      await screen.findByText("autoCheckin:execution.empty.noAccounts"),
    ).toBeVisible()
  })

  it.each(["rejected", "thrown"])(
    "reports a %s manual refresh without discarding existing results",
    async (failure) => {
      const user = userEvent.setup()
      const browserApi = await import("~/utils/browser/runtimeMessages")
      let statusCalls = 0
      vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
        async (message: any) => {
          if (message !== AutoCheckinMessageTypes.GetStatus)
            return { success: true }
          if (++statusCalls > 1) {
            if (failure === "thrown") throw new Error("Status unavailable")
            return { success: false, error: "Status unavailable" }
          }
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.SUCCESS,
                  timestamp: 1700000000000,
                },
              },
            },
          }
        },
      )
      render(<AutoCheckin routeParams={{}} />)
      expect(await screen.findByText("Alpha")).toBeInTheDocument()

      await user.click(
        screen.getByRole("button", { name: "common:actions.refresh" }),
      )

      await waitFor(() =>
        expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
          PRODUCT_ANALYTICS_RESULTS.Failure,
          { errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown },
        ),
      )
      expect(screen.getByText("Alpha")).toBeInTheDocument()
      expect(
        screen.getByRole("button", { name: "common:actions.refresh" }),
      ).not.toBeDisabled()
    },
  )

  it("reports a rejected manual run and restores its action", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")
    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus)
          return { success: true, data: { perAccount: {} } }
        if (message === AutoCheckinMessageTypes.RunNow)
          return { success: false, error: "Run unavailable" }
        return { success: true }
      },
    )
    render(<AutoCheckin routeParams={{}} />)
    const runButton = await screen.findByRole("button", {
      name: "autoCheckin:execution.runNow",
    })
    await waitFor(() => expect(runButton).toBeEnabled())

    await user.click(runButton)

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "autoCheckin:messages.error.runFailed",
      ),
    )
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      { errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown },
    )
    expect(
      screen.getByRole("button", { name: "autoCheckin:execution.runNow" }),
    ).toBeEnabled()
  })

  it.each([
    [{ success: false }, PRODUCT_ANALYTICS_RESULTS.Failure],
    [
      { success: true, lastRunResult: "failed" },
      PRODUCT_ANALYTICS_RESULTS.Failure,
    ],
    [
      { success: true, lastRunResult: "skipped" },
      PRODUCT_ANALYTICS_RESULTS.Skipped,
    ],
    [{ success: true, pendingRetry: true }, PRODUCT_ANALYTICS_RESULTS.Skipped],
  ])(
    "tracks retry outcome %j and restores the retry action",
    async (response, expectedResult) => {
      const user = userEvent.setup()
      const browserApi = await import("~/utils/browser/runtimeMessages")
      vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
        async (message: any) => {
          if (message === AutoCheckinMessageTypes.GetStatus)
            return {
              success: true,
              data: {
                perAccount: {
                  alpha: {
                    accountId: "alpha",
                    accountName: "Alpha",
                    status: CHECKIN_RESULT_STATUS.FAILED,
                    timestamp: 1700000000000,
                  },
                },
              },
            }
          if (message === AutoCheckinMessageTypes.RetryAccount) return response
          return { success: true }
        },
      )
      render(<AutoCheckin routeParams={{}} />)
      const retryButton = await screen.findByRole("button", {
        name: "autoCheckin:execution.actions.retryAccount",
      })

      await user.click(retryButton)

      await waitFor(() =>
        expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
          expectedResult,
          expect.anything(),
        ),
      )
      expect(retryButton).not.toBeDisabled()
    },
  )

  it("reports a thrown retry request and restores its action", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")
    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus)
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.FAILED,
                  timestamp: 1700000000000,
                },
              },
            },
          }
        if (message === AutoCheckinMessageTypes.RetryAccount)
          throw new Error("Retry unavailable")
        return { success: true }
      },
    )
    render(<AutoCheckin routeParams={{}} />)
    const retryButton = await screen.findByRole("button", {
      name: "autoCheckin:execution.actions.retryAccount",
    })

    await user.click(retryButton)

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "autoCheckin:messages.error.retryFailed",
      ),
    )
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      { errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown },
    )
    await waitFor(() => expect(retryButton).not.toBeDisabled())
  })

  it.each(["disabled", "missing"])(
    "does not repeatedly fail account-info reads for a %s account when another account is retried",
    async (unavailableAccount) => {
      const user = userEvent.setup()
      const browserApi = await import("~/utils/browser/runtimeMessages")
      const rejectedReads = vi.fn()
      const accountReads = vi.fn()
      let statusCalls = 0
      let completeRetry!: (response: { success: true }) => void
      const pendingRetry = new Promise<{ success: true }>((resolve) => {
        completeRetry = resolve
      })
      vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
        async (message: unknown, data?: any) => {
          if (message === AutoCheckinMessageTypes.GetStatus) {
            statusCalls += 1
            return {
              success: true,
              data: {
                perAccount: {
                  alpha: {
                    accountId: "alpha",
                    accountName: "Alpha",
                    status:
                      statusCalls === 1
                        ? CHECKIN_RESULT_STATUS.FAILED
                        : CHECKIN_RESULT_STATUS.SUCCESS,
                    timestamp: 1700000000000,
                  },
                  beta: {
                    accountId: "beta",
                    accountName: "Beta",
                    status: CHECKIN_RESULT_STATUS.SKIPPED,
                    timestamp: 1700000000000,
                  },
                },
              },
            }
          }
          if (message === AutoCheckinMessageTypes.GetAccountInfo) {
            if (data.accountId === "beta") {
              accountReads()
              if (unavailableAccount === "missing" || !data.includeDisabled) {
                rejectedReads()
                return {
                  success: false,
                  error: `Account ${unavailableAccount}`,
                }
              }
            }
            return {
              success: true,
              data: { id: data.accountId, name: data.accountId },
            }
          }
          if (message === AutoCheckinMessageTypes.RetryAccount)
            return pendingRetry
          return { success: true }
        },
      )

      render(<AutoCheckin routeParams={{}} />)
      await waitFor(() => expect(accountReads).toHaveBeenCalledTimes(1))
      await user.click(
        await screen.findByRole("button", {
          name: "autoCheckin:execution.actions.retryAccount",
        }),
      )
      expect(statusCalls).toBe(1)
      completeRetry({ success: true })
      await waitFor(() => expect(statusCalls).toBeGreaterThanOrEqual(2))
      await waitFor(() =>
        expect(
          screen.queryByRole("button", {
            name: "autoCheckin:execution.actions.retryAccount",
          }),
        ).not.toBeInTheDocument(),
      )

      expect(statusCalls).toBeGreaterThanOrEqual(2)
      expect(accountReads).toHaveBeenCalledTimes(1)
      expect(rejectedReads).toHaveBeenCalledTimes(
        unavailableAccount === "missing" ? 1 : 0,
      )
    },
  )

  it("opens auto check-in settings from the title shortcut", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")

    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          return {
            success: true,
            data: { perAccount: {} },
          }
        }

        return { success: true }
      },
    )

    render(<AutoCheckin routeParams={{}} />)

    await screen.findByText("autoCheckin:execution.title")
    await user.click(
      screen.getByRole("button", { name: "common:labels.settings" }),
    )

    expect(openSettingsTab).toHaveBeenCalledWith("checkinRedeem", {
      anchor: "auto-checkin",
      preserveHistory: true,
    })
  })

  it("retries a failed account, reloads status, and hides row actions after success", async () => {
    getCurrentTempWindowRequestSourceMock.mockReturnValue(
      TEMP_WINDOW_REQUEST_SOURCES.Popup,
    )
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")

    let statusCalls = 0
    const sendRuntimeMessageSpy = vi
      .spyOn(browserApi, "sendRuntimeMessage")
      .mockImplementation(async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          statusCalls += 1

          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status:
                    statusCalls === 1
                      ? CHECKIN_RESULT_STATUS.FAILED
                      : CHECKIN_RESULT_STATUS.SUCCESS,
                  timestamp: 1700000000000,
                  message: statusCalls === 1 ? "needs retry" : "ok",
                },
              },
            },
          }
        }

        if (message === AutoCheckinMessageTypes.RetryAccount) {
          return { success: true }
        }

        return { success: true }
      })

    render(<AutoCheckin routeParams={{}} />)

    await user.click(
      await screen.findByRole("button", {
        name: "autoCheckin:execution.actions.retryAccount",
      }),
    )

    await waitFor(() => {
      expect(sendRuntimeMessageSpy).toHaveBeenCalledWith(
        AutoCheckinMessageTypes.RetryAccount,
        {
          accountId: "alpha",
          protectionBypassExecution: userCommandExecution(
            PROTECTION_BYPASS_USER_COMMANDS.RetryCheckinAccount,
            PROTECTION_BYPASS_SURFACES.Popup,
          ),
        },
      )
      expect(withProtectionBypassUserCommandMock).toHaveBeenCalledWith(
        PROTECTION_BYPASS_USER_COMMANDS.RetryCheckinAccount,
        PROTECTION_BYPASS_SURFACES.Popup,
        expect.any(Function),
      )
    })
    expect(getCurrentTempWindowRequestSourceMock).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        "autoCheckin:messages.success.retryCompleted",
      )
    })
    await waitFor(() => {
      expect(
        screen.queryByRole("button", {
          name: "autoCheckin:execution.actions.retryAccount",
        }),
      ).not.toBeInTheDocument()
    })

    expect(statusCalls).toBeGreaterThanOrEqual(2)
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RetryAutoCheckinAccount,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinResultsTable,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      {
        insights: {
          itemCount: 1,
          successCount: 1,
          failureCount: 0,
          skippedCount: 0,
        },
      },
    )
  })

  it("shows a retry failure toast and restores the retry button after the request settles", async () => {
    const browserApi = await import("~/utils/browser/runtimeMessages")

    let resolveRetry:
      ((value: { success: boolean; error?: string }) => void) | undefined
    const sendRuntimeMessageSpy = vi
      .spyOn(browserApi, "sendRuntimeMessage")
      .mockImplementation(async (message: unknown, data?: unknown) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.FAILED,
                  timestamp: 1700000000000,
                  message: "needs retry",
                },
              },
            },
          }
        }

        if (message === AutoCheckinMessageTypes.RetryAccount) {
          expect(data).toEqual({
            accountId: "alpha",
            protectionBypassExecution: userCommandExecution(
              PROTECTION_BYPASS_USER_COMMANDS.RetryCheckinAccount,
              PROTECTION_BYPASS_SURFACES.Background,
            ),
          })
          return await new Promise<{ success: boolean; error?: string }>(
            (resolve) => {
              resolveRetry = resolve
            },
          )
        }

        return { success: true }
      })

    render(<AutoCheckin routeParams={{}} />)

    const retryButton = await screen.findByRole("button", {
      name: "autoCheckin:execution.actions.retryAccount",
    })
    fireEvent.click(retryButton)
    fireEvent.click(retryButton)

    await waitFor(() => {
      expect(retryButton).toBeDisabled()
    })
    expect(withProtectionBypassUserCommandMock).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(
        sendRuntimeMessageSpy.mock.calls.filter(
          ([message]) => message === AutoCheckinMessageTypes.RetryAccount,
        ),
      ).toHaveLength(1)
      expect(sendRuntimeMessageSpy).toHaveBeenCalledWith(
        AutoCheckinMessageTypes.RetryAccount,
        {
          accountId: "alpha",
          protectionBypassExecution: userCommandExecution(
            PROTECTION_BYPASS_USER_COMMANDS.RetryCheckinAccount,
            PROTECTION_BYPASS_SURFACES.Background,
          ),
        },
      )
    })

    if (!resolveRetry) {
      throw new Error("Retry request resolver was not assigned")
    }

    resolveRetry({ success: false, error: "backend rejected retry" })

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "autoCheckin:messages.error.retryFailed",
      )
    })
    await waitFor(() => {
      expect(retryButton).not.toBeDisabled()
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      },
    )
  })

  it.each([CHECKIN_RESULT_STATUS.FAILED, CHECKIN_RESULT_STATUS.UNCERTAIN])(
    "shows an error toast when retry settles with %s result",
    async (resultStatus) => {
      const user = userEvent.setup()
      const browserApi = await import("~/utils/browser/runtimeMessages")

      vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
        async (message: unknown) => {
          if (message === AutoCheckinMessageTypes.GetStatus) {
            return {
              success: true,
              data: {
                perAccount: {
                  alpha: {
                    accountId: "alpha",
                    accountName: "Alpha",
                    status: CHECKIN_RESULT_STATUS.FAILED,
                    timestamp: 1700000000000,
                    message: "needs retry",
                  },
                },
              },
            }
          }

          if (message === AutoCheckinMessageTypes.RetryAccount) {
            return {
              success: true,
              result: {
                accountId: "alpha",
                accountName: "Alpha",
                status: resultStatus,
                rawMessage: "retry failed with error",
                timestamp: 1700000001000,
              },
            }
          }

          return { success: true }
        },
      )

      render(<AutoCheckin routeParams={{}} />)

      const retryButton = await screen.findByRole("button", {
        name: "autoCheckin:execution.actions.retryAccount",
      })
      await user.click(retryButton)

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith(
          "autoCheckin:messages.error.retryFailed",
        )
      })
    },
  )

  it.each([
    ["checked", "success", "autoCheckin:providerFallback.alreadyCheckedToday"],
    [
      "not_checked",
      "warning",
      "autoCheckin:messages.warning.websiteCheckInPending",
    ],
  ] as const)(
    "reports a website check-in as %s after checking its status",
    async (verifiedStatus, level, messageKey) => {
      const user = userEvent.setup()
      const browserApi = await import("~/utils/browser/runtimeMessages")
      vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
        async (message: any) => {
          if (message === AutoCheckinMessageTypes.GetStatus) {
            return {
              success: true,
              data: {
                perAccount: {
                  alpha: {
                    accountId: "alpha",
                    accountName: "Alpha",
                    status: CHECKIN_RESULT_STATUS.SKIPPED,
                    reasonCode: "manual_checkin_required",
                    messageKey:
                      "autoCheckin:skipReasons.manual_checkin_required",
                    timestamp: 1700000000000,
                  },
                },
              },
            }
          }
          if (message === AutoCheckinMessageTypes.VerifyAccountStatus)
            return { success: true, verifiedStatus }
          return { success: true }
        },
      )
      render(<AutoCheckin routeParams={{}} />)
      await user.click(
        await screen.findByRole("button", { name: "common:actions.more" }),
      )
      await user.click(
        await screen.findByRole("menuitem", {
          name: "autoCheckin:execution.actions.verifyStatus",
        }),
      )
      await waitFor(() =>
        expect(toast[level]).toHaveBeenCalledWith(messageKey, {
          id: "website-check-in-status-alpha",
        }),
      )
    },
  )

  it("keeps verification successful when the follow-up account refresh fails", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")
    const sendRuntimeMessageSpy = vi
      .spyOn(browserApi, "sendRuntimeMessage")
      .mockImplementation(async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.UNCERTAIN,
                  reconciliation: "unknown",
                  timestamp: 1700000000000,
                },
              },
            },
          }
        }

        if (message === AutoCheckinMessageTypes.VerifyAccountStatus) {
          return { success: true }
        }

        if (message === AutoCheckinMessageTypes.GetAccountInfo) {
          return { success: false, error: "refresh failed" }
        }

        return { success: true }
      })

    render(<AutoCheckin routeParams={{}} />)

    await user.click(
      await screen.findByRole("button", {
        name: "autoCheckin:execution.actions.verifyStatus",
      }),
    )

    await waitFor(() => {
      expect(sendRuntimeMessageSpy).toHaveBeenCalledWith(
        AutoCheckinMessageTypes.VerifyAccountStatus,
        {
          accountId: "alpha",
          protectionBypassExecution: expect.objectContaining({
            command: "verify_checkin_status",
          }),
        },
      )
      expect(toast.success).toHaveBeenCalledWith(
        "autoCheckin:messages.success.statusVerified",
      )
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Success,
        expect.any(Object),
      )
    })
    expect(toast.error).not.toHaveBeenCalledWith(
      "autoCheckin:messages.error.statusVerificationFailed",
    )
  })

  it("reports a verification response failure with its actionable detail", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")
    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.UNCERTAIN,
                  reconciliation: "unknown",
                  timestamp: 1700000000000,
                },
              },
            },
          }
        }
        if (message === AutoCheckinMessageTypes.VerifyAccountStatus) {
          return { success: false, error: "backend detail" }
        }
        return { success: true }
      },
    )

    render(<AutoCheckin routeParams={{}} />)
    await user.click(
      await screen.findByRole("button", {
        name: "autoCheckin:execution.actions.verifyStatus",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("backend detail")
    })
  })

  it("falls back to localized verification copy when response detail is blank", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")
    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.UNCERTAIN,
                  reconciliation: "unknown",
                  timestamp: 1700000000000,
                },
              },
            },
          }
        }
        if (message === AutoCheckinMessageTypes.VerifyAccountStatus) {
          return { success: false, error: "   " }
        }
        return { success: true }
      },
    )

    render(<AutoCheckin routeParams={{}} />)
    await user.click(
      await screen.findByRole("button", {
        name: "autoCheckin:execution.actions.verifyStatus",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "autoCheckin:messages.error.statusVerificationFailed",
      )
    })
  })

  it("reports a thrown verification request with the localized fallback", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")
    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.UNCERTAIN,
                  reconciliation: "unknown",
                  timestamp: 1700000000000,
                },
              },
            },
          }
        }
        if (message === AutoCheckinMessageTypes.VerifyAccountStatus) {
          throw new Error("backend detail")
        }
        return { success: true }
      },
    )

    render(<AutoCheckin routeParams={{}} />)
    await user.click(
      await screen.findByRole("button", {
        name: "autoCheckin:execution.actions.verifyStatus",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "autoCheckin:messages.error.statusVerificationFailed",
      )
    })
    expect(toast.error).not.toHaveBeenCalledWith("backend detail")
  })

  it("shows an error when manual sign-in page opening fails and restores the button state", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")
    const navigation = await import("~/utils/navigation/sitePages")

    let rejectOpen: ((reason?: unknown) => void) | undefined
    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.FAILED,
                  timestamp: 1700000000000,
                  message: "needs manual sign-in",
                },
              },
            },
          }
        }

        if (message === AutoCheckinMessageTypes.GetAccountInfo) {
          return { success: true, data: { id: "alpha", name: "Alpha" } }
        }

        return { success: true }
      },
    )
    const openCheckInPagePromise = new Promise((_, reject) => {
      rejectOpen = reject
    })
    void openCheckInPagePromise.catch(() => {})
    vi.spyOn(navigation, "openCheckInPage").mockReturnValue(
      openCheckInPagePromise as any,
    )

    render(<AutoCheckin routeParams={{}} />)

    const moreButton = await screen.findByRole("button", {
      name: "common:actions.more",
    })
    await user.click(moreButton)
    const openMenuItem = await screen.findByRole("menuitem", {
      name: "autoCheckin:execution.actions.openManual",
    })
    await user.click(openMenuItem)

    await waitFor(() => {
      expect(moreButton).toBeDisabled()
    })

    await waitFor(() => {
      expect(rejectOpen).toBeDefined()
    })
    rejectOpen?.(new Error("popup blocked"))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "autoCheckin:messages.error.openManualFailed",
      )
    })
    await waitFor(() => {
      expect(moreButton).not.toBeDisabled()
    })
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenAutoCheckinManualSignIn,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinResultsTable,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      insights: {
        targetKind: PRODUCT_ANALYTICS_TARGET_KINDS.ManualSignIn,
      },
    })
    expect(startProductAnalyticsActionMock).not.toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenAutoCheckinManualSignIn,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinResultsTable,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
  })

  it("opens the provider site from the row action", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")
    const navigation = await import("~/utils/navigation/sitePages")
    const openResolvers = new Map<string, () => void>()

    const sendRuntimeMessageSpy = vi
      .spyOn(browserApi, "sendRuntimeMessage")
      .mockImplementation(async (message: any, data?: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.SUCCESS,
                  timestamp: 1700000000000,
                  message: "ok",
                },
                beta: {
                  accountId: "beta",
                  accountName: "Beta",
                  status: CHECKIN_RESULT_STATUS.SKIPPED,
                  timestamp: 1700000001000,
                  message: "needs manual attention",
                },
              },
            },
          }
        }

        if (message === AutoCheckinMessageTypes.GetAccountInfo) {
          if (data?.accountId === "beta") {
            return {
              success: true,
              data: {
                id: "beta",
                name: "Beta",
                baseUrl: "https://beta.example",
              },
            }
          }

          return {
            success: true,
            data: {
              id: "alpha",
              name: "Alpha",
              baseUrl: "https://alpha.example",
            },
          }
        }

        return { success: true }
      })
    const openAccountBaseUrlSpy = vi
      .spyOn(navigation, "openAccountBaseUrl")
      .mockImplementation(
        (account: any) =>
          new Promise<void>((resolve) => {
            openResolvers.set(account.id, resolve)
          }) as any,
      )

    render(<AutoCheckin routeParams={{}} />)

    const alphaRow = await screen.findByText("Alpha")
    const betaRow = await screen.findByText("Beta")
    await waitFor(() =>
      expect(
        sendRuntimeMessageSpy.mock.calls.filter(
          ([message]) => message === AutoCheckinMessageTypes.GetAccountInfo,
        ),
      ).toHaveLength(2),
    )
    sendRuntimeMessageSpy.mockClear()
    const alphaMoreButton = within(
      alphaRow.closest("tr") as HTMLElement,
    ).getByRole("button", { name: "common:actions.more" })
    const betaMoreButton = within(
      betaRow.closest("tr") as HTMLElement,
    ).getByRole("button", { name: "common:actions.more" })

    await user.click(alphaMoreButton)
    await user.click(
      await screen.findByRole("menuitem", {
        name: "autoCheckin:execution.actions.openSite",
      }),
    )

    await waitFor(() => {
      expect(alphaMoreButton).toBeDisabled()
    })

    await waitFor(() => {
      expect(
        screen.queryByRole("menuitem", {
          name: "autoCheckin:execution.actions.openSite",
        }),
      ).not.toBeInTheDocument()
    })
    await user.click(betaMoreButton)
    await user.click(
      await screen.findByRole("menuitem", {
        name: "autoCheckin:execution.actions.openSite",
      }),
    )

    await waitFor(() => {
      expect(betaMoreButton).toBeDisabled()
    })

    await waitFor(() => {
      expect(openAccountBaseUrlSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "alpha",
          baseUrl: "https://alpha.example",
        }),
      )
    })
    await waitFor(() => {
      expect(openAccountBaseUrlSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "beta",
          baseUrl: "https://beta.example",
        }),
      )
    })

    const accountInfoRequests = sendRuntimeMessageSpy.mock.calls.filter(
      ([message]) => message === AutoCheckinMessageTypes.GetAccountInfo,
    )
    const includeDisabledAccountInfoRequests = accountInfoRequests.filter(
      ([, payload]) =>
        (payload as { includeDisabled?: boolean })?.includeDisabled,
    )

    expect(includeDisabledAccountInfoRequests).toEqual([
      [
        AutoCheckinMessageTypes.GetAccountInfo,
        { accountId: "alpha", includeDisabled: true },
      ],
      [
        AutoCheckinMessageTypes.GetAccountInfo,
        { accountId: "beta", includeDisabled: true },
      ],
    ])
    expect(openAccountBaseUrlSpy).toHaveBeenCalledTimes(2)
    expect(
      openAccountBaseUrlSpy.mock.calls.filter(
        ([account]) => (account as any).id === "alpha",
      ),
    ).toHaveLength(1)
    expect(
      openAccountBaseUrlSpy.mock.calls.filter(
        ([account]) => (account as any).id === "beta",
      ),
    ).toHaveLength(1)

    openResolvers.get("alpha")?.()
    openResolvers.get("beta")?.()

    await waitFor(() => {
      expect(alphaMoreButton).not.toBeDisabled()
      expect(betaMoreButton).not.toBeDisabled()
    })
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenAutoCheckinAccountSite,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinResultsTable,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      insights: {
        targetKind: PRODUCT_ANALYTICS_TARGET_KINDS.ExternalSite,
      },
    })
    expect(startProductAnalyticsActionMock).not.toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenAutoCheckinAccountSite,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinResultsTable,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
  })

  it("shows an error when site opening fails and restores the button state", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")
    const navigation = await import("~/utils/navigation/sitePages")

    let rejectOpen: ((reason?: unknown) => void) | undefined
    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
                  timestamp: 1700000000000,
                  message: "already checked",
                },
              },
            },
          }
        }

        if (message === AutoCheckinMessageTypes.GetAccountInfo) {
          return {
            success: true,
            data: {
              id: "alpha",
              name: "Alpha",
              baseUrl: "https://alpha.example",
            },
          }
        }

        return { success: true }
      },
    )
    const openAccountBaseUrlPromise = new Promise((_, reject) => {
      rejectOpen = reject
    })
    void openAccountBaseUrlPromise.catch(() => {})
    vi.spyOn(navigation, "openAccountBaseUrl").mockReturnValue(
      openAccountBaseUrlPromise as any,
    )

    render(<AutoCheckin routeParams={{}} />)

    const moreButton = await screen.findByRole("button", {
      name: "common:actions.more",
    })
    await user.click(moreButton)
    await user.click(
      await screen.findByRole("menuitem", {
        name: "autoCheckin:execution.actions.openSite",
      }),
    )

    await waitFor(() => {
      expect(moreButton).toBeDisabled()
    })

    await waitFor(() => {
      expect(rejectOpen).toBeDefined()
    })
    rejectOpen?.(new Error("popup blocked"))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "autoCheckin:messages.error.openSiteFailed",
      )
    })
    await waitFor(() => {
      expect(moreButton).not.toBeDisabled()
    })
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenAutoCheckinAccountSite,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinResultsTable,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      insights: {
        targetKind: PRODUCT_ANALYTICS_TARGET_KINDS.ExternalSite,
      },
    })
    expect(startProductAnalyticsActionMock).not.toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenAutoCheckinAccountSite,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinResultsTable,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
  })

  it("disables a failed account, converts it to a disabled skip, and reloads the page data", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")

    let statusCalls = 0
    setAccountDisabledMock.mockResolvedValueOnce(true)

    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          statusCalls += 1

          return {
            success: true,
            data:
              statusCalls === 1
                ? {
                    perAccount: {
                      alpha: {
                        accountId: "alpha",
                        accountName: "Alpha",
                        status: CHECKIN_RESULT_STATUS.FAILED,
                        timestamp: 1700000000000,
                        message: "needs disable",
                      },
                    },
                  }
                : {
                    perAccount: {
                      alpha: {
                        accountId: "alpha",
                        accountName: "Alpha",
                        status: CHECKIN_RESULT_STATUS.SKIPPED,
                        timestamp: 1700000000000,
                        messageKey: "autoCheckin:skipReasons.account_disabled",
                      },
                    },
                  },
          }
        }

        if (message === AutoCheckinMessageTypes.GetAccountInfo) {
          return {
            success: true,
            data: {
              id: "alpha",
              name: "Alpha",
              baseUrl: "https://alpha.example",
            },
          }
        }

        return { success: true }
      },
    )

    render(<AutoCheckin routeParams={{}} />)

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )
    await user.click(
      await screen.findByRole("menuitem", {
        name: "account:actions.disableAccount",
      }),
    )

    await waitFor(() => {
      expect(setAccountDisabledMock).toHaveBeenCalledWith("alpha", true)
    })
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        "messages:toast.success.accountDisabled",
      )
    })
    await user.click(
      screen.getByRole("button", { name: "common:actions.more" }),
    )
    expect(
      screen.queryByRole("menuitem", {
        name: "account:actions.disableAccount",
      }),
    ).not.toBeInTheDocument()
    expect(statusCalls).toBeGreaterThanOrEqual(2)
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.DisableAutoCheckinAccount,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinResultsTable,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
    )
  })

  it("shows a generic error when disabling a failed account does not persist", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")

    setAccountDisabledMock.mockResolvedValueOnce(false)

    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.FAILED,
                  timestamp: 1700000000000,
                  message: "needs disable",
                },
              },
            },
          }
        }

        if (message === AutoCheckinMessageTypes.GetAccountInfo) {
          return {
            success: true,
            data: {
              id: "alpha",
              name: "Alpha",
              baseUrl: "https://alpha.example",
            },
          }
        }

        return { success: true }
      },
    )

    render(<AutoCheckin routeParams={{}} />)

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )
    await user.click(
      await screen.findByRole("menuitem", {
        name: "account:actions.disableAccount",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "messages:toast.error.operationFailedGeneric",
      )
    })
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.DisableAutoCheckinAccount,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinResultsTable,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      },
    )
  })

  it("deletes a failed account from the row action and reloads status after confirmation", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")

    let statusCalls = 0
    deleteAccountMock.mockResolvedValueOnce(true)

    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          statusCalls += 1

          return {
            success: true,
            data:
              statusCalls === 1
                ? {
                    perAccount: {
                      alpha: {
                        accountId: "alpha",
                        accountName: "Alpha",
                        status: CHECKIN_RESULT_STATUS.FAILED,
                        timestamp: 1700000000000,
                        message: "needs delete",
                      },
                    },
                  }
                : {
                    perAccount: {},
                  },
          }
        }

        if (message === AutoCheckinMessageTypes.GetAccountInfo) {
          return {
            success: true,
            data: {
              id: "alpha",
              name: "Alpha",
              baseUrl: "https://alpha.example",
            },
          }
        }

        return { success: true }
      },
    )

    render(<AutoCheckin routeParams={{}} />)

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )
    await user.click(
      await screen.findByRole("menuitem", {
        name: "common:actions.delete",
      }),
    )

    expect(await screen.findByText("account:delete.title")).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "account:delete.confirmDelete",
      }),
    )

    await waitFor(() => {
      expect(deleteAccountMock).toHaveBeenCalledWith("alpha")
    })
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.DeleteAccount,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(trackProductAnalyticsActionStartedMock).not.toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.DeleteAutoCheckinAccount,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinResultsTable,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(trackProductAnalyticsActionStartedMock).not.toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.DeleteAccount,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
    )
    expect(statusCalls).toBeGreaterThanOrEqual(2)
  })

  it("keeps the delete dialog open when the failed-account deletion request fails", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")

    let statusCalls = 0
    deleteAccountMock.mockRejectedValueOnce(new Error("delete blocked"))

    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          statusCalls += 1
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.FAILED,
                  timestamp: 1700000000000,
                  message: "needs delete",
                },
              },
            },
          }
        }

        if (message === AutoCheckinMessageTypes.GetAccountInfo) {
          return {
            success: true,
            data: {
              id: "alpha",
              name: "Alpha",
              baseUrl: "https://alpha.example",
            },
          }
        }

        return { success: true }
      },
    )

    render(<AutoCheckin routeParams={{}} />)

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )
    await user.click(
      await screen.findByRole("menuitem", {
        name: "common:actions.delete",
      }),
    )

    await user.click(
      await screen.findByRole("button", {
        name: "account:delete.confirmDelete",
      }),
    )

    await waitFor(() => {
      expect(deleteAccountMock).toHaveBeenCalledWith("alpha")
    })
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.DeleteAccount,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      { errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown },
    )
    expect(screen.getByText("account:delete.title")).toBeInTheDocument()
    expect(statusCalls).toBe(1)
  })

  it("reports a bulk-open failure when every failed account lookup fails", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")
    const navigation = await import("~/utils/navigation/sitePages")
    const sendRuntimeMessageSpy = vi
      .spyOn(browserApi, "sendRuntimeMessage")
      .mockImplementation(async (message: any, data?: any) => {
        if (message === AutoCheckinMessageTypes.GetStatus) {
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.FAILED,
                  timestamp: 1700000000000,
                  message: "alpha failed",
                },
                beta: {
                  accountId: "beta",
                  accountName: "Beta",
                  status: CHECKIN_RESULT_STATUS.FAILED,
                  timestamp: 1700000001000,
                  message: "beta failed",
                },
              },
            },
          }
        }

        if (message === AutoCheckinMessageTypes.GetAccountInfo) {
          return { success: false, error: `missing-${data?.accountId}` }
        }

        return { success: true }
      })
    const openCheckInPagesSpy = vi.spyOn(navigation, "openCheckInPages")

    render(<AutoCheckin routeParams={{}} />)

    await user.click(
      await screen.findByRole("button", {
        name: "autoCheckin:execution.actions.openFailedManual",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "autoCheckin:messages.error.openFailedManualFailed",
      )
    })

    expect(openCheckInPagesSpy).not.toHaveBeenCalled()
    expect(sendRuntimeMessageSpy).toHaveBeenCalledWith(
      AutoCheckinMessageTypes.GetAccountInfo,
      { accountId: "alpha" },
    )
    expect(sendRuntimeMessageSpy).toHaveBeenCalledWith(
      AutoCheckinMessageTypes.GetAccountInfo,
      { accountId: "beta" },
    )
  })

  it("filters already-checked results independently and combines multi-select with translated message search", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")

    vi.spyOn(browserApi, "sendRuntimeMessage").mockResolvedValue({
      success: true,
      data: {
        perAccount: {
          success: {
            accountId: "success",
            accountName: "Success Account",
            status: CHECKIN_RESULT_STATUS.SUCCESS,
            timestamp: 1700000000000,
          },
          already: {
            accountId: "already",
            accountName: "Already Account",
            status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
            timestamp: 1700000000000,
            message: "already checked",
          },
          skipped: {
            accountId: "skipped",
            accountName: "Skipped Account",
            status: CHECKIN_RESULT_STATUS.SKIPPED,
            timestamp: 1700000001000,
            messageKey: "autoCheckin:skipReasons.no_provider",
          },
          failed: {
            accountId: "failed",
            accountName: "Failed Account",
            status: CHECKIN_RESULT_STATUS.FAILED,
            timestamp: 1700000002000,
            message: "failed",
          },
        },
      },
    } as any)

    render(<AutoCheckin routeParams={{}} />)

    await user.click(
      await screen.findByRole("button", {
        name: /autoCheckin:execution\.filters\.statusLabel/i,
      }),
    )
    await user.click(
      screen.getByRole("menuitemcheckbox", {
        name: /autoCheckin:execution\.filters\.alreadyChecked/i,
      }),
    )
    await user.keyboard("{Escape}")

    await waitFor(() => {
      expect(screen.getByText("Already Account")).toBeInTheDocument()
      expect(screen.queryByText("Success Account")).not.toBeInTheDocument()
      expect(screen.queryByText("Skipped Account")).not.toBeInTheDocument()
      expect(screen.queryByText("Failed Account")).not.toBeInTheDocument()
    })

    const searchInput = screen.getByPlaceholderText(
      "autoCheckin:execution.filters.searchPlaceholder",
    )
    await user.clear(searchInput)
    await user.type(searchInput, "autoCheckin:skipReasons.no_provider")
    await user.click(
      screen.getByRole("button", {
        name: /autoCheckin:execution\.filters\.statusLabel/i,
      }),
    )
    await user.click(
      screen.getByRole("menuitemcheckbox", {
        name: /autoCheckin:execution\.filters\.skipped/i,
      }),
    )
    await user.keyboard("{Escape}")

    await waitFor(() => {
      expect(screen.getByText("Skipped Account")).toBeInTheDocument()
      expect(screen.queryByText("Already Account")).not.toBeInTheDocument()
    })

    await user.clear(searchInput)
    await user.type(searchInput, "missing result")

    await waitFor(() => {
      expect(
        screen.getByText("autoCheckin:execution.empty.noResults"),
      ).toBeInTheDocument()
    })

    await user.click(
      screen.getByRole("button", {
        name: "autoCheckin:execution.filters.clearAll",
      }),
    )

    expect(await screen.findByText("Already Account")).toBeVisible()
    expect(screen.getByText("Success Account")).toBeVisible()
    expect(screen.getByText("Skipped Account")).toBeVisible()
    expect(screen.getByText("Failed Account")).toBeVisible()
  })

  it("defaults to the visible account-readiness view when no execution history exists", async () => {
    const browserApi = await import("~/utils/browser/runtimeMessages")

    vi.spyOn(browserApi, "sendRuntimeMessage").mockResolvedValue({
      success: true,
      data: {
        perAccount: {},
        accountsSnapshot: [
          {
            accountId: "snapshot-1",
            accountName: "Snapshot Account",
            detectionEnabled: true,
            autoCheckinEnabled: false,
            providerAvailable: true,
            skipReason: "auto_checkin_disabled",
          },
        ],
      },
    } as any)

    render(<AutoCheckin routeParams={{}} />)

    const readinessTab = await screen.findByRole("tab", {
      name: /autoCheckin:snapshot\.title/i,
    })
    expect(readinessTab).toHaveAttribute("aria-selected", "true")
    expect(
      screen.getByRole("tab", {
        name: /autoCheckin:workspace\.resultsTab/i,
      }),
    ).toHaveAttribute("aria-selected", "false")
    expect(await screen.findByText("Snapshot Account")).toBeVisible()
  })

  it("keeps account readiness discoverable beside existing execution results", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")

    vi.spyOn(browserApi, "sendRuntimeMessage").mockResolvedValue({
      success: true,
      data: {
        perAccount: {
          result: {
            accountId: "result",
            accountName: "Result Account",
            status: CHECKIN_RESULT_STATUS.SUCCESS,
            timestamp: 2,
          },
        },
        accountsSnapshot: [
          {
            accountId: "snapshot",
            accountName: "Snapshot Account",
            detectionEnabled: true,
            autoCheckinEnabled: true,
            providerAvailable: true,
          },
        ],
      },
    } as any)

    render(<AutoCheckin routeParams={{}} />)

    const resultsTab = await screen.findByRole("tab", {
      name: /autoCheckin:workspace\.resultsTab/i,
    })
    expect(resultsTab).toHaveAttribute("aria-selected", "true")
    await user.type(
      screen.getByRole("textbox", {
        name: "autoCheckin:execution.filters.searchLabel",
      }),
      "Result",
    )
    const readinessTab = screen.getByRole("tab", {
      name: /autoCheckin:snapshot\.title/i,
    })
    expect(readinessTab).toBeVisible()
    expect(screen.queryByText("Snapshot Account")).not.toBeVisible()

    await user.click(readinessTab)

    expect(await screen.findByText("Snapshot Account")).toBeVisible()
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.SelectAutoCheckinDataView,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinDataWorkspace,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      insights: {
        targetKind: PRODUCT_ANALYTICS_TARGET_KINDS.AutoCheckinDataView,
        mode: PRODUCT_ANALYTICS_MODE_IDS.AutoCheckinReadinessView,
        resultCount: 1,
      },
    })

    await user.click(resultsTab)
    expect(
      screen.getByRole("textbox", {
        name: "autoCheckin:execution.filters.searchLabel",
      }),
    ).toHaveValue("Result")
  })

  it("keeps existing results rendered while a manual refresh is loading", async () => {
    const user = userEvent.setup()
    const browserApi = await import("~/utils/browser/runtimeMessages")
    const { siteTypeObservations } =
      await import("~/services/siteDetection/siteTypeObservations")

    // Status loading also awaits storage after the runtime response arrives.
    vi.spyOn(siteTypeObservations, "readForAccounts")
      .mockResolvedValueOnce({})
      .mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 25))
        return {}
      })

    let statusCalls = 0
    let resolveRefresh:
      ((value: { success: boolean; data: any }) => void) | undefined

    vi.spyOn(browserApi, "sendRuntimeMessage").mockImplementation(
      async (message: any) => {
        if (message !== AutoCheckinMessageTypes.GetStatus) {
          return { success: true }
        }

        statusCalls += 1

        if (statusCalls === 1) {
          return {
            success: true,
            data: {
              perAccount: {
                alpha: {
                  accountId: "alpha",
                  accountName: "Alpha",
                  status: CHECKIN_RESULT_STATUS.SUCCESS,
                  timestamp: 1700000000000,
                  message: "ok",
                },
              },
            },
          }
        }

        return await new Promise<{ success: boolean; data: any }>((resolve) => {
          resolveRefresh = resolve
        })
      },
    )

    render(<AutoCheckin routeParams={{}} />)

    expect(await screen.findByText("Alpha")).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "common:actions.refresh",
      }),
    )

    await waitFor(() => {
      expect(statusCalls).toBe(2)
    })

    expect(screen.getByText("Alpha")).toBeInTheDocument()

    resolveRefresh?.({
      success: true,
      data: {
        perAccount: {
          alpha: {
            accountId: "alpha",
            accountName: "Alpha",
            status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
            timestamp: 1700000000000,
            message: "already checked",
          },
        },
      },
    })

    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RefreshAutoCheckinStatus,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinActionBar,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Success,
        {
          insights: {
            itemCount: 1,
            successCount: 1,
            failureCount: 0,
            skippedCount: 0,
          },
        },
      )
    })
    expect(screen.getByText("Alpha")).toBeInTheDocument()
  })
})
