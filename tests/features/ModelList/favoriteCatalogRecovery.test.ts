import { describe, expect, it, vi } from "vitest"

import type { AccountFallbackControls } from "~/features/ModelList/catalog/modelDataTypes"
import { PRIMARY_SOURCE_KINDS } from "~/features/ModelList/presentation/FallbackKeys"
import { getFavoriteCatalogRecovery } from "~/features/ModelList/workbench/favoriteCatalogRecovery"
import { testI18n } from "~~/tests/test-utils/i18n"

function fallback(
  overrides: Partial<AccountFallbackControls> = {},
): AccountFallbackControls {
  return {
    isAvailable: true,
    isActive: false,
    hasLoadedRuntimeKeys: true,
    runtimeKeys: [
      { id: "key-one", label: "Key One" },
      { id: "key-two", label: "Key Two" },
    ],
    selectedRuntimeKeyId: null,
    loadCatalog: vi.fn(),
    retryPrimary: vi.fn(),
    ...overrides,
  } as unknown as AccountFallbackControls
}

describe("getFavoriteCatalogRecovery", () => {
  it("omits a primary retry for an inactive account source without a failed key", () => {
    const result = getFavoriteCatalogRecovery({
      t: testI18n.getFixedT("en", "modelList"),
      accountFallback: fallback(),
      primarySource: { kind: PRIMARY_SOURCE_KINDS.Account, label: "Account" },
      hasModelData: false,
      hasRetainedError: false,
      needsLogin: false,
      isAllAccountsScope: false,
    })
    expect(result.getRecovery()).toBeUndefined()
  })

  it("offers the primary plaza retry without inventing a failed key", () => {
    const accountFallback = fallback()
    const result = getFavoriteCatalogRecovery({
      t: testI18n.getFixedT("en", "modelList"),
      accountFallback,
      primarySource: { kind: PRIMARY_SOURCE_KINDS.Plaza, label: "Plaza" },
      hasModelData: false,
      hasRetainedError: false,
      needsLogin: false,
      isAllAccountsScope: false,
    })
    expect(result.getRecovery()?.retry).toBe(accountFallback.retryPrimary)
    expect(result.getRecovery()?.retryKey).toBeUndefined()
  })

  it("asks for key selection when a key-only catalog has multiple choices", () => {
    const accountFallback = fallback()
    const recovery = getFavoriteCatalogRecovery({
      t: testI18n.getFixedT("en", "modelList"),
      accountFallback,
      primarySource: { kind: PRIMARY_SOURCE_KINDS.None },
      hasModelData: false,
      hasRetainedError: false,
      needsLogin: false,
      isAllAccountsScope: false,
    })

    expect(recovery.keyCatalog).toBe(accountFallback)
    expect(recovery.needsKeySelection).toBe(true)
    expect(recovery.getFailureMessage()).toBeTruthy()
  })

  it("keeps primary and failed-key retry actions available independently", () => {
    const retryPrimary = vi.fn()
    const loadCatalog = vi.fn()
    const recovery = getFavoriteCatalogRecovery({
      t: testI18n.getFixedT("en", "modelList"),
      accountFallback: fallback({
        retryPrimary,
        loadCatalog,
        failedRuntimeKeyId: "key-two",
      }),
      primarySource: { kind: PRIMARY_SOURCE_KINDS.Plaza, label: "Plaza" },
      hasModelData: false,
      hasRetainedError: false,
      needsLogin: false,
      isAllAccountsScope: false,
    })

    const actions = recovery.getRecovery()
    expect(actions?.retry).toBe(retryPrimary)
    expect(actions?.retryKey?.label).toBe("Key Two")
    actions?.retryKey?.retry()
    expect(loadCatalog).toHaveBeenCalledWith("key-two")
  })

  it("hides scoped recovery for all-accounts and login recovery", () => {
    const common = {
      t: testI18n.getFixedT("en", "modelList"),
      accountFallback: fallback({
        isActive: true,
        failedRuntimeKeyId: "key-two",
      }),
      primarySource: { kind: PRIMARY_SOURCE_KINDS.Account, label: "Account" },
      hasModelData: false,
      hasRetainedError: false,
    }

    expect(
      getFavoriteCatalogRecovery({
        ...common,
        needsLogin: false,
        isAllAccountsScope: true,
      }).getRecovery(),
    ).toBeUndefined()
    expect(
      getFavoriteCatalogRecovery({
        ...common,
        needsLogin: true,
        isAllAccountsScope: false,
      }).getRecovery(),
    ).toBeUndefined()
  })

  it("explains retained, key loading, and empty catalog failures", () => {
    const t = testI18n.getFixedT("en", "modelList")
    const source = { kind: PRIMARY_SOURCE_KINDS.None }
    expect(
      getFavoriteCatalogRecovery({
        t,
        accountFallback: fallback({ runtimeKeyLoadErrorMessage: "failed" }),
        primarySource: source,
        hasModelData: false,
        hasRetainedError: false,
        needsLogin: false,
        isAllAccountsScope: false,
      }).getFailureMessage(),
    ).toBe(t("status.fallback.loadKeysFailedFallback"))
    expect(
      getFavoriteCatalogRecovery({
        t,
        accountFallback: fallback({ catalogLoadErrorMessage: "failed" }),
        primarySource: source,
        hasModelData: false,
        hasRetainedError: false,
        needsLogin: false,
        isAllAccountsScope: false,
      }).getFailureMessage(),
    ).toBe(t("status.fallback.catalogLoadFailedTitle"))
    expect(
      getFavoriteCatalogRecovery({
        t,
        accountFallback: fallback({ runtimeKeys: [] }),
        primarySource: { kind: PRIMARY_SOURCE_KINDS.None },
        hasModelData: false,
        hasRetainedError: false,
        needsLogin: false,
        isAllAccountsScope: false,
      }).getFailureMessage(),
    ).toBe(t("status.fallback.noKeysTitle"))
  })
})
