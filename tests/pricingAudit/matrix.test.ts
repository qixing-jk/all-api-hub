import { expect, it } from "vitest"

import {
  ACCOUNT_SITE_TYPES,
  MANAGED_SITE_TYPES,
  SITE_TYPES,
} from "~/constants/siteType"
import { auditPackets } from "~/features/DevPanel/auditPackets"
import { auditModelCardSamples } from "~/features/DevPanel/modelCardAudit"
import { mixedSamples } from "~/features/DevPanel/modelCardScenarios"
import {
  ACCOUNT_SITE_ADAPTER_FAMILIES as families,
  getAccountSiteDefinition,
} from "~/services/accountSiteDefinitions"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import {
  resolveModelListAccountSourceReadiness,
  MODEL_LIST_ACCOUNT_SOURCE_ROUTES as routes,
} from "~/services/modelList/accountSources/readiness"
import {
  AUDIT_SOURCES,
  AUDIT_STATUS,
} from "~/services/modelPricing/audit/report"
import { pricingEndpoints } from "~/services/modelPricing/audit/wire"

import { projections } from "./registry"
import { replayPricing } from "./replay"

it("accounts for every supported route and every required raw dependency", () => {
  const rows = auditModelCardSamples(mixedSamples)
  const scans = rows.filter((row) => row.code === AUDIT_STATUS.Scanned)
  const bySite = (site: string) =>
    scans.filter((row) => row.site === site).map((row) => row.source)
  expect(bySite(SITE_TYPES.SUB2API)).toEqual(
    expect.arrayContaining([
      "model-plaza",
      "channels",
      "group-rates",
      "available-groups",
      "litellm",
    ]),
  )
  expect(bySite(SITE_TYPES.AIHUBMIX)).toEqual(
    expect.arrayContaining(["catalog", "website"]),
  )
  expect(bySite(SITE_TYPES.OPENROUTER)).toEqual(
    expect.arrayContaining(["public", "personalized", "public-fallback"]),
  )
  const counts = new Map<string, number>()
  const shared: string[] = []
  const providers: string[] = []
  for (const siteType of ACCOUNT_SITE_TYPES) {
    const { route } = resolveModelListAccountSourceReadiness({ siteType })
    const family = getAccountSiteDefinition(siteType)?.adapterFamily
    if (route === routes.ProviderCatalog) providers.push(siteType)
    if (
      family === families.NewApiFamily ||
      family === families.ShellApiFamily
    ) {
      expect(route).toBe(routes.DirectPricing)
      shared.push(siteType)
    }
    counts.set(route, (counts.get(route) ?? 0) + 1)
    if (route === routes.Unsupported)
      expect([
        SITE_TYPES.VO_API_V2,
        SITE_TYPES.NOFXONE,
        SITE_TYPES.WORKBUDDY,
      ]).toContain(siteType)
    else if (
      route === routes.TokenScopedRuntimeCatalog ||
      siteType === SITE_TYPES.ROUTERPARK
    )
      expect(rows).toContainEqual(
        expect.objectContaining({ site: siteType, code: "no-pricing" }),
      )
    else expect(bySite(siteType).length, siteType).toBeGreaterThan(0)
  }
  expect(shared).toHaveLength(18)
  expect(new Set(providers)).toEqual(
    new Set([
      SITE_TYPES.KIMI,
      SITE_TYPES.KIMI_GLOBAL,
      SITE_TYPES.MIDCODE,
      SITE_TYPES.OPENROUTER,
      SITE_TYPES.NANOGPT,
      SITE_TYPES.GPTGOD,
      SITE_TYPES.REQUESTY,
      SITE_TYPES.TRUSTED_ROUTER,
    ]),
  )
  expect(Object.fromEntries(counts)).toEqual({
    [routes.DirectPricing]: 41,
    [routes.ProviderCatalog]: 8,
    [routes.TokenScopedRuntimeCatalog]: 2,
    [routes.Unsupported]: 3,
  })
  expect(
    MANAGED_SITE_TYPES.filter(
      (site) => !ACCOUNT_SITE_TYPES.some((s) => s === site),
    ),
  ).toHaveLength(7)
})

it("requires an exercised packet for every registered wire source, including alternate account scopes", async () => {
  const rows = await replayPricing()
  for (const site of ACCOUNT_SITE_TYPES) {
    const sources = new Set(pricingEndpoints(site).map(([, source]) => source))
    if (site === SITE_TYPES.SUB2API) sources.add(AUDIT_SOURCES.LiteLLM)
    if (site === SITE_TYPES.OPENROUTER)
      sources.add(AUDIT_SOURCES.PublicFallback)
    const packets = rows.filter(
      (row) => row.site === site && row.code === AUDIT_STATUS.Scanned,
    )
    expect(new Set(packets.map((row) => row.source)), site).toEqual(sources)
    const provider = getSiteTypeCapabilities(site).account?.providerModelCatalog
    if (provider?.personalized && !sources.has(AUDIT_SOURCES.Markdown))
      expect(sources.has(AUDIT_SOURCES.Personalized), site).toBe(true)
    for (const source of sources) {
      if (site === SITE_TYPES.DAHL) continue // Fixed 1:1 token quota, no native rates.
      if (site === SITE_TYPES.BANANAROUTER && source === AUDIT_SOURCES.Models) {
        expect(
          rows.some(
            (row) => row.site === site && row.reason === "provider-reference",
          ),
        ).toBe(true)
        continue
      }
      expect(
        rows.some(
          (row) =>
            row.site === site &&
            row.source === source &&
            row.reason?.startsWith("changed-"),
        ),
        site + "/" + source,
      ).toBe(true)
    }
  }
})

it("reports explicit exclusions and the fixed Dahl quota", async () => {
  const rows = await replayPricing()
  for (const site of [
    SITE_TYPES.VO_API_V2,
    SITE_TYPES.NOFXONE,
    SITE_TYPES.WORKBUDDY,
  ]) {
    expect(rows).toContainEqual(
      expect.objectContaining({
        site,
        code: "no-pricing",
        reason: "unsupported",
      }),
    )
  }
  expect(rows.filter((row) => row.reason === "management-only")).toHaveLength(7)
  const dahl = await projections.dahl(auditPackets.dahl, AUDIT_SOURCES.Catalog)
  expect(dahl.data[0]?.quotaPricing?.rates).toMatchObject({
    input: { amount: 1, per: 1 },
    output: { amount: 1, per: 1 },
  })
})
