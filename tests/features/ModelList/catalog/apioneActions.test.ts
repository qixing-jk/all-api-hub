import { expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { createAccountSource } from "~/features/ModelList/catalog/modelManagementSources"
import { prepareModelListSource } from "~/features/ModelList/catalog/sourcePreparation"
import { buildApioneCatalog } from "~/services/apiAdapters/apione/modelCatalog"
import { parseSquare } from "~/services/apiService/apione/catalog"
import { createModelPricingCacheKey } from "~/services/modelCatalog/loader"
import {
  API_VERIFICATION_PROBE_IDS,
  getProbesForModality,
  MODELS_ONLY,
  resolveModelTestModality,
} from "~/services/verification/aiApiVerification"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { buildModelListAccountFixture } from "~~/tests/test-utils/modelListSource"

const account = buildModelListAccountFixture(SITE_TYPES.APIONE)

function prepare(
  items: { id: string; family?: string; available?: boolean }[],
) {
  return prepareModelListSource({
    source: createAccountSource(account),
    pricing: buildApioneCatalog(parseSquare({ items })),
  }).items
}

it("retires cached APIONE catalogs that suppressed every account action", () => {
  expect(createModelPricingCacheKey(account)).not.toBe(
    [
      account.id,
      account.baseUrl,
      account.userId,
      account.siteType,
      account.authType,
    ].join("|"),
  )
})

it("keeps account actions on the public square without claiming key-level access", () => {
  const rows = prepare([
    { id: "deepseek-v4-flash", family: "openai_compatible", available: true },
    { id: "offline", available: false },
  ])
  for (const { source } of rows) {
    expect(source.capabilities).toMatchObject({
      supportsTokenCompatibility: true,
      supportsCredentialVerification: true,
      supportsBatchCredentialVerification: true,
      supportsCliVerification: true,
      supportsRuntimeModelList: false,
    })
  }
})

it("routes image checks by family and keeps text client shortcuts off media rows", () => {
  const rows = prepare([
    { id: "doubao-seedream-3-0-t2i-250415", family: "image" },
    { id: "chat", family: "gpt" },
  ])
  const image = atIndex(rows, 0)
  const chat = atIndex(rows, 1)
  expect(image.source.capabilities).toMatchObject({
    supportsTokenCompatibility: true,
    supportsCredentialVerification: true,
    supportsBatchCredentialVerification: true,
    supportsCliVerification: false,
  })
  expect(chat.source.capabilities.supportsCliVerification).toBe(true)
  const modality = resolveModelTestModality({
    modelId: image.model.model_name,
    supportedEndpointTypes: image.model.supported_endpoint_types,
  })
  expect(getProbesForModality(modality).map((probe) => probe.id)).toEqual([
    API_VERIFICATION_PROBE_IDS.Models,
    API_VERIFICATION_PROBE_IDS.ImageGeneration,
  ])
})

it.each([
  ["audio", "gemini-3.1-flash-tts-preview"],
  ["video", "MiniMax-H3"],
])(
  "keeps %s key discovery without offering incompatible generation or CLI requests",
  (family, id) => {
    const row = atIndex(prepare([{ id, family }]), 0)
    expect(row.source.capabilities).toMatchObject({
      supportsTokenCompatibility: true,
      supportsCredentialVerification: true,
      supportsBatchCredentialVerification: false,
      supportsCliVerification: false,
      modelsOnly: true,
    })
    expect(getProbesForModality(MODELS_ONLY)).toEqual([
      { id: API_VERIFICATION_PROBE_IDS.Models, requiresModelId: false },
    ])
  },
)
