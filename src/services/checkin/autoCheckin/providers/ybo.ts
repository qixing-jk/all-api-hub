import { yboCheckIn } from "~/services/apiService/sub2api/checkin/yboCheckIn"

import { createDatedCheckInProvider } from "./datedCheckIn"

export const yboProvider = createDatedCheckInProvider(
  yboCheckIn,
  "record.reward_cents",
)
