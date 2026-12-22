import { tokenFutureCheckIn } from "~/services/apiService/sub2api/checkin/tokenFutureCheckIn"

import { createDatedCheckInProvider } from "./datedCheckIn"

export const tokenFutureProvider = createDatedCheckInProvider(
  tokenFutureCheckIn,
  "record.amount",
)
