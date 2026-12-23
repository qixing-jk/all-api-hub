import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { fetchKakouAiCheckInStatus } from "~/services/apiService/sub2api/checkin/kakouAiCheckIn"
import { CHECK_IN_RESULT_MESSAGE_KEYS } from "~/types/autoCheckin"

import { createSub2ApiNativePageProvider } from "./sub2apiNativePage"

// The configured web amount is not evidence of a credit or its wallet destination.
export const kakouAiProvider = createSub2ApiNativePageProvider({
  methodId: AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn,
  requestIdPrefix: "kakouai-checkin",
  selector: 'button[data-testid="welfare-checkin-submit"]:not(:disabled)',
  disabledMessageKey: CHECK_IN_RESULT_MESSAGE_KEYS.KakouAiAssistanceOff,
  readStatus: fetchKakouAiCheckInStatus,
})
