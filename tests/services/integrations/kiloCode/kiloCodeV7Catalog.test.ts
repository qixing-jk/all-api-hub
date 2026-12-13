import { describe, expect, it } from "vitest"

import {
  KILO_CODE_PROVIDER_PROTOCOLS,
  normalizeKiloCodeModelIds,
  prepareKiloCodeV7Catalog,
  type KiloCodeV7ProviderSelection,
} from "~/services/integrations/kiloCode/kiloCodeV7Catalog"

const baseSelection: KiloCodeV7ProviderSelection = {
  selectionId: "account-a:7",
  accountId: "account-a",
  siteName: "Example",
  baseUrl: "https://api.example.invalid",
  tokenId: 7,
  tokenName: "Default",
  tokenKey: "example-key",
  providerName: "Example - Default",
  discoveredModelIds: ["model-b", " model-a ", "model-b", ""],
}

describe("prepareKiloCodeV7Catalog", () => {
  it("reserves existing names before numbering providers with matching host labels", () => {
    const selections = [
      ["a", "Shared"],
      ["b", "Shared"],
      ["c", "Shared (a.invalid)"],
      ["d", "Shared (a.invalid) #1"],
    ].map(([host, providerName], index) => ({
      ...baseSelection,
      accountId: String(index),
      selectionId: String(index),
      providerName,
      baseUrl: "https://" + host + ".invalid",
    }))
    const labels = (items: typeof selections) =>
      Object.fromEntries(
        prepareKiloCodeV7Catalog(items).providers.map((p) => [
          p.selectionId,
          p.providerName,
        ]),
      )
    const names = labels(selections)
    expect(new Set(Object.values(names)).size).toBe(4)
    expect(names["3"]).toBe("Shared (a.invalid) #1")
    expect(labels([...selections].reverse())).toEqual(names)
  })

  it("prepares model choices before a native credential is resolved", () => {
    const catalog = prepareKiloCodeV7Catalog([
      {
        accountId: "account",
        siteName: "Native account",
        baseUrl: "https://api.example.invalid",
        tokenId: "workspace:key",
        tokenName: "Native key",
        tokenKey: "",
        selectionId: "scoped-native-key",
        discoveredModelIds: ["model-a"],
      },
    ])
    expect(catalog.providers[0]).toMatchObject({
      selectionId: "scoped-native-key",
      modelIds: ["model-a"],
      tokenKey: "",
    })
  })
  it("prepares a readable provider with a normalized multi-model catalog", () => {
    const result = prepareKiloCodeV7Catalog([baseSelection])

    expect(result.providers).toEqual([
      expect.objectContaining({
        selectionId: "account-a:7",
        providerName: "Example - Default",
        providerId: "example-default-f92fc95e",
        baseURL: "https://api.example.invalid/v1",
        tokenKey: "example-key",
        modelIds: ["model-a", "model-b"],
      }),
    ])
    expect(result.providerCount).toBe(1)
    expect(result.modelCount).toBe(2)
  })

  it("unions a manual model with discovered models until it is cleared", () => {
    const result = prepareKiloCodeV7Catalog([
      { ...baseSelection, manualModelId: " custom/model " },
    ])

    expect(result.providers[0]?.modelIds).toEqual([
      "custom/model",
      "model-a",
      "model-b",
    ])
  })

  it("uses code-point order instead of locale-sensitive ordering", () => {
    const result = prepareKiloCodeV7Catalog([
      {
        ...baseSelection,
        discoveredModelIds: ["ä-model", "Z-model", "a-model", "A-model"],
      },
    ])

    expect(result.providers[0]?.modelIds).toEqual([
      "A-model",
      "Z-model",
      "a-model",
      "ä-model",
    ])
  })

  it("orders astral model IDs by Unicode code point", () => {
    expect(
      normalizeKiloCodeModelIds([
        "\u{1f600}-model",
        "z-model",
        "\u{10000}-model",
      ]),
    ).toEqual(["z-model", "\u{10000}-model", "\u{1f600}-model"])
  })

  it("orders a model ID before a longer ID with the same prefix", () => {
    expect(normalizeKiloCodeModelIds(["model-a", "model"])).toEqual([
      "model",
      "model-a",
    ])
  })

  it("uses a settings-safe fallback when the provider label cannot be slugified", () => {
    const result = prepareKiloCodeV7Catalog([
      {
        ...baseSelection,
        siteName: "示例",
        tokenName: "默认",
        providerName: undefined,
      },
    ])

    expect(result.providers[0]?.providerId).toMatch(/^provider-[a-f0-9]{8}$/)
  })

  it("disambiguates duplicate display names without merging credentials", () => {
    const result = prepareKiloCodeV7Catalog([
      baseSelection,
      {
        ...baseSelection,
        selectionId: "account-b:8",
        accountId: "account-b",
        baseUrl: "https://second.example.invalid",
        tokenId: 8,
        tokenKey: "second-example-key",
      },
    ])

    expect(result.providers.map((provider) => provider.providerName)).toEqual([
      "Example - Default (api.example.invalid)",
      "Example - Default (second.example.invalid)",
    ])
    expect(
      new Set(result.providers.map((provider) => provider.providerId)),
    ).toHaveLength(2)
    expect(result.providers.map((provider) => provider.tokenKey)).toEqual([
      "example-key",
      "second-example-key",
    ])
  })

  it("keeps the current provider ID stable across secret and catalog changes", () => {
    const first = prepareKiloCodeV7Catalog([baseSelection])
    const second = prepareKiloCodeV7Catalog([
      {
        ...baseSelection,
        tokenKey: "rotated-example-key",
        discoveredModelIds: ["different-model"],
      },
    ])

    expect(second.providers[0]?.providerId).toBe(first.providers[0]?.providerId)
  })

  it("defaults missing protocols to OpenAI Compatible", () => {
    const result = prepareKiloCodeV7Catalog([baseSelection])

    expect(result.providers[0]?.protocol).toBe(
      KILO_CODE_PROVIDER_PROTOCOLS.OpenAICompatible,
    )
  })

  it.each([
    KILO_CODE_PROVIDER_PROTOCOLS.OpenAICompatible,
    KILO_CODE_PROVIDER_PROTOCOLS.OpenAIResponses,
    KILO_CODE_PROVIDER_PROTOCOLS.AnthropicMessages,
  ])("preserves the selected %s protocol", (protocol) => {
    const result = prepareKiloCodeV7Catalog([{ ...baseSelection, protocol }])

    expect(result.providers[0]?.protocol).toBe(protocol)
  })

  it("keeps the provider ID stable when only its protocol changes", () => {
    const first = prepareKiloCodeV7Catalog([
      {
        ...baseSelection,
        protocol: KILO_CODE_PROVIDER_PROTOCOLS.OpenAICompatible,
      },
    ])
    const second = prepareKiloCodeV7Catalog([
      {
        ...baseSelection,
        protocol: KILO_CODE_PROVIDER_PROTOCOLS.AnthropicMessages,
      },
    ])

    expect(second.providers[0]?.providerId).toBe(first.providers[0]?.providerId)
  })

  it("keeps the provider ID stable when only its display name changes", () => {
    const first = prepareKiloCodeV7Catalog([baseSelection])
    const second = prepareKiloCodeV7Catalog([
      { ...baseSelection, providerName: "Renamed Provider" },
    ])

    expect(second.providers[0]?.providerId).toBe(first.providers[0]?.providerId)
  })

  it("uses stable ordinals when duplicate display names share a host", () => {
    const result = prepareKiloCodeV7Catalog([
      { ...baseSelection, baseUrl: "https://api.example.invalid/z" },
      {
        ...baseSelection,
        selectionId: "account-b:8",
        accountId: "account-b",
        baseUrl: "https://api.example.invalid/a",
        tokenId: 8,
      },
    ])

    expect(result.providers.map((provider) => provider.providerName)).toEqual([
      "Example - Default (api.example.invalid) #2",
      "Example - Default (api.example.invalid) #1",
    ])
  })

  it("preserves provider input order", () => {
    const result = prepareKiloCodeV7Catalog([
      {
        ...baseSelection,
        selectionId: "account-b:8",
        accountId: "account-b",
        providerName: "Second Input",
        tokenId: 8,
      },
      { ...baseSelection, providerName: "First Input" },
    ])

    expect(result.providers.map((provider) => provider.selectionId)).toEqual([
      "account-b:8",
      "account-a:7",
    ])
  })

  it("rejects duplicate opaque selection IDs", () => {
    expect(() =>
      prepareKiloCodeV7Catalog([
        baseSelection,
        { ...baseSelection, accountId: "account-b" },
      ]),
    ).toThrow("Kilo Code selection IDs must be unique")
  })

  it.each([
    [
      "invalid base URLs",
      { baseUrl: "not-a-url" },
      "Base URL must be a valid HTTP or HTTPS URL",
    ],
    [
      "non-HTTP base URLs",
      { baseUrl: "ftp://api.example.invalid" },
      "Base URL must be a valid HTTP or HTTPS URL",
    ],
    [
      "empty model catalogs",
      { discoveredModelIds: ["", "  "] },
      "Select at least one model for each provider",
    ],
    [
      "unsupported protocols",
      { protocol: "unsupported-protocol" },
      "Kilo Code provider protocol is unsupported",
    ],
  ])("rejects %s", (_name, overrides, message) => {
    expect(() =>
      prepareKiloCodeV7Catalog([
        {
          ...baseSelection,
          ...(overrides as Partial<KiloCodeV7ProviderSelection>),
        },
      ]),
    ).toThrow(message)
  })

  it("rejects duplicate generated provider IDs", () => {
    expect(() =>
      prepareKiloCodeV7Catalog([
        baseSelection,
        {
          ...baseSelection,
          selectionId: "alternate-selection",
        },
      ]),
    ).toThrow("Kilo Code provider IDs must be unique")
  })
})
