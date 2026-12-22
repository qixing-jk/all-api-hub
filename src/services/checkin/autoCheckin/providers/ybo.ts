import { yboCheckIn } from "~/services/apiService/sub2api/checkin/yboCheckIn"

import { createDatedCheckInProvider } from "./datedCheckIn"

export const yboProvider = {
  ...createDatedCheckInProvider(yboCheckIn, "record.reward_cents"),
  revalidateDisabledStatusOnRun: true,
  // Only today's matching receipt resolves a lost YBO claim.
  requiresPositiveReadback: true,
}
