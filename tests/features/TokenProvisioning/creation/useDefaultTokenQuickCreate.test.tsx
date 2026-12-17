import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useDefaultTokenQuickCreate } from "~/features/TokenProvisioning/creation/useDefaultTokenQuickCreate"
import { AccountKeyResourceError } from "~/services/apiAdapters/contracts/accountKeyResource"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { getCurrentTempWindowRequestSource } from "~/utils/browser/tempWindowRequestSource"
import { buildNewApiKeyCreationResult } from "~~/tests/test-utils/accountKeyFixtures"
import { createDeferred } from "~~/tests/test-utils/deferred"
import {
  buildDisplaySiteData,
  buildNewApiToken,
} from "~~/tests/test-utils/factories"

const { prepare } = vi.hoisted(() => ({ prepare: vi.fn() }))
vi.mock(
  "~/services/accounts/keys/accountKeyCreation",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/accounts/keys/accountKeyCreation")
    >()),
    prepareDefaultAccountKeyCreation: prepare,
  }),
)
const account = buildDisplaySiteData({ siteType: "sub2api" })
const created = buildNewApiKeyCreationResult(account, buildNewApiToken())
const requirements = ["first", "second"].map((key) => ({
  requirementKey: key,
  displayName: "Same group",
  provisioning: { kind: "automatic" as const },
}))
const setup = () => {
  const onCreated = vi.fn()
  const onInputRequired = vi.fn()
  const hook = renderHook(
    (owner) =>
      useDefaultTokenQuickCreate({
        isActive: true,
        account: owner,
        canCreate: true,
        onCreated,
        onInputRequired,
      }),
    { initialProps: account },
  )
  return { ...hook, onCreated, onInputRequired }
}

describe("native default key quick creation", () => {
  beforeEach(() => {
    prepare.mockReset()
  })

  it.each([
    ["qulink", AuthTypeEnum.Cookie, true],
    ["qulink", AuthTypeEnum.AccessToken, false],
    ["new-api", AuthTypeEnum.Cookie, false],
  ] as const)(
    "provides the key command only for Qulink Cookie creation (%s, %s)",
    async (siteType, authType, needsCommand) => {
      prepare.mockResolvedValue({ kind: "ready", create: async () => created })
      const { result, rerender } = setup()
      rerender(buildDisplaySiteData({ siteType, authType }))
      await act(() => result.current.start())
      const execution = prepare.mock.calls[0]?.[1].protectionBypassExecution
      if (needsCommand)
        expect(execution).toMatchObject({
          command: PROTECTION_BYPASS_USER_COMMANDS.ManageApiKeys,
          surface: getCurrentTempWindowRequestSource(),
        })
      else expect(execution).toBeUndefined()
    },
  )

  it("keeps selection actionable when confirming an unknown requirement", async () => {
    prepare.mockResolvedValue({
      kind: "selection-required",
      requirements,
      create: vi.fn(),
    })
    const { result } = setup()
    await act(async () => result.current.start())
    await act(async () => result.current.confirmGroup("missing"))
    expect(result.current.view.isBusy).toBe(false)
    expect(result.current.view.error).toBeTruthy()
  })

  it("hands a manually configured requirement to the editor without creating", async () => {
    const create = vi.fn()
    prepare.mockResolvedValue({
      kind: "selection-required",
      requirements: [
        {
          ...requirements[0],
          provisioning: {
            kind: "input-required",
            reasonCode: "finite-quota-required",
          },
        },
        requirements[1],
      ],
      create,
    })
    const { result, onInputRequired } = setup()
    await act(() => result.current.start())
    await act(() => result.current.confirmGroup("first"))
    expect(onInputRequired).toHaveBeenCalledTimes(1)
    expect(create).not.toHaveBeenCalled()
    expect(result.current.view.isBusy).toBe(false)
    expect(result.current.view.error).toBeNull()
  })

  it("cancels requirement selection without dispatching creation", async () => {
    const create = vi.fn()
    prepare.mockResolvedValue({
      kind: "selection-required",
      requirements,
      create,
    })
    const { result } = setup()
    await act(() => result.current.start())
    act(() => result.current.cancelSelection())
    expect(result.current.view.selection).toBeNull()
    expect(result.current.view.isBusy).toBe(false)
    expect(create).not.toHaveBeenCalled()
  })

  it("does not retry an applied mutation when the consumer rejects its handoff", async () => {
    const create = vi.fn().mockResolvedValue(created)
    prepare.mockResolvedValue({ kind: "ready", create })
    const { result, onCreated } = setup()
    onCreated.mockRejectedValueOnce(new Error("consumer failure"))
    await act(() => result.current.start())
    expect(create).toHaveBeenCalledTimes(1)
    expect(result.current.view.isBusy).toBe(false)
    expect(result.current.view.error).toBeNull()
  })

  it("reports unsupported creation before requesting a provider plan", async () => {
    const { result } = renderHook(() =>
      useDefaultTokenQuickCreate({
        isActive: true,
        account,
        canCreate: false,
        onCreated: vi.fn(),
      }),
    )
    await act(() => result.current.start())
    expect(prepare).not.toHaveBeenCalled()
    expect(result.current.view.error).toBeTruthy()
  })

  it("retains opaque group identity through confirmation", async () => {
    const create = vi.fn().mockResolvedValue(created)
    prepare.mockResolvedValue({
      kind: "selection-required",
      requirements,
      create,
    })
    const { result, onCreated } = setup()
    await act(() => result.current.start())
    expect(result.current.view.selection?.requirements).toEqual(requirements)
    await act(() => result.current.confirmGroup("second"))
    expect(create).toHaveBeenCalledExactlyOnceWith("second")
    expect(onCreated).toHaveBeenCalledExactlyOnceWith(created)
  })

  it("aborts the same request context after selection and suppresses a late handoff", async () => {
    const pending = createDeferred<typeof created>()
    let signal: AbortSignal | undefined
    prepare.mockImplementation(async (_account, options) => {
      signal = options.signal
      return {
        kind: "selection-required",
        requirements,
        create: () => pending.promise,
      }
    })
    const { result, onCreated } = setup()
    await act(() => result.current.start())
    let operation!: Promise<void>
    act(() => {
      operation = result.current.confirmGroup("first")
    })
    act(() => result.current.reset())
    expect(signal?.aborted).toBe(true)
    await act(async () => {
      pending.resolve(created)
      await operation
    })
    expect(onCreated).not.toHaveBeenCalled()
  })

  it("shares a rapid repeated start without duplicate mutation", async () => {
    const pending = createDeferred<typeof created>()
    const create = vi.fn(() => pending.promise)
    prepare.mockResolvedValue({ kind: "ready", create })
    const { result } = setup()
    await act(async () => {
      const first = result.current.start()
      const second = result.current.start()
      pending.resolve(created)
      await Promise.all([first, second])
    })
    expect(prepare).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledTimes(1)
  })

  it("retains an uncertain-write lock after reset", async () => {
    const create = vi
      .fn()
      .mockRejectedValue(
        new AccountKeyResourceError({ code: "mutation_state_uncertain" }),
      )
    prepare.mockResolvedValue({ kind: "ready", create })
    const { result } = setup()
    await act(() => result.current.start())
    act(() => result.current.reset())
    await act(() => result.current.start())
    expect(result.current.state.error).toEqual({ kind: "uncertain" })
    expect(create).toHaveBeenCalledTimes(1)
  })

  it("opens the native editor when required input is missing", async () => {
    prepare.mockResolvedValue({ kind: "input-required" })
    const { result, onCreated, onInputRequired } = setup()
    await act(() => result.current.start())
    expect(onInputRequired).toHaveBeenCalledTimes(1)
    expect(onCreated).not.toHaveBeenCalled()
    expect(result.current.view.error).toBeNull()
  })

  it("drops work after credentials change on the same account", async () => {
    const pending = createDeferred<{
      kind: "ready"
      create: ReturnType<typeof vi.fn>
    }>()
    const create = vi.fn().mockResolvedValue(created)
    prepare.mockReturnValue(pending.promise)
    const { result, rerender, onCreated } = setup()
    let operation!: Promise<void>
    act(() => {
      operation = result.current.start()
    })
    rerender({ ...account, token: "different-login" })
    await act(async () => {
      pending.resolve({ kind: "ready", create })
      await operation
    })
    expect(create).not.toHaveBeenCalled()
    expect(onCreated).not.toHaveBeenCalled()
  })
})
