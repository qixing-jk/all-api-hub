import { afterEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { MANAGED_RESOURCE_KINDS } from "~/services/accountSiteDefinitions/contracts"
import {
  MANAGED_RESOURCE_CREATE_SEED_KINDS,
  type ManagedResourceRegistration,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import {
  openNativeManagedChannelImportEditor,
  openNativeManagedChannelImportSession,
  supportsNativeManagedChannelMultiKeyImport,
  validateNativeManagedChannelImportDraft,
} from "~/services/apiAdapters/managedResources/channelImport"
import * as managedResourceRegistry from "~/services/apiAdapters/managedResources/registry"
import { type ManagedSiteChannelDraft } from "~/types/managedSiteChannelDraft"

const draft: ManagedSiteChannelDraft = {
  name: "Imported channel",
  type: "openai",
  key: "sk-placeholder",
  base_url: "https://upstream.example.invalid",
  models: ["model-a"],
  groups: [],
  enabled: true,
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("native managed-channel import", () => {
  it.each([
    [SITE_TYPES.MAGPIE, "chat", true],
    [SITE_TYPES.NEW_API, 1, true],
    [SITE_TYPES.OCTOPUS, 0, true],
    [SITE_TYPES.GPT_LOAD, "openai", true],
    [SITE_TYPES.AXON_HUB, "openai", true],
    [SITE_TYPES.CLI_PROXY_API, "openai-compatibility", true],
    [SITE_TYPES.CLI_PROXY_API, "codex-api-key", false],
    [SITE_TYPES.SUB2API, "openai", false],
    [SITE_TYPES.VELOERA, 1, false],
  ])(
    "declares multi-key import for %s/%s as %s",
    (siteType, type, supported) => {
      expect(
        supportsNativeManagedChannelMultiKeyImport(siteType, {
          ...draft,
          type,
        }),
      ).toBe(supported)
    },
  )

  it("rejects unsupported multi-key creation rather than dropping keys", async () => {
    await expect(
      openNativeManagedChannelImportEditor(SITE_TYPES.SUB2API, {
        ...draft,
        credentials: ["sk-one", "sk-two"],
      }),
    ).rejects.toMatchObject({ failure: { code: "unavailable" } })
  })
  it("validates every credential in a New API multi-key import", () => {
    expect(
      validateNativeManagedChannelImportDraft(SITE_TYPES.NEW_API, {
        ...draft,
        type: 1,
        credentials: ["sk-valid-first", ""],
      }),
    ).toMatchObject({ valid: false })
  })

  it.each([
    [SITE_TYPES.NEW_API, 1],
    [SITE_TYPES.OCTOPUS, 0],
    [SITE_TYPES.AXON_HUB, "openai"],
    [SITE_TYPES.GPT_LOAD, "openai_compatible"],
    [SITE_TYPES.MAGPIE, "chat"],
    [SITE_TYPES.CLI_PROXY_API, "openai-compatibility"],
  ])("accepts complete multi-key drafts for %s", (siteType, type) => {
    expect(
      validateNativeManagedChannelImportDraft(siteType, {
        ...draft,
        type,
        credentials: ["sk-first", "sk-second"],
      }),
    ).toEqual({ valid: true })
  })

  it.each([
    { case: "duplicate", models: ["model-a", "model-a"] },
    { case: "empty", models: [] },
  ])(
    "binds AxonHub $case model issues to the import model field",
    ({ models }) => {
      const validation = validateNativeManagedChannelImportDraft(
        SITE_TYPES.AXON_HUB,
        { ...draft, models },
      )

      expect(validation).toMatchObject({ valid: false })
      if (validation.valid) throw new Error("Expected model validation issues")
      expect(validation.issues.map((issue) => issue.fieldId)).toEqual([
        "models",
        "models",
      ])
    },
  )

  it("discovers import support from the exact registration without provider branching", async () => {
    const editor = {
      fields: [],
      initialValues: { providerOwned: "seeded" },
      validate: vi.fn(() => ({ valid: true as const })),
      submit: vi.fn(),
    }
    const openCreateEditor = vi.fn(async () => editor)
    const registration = {
      siteType: SITE_TYPES.NEW_API,
      kind: MANAGED_RESOURCE_KINDS.Channel,
      createSeedKinds: [
        MANAGED_RESOURCE_CREATE_SEED_KINDS.ManagedChannelImport,
      ],
      open: vi.fn(async () => ({ openCreateEditor })),
    } as unknown as ManagedResourceRegistration
    vi.spyOn(
      managedResourceRegistry,
      "getManagedResourceRegistration",
    ).mockReturnValue(registration)

    const prepared = await openNativeManagedChannelImportEditor(
      SITE_TYPES.NEW_API,
      draft,
    )

    expect(prepared).toMatchObject({
      siteType: SITE_TYPES.NEW_API,
      kind: MANAGED_RESOURCE_KINDS.Channel,
      editor,
    })
    expect(openCreateEditor).toHaveBeenCalledWith({
      seed: expect.objectContaining({
        kind: MANAGED_RESOURCE_CREATE_SEED_KINDS.ManagedChannelImport,
        name: "Imported channel",
        channelType: "openai",
        credential: "sk-placeholder",
        baseUrl: "https://upstream.example.invalid",
        enabled: true,
        models: ["model-a"],
        notes: "",
      }),
    })
  })

  it("rejects registrations without import support", async () => {
    vi.spyOn(
      managedResourceRegistry,
      "getManagedResourceRegistration",
    ).mockReturnValue({
      siteType: SITE_TYPES.OCTOPUS,
      kind: MANAGED_RESOURCE_KINDS.Channel,
      open: vi.fn(),
    } as unknown as ManagedResourceRegistration)

    await expect(
      openNativeManagedChannelImportSession(SITE_TYPES.OCTOPUS),
    ).rejects.toMatchObject({ failure: { code: "unavailable" } })
  })

  it("rejects a provider without the import capability", async () => {
    vi.spyOn(
      managedResourceRegistry,
      "getManagedResourceRegistration",
    ).mockReturnValue({
      siteType: SITE_TYPES.AXON_HUB,
      kind: MANAGED_RESOURCE_KINDS.Channel,
      open: vi.fn(),
    } as unknown as ManagedResourceRegistration)

    await expect(
      openNativeManagedChannelImportSession(SITE_TYPES.AXON_HUB),
    ).rejects.toMatchObject({ failure: { code: "unavailable" } })
  })

  it("rejects a missing native registration", async () => {
    vi.spyOn(
      managedResourceRegistry,
      "getManagedResourceRegistration",
    ).mockReturnValue(null)

    expect(() =>
      validateNativeManagedChannelImportDraft(SITE_TYPES.AXON_HUB, draft),
    ).toThrowError(
      expect.objectContaining({ failure: { code: "unavailable" } }),
    )
    await expect(
      openNativeManagedChannelImportSession(SITE_TYPES.AXON_HUB),
    ).rejects.toMatchObject({ failure: { code: "unavailable" } })
  })

  it("reconciles through the same native workspace without replaying creation", async () => {
    const list = vi.fn(async () => ({ items: [] }))
    const openCreateEditor = vi.fn()
    const open = vi.fn(async () => ({ list, openCreateEditor }))
    vi.spyOn(
      managedResourceRegistry,
      "getManagedResourceRegistration",
    ).mockReturnValue({
      siteType: SITE_TYPES.NEW_API,
      kind: MANAGED_RESOURCE_KINDS.Channel,
      createSeedKinds: [
        MANAGED_RESOURCE_CREATE_SEED_KINDS.ManagedChannelImport,
      ],
      open,
    } as unknown as ManagedResourceRegistration)
    const session = await openNativeManagedChannelImportSession(
      SITE_TYPES.NEW_API,
    )
    const signal = new AbortController().signal
    await session.reconcile({ signal })
    expect(open).toHaveBeenCalledOnce()
    expect(list).toHaveBeenCalledWith(undefined, { signal })
    expect(openCreateEditor).not.toHaveBeenCalled()
  })

  it("appends through the native workspace with the target, normalized seed and abort signal", async () => {
    const result = {
      outcome: "uncertain",
      diagnostic: { message: "readback unavailable" },
    }
    const appendImportCredentials = vi.fn().mockResolvedValue(result)
    vi.spyOn(
      managedResourceRegistry,
      "getManagedResourceRegistration",
    ).mockReturnValue({
      siteType: SITE_TYPES.MAGPIE,
      kind: MANAGED_RESOURCE_KINDS.Channel,
      createSeedKinds: [
        MANAGED_RESOURCE_CREATE_SEED_KINDS.ManagedChannelImport,
      ],
      supportsMultipleImportCredentials: () => true,
      open: vi.fn(async () => ({ appendImportCredentials })),
    } as unknown as ManagedResourceRegistration)
    const session = await openNativeManagedChannelImportSession(
      SITE_TYPES.MAGPIE,
    )
    const ref = {
      siteType: SITE_TYPES.MAGPIE,
      kind: MANAGED_RESOURCE_KINDS.Channel,
      scopeKey: "scope",
      resourceId: "existing",
    }
    const signal = new AbortController().signal
    await expect(
      session.append!(
        ref,
        { ...draft, credentials: ["key-a", "key-b"] },
        { signal },
      ),
    ).resolves.toBe(result)
    expect(appendImportCredentials).toHaveBeenCalledWith(
      ref,
      expect.objectContaining({
        kind: MANAGED_RESOURCE_CREATE_SEED_KINDS.ManagedChannelImport,
        credential: draft.key,
        credentials: ["key-a", "key-b"],
        baseUrl: draft.base_url,
      }),
      { signal },
    )
  })

  it("normalizes a disabled draft into a disabled provider-neutral seed", async () => {
    const openCreateEditor = vi.fn(async () => ({
      fields: [],
      initialValues: {},
      validate: vi.fn(() => ({ valid: true as const })),
      submit: vi.fn(),
    }))
    vi.spyOn(
      managedResourceRegistry,
      "getManagedResourceRegistration",
    ).mockReturnValue({
      siteType: SITE_TYPES.NEW_API,
      kind: MANAGED_RESOURCE_KINDS.Channel,
      createSeedKinds: [
        MANAGED_RESOURCE_CREATE_SEED_KINDS.ManagedChannelImport,
      ],
      open: vi.fn(async () => ({ openCreateEditor })),
    } as unknown as ManagedResourceRegistration)

    await openNativeManagedChannelImportEditor(SITE_TYPES.NEW_API, {
      ...draft,
      enabled: false,
    })

    expect(openCreateEditor).toHaveBeenCalledWith({
      seed: expect.objectContaining({ enabled: false }),
    })
  })

  it("submits the provider-owned normalized projection through the same session", async () => {
    const submit = vi.fn().mockResolvedValue({
      outcome: "succeeded",
      data: { displayName: "Imported channel" },
      confirmedEffects: [],
    })
    const initialValues = { providerOwned: "normalized" }
    const openCreateEditor = vi.fn(async () => ({
      fields: [],
      initialValues,
      validate: vi.fn(() => ({ valid: true as const })),
      submit,
    }))
    vi.spyOn(
      managedResourceRegistry,
      "getManagedResourceRegistration",
    ).mockReturnValue({
      siteType: SITE_TYPES.NEW_API,
      kind: MANAGED_RESOURCE_KINDS.Channel,
      createSeedKinds: [
        MANAGED_RESOURCE_CREATE_SEED_KINDS.ManagedChannelImport,
      ],
      open: vi.fn(async () => ({ openCreateEditor })),
    } as unknown as ManagedResourceRegistration)
    const controller = new AbortController()

    const session = await openNativeManagedChannelImportSession(
      SITE_TYPES.NEW_API,
    )
    await session?.submit(draft, { signal: controller.signal })

    expect(openCreateEditor).toHaveBeenCalledWith({
      signal: controller.signal,
      seed: expect.objectContaining({
        kind: MANAGED_RESOURCE_CREATE_SEED_KINDS.ManagedChannelImport,
      }),
    })
    expect(submit).toHaveBeenCalledWith(initialValues, {
      signal: controller.signal,
    })

    const pending = session.submit(draft, { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: "AbortError" })
    const source = new AbortController()
    openCreateEditor.mockImplementationOnce(async () => {
      source.abort()
      throw new Error("editor unavailable")
    })
    await expect(
      session.submit(draft, { beforeDispatchSignal: source.signal }),
    ).rejects.toMatchObject({ failure: { code: "resource_changed" } })
    openCreateEditor.mockRejectedValueOnce(new Error("editor unavailable"))
    await expect(session.submit(draft)).rejects.toThrow("editor unavailable")
    expect(submit).toHaveBeenCalledOnce()
  })
})
