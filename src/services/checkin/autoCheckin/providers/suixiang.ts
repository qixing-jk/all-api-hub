import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { fetchSuixiangCheckInStatus } from "~/services/apiService/sub2api/checkin/suixiangCheckIn"
import { SUIXIANG_CHECK_IN_STATUS } from "~/services/apiService/sub2api/checkin/suixiangCheckInProtocol"

import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS } from "./shared"
import { createSub2ApiNativePageProvider } from "./sub2apiNativePage"
import { readUsdAwards } from "./sub2apiShared"

// The dashboard submits /user/check-in itself after the user verifies.
// A second POST would race the native callback.
export const suixiangProvider = createSub2ApiNativePageProvider({
  methodId: AUTO_CHECKIN_METHOD_IDS.SuixiangDailyCheckIn,
  requestIdPrefix: "suixiang-checkin",
  selector: "button.checkin-banner__cta:not(:disabled)",
  disabledMessageKey:
    AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.verificationAssistanceDisabled,
  reportPendingVerification: true,
  readStatus: fetchSuixiangCheckInStatus,
  readAwards: (site, status) =>
    readUsdAwards(site, status.todayReward, {
      operation: SUIXIANG_CHECK_IN_STATUS,
      field: "today_reward",
    }),
})
