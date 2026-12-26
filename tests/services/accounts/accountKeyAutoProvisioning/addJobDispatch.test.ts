import { http, HttpResponse } from "msw"
import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  actOnAddJob,
  readAddJobs,
} from "~/services/accounts/accountKeyAutoProvisioning/addJobs"
import { checkAddJobBeforeRepair } from "~/services/accounts/accountKeyAutoProvisioning/repairGuard"
import { resumeAddJobs } from "~/services/accounts/accountKeyAutoProvisioning/runAddJobs"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import {
  ADD_JOB_ACTIONS as Action,
  ACCOUNT_KEY_AUTO_PROVISION_MODES as Modes,
} from "~/types/accountKeyAutoProvisioning"
import { server } from "~~/tests/msw/server"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

it.each(["stop", "failure", "lost response"] as const)(
  "handles %s at the actual New API create boundary",
  async (scenario) => {
    const site_url = "https://dispatch.example.com"
    const { accountId } = await accountMutations.addAccountWithProvisioning(
      buildSiteAccount({ site_type: SITE_TYPES.NEW_API, site_url }),
      Modes.Default,
    )
    const job = async () =>
      (await readAddJobs()).find((item) => item.accountId === accountId)!
    let reads = 0
    const create = vi.fn()
    const states: string[] = []
    server.use(
      http.get(site_url + "/api/token/", async () => {
        if (++reads === 2) {
          const current = await job()
          states.push(current.status)
          if (scenario === "stop") await actOnAddJob(current, Action.Stop)
          if (scenario === "failure")
            return HttpResponse.json({ success: false }, { status: 403 })
        }
        return HttpResponse.json({ success: true, data: [] })
      }),
      http.post(site_url + "/api/token/", async () => {
        create()
        states.push((await job()).status)
        return HttpResponse.error()
      }),
    )
    try {
      await resumeAddJobs()
      const sent = scenario === "lost response"
      expect(states).toEqual(sent ? ["queued", "writing"] : ["queued"])
      expect(create).toHaveBeenCalledTimes(sent ? 1 : 0)
      expect((await job()).status).toBe(
        sent ? "uncertain" : scenario === "stop" ? "stopped" : "failed",
      )
      const account = (await accountQueries.getAccountById(accountId))!
      if (sent) await expect(checkAddJobBeforeRepair(account)).rejects.toThrow()
      else await checkAddJobBeforeRepair(account)
    } finally {
      await accountMutations.deleteAccount(accountId)
    }
  },
)
