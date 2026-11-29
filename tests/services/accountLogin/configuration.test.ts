import { beforeEach, describe, expect, it, vi } from "vitest"

import { ACCOUNT_LOGIN_METHODS } from "~/constants/accountLogin"
import { SITE_TYPES } from "~/constants/siteType"
import { accountLoginConfiguration } from "~/services/accountLogin/configuration"
import { createLoginProviderClaimGuard } from "~/services/accountLogin/providerClaims"
import { loginProviderEvidence } from "~/services/accountLogin/providerEvidence"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import {
  createDefaultAccountStorageConfig,
  normalizeSiteAccount,
} from "~/services/accounts/editing/accountDefaults"
import { LOGIN_PROVIDER_EVIDENCE_STORAGE_KEYS } from "~/services/core/storageKeys"
import { AuthTypeEnum, type SiteAccount } from "~/types"

const storage = vi.hoisted(() => ({
  value: undefined as unknown,
  evidence: undefined as unknown,
  failRead: false,
}))
vi.mock("@plasmohq/storage", () => ({
  Storage: class {
    async get(key: string) {
      if (storage.failRead) throw new Error("read failed")
      return key === "site_accounts"
        ? structuredClone(storage.value)
        : key === LOGIN_PROVIDER_EVIDENCE_STORAGE_KEYS.EVIDENCE
          ? structuredClone(storage.evidence)
          : undefined
    }
    async set(key: string, value: unknown) {
      if (key === "site_accounts") storage.value = structuredClone(value)
      else if (key === LOGIN_PROVIDER_EVIDENCE_STORAGE_KEYS.EVIDENCE)
        storage.evidence = structuredClone(value)
    }
  },
}))

const account = normalizeSiteAccount({
  id: "a",
  site_url: "https://gateway.example",
  site_type: SITE_TYPES.NEW_API,
  account_info: { id: "17" },
} as SiteAccount)

describe("per-account login configuration", () => {
  it.each(["17", "18"])(
    "ranks an identity update to %s using evidence for the candidate",
    async (identity) => {
      const first = {
        ...account,
        site_type: SITE_TYPES.SUB2API,
        authType: AuthTypeEnum.AccessToken,
        login: { methodId: "google", automaticRecovery: true },
      }
      const proven = { ...first, id: "b" }
      storage.value = {
        ...createDefaultAccountStorageConfig(),
        accounts: [first, proven],
      }
      await loginProviderEvidence.record({
        accountId: proven.id,
        provider: "google",
        scope: proven.site_url,
        identity: "17",
        outcome: "success",
      })
      const before = await accountConfigStore.read()
      const guard = await createLoginProviderClaimGuard({
        siteUrl: proven.site_url,
      })
      const update = accountConfigStore.mutateAccount(
        proven.id,
        (stored) => ({
          nextAccount: {
            ...stored,
            account_info: { ...stored.account_info, id: identity },
          },
          result: undefined,
          changed: true,
        }),
        { guard },
      )
      if (identity === "17") {
        await expect(update).resolves.toBeUndefined()
        expect((await accountConfigStore.read()).accounts).toEqual(
          before.accounts,
        )
      } else {
        await expect(update).rejects.toMatchObject({
          name: "LoginProviderClaimConflictError",
        })
        expect(await accountConfigStore.read()).toEqual(before)
      }
    },
  )

  it("permits the same OAuth method across origins and rejects conflicting automatic recovery atomically", async () => {
    const first = {
      ...account,
      id: "b",
      site_type: SITE_TYPES.SUB2API,
      authType: AuthTypeEnum.AccessToken,
    }
    const sameOrigin = { ...first, id: "a" }
    const otherOrigin = { ...first, id: "c", site_url: "https://other.example" }
    storage.value = {
      ...createDefaultAccountStorageConfig(),
      accounts: [first, sameOrigin, otherOrigin],
    }
    const login = { methodId: "google", automaticRecovery: true }
    await accountLoginConfiguration.configure(first, login)
    await accountLoginConfiguration.configure(otherOrigin, login)
    await expect(
      accountLoginConfiguration.configure(sameOrigin, login),
    ).rejects.toMatchObject({ name: "LoginProviderClaimConflictError" })
    expect(await accountLoginConfiguration.read(sameOrigin)).toBeNull()
    expect(await accountLoginConfiguration.read(otherOrigin)).toEqual(login)
    await accountLoginConfiguration.configure(sameOrigin, {
      ...login,
      automaticRecovery: false,
    })
    expect(await accountLoginConfiguration.read(sameOrigin)).toEqual({
      ...login,
      automaticRecovery: false,
    })
  })
  it("persists explicit automatic recovery permission with the account login", async () => {
    await accountLoginConfiguration.configure(account, {
      methodId: "github",
      automaticRecovery: true,
    })
    expect(await accountLoginConfiguration.read(account)).toEqual({
      methodId: "github",
      automaticRecovery: true,
    })
  })
  it("rejects a method not implemented by the target adapter without writing", async () => {
    const before = structuredClone(storage.value)
    await expect(
      accountLoginConfiguration.configure(account, { methodId: "company-sso" }),
    ).rejects.toThrow("Invalid account login configuration")
    expect(storage.value).toEqual(before)
  })
  beforeEach(() => {
    storage.value = {
      ...createDefaultAccountStorageConfig(),
      accounts: [account, { ...account, id: "b" }],
    }
    storage.failRead = false
    storage.evidence = undefined
  })

  it("saves and reads account-owned password credentials, and explicitly clears login", async () => {
    await accountLoginConfiguration.configure(account, {
      methodId: ACCOUNT_LOGIN_METHODS.Password,
      credentials: { username: " alice ", password: " secret " },
    })
    expect(await accountLoginConfiguration.read(account)).toEqual({
      methodId: ACCOUNT_LOGIN_METHODS.Password,
      credentials: { username: "alice", password: " secret " },
    })
    const config = storage.value as { accounts: SiteAccount[] }
    expect(config.accounts[0]).toMatchObject({
      login: {
        methodId: ACCOUNT_LOGIN_METHODS.Password,
        credentials: { username: "alice", password: " secret " },
      },
    })
    expect(config.accounts[0]).not.toHaveProperty("passwordAuth")
    expect(config.accounts[0]?.checkIn).not.toHaveProperty("loginCheckIn")
    expect(config.accounts[1]).toMatchObject({ ...account, id: "b" })
    expect(config.accounts[1]?.passwordAuth).toBeUndefined()
    await accountLoginConfiguration.configure(account, null)
    expect(await accountLoginConfiguration.read(account)).toBeNull()
    expect(JSON.stringify(storage.value)).not.toContain("secret")
  })

  it("does not rebind credentials from an outdated account identity", async () => {
    await expect(
      accountLoginConfiguration.configure(
        { ...account, site_url: "https://other.example" },
        {
          methodId: ACCOUNT_LOGIN_METHODS.Password,
          credentials: { username: "alice", password: "secret" },
        },
      ),
    ).rejects.toThrow()
    expect(JSON.stringify(storage.value)).not.toContain("secret")
  })

  it.each([
    { methodId: ACCOUNT_LOGIN_METHODS.Password },
    {
      methodId: ACCOUNT_LOGIN_METHODS.Password,
      credentials: { username: "alice", password: "" },
    },
    { methodId: "   " },
  ])(
    "rejects invalid login configuration before writing: %j",
    async (value) => {
      const before = structuredClone(storage.value)
      await expect(
        accountLoginConfiguration.configure(account, value as any),
      ).rejects.toThrow("Invalid account login configuration")
      expect(storage.value).toEqual(before)
    },
  )

  it("never writes over unknown storage after a failed read", async () => {
    const before = structuredClone(storage.value)
    storage.failRead = true
    await expect(
      accountLoginConfiguration.configure(account, {
        methodId: ACCOUNT_LOGIN_METHODS.Password,
        credentials: { username: "alice", password: "secret" },
      }),
    ).rejects.toThrow()
    expect(storage.value).toEqual(before)
  })

  it("preserves the existing cross-account OAuth claim guard while allowing independent password accounts", async () => {
    const first = { ...account, site_url: "https://agentrouter.org" }
    const second = { ...first, id: "b" }
    storage.value = {
      ...createDefaultAccountStorageConfig(),
      accounts: [first, second],
    }
    for (const target of [first, second])
      await accountLoginConfiguration.configure(target, {
        methodId: ACCOUNT_LOGIN_METHODS.Password,
        credentials: { username: target.id, password: "secret" },
      })
    await accountLoginConfiguration.configure(first, { methodId: "github" })
    await expect(
      accountLoginConfiguration.configure(second, { methodId: "github" }),
    ).rejects.toThrow()
    expect(await accountLoginConfiguration.read(second)).toEqual({
      methodId: ACCOUNT_LOGIN_METHODS.Password,
      credentials: { username: "b", password: "secret" },
    })
  })
})
