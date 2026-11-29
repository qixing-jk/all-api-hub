import { describe, expect, it } from "vitest"

import { ACCOUNT_LOGIN_PROVIDERS } from "~/constants/accountLogin"
import { SITE_TYPES } from "~/constants/siteType"
import {
  createLoginProviderClaimGuard,
  findLoginProviderConflict,
  getLoginProviderClaim,
  getLoginProviderClaimedByAnother,
  resolveLoginProviderClaims,
  resolveLoginProviderOwners,
} from "~/services/accountLogin/providerClaims"
import { AuthTypeEnum } from "~/types"
import {
  LOGIN_PROVIDER_EVIDENCE_OUTCOMES,
  type LoginProviderEvidenceMap,
} from "~/types/loginProviderEvidence"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

/** Distinguishes "leave the login provider unset" from a real provider value. */
const NO_PROVIDER = Symbol("no-provider")

function agentRouterAccount(
  id: string,
  overrides: {
    provider?: unknown
    automaticExecutionEnabled?: boolean
    disabled?: boolean
    siteUrl?: string
  } = {},
) {
  const {
    provider = ACCOUNT_LOGIN_PROVIDERS.Github,
    automaticExecutionEnabled = true,
    disabled = false,
    siteUrl = "https://agentrouter.org",
  } = overrides

  return buildSiteAccount({
    id,
    site_name: `Account ${id}`,
    site_url: siteUrl,
    site_type: SITE_TYPES.NEW_API,
    authType: AuthTypeEnum.AccessToken,
    disabled,
    checkIn: {
      ...buildCheckInConfig({ automaticExecutionEnabled }),
      ...(provider === NO_PROVIDER
        ? {}
        : { loginCheckIn: { provider: provider as never } }),
    },
  })
}

describe("AgentRouter login provider claims", () => {
  it.each([
    undefined,
    "not a URL",
    "ftp://agentrouter.org",
    "https://user@agentrouter.org",
    "https://:password@agentrouter.org",
  ])(
    "does not establish automatic login claims for an invalid deployment: %s",
    async (siteUrl) => {
      await expect(
        createLoginProviderClaimGuard({ siteUrl }),
      ).resolves.toBeUndefined()
      expect(
        findLoginProviderConflict({
          accounts: [agentRouterAccount("owner")],
          siteUrl,
          checkIn: buildCheckInConfig({
            automaticExecutionEnabled: true,
            loginCheckIn: { provider: "github" },
          }),
        }),
      ).toBeNull()
    },
  )

  it("does not block a manual-only account when another account owns the method", () => {
    const owner = agentRouterAccount("a")
    const manual = agentRouterAccount("b", { automaticExecutionEnabled: false })
    expect(
      getLoginProviderClaimedByAnother(
        manual,
        resolveLoginProviderOwners([owner, manual]),
      ),
    ).toBeNull()
  })

  it("does not reserve Linux DO on another origin in the account editor", () => {
    const owner = agentRouterAccount("owner", { provider: "linuxdo" })
    const target = {
      ...agentRouterAccount("target", { siteUrl: "https://other.example" }),
      login: { methodId: "linuxdo", automaticRecovery: true },
      authType: AuthTypeEnum.Cookie,
    }
    expect(resolveLoginProviderClaims({ accounts: [owner], target })).toEqual(
      [],
    )
  })

  it("reserves a browser OAuth identity for automatic recovery on its origin only", () => {
    const owner = {
      ...agentRouterAccount("owner", { siteUrl: "https://a.example/console" }),
      site_type: SITE_TYPES.SUB2API,
      login: { methodId: "google", automaticRecovery: true },
      authType: AuthTypeEnum.AccessToken,
    }
    const conflict = (siteUrl: string) =>
      findLoginProviderConflict({
        accounts: [owner],
        siteUrl,
        siteType: SITE_TYPES.SUB2API,
        authType: AuthTypeEnum.AccessToken,
        login: owner.login,
      })
    expect(conflict("https://a.example/settings")).toMatchObject({
      provider: "google",
      owner: { id: "owner" },
    })
    expect(conflict("https://b.example")).toBeNull()
    expect(conflict("http://a.example")).toBeNull()
    expect(conflict("https://a.example:444")).toBeNull()
  })

  it("does not block an ordinary check-in because credential recovery conflicts", () => {
    const account = {
      ...agentRouterAccount("b", { siteUrl: "https://sub.example" }),
      site_type: SITE_TYPES.SUB2API,
      login: { methodId: "google", automaticRecovery: true },
    }
    const owners = resolveLoginProviderOwners([
      { ...account, id: "a" },
      account,
    ])
    expect(
      getLoginProviderClaimedByAnother(account, owners, "checkIn"),
    ).toBeNull()
    expect(getLoginProviderClaimedByAnother(account, owners)).toBe("google")
  })

  it("claims the provider of an enabled automatic AgentRouter account", () => {
    expect(
      getLoginProviderClaim(
        agentRouterAccount("a", {
          provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
        }),
      ),
    ).toBe(ACCOUNT_LOGIN_PROVIDERS.LinuxDo)
  })

  it("claims the provider of an enabled automatic mirror account", () => {
    expect(
      getLoginProviderClaim(
        agentRouterAccount("a", {
          siteUrl: "https://ps.air-outer.com",
          provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
        }),
      ),
    ).toBe(ACCOUNT_LOGIN_PROVIDERS.LinuxDo)
  })

  it.each([
    ["a disabled account", { disabled: true }],
    [
      "an account without automatic execution",
      { automaticExecutionEnabled: false },
    ],
    ["an account without a selected provider", { provider: NO_PROVIDER }],
    ["an account with an unknown provider", { provider: "untrusted" }],
    ["another site", { siteUrl: "https://other.example" }],
  ])("does not claim anything for %s", (_case, overrides) => {
    expect(getLoginProviderClaim(agentRouterAccount("a", overrides))).toBeNull()
  })

  it("keeps the lowest account id as the owner of a duplicated claim", () => {
    const owners = resolveLoginProviderOwners([
      agentRouterAccount("b"),
      agentRouterAccount("a"),
      agentRouterAccount("c", {
        provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
      }),
    ])

    expect(owners.get('["https://agentrouter.org","github"]')?.id).toBe("a")
    expect(owners.get('["https://agentrouter.org","linuxdo"]')?.id).toBe("c")
  })

  const evidence = (
    entries: Record<
      string,
      { outcome: "success" | "identity_mismatch"; at: number }
    >,
  ): LoginProviderEvidenceMap =>
    Object.fromEntries(
      Object.entries(entries).map(([id, entry]) => [
        id,
        {
          provider: ACCOUNT_LOGIN_PROVIDERS.Github,
          scope: "https://agentrouter.org",
          identity: "1",
          outcome:
            entry.outcome === "success"
              ? LOGIN_PROVIDER_EVIDENCE_OUTCOMES.Success
              : LOGIN_PROVIDER_EVIDENCE_OUTCOMES.IdentityMismatch,
          at: entry.at,
        },
      ]),
    )

  it("prefers an account the browser identity actually logged in as", () => {
    const owners = resolveLoginProviderOwners(
      // The id tiebreak would otherwise pick "a".
      [agentRouterAccount("a"), agentRouterAccount("b")],
      evidence({ b: { outcome: "success", at: 100 } }),
    )

    expect(owners.get('["https://agentrouter.org","github"]')?.id).toBe("b")
  })

  it("prefers an untried account over one the login rejected", () => {
    const owners = resolveLoginProviderOwners(
      [agentRouterAccount("b"), agentRouterAccount("a")],
      evidence({ a: { outcome: "identity_mismatch", at: 100 } }),
    )

    expect(owners.get('["https://agentrouter.org","github"]')?.id).toBe("b")
  })

  it("prefers the freshest successful login between two proven accounts", () => {
    const owners = resolveLoginProviderOwners(
      [agentRouterAccount("b"), agentRouterAccount("a")],
      evidence({
        a: { outcome: "success", at: 100 },
        b: { outcome: "success", at: 200 },
      }),
    )

    expect(owners.get('["https://agentrouter.org","github"]')?.id).toBe("b")
  })

  it("converges on the working account after a rejected first attempt", () => {
    const accounts = [agentRouterAccount("a"), agentRouterAccount("b")]

    // "a" holds the provider by the id tiebreak, then proves the browser
    // identity is not its own. Ownership must move to "b" so it can be tried.
    const afterRejection = resolveLoginProviderOwners(
      accounts,
      evidence({ a: { outcome: "identity_mismatch", at: 1 } }),
    )
    expect(afterRejection.get('["https://agentrouter.org","github"]')?.id).toBe(
      "b",
    )

    // "b" then proves it does own the identity, so ownership stays put.
    const afterSuccess = resolveLoginProviderOwners(
      accounts,
      evidence({
        a: { outcome: "identity_mismatch", at: 1 },
        b: { outcome: "success", at: 2 },
      }),
    )
    expect(afterSuccess.get('["https://agentrouter.org","github"]')?.id).toBe(
      "b",
    )
  })

  it("ignores evidence for a provider the account no longer claims", () => {
    const owners = resolveLoginProviderOwners(
      [agentRouterAccount("a"), agentRouterAccount("b")],
      {
        b: {
          provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
          scope: "https://agentrouter.org",
          identity: "1",
          outcome: LOGIN_PROVIDER_EVIDENCE_OUTCOMES.Success,
          at: 100,
        },
      },
    )

    expect(owners.get('["https://agentrouter.org","github"]')?.id).toBe("a")
  })

  it("ignores a successful login observed for a different deployment", () => {
    const owners = resolveLoginProviderOwners(
      [agentRouterAccount("a"), agentRouterAccount("b")],
      {
        b: {
          provider: "github",
          scope: "https://other.example",
          identity: "1",
          outcome: "success",
          at: 100,
        },
      },
    )
    expect(owners.get('["https://agentrouter.org","github"]')?.id).toBe("a")
  })

  it.each([
    { scope: "https://agentrouter.org", identity: "different-user" },
    {},
  ])("ignores evidence without the current target identity: %j", (scope) => {
    const owners = resolveLoginProviderOwners(
      [agentRouterAccount("a"), agentRouterAccount("b")],
      {
        b: {
          provider: "github",
          outcome: "success",
          at: 100,
          ...scope,
        } as LoginProviderEvidenceMap[string],
      },
    )
    expect(owners.get('["https://agentrouter.org","github"]')?.id).toBe("a")
  })

  it("shares claims across verified mirrors but not similar hostnames", () => {
    const accounts = [agentRouterAccount("a", { provider: "linuxdo" })]
    expect(
      resolveLoginProviderClaims({
        accounts,
        target: agentRouterAccount("b", {
          siteUrl: "https://ps.air-outer.com",
        }),
      }),
    ).toMatchObject([{ provider: "linuxdo", owner: { id: "a" } }])
    expect(
      resolveLoginProviderClaims({
        accounts,
        target: agentRouterAccount("b", {
          siteUrl: "https://agentrouter.org.evil.example",
        }),
      }),
    ).toEqual([])
  })

  it("promotes the next claim when the owner stops claiming", () => {
    const owners = resolveLoginProviderOwners([
      agentRouterAccount("a", { disabled: true }),
      agentRouterAccount("b"),
      agentRouterAccount("c"),
    ])

    expect(owners.get('["https://agentrouter.org","github"]')?.id).toBe("b")
  })

  it("names the owner only for the account that does not hold the claim", () => {
    const owner = agentRouterAccount("a")
    const duplicate = agentRouterAccount("b")
    const owners = resolveLoginProviderOwners([owner, duplicate])

    expect(getLoginProviderClaimedByAnother(owner, owners)).toBeNull()
    expect(getLoginProviderClaimedByAnother(duplicate, owners)).toBe(
      ACCOUNT_LOGIN_PROVIDERS.Github,
    )
  })

  it.each([
    ["ownership was not resolved", undefined],
    ["the provider has no owner", new Map()],
  ])("keeps an account unblocked when %s", (_case, owners) => {
    expect(
      getLoginProviderClaimedByAnother(
        agentRouterAccount("a"),
        owners as never,
      ),
    ).toBeNull()
  })

  it("reports a conflict only for the account that does not own the claim", () => {
    const accounts = [agentRouterAccount("a"), agentRouterAccount("b")]
    const claimedGithub = buildCheckInConfig({
      automaticExecutionEnabled: true,
      loginCheckIn: { provider: ACCOUNT_LOGIN_PROVIDERS.Github },
    })

    expect(
      findLoginProviderConflict({
        accounts,
        siteUrl: "https://agentrouter.org",
        checkIn: claimedGithub,
      }),
    ).toMatchObject({ provider: ACCOUNT_LOGIN_PROVIDERS.Github })

    expect(
      findLoginProviderConflict({
        accounts,
        siteUrl: "https://agentrouter.org",
        checkIn: claimedGithub,
        accountId: "a",
      }),
    ).toBeNull()
  })

  it.each([
    [
      "another site",
      {
        siteUrl: "https://other.example",
        checkIn: buildCheckInConfig({
          loginCheckIn: { provider: ACCOUNT_LOGIN_PROVIDERS.Github },
        }),
      },
    ],
    [
      "a config without automatic execution",
      {
        siteUrl: "https://agentrouter.org",
        checkIn: buildCheckInConfig({
          automaticExecutionEnabled: false,
          loginCheckIn: { provider: ACCOUNT_LOGIN_PROVIDERS.Github },
        }),
      },
    ],
    [
      "a config without a provider",
      {
        siteUrl: "https://agentrouter.org",
        checkIn: buildCheckInConfig({ automaticExecutionEnabled: true }),
      },
    ],
  ])("does not report a conflict for %s", (_case, input) => {
    expect(
      findLoginProviderConflict({
        accounts: [agentRouterAccount("a")],
        ...input,
      }),
    ).toBeNull()
  })

  it("keeps the editing account out of its own claimed provider list", () => {
    const accounts = [
      agentRouterAccount("a"),
      agentRouterAccount("b", {
        provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
      }),
    ]

    expect(
      resolveLoginProviderClaims({
        accounts,
        target: agentRouterAccount("a"),
        accountId: "a",
      }),
    ).toEqual([
      {
        provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
        providerLabel: "Linux DO",
        owner: { id: "b", site_name: "Account b" },
      },
    ])
  })

  it("names the account that currently holds the claim in the settings UI", () => {
    const accounts = [agentRouterAccount("a"), agentRouterAccount("b")]

    // Before any login attempt the id tiebreak holds the claim.
    expect(
      resolveLoginProviderClaims({
        accounts,
        target: agentRouterAccount("a"),
        accountId: "a",
      }),
    ).toEqual([])

    // Once "b" is the one the browser identity logged in as, editing "a"
    // reports "b" as the holder.
    expect(
      resolveLoginProviderClaims({
        target: agentRouterAccount("a"),
        accounts,
        accountId: "a",
        evidence: evidence({ b: { outcome: "success", at: 100 } }),
      }),
    ).toEqual([
      {
        provider: ACCOUNT_LOGIN_PROVIDERS.Github,
        providerLabel: "GitHub",
        owner: { id: "b", site_name: "Account b" },
      },
    ])
  })
})
