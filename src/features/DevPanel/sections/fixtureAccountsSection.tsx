import {
  CalendarCheck2,
  ListPlus,
  Plus,
  Trash2,
  Users,
  Wallet,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"

import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { DEV_FINANCIAL_FIXTURE_KINDS } from "~/features/DevPanel/fixtureScenarioKinds"
import toast from "~/lib/notify"
import { replaceWithinOptionsPage } from "~/utils/navigation/optionsPage"

import {
  addDevCheckInFixtureAccounts,
  addDevFinancialFixtureAccounts,
  addDevFixtureAccounts,
  clearDevFixtureAccounts,
  countDevFixtureAccounts,
} from "../fixtureAccounts"
import { DEV_PANEL_EFFECTS, type DevPanelSection } from "../types"

const DEV_FIXTURE_ACCOUNT_KINDS = {
  Basic: "basic",
  Checkin: "checkin",
  Balance: "balance",
  SiteBalance: "site-balance",
  SiteStates: DEV_FINANCIAL_FIXTURE_KINDS.SiteStates,
  AllowanceStates: DEV_FINANCIAL_FIXTURE_KINDS.AllowanceStates,
} as const

const FIXTURE_ACTIONS = { Add: "add", Clear: "clear" } as const

type FixtureKind =
  (typeof DEV_FIXTURE_ACCOUNT_KINDS)[keyof typeof DEV_FIXTURE_ACCOUNT_KINDS]

/** Only basic fixtures use the requested count. Other actions add a complete scenario set. */
function addFixtures(kind: FixtureKind, count: number) {
  switch (kind) {
    case DEV_FIXTURE_ACCOUNT_KINDS.SiteStates:
    case DEV_FIXTURE_ACCOUNT_KINDS.AllowanceStates:
      return addDevFinancialFixtureAccounts(kind)
    case DEV_FIXTURE_ACCOUNT_KINDS.SiteBalance:
      return addDevFinancialFixtureAccounts(
        DEV_FINANCIAL_FIXTURE_KINDS.SiteTypes,
      )
    case DEV_FIXTURE_ACCOUNT_KINDS.Balance:
      return addDevFinancialFixtureAccounts()
    case DEV_FIXTURE_ACCOUNT_KINDS.Checkin:
      return addDevCheckInFixtureAccounts()
    case DEV_FIXTURE_ACCOUNT_KINDS.Basic:
      return addDevFixtureAccounts(count)
  }
}

/**
 * Local fixture-account management for the dev panel. The count refreshes
 * whenever the panel opens so it reflects changes made on other surfaces.
 */
export function useFixtureAccountsDevSection(
  isPanelOpen: boolean,
): DevPanelSection {
  const [fixtureCount, setFixtureCount] = useState<number | null>(null)
  const [pendingAction, setPendingAction] = useState<
    (typeof FIXTURE_ACTIONS)[keyof typeof FIXTURE_ACTIONS] | null
  >(null)

  const refreshCount = useCallback(async () => {
    setFixtureCount(await countDevFixtureAccounts())
  }, [])

  useEffect(() => {
    if (isPanelOpen) {
      void refreshCount()
    }
  }, [isPanelOpen, refreshCount])

  const handleAdd = useCallback(
    async (kind: FixtureKind, count = 1) => {
      setPendingAction(FIXTURE_ACTIONS.Add)
      try {
        const added = await addFixtures(kind, count)
        toast.success(
          kind === DEV_FIXTURE_ACCOUNT_KINDS.Balance
            ? `Dev: added ${added} balance scenario account(s)`
            : kind === DEV_FIXTURE_ACCOUNT_KINDS.Checkin
              ? `Dev: added ${added} check-in scenario account(s)`
              : `Dev: added ${added} fixture account(s)`,
        )
        await refreshCount()
      } catch (error) {
        toast.error(
          `Dev: failed to add fixture accounts: ${
            error instanceof Error ? error.message : String(error)
          }`,
        )
        await refreshCount()
      } finally {
        setPendingAction(null)
      }
    },
    [refreshCount],
  )

  const handleClear = useCallback(async () => {
    setPendingAction(FIXTURE_ACTIONS.Clear)
    try {
      const deletedCount = await clearDevFixtureAccounts()
      toast.success(`Dev: removed ${deletedCount} fixture account(s)`)
      await refreshCount()
    } catch (error) {
      toast.error(
        `Dev: failed to clear fixture accounts: ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    } finally {
      setPendingAction(null)
    }
  }, [refreshCount])

  return useMemo(
    () => ({
      id: "fixture-accounts",
      effect: DEV_PANEL_EFFECTS.SEED,
      title: "Fixture accounts",
      icon: Users,
      description:
        "Add local balance, plan and quota-state examples, then View account list to reload saved data. Includes zero, negative, multiple assets, vouchers, restricted, stale and missing amounts, plus known, zero, large, last-known, unread, unreported, failed, incomplete and unlimited allowances. For check-in scenarios, refresh then redetect from More or Readiness; method selection persists. Automatic check-in stays off. Clear removes registered fixtures only.",
      pages: [
        MENU_ITEM_IDS.ACCOUNT,
        MENU_ITEM_IDS.OVERVIEW,
        MENU_ITEM_IDS.AUTO_CHECKIN,
      ],
      surfaces: ["options"],
      actions: [
        {
          id: "add-site-state-scenarios",
          label: "Dev: Add native zero, missing and stale scenarios",
          icon: Wallet,
          loading: pendingAction === FIXTURE_ACTIONS.Add,
          disabled: pendingAction !== null,
          run: () => handleAdd(DEV_FIXTURE_ACCOUNT_KINDS.SiteStates),
        },
        {
          id: "add-site-balance-scenarios",
          label: "Dev: Add native site balance scenarios",
          icon: Wallet,
          loading: pendingAction === FIXTURE_ACTIONS.Add,
          disabled: pendingAction !== null,
          run: () => handleAdd(DEV_FIXTURE_ACCOUNT_KINDS.SiteBalance),
        },
        {
          id: "add-allowance-state-scenarios",
          label: "Dev: Add allowance display states (9)",
          icon: Wallet,
          loading: pendingAction === FIXTURE_ACTIONS.Add,
          disabled: pendingAction !== null,
          run: () => handleAdd(DEV_FIXTURE_ACCOUNT_KINDS.AllowanceStates),
        },
        {
          id: "add-balance-scenarios",
          label: "Dev: Add balance and plan scenarios",
          icon: Wallet,
          loading: pendingAction === FIXTURE_ACTIONS.Add,
          disabled: pendingAction !== null,
          run: () => handleAdd(DEV_FIXTURE_ACCOUNT_KINDS.Balance),
        },
        {
          id: "view-accounts",
          label: "Dev: View account list",
          icon: Users,
          disabled: pendingAction !== null,
          run: () => {
            replaceWithinOptionsPage(`#${MENU_ITEM_IDS.ACCOUNT}`)
            window.location.reload()
          },
        },
        {
          id: "add-checkin-scenarios",
          label: "Dev: Add check-in discovery scenarios",
          icon: CalendarCheck2,
          loading: pendingAction === FIXTURE_ACTIONS.Add,
          disabled: pendingAction !== null,
          run: () => handleAdd(DEV_FIXTURE_ACCOUNT_KINDS.Checkin),
        },
        {
          id: "add-five",
          label: "Dev: Add 5 fixture accounts",
          icon: ListPlus,
          loading: pendingAction === FIXTURE_ACTIONS.Add,
          disabled: pendingAction !== null,
          run: () => handleAdd(DEV_FIXTURE_ACCOUNT_KINDS.Basic, 5),
        },
        {
          id: "add-one",
          label: "Dev: Add 1 fixture account",
          icon: Plus,
          loading: pendingAction === FIXTURE_ACTIONS.Add,
          disabled: pendingAction !== null,
          run: () => handleAdd(DEV_FIXTURE_ACCOUNT_KINDS.Basic, 1),
        },
        {
          id: FIXTURE_ACTIONS.Clear,
          label:
            fixtureCount === null
              ? "Dev: Clear fixture accounts"
              : `Dev: Clear fixture accounts (${fixtureCount})`,
          icon: Trash2,
          loading: pendingAction === FIXTURE_ACTIONS.Clear,
          disabled: pendingAction !== null || fixtureCount === 0,
          run: handleClear,
        },
      ],
    }),
    [fixtureCount, handleAdd, handleClear, pendingAction],
  )
}
