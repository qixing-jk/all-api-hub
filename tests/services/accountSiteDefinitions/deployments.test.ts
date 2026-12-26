import { describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  ANYROUTER_CONSOLE,
  DEPLOYMENT_HOME_PATHS,
  isAnyRouterAccountMigration,
} from "~/services/accountSiteDefinitions/deployments"

describe("deployment home paths", () => {
  it("registers the CubeAI dashboard for its console root only", () => {
    expect(DEPLOYMENT_HOME_PATHS.get("https://c.icooku.com")).toBe("/dashboard")
    expect(DEPLOYMENT_HOME_PATHS.has("https://cubeai.chat")).toBe(false)
    expect(DEPLOYMENT_HOME_PATHS.has("https://icooku.com")).toBe(false)
  })
})

describe("AnyRouter account migration deployment", () => {
  it("identifies the verified legacy-to-New-API migration", () => {
    expect(
      isAnyRouterAccountMigration(
        SITE_TYPES.ANYROUTER,
        SITE_TYPES.NEW_API,
        ANYROUTER_CONSOLE.origin,
      ),
    ).toBe(true)
  })

  it.each([
    {
      sourceSiteType: SITE_TYPES.NEW_API,
      targetSiteType: SITE_TYPES.OPENROUTER,
      url: ANYROUTER_CONSOLE.origin,
    },
    {
      sourceSiteType: SITE_TYPES.ANYROUTER,
      targetSiteType: SITE_TYPES.NEW_API,
      url: "https://other.example",
    },
  ])(
    "does not classify unrelated account edits as migration",
    ({ sourceSiteType, targetSiteType, url }) => {
      expect(
        isAnyRouterAccountMigration(sourceSiteType, targetSiteType, url),
      ).toBe(false)
    },
  )
})
