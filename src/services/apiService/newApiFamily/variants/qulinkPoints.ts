import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"

export const QULINK_POINTS_WALLET_ENDPOINT = "/api/points/wallets"
export const QULINK_PREVIEW_HEADER = "x-preview-token"
export const QULINK_DAY_TIME_ZONE = "Asia/Shanghai"
export const QULINK_DAY_MS = 24 * 60 * 60 * 1000
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000

/** Both usage reports and reward receipts use the same Shanghai calendar day. */
export function qulinkDay(timestamp: number) {
  return new Date(timestamp + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10)
}

/** Cookie writes must originate from the dashboard. Token writes retain their transport. */
export function qulinkMutationRequest(request: ApiServiceRequest) {
  return request.auth.authType === AuthTypeEnum.Cookie
    ? { ...request, forceTempWindow: true }
    : request
}
