import { ASSET_KINDS } from "~/services/amounts/financialConstants"

export const WORKBUDDY_CONSOLE = {
  SessionCookie: "session",
  Personal: "personal",
  Success: 0,
  Unauthorized: 401,
  PackagePageSize: 200,
} as const

export const WORKBUDDY_ENDPOINTS = {
  Identity: "/console/account",
  Summary: "/billing/meter/get-user-resource-summary",
  FreePackages: "/billing/meter/get-user-resource-free-packages",
  PaidPackages: "/billing/meter/get-user-resource-paid-packages",
} as const

export const WORKBUDDY_PACKAGE_STATUS = {
  Valid: 0,
  Expired: 2,
  UsedUp: 3,
} as const

export const WORKBUDDY_CREDITS = {
  kind: ASSET_KINDS.Quota,
  id: "workbuddy-credits",
  label: "Credits",
  displayLabel: "Credits",
  displayScale: 1,
} as const
