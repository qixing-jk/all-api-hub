import { http, HttpResponse } from "msw"

import { GOGOGO_CHECK_IN_STATUS_ENDPOINT } from "~/services/apiService/sub2api/checkin/gogogoCheckInProtocol"
import { HUBWAY_CHECK_IN_STATUS_ENDPOINT } from "~/services/apiService/sub2api/checkin/hubwayCheckInProtocol"
import { TOKEN_FUTURE_CHECK_IN_ENDPOINT } from "~/services/apiService/sub2api/checkin/tokenFutureCheckInProtocol"
import { USER_CHECK_IN_STATUS_ENDPOINT } from "~/services/apiService/sub2api/checkin/userCheckInProtocol"
import { server } from "~~/tests/msw/server"

/** Exercise full discovery with absent, inconclusive and unreachable sibling methods. */
export function mockSub2ApiSiblingProbes(origin: string) {
  server.use(
    http.get(origin + TOKEN_FUTURE_CHECK_IN_ENDPOINT, () =>
      HttpResponse.text("404 page not found", { status: 404 }),
    ),
    http.get(origin + GOGOGO_CHECK_IN_STATUS_ENDPOINT, () =>
      HttpResponse.json({
        code: 0,
        message: "ok",
        data: { enabled: true, checked_in_today: false },
      }),
    ),
    http.get(origin + USER_CHECK_IN_STATUS_ENDPOINT, () =>
      HttpResponse.error(),
    ),
    http.get(origin + HUBWAY_CHECK_IN_STATUS_ENDPOINT, () =>
      HttpResponse.error(),
    ),
  )
}
