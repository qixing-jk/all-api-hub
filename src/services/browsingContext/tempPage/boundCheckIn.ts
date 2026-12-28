import {
  getSub2ApiBrowserSessionDeployment,
  getSub2ApiBrowserSessionPolicy,
} from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import { resumeSub2ApiCheckInSession } from "~/services/apiService/sub2api/auth/browserSessionClient"
import {
  LUNA_AI_CHECK_IN_ENDPOINT,
  postLunaAiCheckIn,
} from "~/services/apiService/sub2api/checkin/lunaAiCheckIn"
import { ApiError } from "~/services/apiTransport/errors"
import {
  API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES,
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
} from "~/services/apiTransport/type"
import {
  assertVerificationFresh,
  verificationScheduling,
} from "~/services/checkin/autoCheckin/providers/verifiedDelivery"
import type { TEMP_CONTEXT_TASK_KINDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types/auth"

import type { TaskParams, TempContextTaskLocalHooks } from "./contracts"

/** Keep the verified token inside the service and submit only the authorized operation on its original lease. */
export async function dispatchBoundCheckIn(
  task: TaskParams<typeof TEMP_CONTEXT_TASK_KINDS.TurnstileFetch>,
  pageUrl: string,
  challengeTabId: number,
  binding: NonNullable<TempContextTaskLocalHooks["boundCheckIn"]>,
  token: string,
) {
  const request = {
    ...binding.request,
    auth: { ...binding.request.auth },
    fetchContext: structuredClone(binding.request.fetchContext),
  }
  const context = request.fetchContext
  const policy = getSub2ApiBrowserSessionPolicy({
    url: request.baseUrl,
    siteType: request.siteType,
    authType: request.auth.authType,
  })
  const deployment = policy?.deployment
  if (
    !policy?.supported ||
    !policy.browserOwnedCookieSession ||
    deployment?.checkIn?.path !== LUNA_AI_CHECK_IN_ENDPOINT ||
    getSub2ApiBrowserSessionDeployment(task.originUrl)?.origin !==
      deployment.origin ||
    getSub2ApiBrowserSessionDeployment(pageUrl)?.origin !== deployment.origin ||
    task.fetchUrl !==
      new URL(deployment.checkIn.path, deployment.origin).href ||
    !task.siteType ||
    request.siteType !== task.siteType ||
    !task.accountId ||
    task.accountId !== request.accountId ||
    task.authType !== AuthTypeEnum.Cookie ||
    request.auth.authType !== task.authType ||
    task.fetchOptions?.method !== "POST" ||
    task.fetchOptions.body !== "{}" ||
    task.fetchOptions.credentials !== "omit" ||
    task.turnstileTokenPlacement !== "json-body" ||
    task.turnstileParamName !== "turnstile_token" ||
    task.useIncognito ||
    context?.kind !== API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB ||
    context.incognito ||
    context.tabId === challengeTabId ||
    context.origin !== deployment.origin ||
    (task.cookieStoreId && task.cookieStoreId !== context.cookieStoreId) ||
    request.forceTempWindow ||
    request.currentTabFallback !==
      API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES.Forbid
  )
    throw new Error("Invalid bound check-in task")

  const scheduling = verificationScheduling(Date.now())
  assertVerificationFresh(task.fetchUrl, scheduling)
  await binding.beforeResume()
  // Resume checks the original tab, store, document lease and user, allowing CSRF rotation.
  const fetchContext = await resumeSub2ApiCheckInSession({
    ...request,
    requestScheduling: scheduling,
  })
  if (!fetchContext)
    throw new ApiError(
      "Luna session unavailable",
      401,
      LUNA_AI_CHECK_IN_ENDPOINT,
    )
  const resumed = { ...request, fetchContext, requestScheduling: scheduling }
  const beforeDispatch = await binding
    .prepareDispatch(structuredClone(fetchContext), scheduling)
    .catch((error) => {
      assertVerificationFresh(task.fetchUrl, scheduling)
      throw error
    })
  const response = await postLunaAiCheckIn(resumed, token, async () => {
    await beforeDispatch()
    assertVerificationFresh(task.fetchUrl, scheduling)
  })
  return {
    success: response.ok,
    transportLifecycle: {
      upstreamRequestDispatched: true,
      upstreamResponseReceived: true,
    },
    status: response.status,
    headers: response.headers,
    data: response.body,
  }
}
